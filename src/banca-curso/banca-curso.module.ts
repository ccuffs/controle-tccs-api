import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { BancaCursoEntity, DocenteEntity, UsuarioEntity, UsuarioGrupoEntity } from "../database/entities";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { UsuariosModule } from "../usuarios/usuarios.module";
import { BancaCursoController } from "./banca-curso.controller";
import { BancaCursoRepository } from "./banca-curso.repository";
import { BancaCursoService } from "./banca-curso.service";

@Module({
	imports: [
		SequelizeModule.forFeature([BancaCursoEntity, DocenteEntity, UsuarioEntity, UsuarioGrupoEntity]),
		PermissoesModule,
		UsuariosModule,
	],
	controllers: [BancaCursoController],
	providers: [BancaCursoRepository, BancaCursoService],
})
export class BancaCursoModule {}
