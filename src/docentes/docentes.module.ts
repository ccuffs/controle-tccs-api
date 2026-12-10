import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { BancaCursoEntity, CursoEntity, DocenteEntity, OrientadorCursoEntity } from "../database/entities";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { UsuariosModule } from "../usuarios/usuarios.module";
import { DocentesController } from "./docentes.controller";
import { DocentesRepository } from "./docentes.repository";
import { DocentesService } from "./docentes.service";

@Module({
	imports: [
		SequelizeModule.forFeature([DocenteEntity, OrientadorCursoEntity, BancaCursoEntity, CursoEntity]),
		PermissoesModule,
		UsuariosModule,
	],
	controllers: [DocentesController],
	providers: [DocentesRepository, DocentesService],
	exports: [DocentesService, DocentesRepository],
})
export class DocentesModule {}
