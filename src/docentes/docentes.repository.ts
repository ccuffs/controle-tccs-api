import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op, col } from "sequelize";
import { contemSemAcento } from "../common/busca-sem-acento";
import { CursoEntity, DocenteEntity, UsuarioEntity } from "../database/entities";

const DOCENTE_ATTRS = ["codigo", "email", "nome", "sala", "siape", "externo", "instituicao", "id_usuario"];

@Injectable()
export class DocentesRepository {
	constructor(
		@InjectModel(DocenteEntity)
		private readonly docenteModel: typeof DocenteEntity,
	) {}

	/** Inclui `cursos` (docente_curso) para o cadastro saber a que cursos cada docente pertence. */
	async obterTodosDocentes(): Promise<DocenteEntity[]> {
		return this.docenteModel.findAll({
			attributes: DOCENTE_ATTRS,
			include: [
				{ model: CursoEntity, as: "cursos", attributes: ["id", "codigo", "nome"], through: { attributes: [] } },
				// Só `id_confirmado`: o cadastro marca IDs UFFS ainda não confirmados no LDAP.
				{ model: UsuarioEntity, attributes: ["id_confirmado"], required: false },
			],
			order: [["nome", "ASC"]],
		});
	}

	async obterDocentePorCodigo(codigo: string): Promise<DocenteEntity | null> {
		return this.docenteModel.findOne({
			attributes: DOCENTE_ATTRS,
			where: { codigo },
		});
	}

	async obterDocentePorEmail(email: string): Promise<DocenteEntity | null> {
		return this.docenteModel.findOne({
			attributes: DOCENTE_ATTRS,
			where: { email },
		});
	}

	async buscarExternosPorNome(nome: string): Promise<DocenteEntity[]> {
		return this.docenteModel.findAll({
			attributes: DOCENTE_ATTRS,
			where: { [Op.and]: [{ externo: true }, contemSemAcento(col("nome"), nome)] },
			order: [["nome", "ASC"]],
			limit: 10,
		});
	}

	async criarDocente(dadosDocente: Partial<DocenteEntity>): Promise<DocenteEntity> {
		const docente = this.docenteModel.build(dadosDocente);
		await docente.save();
		return docente;
	}

	async atualizarDocente(codigo: string, dadosDocente: Partial<DocenteEntity>): Promise<boolean> {
		const [linhasAfetadas] = await this.docenteModel.update(dadosDocente, {
			where: { codigo },
		});
		return linhasAfetadas > 0;
	}

	async deletarDocente(codigo: string): Promise<boolean> {
		const deleted = await this.docenteModel.destroy({ where: { codigo } });
		return deleted > 0;
	}

	async obterDocentePorUsuario(id_usuario: string): Promise<DocenteEntity | null> {
		return this.docenteModel.findOne({
			attributes: DOCENTE_ATTRS,
			where: { id_usuario },
		});
	}
}
