import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { CursoEntity, DocenteEntity, GrupoEntity, UsuarioEntity } from "../database/entities";

@Injectable()
export class AuthRepository {
	constructor(
		@InjectModel(UsuarioEntity)
		private readonly usuarioModel: typeof UsuarioEntity,
		@InjectModel(DocenteEntity)
		private readonly docenteModel: typeof DocenteEntity,
	) {}

	async buscarUsuarioPorEmail(email: string): Promise<UsuarioEntity | null> {
		return this.usuarioModel.findOne({
			where: { email },
			include: [{ model: GrupoEntity, as: "grupos", through: { attributes: [] } }],
		});
	}

	async buscarUsuarioPorId(userId: string): Promise<UsuarioEntity | null> {
		return this.usuarioModel.findByPk(userId, {
			include: [
				{ model: GrupoEntity, as: "grupos", through: { attributes: [] } },
				{ model: CursoEntity, as: "cursos", through: { attributes: [] } },
			],
		});
	}

	async buscarUsuarioPorIdSimples(userId: string): Promise<UsuarioEntity | null> {
		return this.usuarioModel.findByPk(userId);
	}

	/** Incrementa a versão dos tokens do usuário: os tokens emitidos antes deixam de valer. */
	async incrementarVersaoToken(userId: string): Promise<void> {
		await this.usuarioModel.increment("token_versao", { by: 1, where: { id: userId } });
	}

	/** Docentes cadastrados com este e-mail (vinculados ou não). */
	async buscarDocentesPorEmail(email: string): Promise<DocenteEntity[]> {
		return this.docenteModel.findAll({ where: { email } });
	}
}
