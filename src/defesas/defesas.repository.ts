import { Injectable } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import { Sequelize, Transaction } from "sequelize";
import {
	ConviteEntity,
	CursoEntity,
	DefesaEntity,
	DicenteEntity,
	DocenteDisponibilidadeBancaEntity,
	DocenteEntity,
	OrientacaoEntity,
	TrabalhoConclusaoEntity,
} from "../database/entities";
import { HorariosAdjacentes, OfertaHorarios, restaurarHorariosBanca, retirarHorariosBanca } from "../common/horarios-banca";

/** Média mínima para aprovação na defesa (mesma regra da ata). */
const MEDIA_APROVACAO = 6;

export interface FiltrosDefesas {
	id_tcc?: string;
	ano?: string;
	semestre?: string;
	/** Curso do TCC (a coordenação sempre consulta o próprio curso). */
	id_curso?: string;
	membro_banca?: string;
}

export type { HorariosAdjacentes };

export interface DadosAgendamento {
	id_tcc: number;
	fase: number;
	data: string;
	hora: string;
	codigo_orientador: string;
	membros_banca: [string, string];
	local?: string | null;
}

export interface DadosGerenciarBanca {
	id_tcc: number;
	fase: number;
	membros_novos: string[];
	membros_existentes: string[];
	convites_banca_existentes?: { codigo_docente: string; aceito: boolean }[];
	orientador_codigo?: string;
	data_hora_defesa?: string | null;
	alteracoes?: { membro_antigo: string; membro_novo: string }[];
	/** Local da defesa; undefined = não altera. */
	local?: string | null;
	/** Quem grava: entra na mensagem dos convites de banca criados ou trocados aqui. */
	autor: AutorBanca;
}

/** Quem agenda ou altera a banca pelo `gerenciar-banca`. */
export type AutorBanca = "coordenacao" | "orientador";

const informadoPor = (autor: AutorBanca) => (autor === "orientador" ? "pelo orientador" : "pela coordenação");

const includeTccECurso = [
	{
		model: TrabalhoConclusaoEntity,
		include: [
			{ model: DicenteEntity, attributes: ["matricula", "nome", "email"] },
			{ model: CursoEntity, attributes: ["id", "nome", "codigo"] },
		],
	},
	{ model: DocenteEntity, as: "membroBanca", attributes: ["codigo", "nome", "email", "siape"] },
];

@Injectable()
export class DefesasRepository {
	constructor(
		@InjectModel(DefesaEntity)
		private readonly defesaModel: typeof DefesaEntity,
		@InjectModel(TrabalhoConclusaoEntity)
		private readonly trabalhoConclusaoModel: typeof TrabalhoConclusaoEntity,
		@InjectModel(DocenteDisponibilidadeBancaEntity)
		private readonly disponibilidadeModel: typeof DocenteDisponibilidadeBancaEntity,
		@InjectModel(ConviteEntity)
		private readonly conviteModel: typeof ConviteEntity,
		@InjectModel(OrientacaoEntity)
		private readonly orientacaoModel: typeof OrientacaoEntity,
		@InjectConnection() private readonly sequelize: Sequelize,
	) {}

	/**
	 * `idsTcc` restringe a consulta a um conjunto de TCCs (os do discente logado); é definido pelo
	 * servidor e não vem da query, para o cliente não conseguir ampliar o próprio escopo.
	 */
	async obterTodasDefesas(filtros: FiltrosDefesas, idsTcc?: number[]): Promise<DefesaEntity[]> {
		const { id_tcc, ano, semestre, id_curso, membro_banca } = filtros;
		const whereClause: Record<string, unknown> = {};
		const includeWhere: Record<string, number> = {};

		if (id_tcc) whereClause.id_tcc = parseInt(id_tcc, 10);
		else if (idsTcc) whereClause.id_tcc = idsTcc;
		if (ano) includeWhere.ano = parseInt(ano, 10);
		if (semestre) includeWhere.semestre = parseInt(semestre, 10);
		if (id_curso) includeWhere.id_curso = parseInt(id_curso, 10);
		if (membro_banca) whereClause.membro_banca = membro_banca;

		return this.defesaModel.findAll({
			where: whereClause,
			include: [
				{
					model: TrabalhoConclusaoEntity,
					where: Object.keys(includeWhere).length > 0 ? includeWhere : undefined,
					include: [
						{ model: DicenteEntity, attributes: ["matricula", "nome", "email"] },
						{ model: CursoEntity, attributes: ["id", "nome", "codigo"] },
					],
				},
				{ model: DocenteEntity, as: "membroBanca", attributes: ["codigo", "nome", "email", "siape"] },
			],
			order: [["data_defesa", "DESC"]],
		});
	}

