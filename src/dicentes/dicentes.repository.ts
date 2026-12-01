import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op, literal } from "sequelize";
import { aplicarDesde, periodoDesde } from "../common/periodo-desde";
import {
	CursoEntity,
	DefesaEntity,
	DicenteEntity,
	DocenteEntity,
	OrientacaoEntity,
	TrabalhoConclusaoEntity,
} from "../database/entities";

export interface FiltrosTcc {
	ano?: string | number;
	semestre?: string | number;
	fase?: string | number;
	id_curso?: string | number;
	etapa?: string | number;
	/** "A partir de" (opção "Todos os períodos" restrita): TCCs com período >= desde. */
	desde_ano?: string | number;
	desde_semestre?: string | number;
}

@Injectable()
export class DicentesRepository {
	constructor(
		@InjectModel(DicenteEntity)
		private readonly dicenteModel: typeof DicenteEntity,
	) {}

	async obterTodosDicentes(): Promise<DicenteEntity[]> {
		return this.dicenteModel.findAll({ order: [["nome", "ASC"]] });
	}

	async obterDicentesComFiltrosTcc(filtros: FiltrosTcc): Promise<DicenteEntity[]> {
		const { ano, semestre, fase, id_curso, etapa } = filtros;
		const trabalhoWhere: Record<string | symbol, unknown> = {};

		if (ano) trabalhoWhere.ano = parseInt(String(ano), 10);
		if (semestre) trabalhoWhere.semestre = parseInt(String(semestre), 10);
		if (fase) trabalhoWhere.fase = parseInt(String(fase), 10);
		if (id_curso) trabalhoWhere.id_curso = parseInt(String(id_curso), 10);
		if (etapa) trabalhoWhere.etapa = parseInt(String(etapa), 10);
		aplicarDesde(trabalhoWhere, periodoDesde(filtros.desde_ano, filtros.desde_semestre));

		const comTcc = await this.dicenteModel.findAll({
			include: [
				{
					model: TrabalhoConclusaoEntity,
					where: trabalhoWhere,
					required: true,
					include: [{ model: CursoEntity, attributes: ["id", "nome", "codigo"] }],
				},
			],
			order: [["nome", "ASC"]],
		});

		// Só o curso (escopo "Todos os cadastrados"): inclui também quem ainda não tem TCC no curso,
		// mas tem o usuário vinculado a ele (discente recém-cadastrado pela coordenação).
		const somenteCurso = id_curso && !ano && !semestre && !fase && !etapa && !filtros.desde_ano;
		const idCurso = parseInt(String(id_curso), 10);
		if (!somenteCurso || !Number.isInteger(idCurso)) return comTcc;

		const jaListados = comTcc.map((d) => d.matricula);
		const vinculados = await this.dicenteModel.findAll({
			where: {
				...(jaListados.length ? { matricula: { [Op.notIn]: jaListados } } : {}),
				id_usuario: { [Op.in]: literal(`(SELECT id_usuario FROM public.usuario_curso WHERE id_curso = ${idCurso})`) },
			},
			include: [
				{
					model: TrabalhoConclusaoEntity,
					required: false,
					include: [{ model: CursoEntity, attributes: ["id", "nome", "codigo"] }],
				},
			],
		});
		return [...comTcc, ...vinculados].sort((a, b) => String(a.nome ?? "").localeCompare(String(b.nome ?? ""), "pt-BR"));
	}

	async contarTrabalhosDoDicente(matricula: string): Promise<number> {
		return TrabalhoConclusaoEntity.count({ where: { matricula } });
	}

	async obterDicentePorMatricula(matricula: string): Promise<DicenteEntity | null> {
		return this.dicenteModel.findByPk(matricula, {
			include: [
				{
					model: TrabalhoConclusaoEntity,
					include: [
						{ model: CursoEntity, attributes: ["id", "nome", "codigo"] },
						{
							model: OrientacaoEntity,
							include: [{ model: DocenteEntity, attributes: ["codigo", "nome", "email", "siape"] }],
						},
						{ model: DefesaEntity, required: false },
					],
				},
			],
		});
	}

	async obterDicentePorUsuario(idUsuario: string): Promise<DicenteEntity | null> {
		return this.dicenteModel.findOne({
			where: { id_usuario: idUsuario },
			include: [
				{
					model: TrabalhoConclusaoEntity,
					include: [
						{ model: CursoEntity, attributes: ["id", "nome", "codigo"] },
						{
							model: OrientacaoEntity,
							include: [{ model: DocenteEntity, attributes: ["codigo", "nome", "email", "siape"] }],
						},
						{ model: DefesaEntity, required: false },
					],
				},
			],
		});
	}

	async verificarDicenteExiste(matricula: string): Promise<boolean> {
		const dicente = await this.dicenteModel.findByPk(matricula);
		return dicente !== null;
	}

	async criarDicente(dadosDicente: Partial<DicenteEntity>): Promise<DicenteEntity> {
		const dicente = this.dicenteModel.build(dadosDicente);
		await dicente.save();
		return dicente;
	}

	async atualizarDicente(matricula: string, dadosDicente: Partial<DicenteEntity>): Promise<boolean> {
		const [linhasAfetadas] = await this.dicenteModel.update(dadosDicente, { where: { matricula } });
		return linhasAfetadas > 0;
	}

	async deletarDicente(matricula: string): Promise<boolean> {
		const deleted = await this.dicenteModel.destroy({ where: { matricula } });
		return deleted > 0;
	}
}
