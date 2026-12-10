import { ExecutionContext, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { ThrottlerGuard, ThrottlerLimitDetail, ThrottlerOptions } from "@nestjs/throttler";

/**
 * Tentativas de login por ID UFFS e IP: 10 a cada 5 minutos; ao passar disso, 5 minutos de bloqueio.
 * A chave inclui o IP para que um IP de fora não bloqueie o ID de outra pessoa (SEG-04).
 */
export const LIMITE_LOGIN: ThrottlerOptions = {
	name: "login",
	limit: 10,
	ttl: 5 * 60_000,
	blockDuration: 5 * 60_000,
};

/**
 * Tentativas de login por IP, somando todos os IDs: 100 a cada 5 minutos; ao passar disso, 5 minutos
 * de bloqueio. Fecha a força bruta que troca de ID a cada tentativa (o limite por ID não a pega).
 * O teto é alto porque um laboratório ou a rede do campus sai com um IP só para muita gente.
 * Atrás de proxy reverso depende de TRUST_PROXY (como a agenda pública): sem ele, `req.ip` é o do
 * proxy e o limite valeria para todos os acessos juntos.
 */
export const LIMITE_LOGIN_IP: ThrottlerOptions = {
	name: "login-ip",
	limit: 100,
	ttl: 5 * 60_000,
	blockDuration: 5 * 60_000,
	getTracker: (req: Record<string, unknown>) => `login-ip:${String(req.ip ?? "")}`,
};

/**
 * Limita as tentativas de login contra força bruta de senha (LDAP ou local), por ID UFFS informado
 * e IP (LIMITE_LOGIN) e por IP (LIMITE_LOGIN_IP). Atrás de um proxy sem TRUST_PROXY, todos chegam com
 * o IP do proxy: o limite por ID volta a valer para todos juntos, e por isso o teto por IP é bem mais alto.
 */
@Injectable()
export class LimiteLoginGuard extends ThrottlerGuard {
	async onModuleInit(): Promise<void> {
		await super.onModuleInit();
		this.throttlers = [LIMITE_LOGIN, LIMITE_LOGIN_IP] as typeof this.throttlers;
	}

	protected async getTracker(req: Record<string, unknown>): Promise<string> {
		const corpo = req.body as { userId?: unknown } | undefined;
		const userId = typeof corpo?.userId === "string" ? corpo.userId.trim().toLowerCase() : "";
		return `login:${userId}:${String(req.ip ?? "")}`;
	}

	protected async throwThrottlingException(_context: ExecutionContext, detalhe: ThrottlerLimitDetail): Promise<void> {
		const minutos = Math.max(1, Math.ceil(detalhe.timeToBlockExpire / 60));
		throw new HttpException(
			{ message: `Muitas tentativas de login. Tente novamente em ${minutos} minuto${minutos === 1 ? "" : "s"}.` },
			HttpStatus.TOO_MANY_REQUESTS,
		);
	}
}