	async obterDefesasPorTcc(idTcc: number): Promise<DefesaEntity[]> {
		return this.defesaModel.findAll({
			where: { id_tcc: idTcc },
			include: includeTccECurso,
			order: [["membro_banca", "ASC"]],
		});
	}

	/** Local replicado em todas as linhas (membros) da defesa da fase. */
	async atualizarLocal(idTcc: number, fase: number, local: string | null): Promise<number> {
		const [linhasAfetadas] = await this.defesaModel.update({ local }, { where: { id_tcc: idTcc, fase } });
		return linhasAfetadas;
	}

	async verificarDefesaExiste(idTcc: number, membroBanca: string | null = null): Promise<boolean> {
		const whereClause: Record<string, unknown> = { id_tcc: idTcc };
		if (membroBanca) whereClause.membro_banca = membroBanca;

		const defesa = await this.defesaModel.findOne({ where: whereClause });
		return defesa !== null;
	}

	async criarDefesa(dadosDefesa: Partial<DefesaEntity>): Promise<DefesaEntity> {
		const defesa = this.defesaModel.build(dadosDefesa);
		await defesa.save();
		return defesa;
	}

	async atualizarDefesa(
		idTcc: number,
		membroBanca: string,
		dadosDefesa: Partial<DefesaEntity>,
		fase: number | null = null,
	): Promise<boolean> {
		const whereClause: Record<string, unknown> = { id_tcc: idTcc, membro_banca: membroBanca };
		if (fase !== undefined && fase !== null) whereClause.fase = fase;

		const [linhasAfetadas] = await this.defesaModel.update(dadosDefesa, { where: whereClause });
		return linhasAfetadas > 0;
	}

	/**
	 * Grava a aprovação da fase (aprovado_projeto na 1, aprovado_tcc na 2) a partir das notas:
	 * com todos os membros avaliados, aprova se a média for 6,0 ou mais e reprova se for menor
	 * (mesma regra da ata). Com nota faltando, não altera nada.
	 */
	async sincronizarAprovacaoPelasNotas(
		idTcc: number,
		fases?: number[],
	): Promise<{ fase: number; aprovado: boolean; mudou: boolean }[]> {
		const defesas = await this.defesaModel.findAll({ where: { id_tcc: idTcc }, attributes: ["fase", "avaliacao"] });
		const fasesAlvo = fases ?? [...new Set(defesas.map((d) => Number(d.fase)))];
		const tcc = await this.trabalhoConclusaoModel.findByPk(idTcc, { attributes: ["aprovado_projeto", "aprovado_tcc"] });
		// Fases com todas as notas e se o resultado gravado mudou (o aviso ao discente depende disso).
		const resultados: { fase: number; aprovado: boolean; mudou: boolean }[] = [];

		for (const fase of fasesAlvo) {
			const daFase = defesas.filter((d) => Number(d.fase) === fase);
			const notas = daFase.map((d) => d.avaliacao).filter((n): n is number => n !== null && n !== undefined);
			if (daFase.length === 0 || notas.length < daFase.length) continue;

			const media = notas.reduce((soma, n) => soma + Number(n), 0) / notas.length;
			const campo = fase === 2 ? "aprovado_tcc" : "aprovado_projeto";
			const aprovado = media >= MEDIA_APROVACAO;
			await this.trabalhoConclusaoModel.update({ [campo]: aprovado }, { where: { id: idTcc } });
			resultados.push({ fase, aprovado, mudou: !!tcc && tcc.get(campo) !== aprovado });
		}
		return resultados;
	}

	/** Fases do TCC em que todos os membros da banca já têm nota. */
	async fasesComNotasCompletas(idTcc: number): Promise<Set<number>> {
		const defesas = await this.defesaModel.findAll({ where: { id_tcc: idTcc }, attributes: ["fase", "avaliacao"] });
		const completas = new Set<number>();
		for (const fase of new Set(defesas.map((d) => Number(d.fase)))) {
			const daFase = defesas.filter((d) => Number(d.fase) === fase);
			if (daFase.every((d) => d.avaliacao !== null && d.avaliacao !== undefined)) completas.add(fase);
		}
		return completas;
	}

