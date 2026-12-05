import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import {
	AreaTccEntity,
	CursoEntity,
	DocenteEntity,
	DocenteOfertaEntity,
	OrientacaoEntity,
	TemaTccEntity,
	TrabalhoConclusaoEntity,
	VagaAreaOfertaEntity,
	VagaTemaOfertaEntity,
} from "../database/entities";
import type { Transaction } from "sequelize";

/** As vagas de orientação valem só para o TCC I (a orientação começa nele): grava, lê e desconta na fase 1. */
export const FASE_VAGAS = 1;

/** Chave de período das vagas (fase sempre FASE_VAGAS). */
export interface ChaveVagas {
	ano: number;
	semestre: number;
	id_curso: number;
}

const DOCENTE_ATTRS = ["codigo", "email", "nome", "sala", "siape", "id_usuario"];

@Injectable()
export class TemasTccRepository {
	constructor(
		@InjectModel(TemaTccEntity)
		private readonly temaTccModel: typeof TemaTccEntity,
		@InjectModel(DocenteOfertaEntity)
		private readonly docenteOfertaModel: typeof DocenteOfertaEntity,
		@InjectModel(OrientacaoEntity)
		private readonly orientacaoModel: typeof OrientacaoEntity,
		@InjectModel(AreaTccEntity)
		private readonly areaTccModel: typeof AreaTccEntity,
		@InjectModel(VagaAreaOfertaEntity)
		private readonly vagaAreaModel: typeof VagaAreaOfertaEntity,
		@InjectModel(VagaTemaOfertaEntity)
		private readonly vagaTemaModel: typeof VagaTemaOfertaEntity,
	) {}

	/** Orientandos (orientador principal) do docente nos TCCs da oferta: vagas já ocupadas. */
	contarOrientandosNaOferta(
		codigoDocente: string,
		idCurso: string,
		ano: number,
		semestre: number,
		fase: number,
	): Promise<number> {
		return this.orientacaoModel.count({
			where: { codigo_docente: codigoDocente, orientador: true },
			include: [
				{
					model: TrabalhoConclusaoEntity,
					required: true,
					attributes: [],
					where: { ano, semestre, fase, id_curso: parseInt(idCurso, 10) },
				},
			],
			distinct: true,
			col: "id_tcc",
		});
	}

	async obterTodosTemasTcc(): Promise<TemaTccEntity[]> {
		return this.temaTccModel.findAll({
			include: [
				{ model: AreaTccEntity, required: true },
				{ model: DocenteEntity, required: true, attributes: DOCENTE_ATTRS },
			],
		});
	}

	async obterTemasTccPorCurso(idCurso: string): Promise<TemaTccEntity[]> {
		return this.temaTccModel.findAll({
			include: [
				{ model: AreaTccEntity, required: true },
				{
					model: DocenteEntity,
					required: true,
					include: [
						{
							model: CursoEntity,
							as: "cursosOrientacao",
							required: true,
							where: { id: idCurso },
							attributes: [],
						},
					],
				},
			],
		});
	}

	async obterTemasTccPorDocente(codigoDocente: string): Promise<TemaTccEntity[]> {
		return this.temaTccModel.findAll({
			where: { codigo_docente: codigoDocente },
			include: [
				{ model: AreaTccEntity, required: true },
				{ model: DocenteEntity, required: true, attributes: DOCENTE_ATTRS },
			],
		});
	}

	async obterTemasTccPorDocenteECurso(codigoDocente: string, idCurso: string): Promise<TemaTccEntity[]> {
		return this.temaTccModel.findAll({
			where: { codigo_docente: codigoDocente },
			include: [
				{ model: AreaTccEntity, required: true },
				{
					model: DocenteEntity,
					required: true,
					include: [
						{
							model: CursoEntity,
							as: "cursosOrientacao",
							required: true,
							where: { id: idCurso },
							attributes: [],
						},
					],
				},
			],
		});
	}

	async obterTemaTccPorId(id: number): Promise<TemaTccEntity | null> {
		return this.temaTccModel.findByPk(id, {
			include: [
				{ model: AreaTccEntity, required: true },
				{ model: DocenteEntity, required: true, attributes: DOCENTE_ATTRS },
			],
		});
	}

	async criarTemaTcc(dadosTema: Partial<TemaTccEntity>): Promise<TemaTccEntity> {
		const tema = this.temaTccModel.build(dadosTema);
		return tema.save();
	}

	async atualizarTemaTcc(id: number, dadosTema: Partial<TemaTccEntity>): Promise<boolean> {
		const [linhasAfetadas] = await this.temaTccModel.update(dadosTema, { where: { id } });
		return linhasAfetadas > 0;
	}

	async deletarTemaTcc(id: number): Promise<boolean> {
		const deleted = await this.temaTccModel.destroy({ where: { id } });
		return deleted > 0;
	}

