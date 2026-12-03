import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { SequelizeModule } from "@nestjs/sequelize";
import { ThrottlerModule } from "@nestjs/throttler";
import { CursoEntity, DocenteEntity, GrupoEntity, UsuarioEntity } from "../database/entities";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { UsuariosModule } from "../usuarios/usuarios.module";
import { AuthController } from "./auth.controller";
import { AuthRepository } from "./auth.repository";
import { AuthService } from "./auth.service";
import { JwtStrategy } from "./strategies/jwt.strategy";
import { LdapStrategy } from "./strategies/ldap.strategy";
import { LocalStrategy } from "./strategies/local.strategy";
import { LIMITE_LOGIN } from "./limite-login.guard";
import { segredoJwt } from "./segredo-jwt";

@Module({
	imports: [
		SequelizeModule.forFeature([UsuarioEntity, GrupoEntity, CursoEntity, DocenteEntity]),
		PassportModule,
		// Só o login usa (LimiteLoginGuard); as demais rotas não têm limite.
		ThrottlerModule.forRoot([LIMITE_LOGIN]),
		JwtModule.register({
			secret: segredoJwt(),
			signOptions: { algorithm: "HS256" },
		}),
		PermissoesModule,
		UsuariosModule,
	],
	controllers: [AuthController],
	providers: [AuthService, AuthRepository, JwtStrategy, LdapStrategy, LocalStrategy],
	exports: [AuthService],
})
export class AuthModule {}