	async registrarAvaliacaoDefesa(idTcc: number, avaliacao: number): Promise<boolean> {
		const [linhasAfetadas] = await this.defesaModel.update({ avaliacao }, { where: { id_tcc: idTcc } });
		return linhasAfetadas > 0;
	}

	async deletarDefesa(idTcc: number, membroBanca: string, fase: number | null): Promise<boolean> {
		const whereClause: Record<string, unknown> = { id_tcc: idTcc, membro_banca: membroBanca };
		if (fase !== undefined && fase !== null) whereClause.fase = fase;

		const deleted = await this.defesaModel.destroy({ where: whereClause });
		return deleted > 0;
	}

	async deletarDefesaComRestauracao(
		idTcc: number,
		membroBanca: string,
		fase: number,
		calcularHorarios: (hora: string) => HorariosAdjacentes,
	): Promise<{ sucesso: boolean; motivo?: string; disponibilidadesRestauradas?: boolean }> {
		const t = await this.sequelize.transaction();

		try {
			const defesa = await this.defesaModel.findOne({
				where: { id_tcc: idTcc, membro_banca: membroBanca, fase },
				include: [{ model: TrabalhoConclusaoEntity, attributes: ["ano", "semestre", "id_curso", "fase"] }],
				transaction: t,
			});

			if (!defesa) {
				await t.rollback();
				return { sucesso: false, motivo: "Defesa não encontrada" };
			}

			const sucesso = await this.defesaModel.destroy({
				where: { id_tcc: idTcc, membro_banca: membroBanca, fase },
				transaction: t,
			});

			if (!sucesso) {
				await t.rollback();
				return { sucesso: false, motivo: "Defesa não encontrada" };
			}

			const iso = defesa.data_defesa?.toISOString();
			const horario = iso ? calcularHorarios(iso.split("T")[1].substring(0, 8)) : null;

			// Defesa fora da grade (ex.: banca matutina) não devolve disponibilidade ao docente.
			if (defesa.data_defesa && horario?.naGrade) {
				const trabalhoConclusao = defesa.trabalhoConclusao!;
				const oferta: OfertaHorarios = {
					ano: trabalhoConclusao.ano,
					semestre: trabalhoConclusao.semestre,
					id_curso: trabalhoConclusao.id_curso,
					fase: trabalhoConclusao.fase,
				};
				await restaurarHorariosBanca(this.sequelize, oferta, membroBanca, defesa.data_defesa, t);
			}

			await t.commit();
			return { sucesso: true, disponibilidadesRestauradas: Boolean(horario?.naGrade) };
		} catch (error) {
			await t.rollback();
			throw error;
		}
	}

	async agendarDefesa(
		dados: DadosAgendamento,
		calcularHorarios: (hora: string) => HorariosAdjacentes,
	): Promise<{ sucesso: boolean; horarioAnteriorRemovido: boolean; horarioPosteriorRemovido: boolean }> {
		const t = await this.sequelize.transaction();

		try {
			const { id_tcc, fase, data, hora, codigo_orientador, membros_banca } = dados;
			const local = dados.local?.trim() || null;

			const docentes = [
				{ codigo: codigo_orientador, orientador: true },
				{ codigo: membros_banca[0], orientador: false },
				{ codigo: membros_banca[1], orientador: false },
			];

			const [year, month, day] = data.split("-").map(Number);
			const [hh, mm, ss] = hora.split(":").map(Number);
			const dataHora = new Date(Date.UTC(year, month - 1, day, hh, mm, ss || 0));

			for (const d of docentes) {
				await this.defesaModel.create(
					{ id_tcc, membro_banca: d.codigo, fase, data_defesa: dataHora, orientador: d.orientador, local } as Partial<DefesaEntity>,
					{ transaction: t },
				);
			}

			const tcc = await this.trabalhoConclusaoModel.findOne({ where: { id: id_tcc }, transaction: t });

			if (!tcc) {
				throw new Error("TCC não encontrado");
			}

			const { horaAnterior, horaPosterior } = calcularHorarios(hora);

			const removerParaDocente = async (codigo: string) => {
				const dadosBase = { ano: tcc.ano, semestre: tcc.semestre, id_curso: tcc.id_curso, fase: tcc.fase, codigo_docente: codigo, data_defesa: data };

				await this.disponibilidadeModel.destroy({ where: { ...dadosBase, hora_defesa: hora }, transaction: t });

				if (horaAnterior) {
					await this.disponibilidadeModel.destroy({ where: { ...dadosBase, hora_defesa: horaAnterior }, transaction: t });
				}

				if (horaPosterior) {
					await this.disponibilidadeModel.destroy({ where: { ...dadosBase, hora_defesa: horaPosterior }, transaction: t });
				}
			};

			await removerParaDocente(codigo_orientador);
			await removerParaDocente(membros_banca[0]);
			await removerParaDocente(membros_banca[1]);

			await t.commit();
			return { sucesso: true, horarioAnteriorRemovido: !!horaAnterior, horarioPosteriorRemovido: !!horaPosterior };
		} catch (error) {
			await t.rollback();
			throw error;
		}
	}