	async buscarOfertaDocente(
		ano: number,
		semestre: number,
		idCurso: string,
		codigoDocente: string,
		fase = 1,
	): Promise<DocenteOfertaEntity | null> {
		return this.docenteOfertaModel.findOne({
			where: {
				ano,
				semestre,
				id_curso: parseInt(idCurso, 10),
				fase,
				codigo_docente: codigoDocente,
			},
		});
	}

	/** Vagas próprias das áreas e dos temas no curso/período (fase 1), de uma vez: id → vagas. */
	async vagasAreasETemas(chave: ChaveVagas): Promise<{ areas: Map<number, number>; temas: Map<number, number> }> {
		const where = { ...chave, fase: FASE_VAGAS };
		const [areas, temas] = await Promise.all([
			this.vagaAreaModel.findAll({ where, attributes: ["id_area_tcc", "vagas"] }),
			this.vagaTemaModel.findAll({ where, attributes: ["id_tema_tcc", "vagas"] }),
		]);
		return {
			areas: new Map(areas.map((a) => [Number(a.id_area_tcc), Number(a.vagas)])),
			temas: new Map(temas.map((t) => [Number(t.id_tema_tcc), Number(t.vagas)])),
		};
	}

	/** Donos (codigo_docente) das áreas e dos temas informados; ids inexistentes ficam de fora. */
	async donosAreasETemas(idsAreas: number[], idsTemas: number[]): Promise<{ areas: Map<number, string>; temas: Map<number, string> }> {
		const [areas, temas] = await Promise.all([
			idsAreas.length ? this.areaTccModel.findAll({ where: { id: idsAreas }, attributes: ["id", "codigo_docente"] }) : [],
			idsTemas.length ? this.temaTccModel.findAll({ where: { id: idsTemas }, attributes: ["id", "codigo_docente"] }) : [],
		]);
		return {
			areas: new Map(areas.map((a) => [Number(a.id), a.codigo_docente])),
			temas: new Map(temas.map((t) => [Number(t.id), t.codigo_docente])),
		};
	}

	/** Grava (ou apaga, com null) o limite próprio de uma área. */
	async gravarVagasArea(chave: ChaveVagas, idArea: number, vagas: number | null, transaction?: Transaction): Promise<void> {
		const where = { ...chave, fase: FASE_VAGAS, id_area_tcc: idArea };
		if (vagas === null) await this.vagaAreaModel.destroy({ where, transaction });
		else await this.vagaAreaModel.upsert({ ...where, vagas }, { transaction });
	}

	/** Grava (ou apaga, com null) o limite próprio de um tema. */
	async gravarVagasTema(chave: ChaveVagas, idTema: number, vagas: number | null, transaction?: Transaction): Promise<void> {
		const where = { ...chave, fase: FASE_VAGAS, id_tema_tcc: idTema };
		if (vagas === null) await this.vagaTemaModel.destroy({ where, transaction });
		else await this.vagaTemaModel.upsert({ ...where, vagas }, { transaction });
	}

	/** Grava o total do docente (docente_oferta) dentro de uma transação. */
	async gravarVagasDocente(chave: ChaveVagas, codigoDocente: string, vagas: number, transaction?: Transaction): Promise<void> {
		await this.docenteOfertaModel.upsert(
			{ ...chave, fase: FASE_VAGAS, codigo_docente: codigoDocente, vagas },
			{ transaction },
		);
	}

	/**
	 * Aceite de convite de orientação: desconta 1 (sem passar de 0) do geral do docente e, se houver tema,
	 * do tema e da área dele. UPDATE atômico na transação do aceite; linha inexistente é ignorada.
	 */
	async descontarVaga(chave: ChaveVagas, codigoDocente: string, idTema: number | null, transaction?: Transaction): Promise<void> {
		const where = { ...chave, fase: FASE_VAGAS };
		const sql = (tabela: string, coluna: string) =>
			`UPDATE public.${tabela} SET vagas = vagas - 1
			 WHERE ano = :ano AND semestre = :semestre AND id_curso = :id_curso AND fase = :fase AND ${coluna} = :id AND vagas > 0`;
		const sequelize = this.docenteOfertaModel.sequelize!;
		await sequelize.query(sql("docente_oferta", "codigo_docente"), { replacements: { ...where, id: codigoDocente }, transaction });
		if (idTema === null) return;
		const tema = await this.temaTccModel.findByPk(idTema, { attributes: ["id", "id_area_tcc"], transaction });
		if (!tema) return;
		await sequelize.query(sql("vaga_tema_oferta", "id_tema_tcc"), { replacements: { ...where, id: idTema }, transaction });
		await sequelize.query(sql("vaga_area_oferta", "id_area_tcc"), {
			replacements: { ...where, id: Number(tema.id_area_tcc) },
			transaction,
		});
	}
}
