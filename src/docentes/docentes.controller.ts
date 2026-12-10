import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpException,
	Param,
	Post,
	Put,
	Query,
	UseGuards,
} from "@nestjs/common";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { UsuarioEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { AtualizarDocenteDto } from "./dto/atualizar-docente.dto";
import { CriarDocenteDto } from "./dto/criar-docente.dto";
import { DocentesService } from "./docentes.service";
import { PermissoesService } from "../permissoes/permissoes.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";

/** Porta de src/resources/docentes-resource.js + src/services/docentes-service.js. */
@Controller("docentes")
export class DocentesController {
	constructor(
		private readonly docentesService: DocentesService,
		private readonly permissoesService: PermissoesService,
	) {}

	/**
	 * Cadastro de docentes: só coordenação e administrador. A coordenação recebe só os docentes dos
	 * seus cursos (docente_curso, orientador ou banca); a lista traz SIAPE, e-mail e id_usuario.
	 */
	@Get()
	@UseGuards(JwtAuthGuard, PermissoesGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DOCENTE.VISUALIZAR, Permissoes.DOCENTE.VISUALIZAR_TODOS)
	async retornaTodosDocentes(@UsuarioAtual() usuario: UsuarioEntity) {
		const todos = await this.docentesService.obterTodosDocentes();
		const cursos = await this.permissoesService.cursosDaCoordenacao(usuario.id as string);
		if (cursos === null) return { docentes: todos };
		const vinculados = await this.permissoesService.docentesVinculadosAosCursos(cursos);
		const docentes = todos.filter(
			(d) => vinculados.has(d.codigo) || (d.cursos ?? []).some((c) => cursos.includes(Number(c.id))),
		);
		return { docentes };
	}

	// Escopo da coordenação: o curso dos papéis (orientador/banca) precisa ser um dos seus. Sem isso,
	// criaria vínculo (e grupo, e `usuario_curso` para o ID informado) em qualquer curso.
	@Post()
	@EscopoCurso({ curso: ["body.formData.id_curso"] })
	@HttpCode(200)
	@UseGuards(JwtAuthGuard, PermissoesGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DOCENTE.CRIAR)
	async criaDocente(@Body("formData") formData: CriarDocenteDto) {
		return this.docentesService.criarDocente(formData);
	}

	// O próprio docente edita o perfil (sala e SIAPE); a coordenação, só docentes dos seus cursos.
	@Put()
	@EscopoCurso({ docente: ["body.formData.codigo"], proprioDocente: ["body.formData.codigo"] })
	@HttpCode(200)
	@UseGuards(JwtAuthGuard)
	async atualizaDocente(@UsuarioAtual() usuario: UsuarioEntity, @Body("formData") formData: AtualizarDocenteDto) {
		const resultado = await this.docentesService.atualizarDocente(usuario.id as string, formData);

		if (!resultado) {
			throw new HttpException({ message: "Docente não encontrado" }, 404);
		}
		return resultado;
	}

	@Delete(":codigo")
	@EscopoCurso({ docente: ["params.codigo"] })
	@HttpCode(200)
	@UseGuards(JwtAuthGuard, PermissoesGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DOCENTE.DELETAR)
	async deletaDocente(@Param("codigo") codigo: string) {
		try {
			const sucesso = await this.docentesService.deletarDocente(codigo);

			if (!sucesso) {
				throw new HttpException({ message: "Docente não encontrado" }, 404);
			}
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao deletar docente" }, 500);
		}
	}

	@Get("meu-perfil")
	@UseGuards(JwtAuthGuard)
	async retornaDocentePorUsuario(@UsuarioAtual() usuario: UsuarioEntity) {
		const docente = await this.docentesService.obterDocentePorUsuario(usuario.id as string);

		if (!docente) {
			throw new HttpException({ message: "Docente não encontrado" }, 404);
		}

		const cursosAgenda = await this.docentesService.cursosDaAgenda(docente.codigo);
		return { docente: { ...docente.toJSON(), cursosAgenda } };
	}

	@Get("buscar-externo")
	@UseGuards(JwtAuthGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	async buscarExternosPorNome(@Query("nome") nome: string | undefined) {
		if (!nome || nome.trim().length < 2) {
			return { docentes: [] };
		}

		try {
			const docentes = await this.docentesService.buscarExternosPorNome(nome.trim());
			return { docentes };
		} catch {
			throw new HttpException({ message: "Erro ao buscar docentes" }, 500);
		}
	}
}
