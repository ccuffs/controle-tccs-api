import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import {
	BancaCursoEntity,
	ConviteEntity,
	DefesaEntity,
	DicenteEntity,
	DocenteEntity,
	GrupoEntity,
	OrientacaoEntity,
	OrientadorCursoEntity,
	PermissaoEntity,
	TemaTccEntity,
	TrabalhoConclusaoEntity,
	UsuarioCursoEntity,
	UsuarioEntity,
} from "../database/entities";
import { PermissoesRepository } from "./permissoes.repository";
import { PermissoesService } from "./permissoes.service";

@Module({
	imports: [SequelizeModule.forFeature([
			UsuarioEntity,
			PermissaoEntity,
			GrupoEntity,
			DicenteEntity,
			TrabalhoConclusaoEntity,
			DocenteEntity,
			OrientacaoEntity,
			UsuarioCursoEntity,
			OrientadorCursoEntity,
			BancaCursoEntity,
			ConviteEntity,
			TemaTccEntity,
			DefesaEntity,
		])],
	providers: [PermissoesRepository, PermissoesService],
	exports: [PermissoesService],
})
export class PermissoesModule {}
