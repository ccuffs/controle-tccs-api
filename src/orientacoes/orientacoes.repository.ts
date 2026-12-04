import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op, Transaction } from "sequelize";
import { ConviteEntity, CursoEntity, DicenteEntity, DocenteEntity, OrientacaoEntity, TrabalhoConclusaoEntity } from "../database/entities";
import { ORIENTACAO_REMOVIDA } from "../common/convites";

export interface FiltrosOrientacoes {
	id_tcc?: string;
	codigo_docente?: string;
	orientador?: string;
	/** Curso do TCC (a coordenação sempre consulta o próprio curso). */
	id_curso?: string;
}

const TCC_ATTRS = [
	"id",
	"ano",
	"semestre",
	"id_curso",
	"fase",
	"matricula",
	"tema",
	"titulo",
	"resumo",
	"etapa",
	"aprovado_projeto",
	"aprovado_tcc",
	"comentarios_tcc",
];

@Injectable()
export class OrientacoesRepository {
	constructor(
		@InjectModel(OrientacaoEntity)
		private readonly orientacaoModel: typeof OrientacaoEntity,
		@InjectModel(ConviteEntity)
		private readonly conviteModel: typeof ConviteEntity,
		@InjectModel(DocenteEntity)
		private readonly docenteModel: typeof DocenteEntity,
		@InjectModel(TrabalhoConclusaoEntity)
		private readonly tccModel: typeof TrabalhoConclusaoEntity,
	) {}

	/**
	 * Orientador principal definido (aceite de convite, orientação cadastrada pela coordenação
	 * ou discente cadastrado já com orientação): os convites de orientação do TCC refletem isso.
	 * - o convite pendente do próprio orientador vira aceito; sem convite dele, é criado um já
	 *   aceito (a jornada do discente segue como num aceite normal, sem travar em "Aguardar aceite");
	 * - os pendentes dos demais docentes são encerrados (recusados com aviso), para que ninguém
	 *   aceite depois e vire coorientador sem querer;
	 * - TCC I ainda na etapa 0 (escolher orientador) passa para a etapa 1 (tema, título e resumo):
	 *   com o orientador definido, não há mais o que esperar nessa etapa.
	 */
	async registrarOrientadorNosConvites(
		idTcc: number,
		codigoOrientador: string,
		transaction: Transaction | null = null,
	): Promise<void> {
		const agora = new Date();
		const tcc = await this.tccModel.findByPk(idTcc, {
			attributes: ["id", "fase", "etapa"],
			transaction: transaction ?? undefined,
		});
		if (tcc) await this.criarConviteAceitoSeAusente(tcc, codigoOrientador, agora, transaction);
		const docente = await this.docenteModel.findOne({
			attributes: ["nome"],
			where: { codigo: codigoOrientador },
			transaction: transaction ?? undefined,
		});
		const pendentes = { id_tcc: idTcc, orientacao: true, data_feedback: null };
		await this.conviteModel.update(
			{ aceito: true, data_feedback: agora, mensagem_feedback: "Orientação registrada" },
			{ where: { ...pendentes, codigo_docente: codigoOrientador }, transaction: transaction ?? undefined },
		);
		await this.conviteModel.update(
			{
				aceito: false,
				data_feedback: agora,
				mensagem_feedback: `Convite encerrado: orientação definida com ${docente?.nome ?? codigoOrientador}`,
			},
			{ where: { ...pendentes, codigo_docente: { [Op.ne]: codigoOrientador } }, transaction: transaction ?? undefined },
		);
		if (tcc && Number(tcc.fase) === 1 && !Number(tcc.etapa)) {
			await tcc.update({ etapa: 1 }, { transaction: transaction ?? undefined });
		}
	}

	/** Convite de orientação já aceito para o orientador que não tem nenhum convite de orientação no TCC. */
	private async criarConviteAceitoSeAusente(
		tcc: TrabalhoConclusaoEntity,
		codigoOrientador: string,
		agora: Date,
		transaction: Transaction | null,
	): Promise<void> {
		const t = transaction ?? undefined;
		const idTcc = tcc.id;
		const fase = Number(tcc.fase) || 1;
		const [deOrientacao, mesmaChave] = await Promise.all([
			this.conviteModel.count({ where: { id_tcc: idTcc, codigo_docente: codigoOrientador, orientacao: true }, transaction: t }),
			// Chave do convite: (id_tcc, codigo_docente, fase). Um convite de banca do mesmo docente na fase a ocupa.
			this.conviteModel.count({ where: { id_tcc: idTcc, codigo_docente: codigoOrientador, fase }, transaction: t }),
		]);
		if (deOrientacao > 0 || mesmaChave > 0) return;
		await this.conviteModel.create(
			{
				id_tcc: idTcc,
				codigo_docente: codigoOrientador,
				fase,
				orientacao: true,
				data_envio: agora,
				mensagem_envio: "Orientação registrada pela coordenação",
				aceito: true,
				data_feedback: agora,
				mensagem_feedback: "Orientação registrada",
			} as Partial<ConviteEntity>,
			{ transaction: t },
		);
	}

