import {
	BadRequestException,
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
	UploadedFile,
	UseGuards,
	UseInterceptors,
} from "@nestjs/common";
import { SemDadosInternosDocenteInterceptor } from "../common/interceptors/sem-dados-internos-docente.interceptor";
import { FileInterceptor } from "@nestjs/platform-express";
import * as fs from "fs";
import { diskStorage } from "multer";
import { extname } from "path";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { UsuarioEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import { AtualizarDicenteDto } from "./dto/atualizar-dicente.dto";
import { CriarDicenteDto } from "./dto/criar-dicente.dto";
import { CriarOrientacaoDicenteDto } from "./dto/criar-orientacao-dicente.dto";
import { DicentesService, OrientacaoDataPdf } from "./dicentes.service";
import { FiltrosTcc } from "./dicentes.repository";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";

const uploadPdfOptions = {
	storage: diskStorage({
		destination: (_req, _file, cb) => {
			const uploadDir = "uploads/temp";
			if (!fs.existsSync(uploadDir)) {
				fs.mkdirSync(uploadDir, { recursive: true });
			}
			cb(null, uploadDir);
		},
		filename: (_req, file, cb) => {
			const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
			cb(null, `${file.fieldname}-${uniqueSuffix}${extname(file.originalname)}`);
		},
	}),
	fileFilter: (_req: unknown, file: Express.Multer.File, cb: (error: Error | null, accept: boolean) => void) => {
		if (file.mimetype === "application/pdf") {
			cb(null, true);
		} else {
			cb(new BadRequestException({ message: "Apenas arquivos PDF são permitidos!" }), false);
		}
	},
	limits: { fileSize: 10 * 1024 * 1024 },
};

/** Porta de src/resources/dicentes-resource.js + src/services/dicente-service.js. */
@Controller("dicentes")
export class DicentesController {
	constructor(
		private readonly dicentesService: DicentesService,
		private readonly permissoesService: PermissoesService,
	) {}

	/**
	 * Lista de discentes (cadastro da coordenação): só coordenação e administrador. Estudante e
	 * orientador têm DICENTE.VISUALIZAR, mas nenhuma tela deles usa a lista com nomes e e-mails.
	 */
	@Get()
	@EscopoCurso({ consultaPorCurso: true })
	@UseGuards(JwtAuthGuard, PermissoesGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DICENTE.VISUALIZAR, Permissoes.DICENTE.VISUALIZAR_TODOS)
	async retornaTodosDicentes(@Query() query: FiltrosTcc) {
		const dicentes = await this.dicentesService.obterTodosDicentes(query);
		return { dicentes };
	}

	@Post()
	@EscopoCurso({ curso: ["body.formData.id_curso"] })
	@HttpCode(200)
	@UseGuards(JwtAuthGuard, PermissoesGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DICENTE.CRIAR)
	async criaDicente(@Body("formData") formData: CriarDicenteDto) {
		const usuario = await this.dicentesService.criarDicente(formData);
		return { message: "Dicente criado com sucesso", ...usuario };
	}

	/** TCC do período + orientação para um discente recém-cadastrado (drawer de Discentes). */
	@Post(":matricula/orientacao")
	@EscopoCurso({ matricula: ["params.matricula"], curso: ["body.formData.id_curso"] })
	@HttpCode(200)
	@UseGuards(JwtAuthGuard, PermissoesGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DICENTE.CRIAR)
	async criaOrientacao(
		@Param("matricula") matricula: string,
		@Body("formData") formData: CriarOrientacaoDicenteDto,
	) {
		const detalhe = await this.dicentesService.criarOrientacao(matricula, formData);
		return { message: "Orientação criada com sucesso", status: detalhe?.status };
	}

	@Put(":matricula")
	@EscopoCurso({ matricula: ["params.matricula"], curso: ["body.formData.id_curso"] })
	@UseGuards(JwtAuthGuard)
	async atualizaDicente(
		@Param("matricula") matricula: string,
		@UsuarioAtual() usuario: UsuarioEntity,
		@Body("formData") formData: AtualizarDicenteDto,
	) {
		const resultado = await this.dicentesService.atualizarDicente(usuario.id as string, matricula, formData);
		return { message: "Dicente atualizado com sucesso", ...(resultado ?? {}) };
	}

	@Delete(":matricula")
	@EscopoCurso({ matricula: ["params.matricula"] })
	@HttpCode(200)
	@UseGuards(JwtAuthGuard, PermissoesGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DICENTE.DELETAR)
	async deletaDicente(@Param("matricula") matricula: string) {
		try {
			const sucesso = await this.dicentesService.deletarDicente(matricula);

			if (!sucesso) {
				throw new HttpException({ message: "Dicente não encontrado" }, 404);
			}
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao deletar dicente" }, 500);
		}
	}

	@Get("usuario/:id_usuario")
	@EscopoCurso({ usuarioDiscente: ["params.id_usuario"] })
	@UseGuards(JwtAuthGuard, PermissoesGuard)
	@RequerPermissao(Permissoes.DICENTE.VISUALIZAR, Permissoes.DICENTE.VISUALIZAR_TODOS)
	async retornaDicentePorUsuarioAdmin(
		@Param("id_usuario") idUsuario: string,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		// Outro discente: só coordenação e administrador. DICENTE.VISUALIZAR_TODOS não basta (o
		// orientador também a tem); as telas do discente só pedem o próprio usuário.
		if (idUsuario !== (usuario.id as string) && !(await this.permissoesService.ehCoordenacaoOuAdmin(usuario.id as string))) {
			throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
		}

		const dicente = await this.dicentesService.obterDicentePorUsuario(idUsuario);

		if (!dicente) {
			throw new HttpException({ message: "Dicente não encontrado" }, 404);
		}

		return dicente;
	}

	@Get("meu-perfil")
	@UseGuards(JwtAuthGuard)
	@UseInterceptors(SemDadosInternosDocenteInterceptor) // sem SIAPE/id_usuario dos docentes do TCC
	async retornaDicentePorUsuario(@UsuarioAtual() usuario: UsuarioEntity) {
		const dicente = await this.dicentesService.obterDicentePorUsuario(usuario.id as string);

		if (!dicente) {
			throw new HttpException({ message: "Dicente não encontrado" }, 404);
		}

		return dicente;
	}

	// Guard de autenticação/permissão roda antes do FileInterceptor (Nest sempre executa
	// Guards antes de Interceptors), corrigindo a ordem invertida do multer legado
	// (upload.single("pdf") rodava antes de auth.autenticarUsuario em dicentes-resource.js).
	@Post("processar-pdf")
	@UseGuards(JwtAuthGuard, PermissoesGuard, GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.DICENTE.CRIAR)
	@UseInterceptors(FileInterceptor("pdf", uploadPdfOptions))
	async processarEInserirPDFDicentes(
		@UploadedFile() file: Express.Multer.File | undefined,
		@Body() body: { ano?: string; semestre?: string; fase?: string; id_curso?: string; codigo_docente?: string; orientador?: string | boolean },
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		const caminhoArquivo = file?.path;
		const { ano, semestre, fase, id_curso, codigo_docente, orientador } = body;

		// O multer grava o arquivo antes do método rodar: ele sai em qualquer resposta, também nas
		// recusas de escopo e de parâmetros (antes ficava no disco).
		try {
			// Coordenação só importa para os próprios cursos (o corpo multipart só existe depois dos guards).
			const escopo = await this.permissoesService.cursosDaCoordenacao(usuario.id as string);
			if (escopo !== null && id_curso && !escopo.includes(Number(id_curso))) {
				throw new HttpException({ message: "Permissão negada: recurso de outro curso" }, 403);
			}

			if (!caminhoArquivo) {
				throw new HttpException({ message: "Nenhum arquivo PDF fornecido" }, 400);
			}

			if (!ano || !semestre || !fase || !id_curso) {
				throw new HttpException(
					{ message: "Parâmetros obrigatórios não fornecidos: ano, semestre, fase e id_curso são necessários" },
					400,
				);
			}

			const { dicentes, esperados } = await this.dicentesService.processarPDFDicentes(caminhoArquivo);

			if (dicentes.length === 0) {
				throw new HttpException({ message: "Nenhum dicente encontrado no PDF" }, 400);
			}

			const orientacaoData: OrientacaoDataPdf = {
				ano: parseInt(ano, 10),
				semestre: parseInt(semestre, 10),
				fase: parseInt(fase, 10),
				id_curso: parseInt(id_curso, 10),
			};

			if (codigo_docente) {
				orientacaoData.codigo_docente = codigo_docente;
				orientacaoData.orientador = orientador === "true" || orientador === true;
			}

			const resultados = await this.dicentesService.inserirMultiplosDicentesComOrientacao(
				dicentes,
				orientacaoData,
			);

			return {
				message: "PDF processado com sucesso",
				totalEncontrados: dicentes.length,
				sucessos: resultados.sucessos,
				erros: resultados.erros,
				detalhes: resultados.detalhes,
				orientacoesIncluidas: !!codigo_docente,
				esperados,
				// O PDF declara quantos alunos tem ("Turma: 01 (45 alunos)"): se a leitura não bater,
				// algum nome não foi reconhecido e precisa ser cadastrado à mão.
				aviso:
					esperados !== null && esperados !== dicentes.length
						? `O PDF informa ${esperados} alunos, mas ${dicentes.length} foram lidos. Confira a lista e cadastre manualmente quem ficou de fora.`
						: null,
			};
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			// O detalhe (mensagens do parser, do banco, caminhos) fica só no log do servidor.
			console.error("Erro ao processar PDF de dicentes:", error);
			throw new HttpException(
				{ message: "Erro ao processar o PDF. Confira se é a lista de alunos exportada do sistema acadêmico." },
				500,
			);
		} finally {
			if (caminhoArquivo) {
				try {
					fs.unlinkSync(caminhoArquivo);
				} catch {
					// arquivo já removido/inacessível
				}
			}
		}
	}
}
