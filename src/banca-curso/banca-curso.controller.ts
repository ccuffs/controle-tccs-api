import { Body, Controller, Delete, Get, HttpCode, HttpException, Param, Post, Query, UseGuards } from "@nestjs/common";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { BancaCursoService } from "./banca-curso.service";
import { CriarBancaCursoDto } from "./dto/criar-banca-curso.dto";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { UsuarioEntity } from "../database/entities";
import { PermissoesService } from "../permissoes/permissoes.service";

/** Porta de src/resources/banca-curso-resource.js + src/services/banca-curso-service.js. */
@Controller("banca-curso")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class BancaCursoController {
	constructor(
		private readonly bancaCursoService: BancaCursoService,
		private readonly permissoesService: PermissoesService,
	) {}

	@Get("curso/:id")
	@EscopoCurso({ curso: ["params.id"] })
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
	async retornaCursosPorDocenteBanca(@Param("codigo") codigo: string, @UsuarioAtual() usuario: UsuarioEntity) {
		const vinculos = await this.bancaCursoService.obterCursosPorDocenteBanca(codigo);
		// Coordenação: só os vínculos dos próprios cursos (administrador vê todos).
		const escopo = await this.permissoesService.cursosDaCoordenacao(usuario.id as string);
		const cursos = escopo === null ? vinculos : vinculos.filter((v) => escopo.includes(Number(v.id_curso)));
		return { cursos };
	}

	@Get("verificar/:idCurso/:codigoDocente")
	@EscopoCurso({ curso: ["params.idCurso"] })
	@RequerPermissao(Permissoes.ORIENTACAO.VISUALIZAR, Permissoes.ORIENTACAO.VISUALIZAR_TODAS)
	async verificarDocenteBanca(@Param("idCurso") idCurso: string, @Param("codigoDocente") codigoDocente: string) {
		const podeParticipar = await this.bancaCursoService.verificarDocenteBanca(Number(idCurso), codigoDocente);
		return { podeParticipar };
	}

	@Post()
	@EscopoCurso({ curso: ["body.formData.id_curso"] })
	@HttpCode(200)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.ORIENTACAO.CRIAR)
	async criaVinculo(@Body("formData") formData: CriarBancaCursoDto) {
		return this.bancaCursoService.criarVinculo(formData);
	}

	@Delete(":id_curso/:codigo_docente")
	@EscopoCurso({ curso: ["params.id_curso"] })
	@HttpCode(200)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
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