	/**
	 * Deixa o convite de banca do docente aceito com a mensagem informada: atualiza o existente
	 * (inclusive um recusado) ou cria um novo. Evita violar a chave (id_tcc, codigo_docente, fase).
	 */
	private async garantirConviteBancaAceito(
		id_tcc: number,
		codigo_docente: string,
		fase: number,
		mensagem: string,
		dataAtual: string,
		transaction: Transaction,
	): Promise<void> {
		const existente = await this.conviteModel.findOne({ where: { id_tcc, codigo_docente, fase }, transaction });
		const dados = {
			data_envio: dataAtual,
			mensagem_envio: mensagem,
			data_feedback: dataAtual,
			aceito: true,
			mensagem_feedback: mensagem,
			orientacao: false,
		} as unknown as Partial<ConviteEntity>;

		if (existente) {
			await existente.update(dados, { transaction });
			return;
		}
		await this.conviteModel.create({ id_tcc, codigo_docente, fase, ...dados } as unknown as Partial<ConviteEntity>, {
			transaction,
		});
	}

	/** Data e hora da defesa de cada membro da banca (orientador incluído), ou null sem data. */
	private async horariosDaBanca(idTcc: number, fase: number, t: Transaction): Promise<Map<string, Date | null>> {
		const linhas = await this.defesaModel.findAll({
			where: { id_tcc: idTcc, fase },
			attributes: ["membro_banca", "data_defesa"],
			transaction: t,
		});
		return new Map(linhas.map((l) => [l.membro_banca, l.data_defesa ? new Date(l.data_defesa) : null]));
	}

