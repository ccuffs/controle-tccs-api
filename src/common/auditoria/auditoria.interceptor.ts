import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { Observable } from "rxjs";
import { armazenamentoAuditoria } from "./contexto-auditoria";

/**
 * Abre o contexto de auditoria de cada requisição com o login do usuário autenticado.
 * Interceptors rodam depois dos guards, então `req.user` (preenchido pelo JwtStrategy) já existe.
 */
@Injectable()
export class AuditoriaInterceptor implements NestInterceptor {
	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		const requisicao = context.switchToHttp().getRequest<{ user?: { id?: string } }>();
		const contexto = { usuario: requisicao.user?.id };

		return new Observable((assinante) =>
			armazenamentoAuditoria.run(contexto, () => next.handle().subscribe(assinante)),
		);
	}
}
