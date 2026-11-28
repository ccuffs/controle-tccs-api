import { Body, Controller, Delete, Get, HttpCode, HttpException, Param, Post, Query, UseGuards } from "@nestjs/common";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { BancaCursoService } from "./banca-curso.service";
import { CriarBancaCursoDto } from "./dto/criar-banca-curso.dto";

/** Porta de src/resources/banca-curso-resource.js + src/services/banca-curso-service.js. */
@Controller("banca-curso")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class BancaCursoController {
	constructor(private readonly bancaCursoService: BancaCursoService) {}

	@Get("curso/:id")
	@RequerPermissao(
		Permissoes.ORIENTACAO.VISUALIZAR,
		Permissoes.ORIENTACAO.VISUALIZAR_TODAS,
		Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR,
		Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
	)
	async retornaDocentesBancaPorCurso(@Param("id") id: string) {
		const docentesBanca = await this.bancaCursoService.obterDocentesBancaPorCurso(Number(id));
		return { docentesBanca };
	}

	@Get("docente/:codigo")
	@RequerPermissao(Permissoes.ORIENTACAO.VISUALIZAR, Permissoes.ORIENTACAO.VISUALIZAR_TODAS)
	async retornaCursosPorDocenteBanca(@Param("codigo") codigo: string) {
		const cursos = await this.bancaCursoService.obterCursosPorDocenteBanca(codigo);
		return { cursos };
	}

	@Get("verificar/:idCurso/:codigoDocente")
	@RequerPermissao(Permissoes.ORIENTACAO.VISUALIZAR, Permissoes.ORIENTACAO.VISUALIZAR_TODAS)
	async verificarDocenteBanca(@Param("idCurso") idCurso: string, @Param("codigoDocente") codigoDocente: string) {
		const podeParticipar = await this.bancaCursoService.verificarDocenteBanca(Number(idCurso), codigoDocente);
		return { podeParticipar };
	}

	@Post()
	@HttpCode(200)
	@RequerPermissao(Permissoes.ORIENTACAO.CRIAR)
	async criaVinculo(@Body("formData") formData: CriarBancaCursoDto) {
		return this.bancaCursoService.criarVinculo(formData);
	}

	@Delete(":id_curso/:codigo_docente")
	@HttpCode(200)
	@RequerPermissao(Permissoes.ORIENTACAO.DELETAR)
	async removeVinculo(
		@Param("id_curso") idCurso: string,
		@Param("codigo_docente") codigoDocente: string,
		@Query("removerGrupo") removerGrupo?: string,
	) {
		const sucesso = await this.bancaCursoService.removerVinculo(Number(idCurso), codigoDocente, removerGrupo === "true");
		if (!sucesso) {
			throw new HttpException({ message: "Vínculo de banca não encontrado" }, 404);
		}
	}
}
