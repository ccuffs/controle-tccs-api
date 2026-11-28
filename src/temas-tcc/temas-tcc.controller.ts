import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpException,
	HttpStatus,
	Param,
	Patch,
	Post,
	Put,
	Query,
	UseGuards,
} from "@nestjs/common";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { AtualizarTemaTccDto } from "./dto/atualizar-tema-tcc.dto";
import { CriarTemaTccDto } from "./dto/criar-tema-tcc.dto";
import { periodoTemas, TemasTccService } from "./temas-tcc.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { UsuarioEntity } from "../database/entities";
import { PermissoesService } from "../permissoes/permissoes.service";

/** Porta de src/resources/tema-tcc-resource.js + src/services/tema-tcc-service.js.
 * Respostas não usam envelope (arrays/objetos crus), igual ao legado. */
@Controller("temas-tcc")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class TemasTccController {
	constructor(
		private readonly temasTccService: TemasTccService,
		private readonly permissoesService: PermissoesService,
	) {}

	@Get()
	@RequerPermissao(Permissoes.TEMA_TCC.VISUALIZAR, Permissoes.TEMA_TCC.VISUALIZAR_TODOS)
	async retornaTodosTemasTcc(@UsuarioAtual() usuario: UsuarioEntity) {
		const temas = await this.temasTccService.obterTodosTemasTcc();
		// Coordenação: só temas de docentes vinculados aos próprios cursos (administrador vê todos).
		const escopo = await this.permissoesService.cursosDaCoordenacao(usuario.id as string);
		if (escopo === null) return temas;
		const codigos = [...new Set(temas.map((t) => t.codigo_docente))];
		const permitidos = new Set<string>();
		for (const codigo of codigos) {
			const cursos = await this.permissoesService.cursosDoDocente(codigo);
			if (cursos.some((c) => escopo.includes(c))) permitidos.add(codigo);
		}
		return temas.filter((t) => permitidos.has(t.codigo_docente));
	}

	@Get("curso/:id_curso")
	@EscopoCurso({ curso: ["params.id_curso"] })
	@RequerPermissao(Permissoes.TEMA_TCC.VISUALIZAR, Permissoes.TEMA_TCC.VISUALIZAR_TODOS)
	async retornaTemasTccPorCurso(
		@Param("id_curso") idCurso: string,
		@Query("ano") ano?: string,
		@Query("semestre") semestre?: string,
	) {
		return this.temasTccService.obterTemasTccPorCurso(idCurso, periodoTemas(ano, semestre));
	}

	@Get("docente/:codigo")
	@EscopoCurso({ docente: ["params.codigo"], proprioDocente: ["params.codigo"] })
	@RequerPermissao(Permissoes.TEMA_TCC.VISUALIZAR, Permissoes.TEMA_TCC.VISUALIZAR_TODOS)
	async retornaTemasTccPorDocente(@Param("codigo") codigo: string) {
		return this.temasTccService.obterTemasTccPorDocente(codigo);
	}

	@Get("docente/:codigo/curso/:id_curso")
	@EscopoCurso({ curso: ["params.id_curso"], proprioDocente: ["params.codigo"] })
	@RequerPermissao(Permissoes.TEMA_TCC.VISUALIZAR, Permissoes.TEMA_TCC.VISUALIZAR_TODOS)
	async retornaTemasTccPorDocenteECurso(
		@Param("codigo") codigo: string,
		@Param("id_curso") idCurso: string,
		@Query("ano") ano?: string,
		@Query("semestre") semestre?: string,
	) {
		return this.temasTccService.obterTemasTccPorDocenteECurso(codigo, idCurso, periodoTemas(ano, semestre));
	}

	@Post()
	@EscopoCurso({ docente: ["body.codigo_docente"], proprioDocente: ["body.codigo_docente"] })
	@HttpCode(HttpStatus.CREATED)
	@RequerPermissao(Permissoes.TEMA_TCC.CRIAR)
	async criaTemaTcc(@Body() formData: CriarTemaTccDto) {
		return this.temasTccService.criarTemaTcc(formData);
	}

	@Put()
	@EscopoCurso({ tema: ["body.id"], docente: ["body.codigo_docente"] })
	@RequerPermissao(Permissoes.TEMA_TCC.EDITAR)
	async atualizaTemaTcc(@Body() formData: AtualizarTemaTccDto) {
		const sucesso = await this.temasTccService.atualizarTemaTcc(formData);

		if (!sucesso) {
			throw new HttpException({ error: "Tema TCC não encontrado" }, 404);
		}

		return { message: "Atualizado com sucesso!" };
	}

	@Patch(":id/vagas")
	@EscopoCurso({ tema: ["params.id"] })
	@RequerPermissao(Permissoes.TEMA_TCC.EDITAR)
	async atualizaVagasTemaTcc(@Param("id") id: string, @Body("vagas") vagas: number) {
		const sucesso = await this.temasTccService.atualizarVagasTemaTcc(Number(id), vagas);

		if (!sucesso) {
			throw new HttpException({ error: "Tema TCC não encontrado" }, 404);
		}

		return { message: "Vagas atualizadas com sucesso!" };
	}

	@Patch("docente/:codigo_docente/curso/:id_curso/vagas")
	@EscopoCurso({ curso: ["params.id_curso"], proprioDocente: ["params.codigo_docente"] })
	@RequerPermissao(Permissoes.TEMA_TCC.EDITAR)
	async atualizaVagasOfertaDocente(
		@Param("codigo_docente") codigoDocente: string,
		@Param("id_curso") idCurso: string,
		@Body("vagas") vagas: number,
		@Body("ano") ano?: number,
		@Body("semestre") semestre?: number,
	) {
		const docenteOferta = await this.temasTccService.atualizarVagasOfertaDocente(
			codigoDocente,
			idCurso,
			vagas,
			periodoTemas(ano, semestre),
		);
		return { message: "Vagas da oferta atualizadas com sucesso", docenteOferta };
	}

	@Delete(":id")
	@EscopoCurso({ tema: ["params.id"] })
	@RequerPermissao(Permissoes.TEMA_TCC.DELETAR)
	async deletaTemaTcc(@Param("id") id: string) {
		const sucesso = await this.temasTccService.deletarTemaTcc(Number(id));

		if (!sucesso) {
			throw new HttpException({ error: "Tema TCC não encontrado" }, 404);
		}

		return { message: "Tema TCC deletado com sucesso!" };
	}
}
