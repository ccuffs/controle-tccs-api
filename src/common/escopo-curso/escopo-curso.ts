import { applyDecorators, CanActivate, ExecutionContext, HttpException, Injectable, SetMetadata, UseGuards } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Request } from "express";
import { UsuarioEntity } from "../../database/entities";
import { PermissoesService } from "../../permissoes/permissoes.service";

/**
 * Onde a requisição traz cada referência, como caminho a partir da requisição:
 * "params.id_curso", "query.id_curso", "body.id_tcc", "body.formData.id_curso" etc.
 */
export interface RegraEscopoCurso {
	/** Id do curso. */
	curso?: string[];
	/** Id do TCC (vale o curso do TCC). */
	tcc?: string[];
	/** Matrícula do discente (vale qualquer curso em que ele tenha TCC). */
	matricula?: string[];
	/** Código do docente (vale qualquer curso em que ele seja orientador ou banca). */
	docente?: string[];
	/** Id do tema (vale o docente dono do tema). */
	tema?: string[];
	/** Id da orientação (vale o TCC da orientação). */
	orientacao?: string[];
	/** Id do usuário de um discente (vale a matrícula dele). */
	usuarioDiscente?: string[];
	/**
	 * Ações do próprio docente (disponibilidade, temas, responder convite): se algum destes
	 * caminhos traz o código do docente logado, o escopo não se aplica.
	 */
	proprioDocente?: string[];
	/** Idem, quando o caminho traz o id do próprio usuário. */
	proprioUsuario?: string[];
	/**
	 * Consulta filtrada por `query.id_curso`: sem o filtro, a coordenação fica no próprio curso
	 * (com mais de um curso, precisa informar qual).
	 */
	consultaPorCurso?: boolean;
	/** Só o administrador (a coordenação não pode). */
	somenteAdmin?: boolean;
}

export const ESCOPO_CURSO_KEY = "escopo_curso";

const NEGADO = "Permissão negada: recurso de outro curso";

type RequisicaoComUsuario = Request & { user?: UsuarioEntity };

/** Valores no caminho; "*" percorre os itens de uma lista (ex.: "body.disponibilidades.*.id_curso"). */
function valoresEm(atual: unknown, partes: string[]): unknown[] {
	if (partes.length === 0) return [atual];
	const [parte, ...resto] = partes;
	if (atual === null || atual === undefined || typeof atual !== "object") return [];
	if (parte === "*") return Array.isArray(atual) ? atual.flatMap((item) => valoresEm(item, resto)) : [];
	return valoresEm((atual as Record<string, unknown>)[parte as string], resto);
}

/**
 * Identificadores numéricos (curso, TCC, orientação, tema, matrícula) só com dígitos. O guard e as
 * checagens de dono convertem com `Number` e os repositórios filtram com `parseInt`: em notação
 * científica os dois divergem (`Number("46.1e1")` = 461, `parseInt("46.1e1")` = 46), e a checagem
 * aprovaria um recurso enquanto a consulta leria outro.
 */
const SO_DIGITOS = /^\d+$/;

function exigirSoDigitos(req: RequisicaoComUsuario, caminhos: string[] = []): void {
	for (const caminho of caminhos) {
		for (const v of valoresEm(req, caminho.split("."))) {
			if (v === undefined || v === null || v === "") continue;
			if (typeof v === "number" ? !Number.isSafeInteger(v) || v < 0 : !SO_DIGITOS.test(String(v))) {
				const campo = caminho.split(".").pop();
				throw new HttpException({ message: `Dados inválidos: ${campo}.` }, 400);
			}
		}
	}
}

function valorEm(req: RequisicaoComUsuario, caminho: string): unknown {
	return valoresEm(req, caminho.split("."))[0];
}

function valores(req: RequisicaoComUsuario, caminhos: string[] = []): string[] {
	return caminhos
		.flatMap((c) => valoresEm(req, c.split(".")))
		.filter((v) => v !== undefined && v !== null && v !== "")
		.map((v) => String(v));
}

/**
 * Limita a coordenação (PROFESSOR_CCR sem ADMIN) aos cursos vinculados ao usuário. O
 * administrador e quem não é coordenação passam direto (as demais regras de acesso continuam
 * valendo). Referências que não existem (TCC, tema…) passam: o endpoint responde 404.
 */