	/**
	 * Mantém a disponibilidade dos docentes em dia com a banca: quem saiu da defesa, ou teve a data
	 * mudada ou apagada (cancelamento), recebe de volta os horários da data antiga; quem entrou, ou
	 * ficou com data nova, perde os horários da data nova. Roda com a banca já gravada: na devolução,
	 * a nova data conta como defesa do docente (remarcar de 18:00 para 18:30 devolve só 17:30).
	 */
	private async ajustarDisponibilidade(
		idTcc: number,
		antes: Map<string, Date | null>,
		depois: Map<string, Date | null>,
		t: Transaction,
	): Promise<void> {
		const mesmaData = (a?: Date | null, b?: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
		const liberar = [...antes].filter(([codigo, data]) => data && !mesmaData(data, depois.get(codigo)));
		const ocupar = [...depois].filter(([codigo, data]) => data && !mesmaData(data, antes.get(codigo)));
		if (liberar.length === 0 && ocupar.length === 0) return;

		// Mesma oferta do agendamento e da exclusão (a do TCC).
		const tcc = await this.trabalhoConclusaoModel.findOne({ where: { id: idTcc }, attributes: ["ano", "semestre", "id_curso", "fase"], transaction: t });
		if (!tcc) return;
		const oferta: OfertaHorarios = { ano: tcc.ano, semestre: tcc.semestre, id_curso: tcc.id_curso, fase: tcc.fase };
		for (const [codigo, data] of liberar) await restaurarHorariosBanca(this.sequelize, oferta, codigo, data!, t);
		for (const [codigo, data] of ocupar) await retirarHorariosBanca(this.sequelize, oferta, codigo, data!, t);
	}

	async gerenciarBancaDefesa(dados: DadosGerenciarBanca): Promise<{
		sucesso: boolean;
		membros_adicionados: number;
		membros_removidos: number;
		orientador_incluido: boolean;
		data_defesa_atualizada: boolean;
	}> {
		const t = await this.sequelize.transaction();

		try {
			const {
				id_tcc,
				fase,
				membros_novos,
				membros_existentes,
				convites_banca_existentes,
				orientador_codigo,
				data_hora_defesa,
				alteracoes = [],
				autor,
			} = dados;

			const dataAtual = new Date().toISOString();
			const mensagemPadrao = `Informado ${informadoPor(autor)}`;
			const horariosAntes = await this.horariosDaBanca(id_tcc, Number(fase), t);

			for (const membroExistente of membros_existentes) {
				if (!membros_novos.includes(membroExistente)) {
					await this.defesaModel.destroy({
						where: { id_tcc, membro_banca: membroExistente, fase, orientador: false },
						transaction: t,
					});

					await this.conviteModel.destroy({
						where: { id_tcc, codigo_docente: membroExistente, fase, orientacao: false },
						transaction: t,
					});
				}
			}

			for (const membroNovo of membros_novos) {
				if (!membros_existentes.includes(membroNovo)) {
					const conviteExistente = convites_banca_existentes?.find((c) => c.codigo_docente === membroNovo);

					if (!conviteExistente || conviteExistente.aceito === false) {
						await this.garantirConviteBancaAceito(id_tcc, membroNovo, Number(fase), mensagemPadrao, dataAtual, t);
					}

					await this.defesaModel.create(
						{
							id_tcc,
							membro_banca: membroNovo,
							fase: Number(fase),
							orientador: false,
							data_defesa: data_hora_defesa ? new Date(data_hora_defesa) : null,
						} as Partial<DefesaEntity>,
						{ transaction: t },
					);
				}
			}

			if (orientador_codigo && membros_novos.length > 0) {
				const defesaOrientadorExistente = await this.defesaModel.findOne({
					where: { id_tcc, membro_banca: orientador_codigo, fase, orientador: true },
					transaction: t,
				});

				if (!defesaOrientadorExistente) {
					await this.defesaModel.create(
						{
							id_tcc,
							membro_banca: orientador_codigo,
							fase: Number(fase),
							orientador: true,
							data_defesa: data_hora_defesa ? new Date(data_hora_defesa) : null,
						} as Partial<DefesaEntity>,
						{ transaction: t },
					);
				}
			}

			for (const alteracao of alteracoes) {
				const { membro_antigo, membro_novo } = alteracao;

				if (membro_antigo && membro_novo) {
					const conviteAntigo = convites_banca_existentes?.find((c) => c.codigo_docente === membro_antigo);

					if (conviteAntigo && conviteAntigo.aceito === true) {
						await this.conviteModel.destroy({
							where: { id_tcc, codigo_docente: membro_antigo, fase, orientacao: false },
							transaction: t,
						});

						const mensagemAlteracao = `Alteração de banca informada ${informadoPor(autor)} de ${membro_antigo} para ${membro_novo}`;

						// O laço de membros novos pode já ter criado o convite do novo membro: atualiza em vez de duplicar.
						await this.garantirConviteBancaAceito(id_tcc, membro_novo, Number(fase), mensagemAlteracao, dataAtual, t);
					}
				}
			}

			if (dados.local !== undefined) {
				await this.defesaModel.update({ local: dados.local }, { where: { id_tcc, fase }, transaction: t });
			}

			if (data_hora_defesa !== undefined) {
				const dataDefesa = data_hora_defesa ? new Date(data_hora_defesa) : null;

				await this.defesaModel.update({ data_defesa: dataDefesa }, { where: { id_tcc, fase }, transaction: t });

				if (dataDefesa && membros_novos.length >= 2) {
					const tccAtual = await this.trabalhoConclusaoModel.findOne({ where: { id: id_tcc }, transaction: t });

					if (tccAtual && tccAtual.etapa === 5) {
						await this.trabalhoConclusaoModel.update({ etapa: 6 }, { where: { id: id_tcc }, transaction: t });
					}
				}
			}

			await this.ajustarDisponibilidade(id_tcc, horariosAntes, await this.horariosDaBanca(id_tcc, Number(fase), t), t);

			await t.commit();
			return {
				sucesso: true,
				membros_adicionados: membros_novos.filter((m) => !membros_existentes.includes(m)).length,
				membros_removidos: membros_existentes.filter((m) => !membros_novos.includes(m)).length,
				orientador_incluido: !!orientador_codigo,
				data_defesa_atualizada: data_hora_defesa !== undefined,
			};
		} catch (error) {
			await t.rollback();
			throw error;
		}
	}

	/** Indica se a banca da fase já tem um membro externo. */
	async bancaTemMembroExterno(id_tcc: number, fase: number): Promise<boolean> {
		const existente = await this.defesaModel.findOne({
			where: { id_tcc, fase, orientador: false },
			include: [{ model: DocenteEntity, as: "membroBanca", where: { externo: true }, required: true }],
		});
		return existente !== null;
	}

	async adicionarMembroExterno(dados: {
		id_tcc: number;
		fase: number;
		codigo_docente: string;
		data_hora_defesa?: string | null;
	}): Promise<{ sucesso: boolean; motivo?: string }> {
		const { id_tcc, fase, codigo_docente, data_hora_defesa } = dados;
		const t = await this.sequelize.transaction();

		try {
			const defesaExistente = await this.defesaModel.findOne({
				where: { id_tcc, membro_banca: codigo_docente, fase },
				transaction: t,
			});

			if (defesaExistente) {
				await t.rollback();
				return { sucesso: false, motivo: "Este docente já está na banca deste TCC" };
			}

			const externoBancaExistente = await this.defesaModel.findOne({
				where: { id_tcc, fase, orientador: false },
				include: [{ model: DocenteEntity, as: "membroBanca", where: { externo: true }, required: true }],
				transaction: t,
			});

			if (externoBancaExistente) {
				await t.rollback();
				return { sucesso: false, motivo: "Já existe um membro externo nesta banca" };
			}

			await this.defesaModel.create(
				{
					id_tcc,
					membro_banca: codigo_docente,
					fase: Number(fase),
					orientador: false,
					data_defesa: data_hora_defesa ? new Date(data_hora_defesa) : null,
				} as Partial<DefesaEntity>,
				{ transaction: t },
			);

			await t.commit();
			return { sucesso: true };
		} catch (error) {
			await t.rollback();
			throw error;
		}
	}

	async listarMembrosExternosTcc(idTcc: number): Promise<DefesaEntity[]> {
		return this.defesaModel.findAll({
			where: { id_tcc: idTcc, orientador: false },
			include: [
				{
					model: DocenteEntity,
					as: "membroBanca",
					where: { externo: true },
					required: true,
					attributes: ["codigo", "nome", "email", "siape", "externo", "instituicao"],
				},
			],
		});
	}

	async buscarDadosAta(
		idTcc: number,
		fase: number,
	): Promise<{ defesas: DefesaEntity[]; coOrientacao: OrientacaoEntity | null; tcc: TrabalhoConclusaoEntity } | null> {
		const defesas = await this.defesaModel.findAll({
			where: { id_tcc: idTcc, fase },
			include: [
				{
					model: TrabalhoConclusaoEntity,
					include: [
						{ model: DicenteEntity, attributes: ["matricula", "nome", "email"] },
						{ model: CursoEntity, attributes: ["id", "nome"] },
					],
				},
				{
					model: DocenteEntity,
					as: "membroBanca",
					attributes: ["codigo", "nome", "email", "siape", "externo", "instituicao"],
				},
			],
			order: [["orientador", "DESC"]],
		});

		if (!defesas || defesas.length === 0) return null;

		const tcc = defesas[0].trabalhoConclusao!;
		const coOrientacao = await this.orientacaoModel.findOne({
			where: { id_tcc: idTcc, orientador: false },
			include: [
				{ model: DocenteEntity, attributes: ["codigo", "nome", "email", "siape", "externo", "instituicao"] },
			],
		});

		return { defesas, coOrientacao, tcc };
	}

	async removerMembroExterno(idTcc: number, codigoDocente: string, fase: number): Promise<boolean> {
		const deleted = await this.defesaModel.destroy({
			where: { id_tcc: idTcc, membro_banca: codigoDocente, fase, orientador: false },
		});
		return deleted > 0;
	}
}
