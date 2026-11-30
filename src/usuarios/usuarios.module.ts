import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import {
	BancaCursoEntity,
	DicenteEntity,
	DocenteEntity,
	OrientadorCursoEntity,
	TrabalhoConclusaoEntity,
	UsuarioCursoEntity,
	UsuarioEntity,
	UsuarioGrupoEntity,
} from "../database/entities";
import { LdapModule } from "../ldap/ldap.module";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { ProvisionamentoUsuarioService } from "./provisionamento-usuario.service";
import { UsuariosController } from "./usuarios.controller";

@Module({
	imports: [
		SequelizeModule.forFeature([
			UsuarioEntity,
			UsuarioGrupoEntity,
			UsuarioCursoEntity,
			DicenteEntity,
			DocenteEntity,
			OrientadorCursoEntity,
			BancaCursoEntity,
			TrabalhoConclusaoEntity,
		]),
		LdapModule,
		PermissoesModule,
	],
	controllers: [UsuariosController],
	providers: [ProvisionamentoUsuarioService],
	exports: [ProvisionamentoUsuarioService],
})
export class UsuariosModule {}
