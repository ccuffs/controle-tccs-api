import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op, QueryTypes, Transaction, WhereOptions } from "sequelize";
import { condicaoAte, type PeriodoDesde } from "../common/periodo-desde";
import { CursoEntity, OfertaTccEntity, TrabalhoConclusaoEntity } from "../database/entities";

const includeCurso = [{ model: CursoEntity, attributes: ["id", "nome", "codigo"] }];
const ordemPadrao: [string, string][] = [
	["ano", "DESC"],
	["semestre", "DESC"],
	["fase", "ASC"],
];

export interface OfertaTccChave {
	ano: number;
	semestre: number;
	id_curso: number;
	fase: number;
}

/** Registros de vagas copiados do período anterior ao abrir a oferta de TCC I. */
export interface VagasCopiadas {
	docentes: number;
	areas: number;
	temas: number;
}

/** Tabelas de vagas por oferta (geral do docente, área e tema). */
const TABELAS_VAGAS = ["docente_oferta", "vaga_area_oferta", "vaga_tema_oferta"] as const;

@Injectable()
export class OfertasTccRepository {
	constructor(
		@InjectModel(OfertaTccEntity)
		private readonly ofertaTccModel: typeof OfertaTccEntity,
		@InjectModel(TrabalhoConclusaoEntity)
		private readonly trabalhoConclusaoModel: typeof TrabalhoConclusaoEntity,
	) {}

	async buscarOfertasTcc(where: WhereOptions): Promise<OfertaTccEntity[]> {
		return this.ofertaTccModel.findAll({ where, include: includeCurso, order: ordemPadrao });
	}

	async buscarOfertaTccPorChave(where: OfertaTccChave): Promise<OfertaTccEntity | null> {
		return this.ofertaTccModel.findOne({ where: where as unknown as WhereOptions, include: includeCurso });
	}

	async verificarOfertaExistente(where: OfertaTccChave): Promise<OfertaTccEntity | null> {
		return this.ofertaTccModel.findOne({ where: where as unknown as WhereOptions });
	}

	async criarOfertaTcc(dadosOferta: Partial<OfertaTccEntity>, transaction?: Transaction): Promise<OfertaTccEntity> {
		const oferta = this.ofertaTccModel.build(dadosOferta);
		await oferta.save({ transaction });
		return oferta;
	}

	/** Transação na conexão das ofertas. */
	transacao<T>(fn: (transaction: Transaction) => Promise<T>): Promise<T> {
		return this.ofertaTccModel.sequelize!.transaction(fn);
	}

	/**
	 * Copia as vagas (restantes) do TCC I do curso no período `origem` para `destino`: geral dos docentes,
	 * áreas e temas ativos, só de docentes que ainda orientam no curso. Linhas já existentes ficam.
	 */
	async copiarVagasDoPeriodo(
		destino: OfertaTccChave,
		origem: { ano: number; semestre: number },
		transaction: Transaction,
	): Promise<VagasCopiadas> {
		const sequelize = this.ofertaTccModel.sequelize!;
		const replacements = { da: destino.ano, ds: destino.semestre, c: destino.id_curso, oa: origem.ano, os: origem.semestre };
		const orientador = (col: string) =>
			`EXISTS (SELECT 1 FROM public.orientadores_curso oc WHERE oc.id_curso = :c AND oc.codigo_docente = ${col})`;
		const origemWhere = "v.ano = :oa AND v.semestre = :os AND v.id_curso = :c AND v.fase = 1";
		const executar = async (sql: string) => {
			const [, linhas] = (await sequelize.query(sql, { replacements, transaction })) as [unknown, number | { rowCount?: number }];
			return typeof linhas === "number" ? linhas : Number(linhas?.rowCount ?? 0);
		};
		const docentes = await executar(
			`INSERT INTO public.docente_oferta (ano, semestre, id_curso, fase, codigo_docente, vagas)
			 SELECT :da, :ds, :c, 1, v.codigo_docente, v.vagas FROM public.docente_oferta v
			 WHERE ${origemWhere} AND ${orientador("v.codigo_docente")}
			 ON CONFLICT DO NOTHING`,
		);
		const areas = await executar(
			`INSERT INTO public.vaga_area_oferta (ano, semestre, id_curso, fase, id_area_tcc, vagas)
			 SELECT :da, :ds, :c, 1, v.id_area_tcc, v.vagas FROM public.vaga_area_oferta v
			 JOIN public.area_tcc a ON a.id = v.id_area_tcc
			 WHERE ${origemWhere} AND ${orientador("a.codigo_docente")}
			 ON CONFLICT DO NOTHING`,
		);
		const temas = await executar(
			`INSERT INTO public.vaga_tema_oferta (ano, semestre, id_curso, fase, id_tema_tcc, vagas)
			 SELECT :da, :ds, :c, 1, v.id_tema_tcc, v.vagas FROM public.vaga_tema_oferta v
			 JOIN public.tema_tcc t ON t.id = v.id_tema_tcc
			 WHERE ${origemWhere} AND t.ativo AND ${orientador("t.codigo_docente")}
			 ON CONFLICT DO NOTHING`,
		);
		return { docentes, areas, temas };
	}

