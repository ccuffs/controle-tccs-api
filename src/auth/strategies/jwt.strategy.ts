import { Injectable } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { InjectModel } from "@nestjs/sequelize";
import { ExtractJwt, Strategy } from "passport-jwt";
import { UsuarioEntity } from "../../database/entities";
import { tokenComValidade, tokenDaVersaoAtual } from "../versao-token";
import { segredoJwt } from "../segredo-jwt";

interface JwtPayload {
	userId: string;
	email: string;
	nome: string;
	iat: number;
	exp: number;
	tv?: number;
}

/** Porta de src/middleware/auth.js (estratégia JWT do Passport). */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt") {
	constructor(
		@InjectModel(UsuarioEntity)
		private readonly usuarioModel: typeof UsuarioEntity,
	) {
		super({
			jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
			secretOrKey: segredoJwt(),
			algorithms: ["HS256"],
		});
	}

	async validate(payload: JwtPayload): Promise<UsuarioEntity | false> {
		if (!tokenComValidade(payload)) return false;

		const usuario = await this.usuarioModel.findByPk(payload.userId);

		// Token revogado (logout incrementa a versão do usuário).
		if (!usuario || !tokenDaVersaoAtual(payload, usuario)) {
			return false;
		}

		return usuario;
	}
}
