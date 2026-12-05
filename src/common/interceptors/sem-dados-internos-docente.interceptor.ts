import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { from, Observable, switchMap } from "rxjs";
import { Permissoes } from "../../permissoes/permissoes.enum";
import { PermissoesService } from "../../permissoes/permissoes.service";

/** Grupos que trabalham com os dados dos docentes (cadastro, perfil, declarações). */
const GRUPOS_EQUIPE: number[] = [
	Permissoes.GRUPOS.ADMIN,
	Permissoes.GRUPOS.PROFESSOR_CCR,
	Permissoes.GRUPOS.ORIENTADOR,
	Permissoes.GRUPOS.BANCA,
	Permissoes.GRUPOS.PROFESSOR,
];

/**
 * Tira `siape` e o `id_usuario` dos docentes das respostas para quem é só discente: as telas do
 * discente (catálogo de temas, convites, defesas, Meu TCC) usam nome, e-mail e sala, e esses
 * dados de servidor não têm uso nelas. Equipe (coordenação, orientador, banca, professor) recebe
 * tudo, como antes.
 *
 * `siape` sai de qualquer objeto (só docente tem). `id_usuario` sai só dos objetos com `codigo`
 * (docente); o do próprio discente (com `matricula`) fica.
 */
@Injectable()
export class SemDadosInternosDocenteInterceptor implements NestInterceptor {
	constructor(private readonly permissoesService: PermissoesService) {}

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		const req = context.switchToHttp().getRequest<{ user?: { id?: unknown } }>();
		const idUsuario = req.user?.id;
		return next.handle().pipe(
			switchMap((dados) => from(this.ajustar(idUsuario, dados))),
		);
	}

	private async ajustar(idUsuario: unknown, dados: unknown): Promise<unknown> {
		// Respostas sem corpo JSON (ata com @Res, por exemplo) passam direto.
		if (!idUsuario || dados === null || typeof dados !== "object") return dados;
		const grupos = await this.permissoesService.buscarGruposDoUsuario(String(idUsuario)).catch(() => []);
		if (grupos.some((g) => GRUPOS_EQUIPE.includes(g.id))) return dados;
		return limpar(JSON.parse(JSON.stringify(dados)));
	}
}

function limpar(valor: unknown): unknown {
	if (Array.isArray(valor)) return valor.map(limpar);
	if (valor === null || typeof valor !== "object") return valor;
	const objeto = valor as Record<string, unknown>;
	const docente = "codigo" in objeto;
	return Object.fromEntries(
		Object.entries(objeto)
			.filter(([chave]) => chave !== "siape" && !(docente && chave === "id_usuario"))
			.map(([chave, v]) => [chave, limpar(v)]),
	);
}