	/** Registros de vagas (geral + áreas + temas) por oferta de fase 1, chave "ano-semestre-curso". */
	async contarVagasPorOferta(ofertas: OfertaTccChave[]): Promise<Map<string, number>> {
		const mapa = new Map<string, number>();
		const fase1 = ofertas.filter((o) => Number(o.fase) === 1);
		if (fase1.length === 0) return mapa;
		const uniao = TABELAS_VAGAS.map((t) => `SELECT ano, semestre, id_curso FROM public.${t} WHERE fase = 1`).join(" UNION ALL ");
		const linhas = await this.ofertaTccModel.sequelize!.query<{ ano: number; semestre: number; id_curso: number; total: string }>(
			`SELECT ano, semestre, id_curso, COUNT(*) AS total FROM (${uniao}) v
			 WHERE (ano, semestre, id_curso) IN (${fase1.map((_, i) => `(:a${i}, :s${i}, :c${i})`).join(", ")})
			 GROUP BY ano, semestre, id_curso`,
			{
				replacements: Object.fromEntries(fase1.flatMap((o, i) => [[`a${i}`, o.ano], [`s${i}`, o.semestre], [`c${i}`, o.id_curso]])),
				type: QueryTypes.SELECT,
			},
		);
		for (const l of linhas) mapa.set(`${l.ano}-${l.semestre}-${l.id_curso}`, Number(l.total));
		return mapa;
	}

	async atualizarOfertaTcc(where: OfertaTccChave, dadosOferta: Partial<OfertaTccEntity>): Promise<number> {
		const [updatedRowsCount] = await this.ofertaTccModel.update(dadosOferta, { where: where as unknown as WhereOptions });
		return updatedRowsCount;
	}

	async contarTrabalhosVinculados(where: OfertaTccChave): Promise<number> {
		return this.trabalhoConclusaoModel.count({ where: where as unknown as WhereOptions });
	}

	/** Disponibilidades de banca na oferta (impedem fechar a oferta; as vagas saem junto com ela). */
	async contarOutrosVinculos(chave: OfertaTccChave): Promise<{ disponibilidades: number }> {
		const [linha] = await this.ofertaTccModel.sequelize!.query<{ disponibilidades: string }>(
			`SELECT COUNT(*) AS disponibilidades FROM public.docente_disponibilidade_banca
			 WHERE ano = :ano AND semestre = :semestre AND id_curso = :id_curso AND fase = :fase`,
			{ replacements: { ...chave }, type: QueryTypes.SELECT },
		);
		return { disponibilidades: Number(linha?.disponibilidades ?? 0) };
	}

	/** Remove a oferta, a janela de defesas e as vagas dela (os prazos saem em cascata), numa transação. */
	async deletarOfertaTcc(where: OfertaTccChave): Promise<number> {
		return this.ofertaTccModel.sequelize!.transaction(async (transaction) => {
			for (const tabela of TABELAS_VAGAS) {
				await this.ofertaTccModel.sequelize!.query(
					`DELETE FROM public.${tabela} WHERE ano = :ano AND semestre = :semestre AND id_curso = :id_curso AND fase = :fase`,
					{ replacements: { ...where }, transaction },
				);
			}
			await this.ofertaTccModel.sequelize!.query(
				`DELETE FROM public.datas_defesa_tccs WHERE ano = :ano AND semestre = :semestre AND id_curso = :id_curso AND fase = :fase`,
				{ replacements: { ...where }, transaction },
			);
			return this.ofertaTccModel.destroy({ where: where as unknown as WhereOptions, transaction });
		});
	}

	async buscarOfertasAtivas(anoMinimo: number): Promise<OfertaTccEntity[]> {
		return this.ofertaTccModel.findAll({
			where: { ano: { [Op.gte]: anoMinimo } },
			include: includeCurso,
			order: ordemPadrao,
		});
	}

	/**
	 * Oferta mais recente, opcionalmente só de um curso e só até um período (inclusive): uma
	 * oferta futura já aberta não passa a ser a "atual".
	 */
	async buscarUltimaOfertaTcc(filtro: { idCurso?: number; ate?: PeriodoDesde } = {}): Promise<OfertaTccEntity | null> {
		const condicoes: WhereOptions[] = [];
		if (filtro.idCurso) condicoes.push({ id_curso: filtro.idCurso });
		const ate = condicaoAte(filtro.ate ?? null);
		if (ate) condicoes.push(ate);
		return this.ofertaTccModel.findOne({
			where: condicoes.length ? { [Op.and]: condicoes } : {},
			include: includeCurso,
			order: ordemPadrao,
		});
	}
}
