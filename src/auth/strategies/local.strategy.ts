import { Injectable, UnauthorizedException } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import * as bcrypt from "bcrypt";
import { Strategy } from "passport-local";
import { UsuarioEntity } from "../../database/entities";
import { AuthRepository } from "../auth.repository";

/**
 * Hash fictício (mesmo custo dos reais) para comparar quando o usuário não existe ou não tem
 * senha: a resposta leva o mesmo tempo e não revela quais IDs existem (SEG-03).
 */
const HASH_FICTICIO = bcrypt.hashSync(`hash-ficticio-${Math.random()}`, 10);

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy, "local") {
	constructor(private readonly authRepository: AuthRepository) {
		super({ usernameField: "userId", passwordField: "senha" });
	}

	async validate(userId: string, senha: string): Promise<UsuarioEntity> {
		const usuario = await this.authRepository.buscarUsuarioPorId(userId);

		const confere = await bcrypt.compare(senha, usuario?.passwd || HASH_FICTICIO);
		if (!usuario?.passwd || !confere) {
			throw new UnauthorizedException("Credenciais inválidas");
		}

		return usuario;
	}
}
