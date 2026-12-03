import { ExecutionContext, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { ThrottlerGuard, ThrottlerLimitDetail, ThrottlerOptions } from "@nestjs/throttler";

/** Tentativas de login por ID UFFS: 10 a cada 5 minutos; ao passar disso, 5 minutos de bloqueio. */
export const LIMITE_LOGIN: ThrottlerOptions = {
	name: "login",
	limit: 10,
	ttl: 5 * 60_000,
	blockDuration: 5 * 60_000,
};

/**
 * Limita as tentativas de login contra força bruta de senha (LDAP ou local). Conta por ID UFFS
 * informado, não por IP: atrás de um proxy todos os acessos chegariam com o mesmo IP e um único
 * usuário bloquearia o login de todos.
 */
@Injectable()
export class LimiteLoginGuard extends ThrottlerGuard {
	protected async getTracker(req: Record<string, unknown>): Promise<string> {
		const corpo = req.body as { userId?: unknown } | undefined;
		const userId = typeof corpo?.userId === "string" ? corpo.userId.trim().toLowerCase() : "";
		return `login:${userId}`;
	}

	protected async throwThrottlingException(_context: ExecutionContext, detalhe: ThrottlerLimitDetail): Promise<void> {
		const minutos = Math.max(1, Math.ceil(detalhe.timeToBlockExpire / 60));
		throw new HttpException(
			{ message: `Muitas tentativas de login. Tente novamente em ${minutos} minuto${minutos === 1 ? "" : "s"}.` },
			HttpStatus.TOO_MANY_REQUESTS,
		);
	}
}
