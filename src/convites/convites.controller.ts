import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpException,
	HttpStatus,
	Param,
	Post,
	Put,
	Query,
	UseGuards,
	UseInterceptors,
} from "@nestjs/common";
import { SemDadosInternosDocenteInterceptor } from "../common/interceptors/sem-dados-internos-docente.interceptor";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { UsuarioEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import { ConvitesService } from "./convites.service";
import { FiltrosConvites } from "./convites.repository";
import { CriarConviteDto } from "./dto/criar-convite.dto";
import { ResponderConviteDto } from "./dto/responder-convite.dto";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { CONVITE_ENCERRADO_COORDENACAO, ORIENTACAO_REMOVIDA } from "../common/convites";

/** Tamanho da coluna `convite.mensagem_feedback`. */
const MAX_MENSAGEM_FEEDBACK = 255;

/** Porta de src/resources/convite-resource.js + src/services/convite-service.js. */
@Controller("convites")
@UseGuards(JwtAuthGuard, PermissoesGuard)
// Discente não recebe SIAPE nem id_usuario dos docentes.
@UseInterceptors(SemDadosInternosDocenteInterceptor)
export class ConvitesController {
	constructor(
		private readonly convitesService: ConvitesService,
		private readonly permissoesService: PermissoesService,
	) {}

	@Get()
	@EscopoCurso({ tcc: ["query.id_tcc"], consultaPorCurso: true })
	@RequerPermissao(Permissoes.CONVITE.VISUALIZAR, Permissoes.CONVITE.VISUALIZAR_TODOS)
	async retornaTodosConvites(@Query() query: FiltrosConvites, @UsuarioAtual() usuario: UsuarioEntity) {
		const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
			usuario.id as string,
			Permissoes.CONVITE.VISUALIZAR_TODOS,
		);

		// O orientador também tem CONVITE.VISUALIZAR_TODOS, mas fica nos próprios orientandos:
		// - com `id_tcc`: a coordenação vê os TCCs dos próprios cursos (administrador, todos) e o
		//   orientador/coorientador, os TCCs que orienta;
		// - sem `id_tcc` (todos os convites): só a coordenação, limitada ao curso pelo EscopoCursoGuard.
		const coordenacao = temPermissaoTotal && (await this.permissoesService.ehCoordenacaoOuAdmin(usuario.id as string));
		const idTcc = Number(query.id_tcc);
		const equipeLiberada =
			temPermissaoTotal &&
			(query.id_tcc
				? coordenacao
					? await this.permissoesService.podeVerTccDaEquipe(usuario.id as string, idTcc, Permissoes.CONVITE.VISUALIZAR_TODOS)
					: await this.permissoesService.docenteVinculadoAoTcc(usuario.id as string, idTcc)
				: coordenacao);

		if (!equipeLiberada) {
			// Restringe aos convites dos TCCs do próprio discente
			const matricula = await this.permissoesService.buscarMatriculaDoUsuario(usuario.id as string);
			if (query.id_tcc) {
				// Verifica se o TCC solicitado pertence ao discente
				if (!matricula) {
					throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
				}
				const pertence = await this.permissoesService.verificarPropriedadeTcc(Number(query.id_tcc), matricula);
				if (!pertence) {
					throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
				}
			} else if (!matricula) {
				return { convites: [] };
			}
			// Sem id_tcc: todos os TCCs do discente (filtráveis por ano/semestre do seletor do topo).
			query = { ...query, matricula: matricula as string };
		}

		const convites = await this.convitesService.obterTodosConvites(query);
		return { convites };
	}

	@Post()
	@EscopoCurso({ tcc: ["body.formData.id_tcc"] })
	@HttpCode(HttpStatus.CREATED)
	@RequerPermissao(Permissoes.CONVITE.CRIAR)
	async criaConvite(@Body("formData") formData: CriarConviteDto, @UsuarioAtual() usuario: UsuarioEntity) {
		const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
			usuario.id as string,
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		if (!temPermissaoTotal) {
			// Verifica se o TCC do convite pertence ao discente
			const matricula = await this.permissoesService.buscarMatriculaDoUsuario(usuario.id as string);
			if (!matricula) {
				throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
			}
			const pertence = await this.permissoesService.verificarPropriedadeTcc(formData.id_tcc, matricula);
			if (!pertence) {
				throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
			}
			// O discente só convida para a fase atual do TCC: no TCC II não há banca do projeto (o front
			// antigo deixava o TCC importado no TCC II enviar convites de banca de fase 1).
			const faseTcc = await this.convitesService.obterFaseTcc(formData.id_tcc);
			if (faseTcc !== null && (formData.fase ?? 1) !== faseTcc) {
				throw new HttpException({ message: "Dados inválidos: a fase do convite não corresponde à fase do TCC." }, 400);
			}

			// O convite do discente nasce pendente: a resposta é do docente. O service grava
			// `aceito = orientacao` (aceite direto, usado pela coordenação ao definir o orientador);
			// sem `orientacao` no corpo, o convite já é de orientação e fica sem resposta.
			formData = {
				...formData,
				orientacao: formData.orientacao === false ? false : undefined,
				mensagem_feedback: undefined,
				data_feedback: undefined,
			};
		}

		await this.convitesService.criarConvite(formData);
		return { message: "Convite criado com sucesso" };
	}

	/** Responder convite: apenas professores (BANCA, ORIENTADOR, PROFESSOR, PROFESSOR_CCR, ADMIN). */
	@Put(":id/:codigo_docente/:fase")
	@EscopoCurso({ tcc: ["params.id"], proprioDocente: ["params.codigo_docente"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(
		Permissoes.GRUPOS.BANCA,
		Permissoes.GRUPOS.ORIENTADOR,
		Permissoes.GRUPOS.PROFESSOR,
		Permissoes.GRUPOS.PROFESSOR_CCR,
		Permissoes.GRUPOS.ADMIN,
	)
	@RequerPermissao(Permissoes.CONVITE.EDITAR)
	async respondeConvite(
		@Param("id") id: string,
		@Param("codigo_docente") codigoDocente: string,
		@Param("fase") fase: string,
		@Body() { aceito, mensagem_feedback: mensagemFeedback, id_tema_tcc: idTema }: ResponderConviteDto,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		// Tema confirmado no aceite: ausente mantém o do convite; null tira; inteiro troca.
		if (idTema !== undefined && idTema !== null && !Number.isInteger(idTema)) {
			throw new HttpException({ message: "Dados inválidos: id_tema_tcc." }, 400);
		}
		const mensagem = typeof mensagemFeedback === "string" ? mensagemFeedback.trim() : "";
		// Coluna STRING(255); o texto da remoção de orientação é reservado (o front o trata à parte).
		if (
			(mensagemFeedback !== undefined && mensagemFeedback !== null && typeof mensagemFeedback !== "string") ||
			mensagem.length > MAX_MENSAGEM_FEEDBACK ||
			mensagem === ORIENTACAO_REMOVIDA
		) {
			throw new HttpException({ message: "Dados inválidos: mensagem_feedback." }, 400);
		}
		// Fora da coordenação, cada docente só responde os convites endereçados a ele, e não pode usar o
		// texto do encerramento pela coordenação (ele libera o discente a convidar o mesmo docente de novo).
		if (!(await this.permissoesService.ehCoordenacaoOuAdmin(usuario.id as string))) {
			if (mensagem === CONVITE_ENCERRADO_COORDENACAO) {
				throw new HttpException({ message: "Dados inválidos: mensagem_feedback." }, 400);
			}
			const meuCodigo = await this.permissoesService.codigoDocenteDoUsuario(usuario.id as string);
			if (!meuCodigo || meuCodigo !== codigoDocente) {
				throw new HttpException({ message: "Permissão negada: o convite é de outro docente" }, 403);
			}
		}
		await this.convitesService.responderConvite(
			Number(id),
			codigoDocente,
			Number(fase),
			aceito,
			mensagem || undefined,
			idTema as number | null | undefined,
		);
		return { message: `Convite ${aceito ? "aceito" : "rejeitado"} com sucesso` };
	}

	@Delete(":id/:codigo_docente/:fase")
	@EscopoCurso({ tcc: ["params.id"] })
	@HttpCode(200)
	@RequerPermissao(Permissoes.CONVITE.DELETAR)
	async deletaConvite(
		@Param("id") id: string,
		@Param("codigo_docente") codigoDocente: string,
		@Param("fase") fase: string,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
			usuario.id as string,
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		if (!temPermissaoTotal) {
			// :id aqui é id_tcc — verifica se o TCC pertence ao discente
			const matricula = await this.permissoesService.buscarMatriculaDoUsuario(usuario.id as string);
			if (!matricula) {
				throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
			}
			const pertence = await this.permissoesService.verificarPropriedadeTcc(Number(id), matricula);
			if (!pertence) {
				throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
			}
			// O discente só cancela convite ainda sem resposta; aceitos e recusados ficam no histórico.
			const convite = await this.convitesService.obterConvite(Number(id), codigoDocente, Number(fase));
			if (!convite) {
				throw new HttpException({ message: "Convite não encontrado" }, 404);
			}
			if (convite.data_feedback !== null) {
				throw new HttpException({ message: "Só é possível cancelar convites ainda não respondidos" }, 409);
			}
		}

		const sucesso = await this.convitesService.deletarConvite(Number(id), codigoDocente, Number(fase));

		if (!sucesso) {
			throw new HttpException({ message: "Convite não encontrado" }, 404);
		}
	}

	@Get("docente/:codigo")
	@EscopoCurso({ proprioUsuario: ["params.codigo"], consultaPorCurso: true })
	@RequerPermissao(Permissoes.CONVITE.VISUALIZAR, Permissoes.CONVITE.VISUALIZAR_TODOS)
	async retornaConvitesDocente(
		@Param("codigo") codigo: string,
		@Query("ano") ano: string | undefined,
		@Query("semestre") semestre: string | undefined,
		@Query("desde_ano") desdeAno: string | undefined,
		@Query("desde_semestre") desdeSemestre: string | undefined,
		@Query("id_curso") idCurso: string | undefined,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		// `codigo` é o ID do usuário do docente: fora da coordenação, só os próprios convites.
		if (codigo !== usuario.id && !(await this.permissoesService.ehCoordenacaoOuAdmin(usuario.id as string))) {
			throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
		}
		const convites = await this.convitesService.obterConvitesDocente(codigo, {
			ano,
			semestre,
			desde_ano: desdeAno,
			desde_semestre: desdeSemestre,
			id_curso: idCurso,
		});
		return { convites };
	}
}
