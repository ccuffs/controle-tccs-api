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
} from "@nestjs/common";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { UsuarioEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import { AtualizarTrabalhoConclusaoDto } from "./dto/atualizar-trabalho-conclusao.dto";
import { CriarTrabalhoConclusaoDto } from "./dto/criar-trabalho-conclusao.dto";
import { FiltrosTrabalhoConclusao } from "./trabalho-conclusao.repository";
import { TrabalhoConclusaoService } from "./trabalho-conclusao.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";

/** Porta de src/resources/trabalho-conclusao-resource.js + src/services/trabalho-conclusao-service.js. */
@Controller("trabalho-conclusao")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class TrabalhoConclusaoController {
	constructor(
		private readonly trabalhoConclusaoService: TrabalhoConclusaoService,
		private readonly permissoesService: PermissoesService,
	) {}

	/** Retorna a matrícula do usuário autenticado; lança 403 se não for discente. */
	private async exigirMatricula(userId: string): Promise<string> {
		const matricula = await this.permissoesService.buscarMatriculaDoUsuario(userId);
		if (!matricula) {
			throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
		}
		return matricula;
	}

	@Get()
	@EscopoCurso({ consultaPorCurso: true })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	async retornaTodosTrabalhosConlusao(
		@Query() query: FiltrosTrabalhoConclusao,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
			usuario.id as string,
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		if (!temPermissaoTotal) {
			// Restringe ao próprio TCC do discente
			const matricula = await this.exigirMatricula(usuario.id as string);
			query = { ...query, matricula };
		}

		const trabalhos = await this.trabalhoConclusaoService.obterTodosTrabalhosConclusao(query);
		return { trabalhos };
	}

	@Get("discente/:matricula")
	@EscopoCurso({ matricula: ["params.matricula"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	async buscarPorDiscente(@Param("matricula") matricula: string, @UsuarioAtual() usuario: UsuarioEntity) {
		const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
			usuario.id as string,
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		if (!temPermissaoTotal) {
			const minhaMatricula = await this.exigirMatricula(usuario.id as string);
			if (matricula !== minhaMatricula) {
				throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
			}
		}

		// Sem TCC é o caminho normal do primeiro acesso: 200 sem corpo, não 404.
		return (await this.trabalhoConclusaoService.buscarPorDiscente(matricula)) ?? null;
	}

	@Get("discente/:matricula/oferta-atual")
	@EscopoCurso({ matricula: ["params.matricula"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	async buscarPorDiscenteOfertaAtual(@Param("matricula") matricula: string, @UsuarioAtual() usuario: UsuarioEntity) {
		try {
			const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
				usuario.id as string,
				Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
			);

			if (!temPermissaoTotal) {
				const minhaMatricula = await this.exigirMatricula(usuario.id as string);
				if (matricula !== minhaMatricula) {
					throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
				}
			}

			// Sem TCC na oferta atual: 200 sem corpo, não 404.
			return (await this.trabalhoConclusaoService.buscarPorDiscenteOfertaAtual(matricula)) ?? null;
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro interno do servidor" }, 500);
		}
	}

	@Get(":id")
	@EscopoCurso({ tcc: ["params.id"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	async retornaTrabalhoConlusaoPorId(@Param("id") id: string, @UsuarioAtual() usuario: UsuarioEntity) {
		const trabalho = await this.buscarTccComAcesso(Number(id), usuario);
		return { trabalho };
	}

	/**
	 * Prazos da jornada (Meu TCC e "Ver jornada"): marcos da fase com prazo, cumprimento e atraso,
	 * pela mesma regra do acompanhamento e do dashboard. Mesmo acesso de GET /trabalho-conclusao/:id.
	 */
	@Get(":id/prazos")
	@EscopoCurso({ tcc: ["params.id"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	async prazosDoTcc(@Param("id") id: string, @UsuarioAtual() usuario: UsuarioEntity) {
		const trabalho = await this.buscarTccComAcesso(Number(id), usuario);
		return this.trabalhoConclusaoService.prazosDoTcc(trabalho);
	}

	/**
	 * TCC por id, com 404 se não existir e 403 sem acesso. Equipe: coordenação só nos próprios cursos
	 * (administrador em todos), orientador/coorientadores do TCC e, só para leitura, os membros da
	 * banca (veem o parecer na avaliação). Fora da equipe, só o próprio discente.
	 */
	private async buscarTccComAcesso(id: number, usuario: UsuarioEntity) {
		const trabalho = await this.trabalhoConclusaoService.obterTrabalhoConclusaoPorId(id);

		if (!trabalho) {
			throw new HttpException({ message: "Trabalho de conclusão não encontrado" }, 404);
		}

		const liberado =
			(await this.permissoesService.podeVerTccDaEquipe(
				usuario.id as string,
				id,
				Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
			)) || (await this.permissoesService.docenteNaBancaDoTcc(usuario.id as string, id));

		if (!liberado) {
			const minhaMatricula = await this.exigirMatricula(usuario.id as string);
			if (trabalho.matricula !== minhaMatricula) {
				throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
			}
		}

		return trabalho;
	}

	/**
	 * O discente só cria ou move o TCC para um curso seu (TCCs anteriores ou `usuario_curso`).
	 * Sem nenhum curso conhecido (cadastro incompleto), não há como conferir e segue liberado.
	 */
	private async exigirCursoDoDiscente(matricula: string, idCurso: unknown): Promise<void> {
		const cursos = await this.permissoesService.cursosDoDiscente(matricula);
		if (cursos.length > 0 && !cursos.includes(Number(idCurso))) {
			throw new HttpException({ message: "Permissão negada: recurso de outro curso" }, 403);
		}
	}

	@Post()
	@EscopoCurso({ curso: ["body.id_curso"] })
	@HttpCode(HttpStatus.CREATED)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.CRIAR)
	async criaTrabalhoConlusao(@Body() dadosTrabalho: CriarTrabalhoConclusaoDto, @UsuarioAtual() usuario: UsuarioEntity) {
		const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
			usuario.id as string,
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		// Fora da equipe, o discente só cria o próprio TCC.
		if (!temPermissaoTotal) {
			const minhaMatricula = await this.exigirMatricula(usuario.id as string);
			if (String(dadosTrabalho.matricula) !== String(minhaMatricula)) {
				throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
			}
			await this.exigirCursoDoDiscente(minhaMatricula, dadosTrabalho.id_curso);
			await this.trabalhoConclusaoService.exigirPeriodoDoDiscente(dadosTrabalho, minhaMatricula);
		}

		const trabalho = await this.trabalhoConclusaoService.criarTrabalhoConclusao(dadosTrabalho);
		return { message: "Trabalho de conclusão criado com sucesso", id: trabalho.id };
	}

	@Put(":id")
	@EscopoCurso({ tcc: ["params.id"], curso: ["body.id_curso"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.EDITAR)
	async atualizaTrabalhoConlusao(
		@Param("id") id: string,
		@Body() dadosAtualizados: AtualizarTrabalhoConclusaoDto,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
			usuario.id as string,
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		// Além do próprio discente, orientador e coorientadores do TCC gravam (parecer, aprovação,
		// etapa e conteúdo), com a mesma regra da leitura.
		const docenteDoTcc =
			!temPermissaoTotal && (await this.permissoesService.docenteVinculadoAoTcc(usuario.id as string, Number(id)));

		if (!temPermissaoTotal && !docenteDoTcc) {
			const minhaMatricula = await this.exigirMatricula(usuario.id as string);
			const pertence = await this.permissoesService.verificarPropriedadeTcc(Number(id), minhaMatricula);
			if (!pertence) {
				throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
			}
		}

		const papel = temPermissaoTotal ? "equipe" : docenteDoTcc ? "docente" : "discente";
		if (papel === "discente" && dadosAtualizados.id_curso !== undefined && dadosAtualizados.id_curso !== null) {
			await this.exigirCursoDoDiscente(await this.exigirMatricula(usuario.id as string), dadosAtualizados.id_curso);
		}
		// Aprovação do projeto/TCC: só o orientador principal (o coorientador grava o resto).
		const orientadorPrincipal =
			papel === "docente" && (await this.permissoesService.orientadorPrincipalDoTcc(usuario.id as string, Number(id)));
		const permitidos = await this.trabalhoConclusaoService.filtrarCamposPorPapel(
			Number(id),
			dadosAtualizados,
			papel,
			orientadorPrincipal,
		);
		const trabalhoAtualizado = await this.trabalhoConclusaoService.atualizarTrabalhoConclusao(Number(id), permitidos);

		if (!trabalhoAtualizado) {
			throw new HttpException({ message: "Trabalho de conclusão não encontrado" }, 404);
		}

		return { message: "Trabalho de conclusão atualizado com sucesso", trabalho: trabalhoAtualizado };
	}

	@Delete(":id")
	@EscopoCurso({ tcc: ["params.id"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.DELETAR)
	async deletaTrabalhoConlusao(@Param("id") id: string, @UsuarioAtual() usuario: UsuarioEntity) {
		try {
			const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
				usuario.id as string,
				Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
			);

			// Só a equipe (coordenação no próprio curso, administrador): o grupo estudante tem
			// TRABALHO_CONCLUSAO.DELETAR, mas nenhuma tela do discente apaga o TCC.
			if (!temPermissaoTotal) {
				throw new HttpException({ message: "Permissão negada: só a coordenação pode remover um TCC" }, 403);
			}

			const sucesso = await this.trabalhoConclusaoService.deletarTrabalhoConclusao(Number(id));

			if (!sucesso) {
				throw new HttpException({ message: "Trabalho de conclusão não encontrado" }, 404);
			}

			return { message: "Trabalho de conclusão deletado com sucesso" };
		} catch (error) {
			if (error instanceof HttpException) {
				throw error;
			}
			throw new HttpException({ message: "Erro ao deletar trabalho de conclusão" }, 500);
		}
	}
}
