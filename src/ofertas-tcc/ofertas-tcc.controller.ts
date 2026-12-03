import { Controller, Get, HttpException, Query, UseGuards } from "@nestjs/common";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { FiltrosOfertaTcc, OfertasTccService } from "./ofertas-tcc.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { UsuarioEntity } from "../database/entities";
import { PermissoesService } from "../permissoes/permissoes.service";

/**
 * Porta de src/resources/ofertas-tcc-resource.js. Só as 2 rotas que o resource legado
 * realmente monta (`/` e `/ultima`) — as demais funções do service antigo
 * (criar/atualizar/deletar/ofertas-ativas) não têm rota HTTP hoje, só são reaproveitadas
 * internamente por outros services (trabalho-conclusao, tema-tcc), o que também é feito
 * aqui via OfertasTccService injetado nesses módulos futuros.
 */
@Controller("ofertas-tcc")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class OfertasTccController {
	constructor(
		private readonly ofertasTccService: OfertasTccService,
		private readonly permissoesService: PermissoesService,
	) {}

	@Get()
	@EscopoCurso({ consultaPorCurso: true })
	@RequerPermissao(Permissoes.OFERTA_TCC.VISUALIZAR, Permissoes.OFERTA_TCC.VISUALIZAR_TODAS)
	async retornaTodasOfertasTcc(@Query() query: FiltrosOfertaTcc) {
		const ofertas = await this.ofertasTccService.obterTodasOfertasTcc(query);
		return { ofertas };
	}

	/**
	 * Última oferta até o período atual. `?id_curso=` limita ao curso; sem ele, usa o curso do
	 * usuário quando há um só vínculo em `usuario_curso` (senão, a última de qualquer curso).
	 */
	@Get("ultima")
	@EscopoCurso({ curso: ["query.id_curso"] })
	@RequerPermissao(Permissoes.OFERTA_TCC.VISUALIZAR, Permissoes.OFERTA_TCC.VISUALIZAR_TODAS)
	async buscarUltimaOfertaTcc(@Query("id_curso") idCursoQuery: string | undefined, @UsuarioAtual() usuario: UsuarioEntity) {
		let idCurso = idCursoQuery ? Number(idCursoQuery) : undefined;
		if (idCurso !== undefined && !Number.isInteger(idCurso)) {
			throw new HttpException({ message: "Dados inválidos: id_curso." }, 400);
		}
		if (idCurso === undefined) {
			const cursos = await this.permissoesService.cursosDoUsuario(usuario.id as string);
			if (cursos.length === 1) idCurso = cursos[0];
		}

		const ultimaOferta = await this.ofertasTccService.obterUltimaOfertaTcc(idCurso);

		if (!ultimaOferta) {
			throw new HttpException({ message: "Nenhuma oferta TCC encontrada" }, 404);
		}

		return ultimaOferta;
	}
}