@Injectable()
export class EscopoCursoGuard implements CanActivate {
	constructor(
		private readonly reflector: Reflector,
		private readonly permissoesService: PermissoesService,
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const regra = this.reflector.get<RegraEscopoCurso | undefined>(ESCOPO_CURSO_KEY, context.getHandler());
		if (!regra) return true;

		const req = context.switchToHttp().getRequest<RequisicaoComUsuario>();
		if (!req.user) throw new HttpException({ message: "Usuário não autenticado" }, 401);

		// Vale para todos os perfis (não só a coordenação): as checagens de dono dos controllers
		// usam os mesmos valores.
		exigirSoDigitos(req, [
			...(regra.curso ?? []),
			...(regra.tcc ?? []),
			...(regra.orientacao ?? []),
			...(regra.tema ?? []),
			...(regra.matricula ?? []),
			...(regra.consultaPorCurso ? ["query.id_curso"] : []),
		]);

		const cursos = await this.permissoesService.cursosDaCoordenacao(req.user.id as string);
		if (cursos === null) return true;

		const negar = () => {
			throw new HttpException({ message: NEGADO }, 403);
		};
		const dentro = (idCurso: number | null) => idCurso === null || cursos.includes(idCurso);
		const algumDentro = (lista: number[]) => lista.length === 0 || lista.some((c) => cursos.includes(c));

		if (regra.somenteAdmin) negar();

		if (valores(req, regra.proprioUsuario).includes(String(req.user.id))) return true;
		if (regra.proprioDocente?.length) {
			const meuCodigo = await this.permissoesService.codigoDocenteDoUsuario(req.user.id as string);
			if (meuCodigo && valores(req, regra.proprioDocente).includes(meuCodigo)) return true;
		}

		for (const v of valores(req, regra.curso)) if (!cursos.includes(Number(v))) negar();

		const idsTcc = valores(req, regra.tcc).map(Number);
		for (const idOrientacao of valores(req, regra.orientacao)) {
			const idTcc = await this.permissoesService.tccDaOrientacao(Number(idOrientacao));
			if (idTcc !== null) idsTcc.push(idTcc);
		}
		for (const idTcc of idsTcc) if (!dentro(await this.permissoesService.cursoDoTcc(idTcc))) negar();

		const matriculas = valores(req, regra.matricula);
		for (const idUsuario of valores(req, regra.usuarioDiscente)) {
			const matricula = await this.permissoesService.buscarMatriculaDoUsuario(idUsuario);
			if (matricula) matriculas.push(matricula);
		}
		for (const matricula of matriculas) {
			if (!algumDentro(await this.permissoesService.cursosDoDiscente(matricula))) negar();
		}

		const docentes = valores(req, regra.docente);
		for (const idTema of valores(req, regra.tema)) {
			const codigo = await this.permissoesService.docenteDoTema(Number(idTema));
			if (codigo) docentes.push(codigo);
		}
		for (const codigo of docentes) {
			if (!algumDentro(await this.permissoesService.cursosDoDocente(codigo))) negar();
		}

		if (regra.consultaPorCurso) {
			const pedido = valorEm(req, "query.id_curso");
			if (pedido === undefined || pedido === null || pedido === "") {
				if (cursos.length !== 1) {
					throw new HttpException({ message: cursos.length ? "Informe o curso (id_curso)" : NEGADO }, cursos.length ? 400 : 403);
				}
				// No Express 5, `req.query` é um getter recalculado a cada leitura: fixa a consulta com o curso.
				Object.defineProperty(req, "query", {
					value: { ...(req.query as Record<string, unknown>), id_curso: String(cursos[0]) },
					writable: true,
					configurable: true,
					enumerable: true,
				});
			} else if (!cursos.includes(Number(pedido))) {
				negar();
			}
		}

		return true;
	}
}

/** Aplica o escopo de curso da coordenação ao endpoint (ver EscopoCursoGuard). */
export const EscopoCurso = (regra: RegraEscopoCurso) =>
	applyDecorators(SetMetadata(ESCOPO_CURSO_KEY, regra), UseGuards(EscopoCursoGuard));
