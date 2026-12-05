import { ExecutionContext, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { ThrottlerGuard, ThrottlerLimitDetail, ThrottlerOptions } from "@nestjs/throttler";

/** Consultas à agenda pública por IP: 60 por minuto; ao passar disso, 1 minuto de bloqueio. */
export const LIMITE_AGENDA_PUBLICA: ThrottlerOptions = {
	name: "agenda-publica",
	limit: 60,
	ttl: 60_000,
	blockDuration: 60_000,
};

/**
 * Limita a rota pública (sem login) da agenda de defesas, contra uso abusivo do link divulgado.
 * Conta por IP (`req.ip`): atrás de um proxy reverso, configure TRUST_PROXY para o IP ser o do
 * visitante, e não o do proxy (senão o limite vale para todos os visitantes juntos).
 *
 * O ThrottlerModule é global e configurado só com o limite do login (AuthModule); este guard usa
 * apenas o seu próprio limite, para não somar as regras do login a esta rota.
 */
@Injectable()
export class LimiteAgendaPublicaGuard extends ThrottlerGuard {
	async onModuleInit(): Promise<void> {
		await super.onModuleInit();
		this.throttlers = [LIMITE_AGENDA_PUBLICA as typeof this.throttlers[number]];
	}

	protected async throwThrottlingException(_context: ExecutionContext, detalhe: ThrottlerLimitDetail): Promise<void> {
		const segundos = Math.max(1, Math.ceil(detalhe.timeToBlockExpire));
		throw new HttpException(
			{ message: `Muitas consultas seguidas à agenda. Tente novamente em ${segundos} segundo${segundos === 1 ? "" : "s"}.` },
			HttpStatus.TOO_MANY_REQUESTS,
		);
	}
}
