import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op, Transaction } from "sequelize";
import { aplicarDesde, periodoDesde } from "../common/periodo-desde";
import {
	AreaTccEntity,
	ConviteEntity,
	CursoEntity,
	DicenteEntity,
	DocenteEntity,
	TemaTccEntity,
	TrabalhoConclusaoEntity,
} from "../database/entities";

/** Tema sugerido/confirmado do convite, com a área (null se não houver). */
const INCLUDE_TEMA = {
	model: TemaTccEntity,
	attributes: ["id", "descricao", "id_area_tcc", "ativo"],
	include: [{ model: AreaTccEntity, attributes: ["id", "descricao"] }],
};

export interface FiltrosConvites {
	id_tcc?: string;
	codigo_docente?: string;
	aceito?: string;
	/** Filtros aplicados ao TCC do convite (período do seletor do topo e dono do TCC). */
	ano?: string;
	semestre?: string;
	matricula?: string;
	/** "A partir de" (opção "Todos os períodos" restrita). */
	desde_ano?: string;
	desde_semestre?: string;
	/** Curso do TCC (a coordenação sempre consulta o próprio curso). */
	id_curso?: string;
	/** "true": só convites sem resposta. */
	pendente?: string;
	/** "true" = convites de orientação; "false" = de banca. */
	orientacao?: string;
	/** Fase do convite (1 ou 2). */
	fase?: string;
	/** Enviados há mais de N dias (mesma regra de `pendentes_antigos` do dashboard). */
	dias_pendencia?: string;
}

export type FiltrosTccConvite = Pick<FiltrosConvites, "ano" | "semestre" | "matricula" | "desde_ano" | "desde_semestre" | "id_curso">;

/** Include padrão; com filtros de TCC, só traz convites cujo TCC os atende. */
function includeConvite(filtrosTcc: FiltrosTccConvite = {}) {
	const tccWhere: Record<string | symbol, unknown> = {};
	const ano = Number(filtrosTcc.ano);
	const semestre = Number(filtrosTcc.semestre);
	if (filtrosTcc.ano && Number.isInteger(ano)) tccWhere.ano = ano;
	if (filtrosTcc.semestre && Number.isInteger(semestre)) tccWhere.semestre = semestre;
	if (filtrosTcc.matricula) tccWhere.matricula = filtrosTcc.matricula;
	const idCurso = Number(filtrosTcc.id_curso);
	if (filtrosTcc.id_curso && Number.isInteger(idCurso)) tccWhere.id_curso = idCurso;
	aplicarDesde(tccWhere, periodoDesde(filtrosTcc.desde_ano, filtrosTcc.desde_semestre));
	const filtrar = Reflect.ownKeys(tccWhere).length > 0;

	return [
		{
			model: TrabalhoConclusaoEntity,
			...(filtrar ? { where: tccWhere, required: true } : {}),
			include: [
				{ model: DicenteEntity, attributes: ["matricula", "nome", "email"] },
				{ model: CursoEntity, attributes: ["id", "nome", "codigo"] },
			],
		},
		{ model: DocenteEntity, attributes: ["codigo", "nome", "email", "siape"] },
		INCLUDE_TEMA,
	];
}

@Injectable()
export class ConvitesRepository {
	constructor(
		@InjectModel(ConviteEntity)
		private readonly conviteModel: typeof ConviteEntity,
		@InjectModel(TrabalhoConclusaoEntity)
		private readonly trabalhoConclusaoModel: typeof TrabalhoConclusaoEntity,
	) {}

	async obterTodosConvites(filtros: FiltrosConvites): Promise<ConviteEntity[]> {
		const { id_tcc, codigo_docente, aceito, ano, semestre, matricula, desde_ano, desde_semestre, id_curso } = filtros;
		const whereClause: Record<string, unknown> = {};

		if (id_tcc) whereClause.id_tcc = parseInt(id_tcc, 10);
		if (codigo_docente) whereClause.codigo_docente = codigo_docente;
		if (aceito !== undefined) whereClause.aceito = aceito === "true";
		if (filtros.pendente === "true") whereClause.data_feedback = null;
		if (filtros.orientacao === "true" || filtros.orientacao === "false") whereClause.orientacao = filtros.orientacao === "true";
		const fase = Number(filtros.fase);
		if (filtros.fase && (fase === 1 || fase === 2)) whereClause.fase = fase;
		const dias = Number(filtros.dias_pendencia);
		if (filtros.dias_pendencia && Number.isInteger(dias) && dias > 0) {
			whereClause.data_envio = { [Op.lt]: new Date(Date.now() - dias * 24 * 60 * 60 * 1000) };
		}

		return this.conviteModel.findAll({
			where: whereClause,
			include: includeConvite({ ano, semestre, matricula, desde_ano, desde_semestre, id_curso }),
			order: [["data_envio", "DESC"]],
		});
	}

	async obterConvitePorIdEDocente(idTcc: number, codigoDocente: string, fase: number): Promise<ConviteEntity | null> {
		return this.conviteModel.findOne({
			where: { id_tcc: idTcc, codigo_docente: codigoDocente, fase },
			include: [{ model: DocenteEntity, attributes: ["codigo", "nome", "email", "siape"] }, INCLUDE_TEMA],
		});
	}

	async criarConvite(dadosConvite: Partial<ConviteEntity>): Promise<ConviteEntity> {
		const convite = this.conviteModel.build(dadosConvite);
		await convite.save();
		return convite;
	}

	async atualizarConvite(
		idTcc: number,
		codigoDocente: string,
		fase: number,
		dadosConvite: Partial<ConviteEntity>,
		transaction: Transaction | null = null,
		somentePendente = false,
	): Promise<boolean> {
		// somentePendente: só atualiza convite ainda sem resposta (duas respostas simultâneas: a segunda não grava).
		const [linhasAfetadas] = await this.conviteModel.update(dadosConvite, {
			where: { id_tcc: idTcc, codigo_docente: codigoDocente, fase, ...(somentePendente ? { data_feedback: null } : {}) },
			transaction: transaction ?? undefined,
		});
		return linhasAfetadas > 0;
	}

	async deletarConvite(idTcc: number, codigoDocente: string, fase: number): Promise<boolean> {
		const deleted = await this.conviteModel.destroy({ where: { id_tcc: idTcc, codigo_docente: codigoDocente, fase } });
		return deleted > 0;
	}

	async obterConvitesDocente(codigoDocente: string, filtrosTcc: FiltrosTccConvite = {}): Promise<ConviteEntity[]> {
		return this.conviteModel.findAll({
			where: { codigo_docente: codigoDocente },
			include: includeConvite(filtrosTcc),
			order: [["data_envio", "DESC"]],
		});
	}

	async obterTrabalhoConclusaoPorId(idTcc: number): Promise<TrabalhoConclusaoEntity | null> {
		return this.trabalhoConclusaoModel.findOne({
			where: { id: idTcc },
			attributes: ["id", "ano", "semestre", "id_curso", "fase"],
		});
	}
}
