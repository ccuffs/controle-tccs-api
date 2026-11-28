import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { aplicarDesde, periodoDesde } from "../common/periodo-desde";
import {
	CursoEntity,
	DefesaEntity,
	DicenteEntity,
	DocenteEntity,
	OrientacaoEntity,
	TrabalhoConclusaoEntity,
	UsuarioEntity,
} from "../database/entities";

/** Só `id_confirmado`: o cadastro marca IDs UFFS ainda não confirmados no LDAP. */
const INCLUDE_USUARIO = { model: UsuarioEntity, attributes: ["id_confirmado"], required: false };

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
		return this.dicenteModel.findAll({ include: [INCLUDE_USUARIO], order: [["nome", "ASC"]] });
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

		return this.dicenteModel.findAll({
			include: [
				{
					model: TrabalhoConclusaoEntity,
					where: trabalhoWhere,
					required: true,
					include: [{ model: CursoEntity, attributes: ["id", "nome", "codigo"] }],
				},
				INCLUDE_USUARIO,
			],
			order: [["nome", "ASC"]],
		});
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
