import { Body, Controller, Delete, Get, HttpCode, HttpException, Param, Post, Put, UseGuards } from "@nestjs/common";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { AtualizarCursoDto } from "./dto/atualizar-curso.dto";
import { CriarCursoDto } from "./dto/criar-curso.dto";
import { CursosService } from "./cursos.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { UsuarioEntity } from "../database/entities";
import { PermissoesService } from "../permissoes/permissoes.service";

/** Porta de src/resources/cursos-resource.js + src/services/curso-service.js. */
@Controller("cursos")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class CursosController {
	constructor(
		private readonly cursosService: CursosService,
		private readonly permissoesService: PermissoesService,
	) {}

	@Get()
	@RequerPermissao(Permissoes.CURSO.VISUALIZAR, Permissoes.CURSO.VISUALIZAR_TODOS)
	async retornaTodosCursos(@UsuarioAtual() usuario: UsuarioEntity) {
		const todos = await this.cursosService.obterTodosCursos();
		// Coordenação: só os próprios cursos (administrador vê todos).
		const escopo = await this.permissoesService.cursosDaCoordenacao(usuario.id as string);
		const cursos = escopo === null ? todos : todos.filter((c) => escopo.includes(Number(c.id)));
		return { cursos };
	}

	@Post()
	@EscopoCurso({ somenteAdmin: true })
	@HttpCode(200)
	@RequerPermissao(Permissoes.CURSO.CRIAR)
	async criaCurso(@Body("formData") formData: CriarCursoDto) {
		await this.cursosService.criarCurso(formData);
	}

	@Put()
	@EscopoCurso({ curso: ["body.formData.id"] })
	@HttpCode(200)
	@RequerPermissao(Permissoes.CURSO.EDITAR)
	async atualizaCurso(@Body("formData") formData: AtualizarCursoDto) {
		const sucesso = await this.cursosService.atualizarCurso(formData);

		if (!sucesso) {
			throw new HttpException({ message: "Curso não encontrado" }, 404);
		}
	}

	@Delete(":id")
	@EscopoCurso({ curso: ["params.id"] })
	@HttpCode(200)
	@RequerPermissao(Permissoes.CURSO.DELETAR)
	async deletaCurso(@Param("id") id: string) {
		try {
			const sucesso = await this.cursosService.deletarCurso(Number(id));

			if (!sucesso) {
				throw new HttpException({ message: "Curso não encontrado" }, 404);
			}
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao deletar curso" }, 500);
		}
	}
}