	/** Orientador principal do TCC (código do docente), se houver. */
	async obterCodigoOrientador(idTcc: number, transaction: Transaction | null = null): Promise<string | null> {
		const orientacao = await this.orientacaoModel.findOne({
			attributes: ["codigo_docente"],
			where: { id_tcc: idTcc, orientador: true },
			transaction: transaction ?? undefined,
		});
		return orientacao?.codigo_docente ?? null;
	}

	async obterTodasOrientacoes(filtros: FiltrosOrientacoes): Promise<OrientacaoEntity[]> {
		const { id_tcc, codigo_docente, orientador, id_curso } = filtros;
		const idCurso = id_curso ? parseInt(id_curso, 10) : NaN;
		const whereClause: Record<string, unknown> = {};

		if (id_tcc) whereClause.id_tcc = parseInt(id_tcc, 10);
		if (codigo_docente) whereClause.codigo_docente = codigo_docente;
		if (orientador !== undefined) whereClause.orientador = orientador === "true";

		return this.orientacaoModel.findAll({
			where: whereClause,
			include: [
				{ model: DocenteEntity, attributes: ["codigo", "nome", "email", "siape"] },
				{
					model: TrabalhoConclusaoEntity,
					attributes: TCC_ATTRS,
					...(Number.isInteger(idCurso) ? { where: { id_curso: idCurso }, required: true } : {}),
					include: [
						{ model: DicenteEntity, attributes: ["matricula", "nome", "email"] },
						{ model: CursoEntity, attributes: ["id", "nome", "codigo"] },
					],
				},
			],
			order: [["id", "DESC"]],
		});
	}

	async obterOrientacoesPorTcc(idTcc: number): Promise<OrientacaoEntity[]> {
		return this.orientacaoModel.findAll({
			where: { id_tcc: idTcc },
			include: [{ model: DocenteEntity, attributes: ["codigo", "nome", "email"] }],
			order: [
				["orientador", "DESC"],
				["id", "ASC"],
			],
		});
	}

	async verificarOrientacaoExiste(codigoDocente: string, idTcc: number, transaction: Transaction | null = null): Promise<boolean> {
		const orientacao = await this.orientacaoModel.findOne({
			where: { codigo_docente: codigoDocente, id_tcc: idTcc },
			transaction: transaction ?? undefined,
		});
		return orientacao !== null;
	}

	async verificarOrientadorExiste(idTcc: number, transaction: Transaction | null = null): Promise<boolean> {
		const orientador = await this.orientacaoModel.findOne({
			where: { id_tcc: idTcc, orientador: true },
			transaction: transaction ?? undefined,
		});
		return orientador !== null;
	}

	async obterOrientacaoPorId(id: number): Promise<OrientacaoEntity | null> {
		return this.orientacaoModel.findByPk(id);
	}

	async verificarOutroOrientadorExiste(idTcc: number, idExcluir: number): Promise<boolean> {
		const orientador = await this.orientacaoModel.findOne({
			where: { id_tcc: idTcc, orientador: true, id: { [Op.ne]: idExcluir } },
		});
		return orientador !== null;
	}

	async criarOrientacao(dadosOrientacao: Partial<OrientacaoEntity>, transaction: Transaction | null = null): Promise<OrientacaoEntity> {
		const orientacao = this.orientacaoModel.build(dadosOrientacao);
		await orientacao.save({ transaction: transaction ?? undefined });
		return orientacao;
	}

	async atualizarOrientacao(
		id: number,
		dadosOrientacao: Partial<OrientacaoEntity>,
		transaction: Transaction | null = null,
	): Promise<boolean> {
		const [linhasAfetadas] = await this.orientacaoModel.update(dadosOrientacao, { where: { id }, transaction: transaction ?? undefined });
		return linhasAfetadas > 0;
	}

	async deletarOrientacao(id: number, transaction: Transaction | null = null): Promise<boolean> {
		const deleted = await this.orientacaoModel.destroy({ where: { id }, transaction: transaction ?? undefined });
		return deleted > 0;
	}

	/**
	 * Orientação principal removida pela coordenação: o convite de orientação aceito desse docente
	 * passa a recusado (fica no histórico), para a jornada não continuar com o orientador definido.
	 */
	async recusarConviteDaOrientacaoRemovida(idTcc: number, codigoDocente: string, transaction: Transaction | null = null): Promise<void> {
		await this.conviteModel.update(
			{ aceito: false, data_feedback: new Date(), mensagem_feedback: ORIENTACAO_REMOVIDA } as Partial<ConviteEntity>,
			{ where: { id_tcc: idTcc, codigo_docente: codigoDocente, orientacao: true, aceito: true }, transaction: transaction ?? undefined },
		);
	}
}
