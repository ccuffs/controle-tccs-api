import { Body, Controller, Delete, Get, HttpCode, HttpException, Param, Post, Query, UseGuards, UseInterceptors } from "@nestjs/common";
import { SemDadosInternosDocenteInterceptor } from "../common/interceptors/sem-dados-internos-docente.interceptor";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { CriarOrientadorDto } from "./dto/criar-orientador.dto";
import { OrientadoresService } from "./orientadores.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { UsuarioEntity } from "../database/entities";
import { PermissoesService } from "../permissoes/permissoes.service";

/** Porta de src/resources/orientadores-resource.js + src/services/orientadores-service.js. */
@Controller("orientadores")
@UseGuards(JwtAuthGuard, PermissoesGuard)
// Discente não recebe SIAPE nem id_usuario dos docentes.
@UseInterceptors(SemDadosInternosDocenteInterceptor)
export class OrientadoresController {
	constructor(
		private readonly orientadoresService: OrientadoresService,
		private readonly permissoesService: PermissoesService,
	) {}

	/** Coordenação: só os vínculos dos próprios cursos (administrador vê todos). */
	private async doEscopo<T extends { id_curso: number }>(usuario: UsuarioEntity, lista: T[]): Promise<T[]> {
		const cursos = await this.permissoesService.cursosDaCoordenacao(usuario.id as string);
		return cursos === null ? lista : lista.filter((v) => cursos.includes(Number(v.id_curso)));
	}

	@Get()
	@RequerPermissao(
		Permissoes.ORIENTACAO.VISUALIZAR,
		Permissoes.ORIENTACAO.VISUALIZAR_TODAS,
		Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR,
		Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
	)
	async retornaTodasOrientacoes(@UsuarioAtual() usuario: UsuarioEntity) {
		const orientacoes = await this.doEscopo(usuario, await this.orientadoresService.obterTodasOrientacoes());
		return { orientacoes };
	}

	@Get("docente/:codigo")
	@RequerPermissao(Permissoes.ORIENTACAO.VISUALIZAR, Permissoes.ORIENTACAO.VISUALIZAR_TODAS)
	async retornaOrientacoesPorDocente(@Param("codigo") codigo: string, @UsuarioAtual() usuario: UsuarioEntity) {
		const orientacoes = await this.doEscopo(usuario, await this.orientadoresService.obterOrientacoesPorDocente(codigo));
		return { orientacoes };
	}

	@Get("curso/:id")
	@EscopoCurso({ curso: ["params.id"] })
	@RequerPermissao(
		Permissoes.ORIENTACAO.VISUALIZAR,
		Permissoes.ORIENTACAO.VISUALIZAR_TODAS,
		Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR,
		Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
	)
	async retornaOrientacoesPorCurso(@Param("id") id: string) {
		const orientacoes = await this.orientadoresService.obterOrientacoesPorCurso(Number(id));
		return { orientacoes };
	}

	@Post()
	@EscopoCurso({ curso: ["body.formData.id_curso"] })
	@HttpCode(200)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.ORIENTACAO.CRIAR)
	async criaOrientacao(@Body("formData") formData: CriarOrientadorDto) {
		return this.orientadoresService.criarOrientacao(formData);
	}

	@Delete(":id_curso/:codigo_docente")
	@EscopoCurso({ curso: ["params.id_curso"] })
	@HttpCode(200)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.ORIENTACAO.DELETAR)
	async deletaOrientacao(
		@Param("id_curso") idCurso: string,
		@Param("codigo_docente") codigoDocente: string,
		@Query("removerGrupo") removerGrupo?: string,
	) {
		try {
			const sucesso = await this.orientadoresService.deletarOrientacao(
				Number(idCurso),
				codigoDocente,
				removerGrupo === "true",
			);

			if (!sucesso) {
				throw new HttpException({ message: "Orientação não encontrada" }, 404);
			}
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao deletar orientação" }, 500);
		}
	}
}
