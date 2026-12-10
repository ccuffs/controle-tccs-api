import {
	Body,
	Controller,
	Delete,
	Get,
	Header,
	HttpCode,
	HttpException,
	HttpStatus,
	Param,
	Post,
	Put,
	Query,
	Res,
	UseGuards,
	UseInterceptors,
} from "@nestjs/common";
import { SemDadosInternosDocenteInterceptor } from "../common/interceptors/sem-dados-internos-docente.interceptor";
import type { Response } from "express";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { UsuarioEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import { AdicionarMembroExternoDto } from "./dto/membro-externo.dto";
import { AgendarDefesaDto } from "./dto/agendar-defesa.dto";
import { AlterarLocalDefesaDto } from "./dto/alterar-local-defesa.dto";
import { AtualizarDefesaDto, RegistrarAvaliacaoDto } from "./dto/atualizar-defesa.dto";
import { CriarDefesaDto } from "./dto/criar-defesa.dto";
import { FasePipe } from "../common/pipes/fase.pipe";
import { GerenciarBancaDto } from "./dto/gerenciar-banca.dto";
import { DefesasService } from "./defesas.service";
import { FiltrosDefesas } from "./defesas.repository";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { DocentesRepository } from "../docentes/docentes.repository";

/** Junta os avisos (sem bloqueio) devolvidos ao agendar; undefined quando não há nenhum. */
const juntarAvisos = (...avisos: (string | undefined)[]) => avisos.filter(Boolean).join(" ") || undefined;

/** Porta de src/resources/defesa-resource.js + src/services/defesa-service.js. */
@Controller("defesas")
@UseGuards(JwtAuthGuard, PermissoesGuard)
// Discente não recebe SIAPE nem id_usuario dos docentes.
@UseInterceptors(SemDadosInternosDocenteInterceptor)
export class DefesasController {
	constructor(
		private readonly defesasService: DefesasService,
		private readonly permissoesService: PermissoesService,
		private readonly docentesRepository: DocentesRepository,
	) {}

	/** Agendamento pelo discente: orientador do TCC e avaliadores com convite de banca aceito na fase. */
	private async exigirBancaDoDiscente(dados: AgendarDefesaDto): Promise<void> {
		const idTcc = Number(dados.id_tcc);
		const orientador = await this.permissoesService.codigoOrientadorDoTcc(idTcc);
		if (!orientador || dados.codigo_orientador !== orientador) {
			throw new HttpException({ message: "Permissão negada: o orientador informado não é o orientador do TCC" }, 403);
		}
		const aceitos = await this.permissoesService.bancaAceitaDoTcc(idTcc, Number(dados.fase));
		const membros = Array.isArray(dados.membros_banca) ? dados.membros_banca.map(String) : [];
		if (new Set(membros).size !== membros.length || membros.some((m) => m === orientador || !aceitos.includes(m))) {
			throw new HttpException({ message: "Permissão negada: a banca precisa ser formada por docentes que aceitaram o convite" }, 403);
		}
	}

	/** Verifica propriedade do TCC; lança 403 se o discente não for dono. */
	private async exigirPropriedadeTcc(idTcc: number, userId: string): Promise<void> {
		const matricula = await this.permissoesService.buscarMatriculaDoUsuario(userId);
		if (!matricula) {
			throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
		}
		const pertence = await this.permissoesService.verificarPropriedadeTcc(idTcc, matricula);
		if (!pertence) {
			throw new HttpException({ message: "Permissão negada: recurso pertence a outro usuário" }, 403);
		}
	}

	/**
	 * Notas e avaliação da defesa: a coordenação (no próprio curso) ou o orientador principal do TCC,
	 * que registra as notas de toda a banca (os demais membros só consultam).
	 */
	private async exigirCoordenacaoOuOrientador(idTcc: number, userId: string): Promise<void> {
		if (await this.permissoesService.ehCoordenacaoOuAdmin(userId)) return;
		if (await this.permissoesService.orientadorPrincipalDoTcc(userId, idTcc)) return;
		throw new HttpException({ message: "Permissão negada: só o orientador do TCC ou a coordenação podem registrar a avaliação" }, 403);
	}

	@Get()
	@EscopoCurso({ tcc: ["query.id_tcc"], consultaPorCurso: true })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	async retornaTodasDefesas(@Query() query: FiltrosDefesas, @UsuarioAtual() usuario: UsuarioEntity) {
		const temPermissaoTotal = await this.permissoesService.usuarioTemPermissaoId(
			usuario.id as string,
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		let idsTcc: number[] | undefined;
		if (!temPermissaoTotal) {
			// Discente: todos os TCCs dele (TCC I e TCC II podem coexistir), não só o mais recente.
			const matricula = await this.permissoesService.buscarMatriculaDoUsuario(usuario.id as string);
			if (matricula) {
				idsTcc = await this.permissoesService.buscarIdsTccPorMatricula(matricula);
				if (idsTcc.length === 0) return { defesas: [] };
				// Um id_tcc pedido na query só vale se for de um TCC dele.
				if (query.id_tcc && !idsTcc.includes(Number(query.id_tcc))) return { defesas: [] };
			} else {
				// Não é discente: verifica se é docente (orientador / membro de banca)
				// e restringe às defesas em que participa como membro_banca
				const docente = await this.docentesRepository.obterDocentePorUsuario(usuario.id as string);
				if (!docente) return { defesas: [] };
				query = { ...query, membro_banca: docente.codigo };
			}
		}

		const defesas = await this.defesasService.obterTodasDefesas(query, idsTcc);
		return { defesas };
	}

	@Get("tcc/:id_tcc")
	@EscopoCurso({ tcc: ["params.id_tcc"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	async retornaDefesasPorTcc(@Param("id_tcc") idTcc: string, @UsuarioAtual() usuario: UsuarioEntity) {
		// Equipe: coordenação só nos próprios cursos (administrador em todos) e orientador/coorientadores do TCC.
		const liberado = await this.permissoesService.podeVerTccDaEquipe(
			usuario.id as string,
			Number(idTcc),
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		if (!liberado) {
			await this.exigirPropriedadeTcc(Number(idTcc), usuario.id as string);
		}

		const defesas = await this.defesasService.obterDefesasPorTcc(Number(idTcc));
		return { defesas: defesas || [] };
	}

	/** Agendar defesa: coordenadores, admins e o próprio estudante dono do TCC. */
	@Post("agendar")
	@EscopoCurso({ tcc: ["body.id_tcc"] })
	@HttpCode(HttpStatus.CREATED)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN, Permissoes.GRUPOS.ESTUDANTE)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.CRIAR)
	async agendarDefesa(@Body() dados: AgendarDefesaDto, @UsuarioAtual() usuario: UsuarioEntity) {
		// Fora da coordenação (o grupo restante é o estudante, mesmo que tenha outro grupo junto): só o
		// próprio TCC, com o orientador do TCC e os dois avaliadores que aceitaram o convite de banca
		// da fase. Sem isso, o discente poria qualquer docente na banca e apagaria a disponibilidade dele.
		const coordenacao = await this.permissoesService.ehCoordenacaoOuAdmin(usuario.id as string);
		if (!coordenacao) {
			if (!Number.isInteger(Number(dados.id_tcc))) {
				throw new HttpException({ message: "Parâmetros inválidos" }, 400);
			}
			await this.exigirPropriedadeTcc(Number(dados.id_tcc), usuario.id as string);
			await this.exigirBancaDoDiscente(dados);
		}
		// Data passada: 400 fora da coordenação, aviso para a coordenação (antes de gravar).
		const avisoPassado =
			dados.data && dados.hora
				? this.defesasService.verificarDataPassada(`${String(dados.data).slice(0, 10)}T${String(dados.hora).slice(0, 5)}`, coordenacao)
				: undefined;
		const resultado = await this.defesasService.agendarDefesa(dados);
		const avisoJanela = await this.defesasService.verificarJanela(Number(dados.id_tcc), Number(dados.fase), String(dados.data).slice(0, 10));
		const aviso = juntarAvisos(avisoPassado, avisoJanela);
		return {
			message: "Defesa agendada com sucesso",
			horarioAnteriorRemovido: resultado.horarioAnteriorRemovido,
			horarioPosteriorRemovido: resultado.horarioPosteriorRemovido,
			...(aviso ? { aviso } : {}),
		};
	}

	/** Criar defesa: apenas coordenadores e admins. */
	@Post()
	@EscopoCurso({ tcc: ["body.formData.id_tcc"] })
	@HttpCode(HttpStatus.CREATED)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.CRIAR)
	async criaDefesa(@Body("formData") formData: CriarDefesaDto) {
		await this.defesasService.criarDefesa(formData);
		return { message: "Defesa criada com sucesso" };
	}

	/** Gerenciar banca: apenas orientadores, coordenadores e admins. */
	@Post("gerenciar-banca")
	@EscopoCurso({ tcc: ["body.id_tcc"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.CRIAR, Permissoes.TRABALHO_CONCLUSAO.EDITAR)
	async gerenciarBancaDefesa(@Body() dados: GerenciarBancaDto, @UsuarioAtual() usuario: UsuarioEntity) {
		// Fora da coordenação, só o orientador do TCC agenda ou altera a banca, a data e o local.
		const coordenacao = await this.permissoesService.ehCoordenacaoOuAdmin(usuario.id as string);
		if (!coordenacao) {
			if (!(await this.permissoesService.orientadorPrincipalDoTcc(usuario.id as string, Number(dados.id_tcc)))) {
				throw new HttpException({ message: "Permissão negada: só o orientador do TCC ou a coordenação podem alterar a banca" }, 403);
			}
		}
		// Data passada e data fora do período de defesas só são verificadas quando a data (ou a hora,
		// no caso da data passada) muda: não ao cancelar nem ao mexer só na banca ou no local de uma
		// defesa já marcada. "AAAA-MM-DDTHH:MM", hora de parede gravada como UTC.
		const novaDataHora = dados.data_hora_defesa ? String(dados.data_hora_defesa).slice(0, 16) : null;
		const dataHoraAnterior = novaDataHora
			? (await this.defesasService.obterDefesasPorTcc(Number(dados.id_tcc)))
					.find((d) => Number(d.fase) === Number(dados.fase) && d.data_defesa)
					?.data_defesa?.toISOString()
					.slice(0, 16)
			: undefined;
		const avisoPassado =
			novaDataHora && novaDataHora !== dataHoraAnterior ? this.defesasService.verificarDataPassada(novaDataHora, coordenacao) : undefined;
		const resultado = await this.defesasService.gerenciarBancaDefesa(dados, coordenacao ? "coordenacao" : "orientador");
		const novaData = novaDataHora?.slice(0, 10);
		const avisoJanela =
			novaData && novaData !== dataHoraAnterior?.slice(0, 10)
				? await this.defesasService.verificarJanela(Number(dados.id_tcc), Number(dados.fase), novaData)
				: undefined;
		const aviso = juntarAvisos(avisoPassado, avisoJanela);
		return {
			message: "Banca de defesa gerenciada com sucesso",
			membros_adicionados: resultado.membros_adicionados,
			membros_removidos: resultado.membros_removidos,
			orientador_incluido: resultado.orientador_incluido,
			data_defesa_atualizada: resultado.data_defesa_atualizada,
			...(aviso ? { aviso } : {}),
		};
	}

	/**
	 * Alterar só o local da defesa agendada: coordenação, orientador do TCC e o próprio discente (este
	 * só até a data e hora da defesa).
	 */
	@Put(":id_tcc/:fase/local")
	@EscopoCurso({ tcc: ["params.id_tcc"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ESTUDANTE, Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.EDITAR)
	async alteraLocalDefesa(
		@Param("id_tcc") idTccParam: string,
		@Param("fase") faseParam: string,
		@Body() dados: AlterarLocalDefesaDto,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		const idTcc = Number(idTccParam);
		const fase = Number(faseParam);
		if (!Number.isInteger(idTcc) || ![1, 2].includes(fase)) {
			throw new HttpException({ message: "Parâmetros inválidos" }, 400);
		}
		const userId = usuario.id as string;
		const equipe =
			(await this.permissoesService.ehCoordenacaoOuAdmin(userId)) ||
			(await this.permissoesService.orientadorPrincipalDoTcc(userId, idTcc));
		if (!equipe) await this.exigirPropriedadeTcc(idTcc, userId);
		await this.defesasService.alterarLocalDefesa(idTcc, fase, dados.local, !equipe);
		return { message: "Local da defesa atualizado" };
	}

	/** Registrar avaliação: apenas membros da banca, orientadores, coordenadores e admins. */
	@Put("avaliacao/:id_tcc")
	@EscopoCurso({ tcc: ["params.id_tcc"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.BANCA, Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.EDITAR)
	async registraAvaliacaoDefesa(
		@Param("id_tcc") idTcc: string,
		@Body() { avaliacao }: RegistrarAvaliacaoDto,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		await this.exigirCoordenacaoOuOrientador(Number(idTcc), usuario.id as string);
		const sucesso = await this.defesasService.registrarAvaliacaoDefesa(Number(idTcc), avaliacao);

		if (!sucesso) {
			throw new HttpException({ message: "Defesa não encontrada" }, 404);
		}

		return { message: "Avaliação registrada com sucesso" };
	}

	/** Atualizar defesa (nota de membro): apenas membros da banca, orientadores, coordenadores e admins. */
	@Put(":id_tcc/:membro_banca")
	@EscopoCurso({ tcc: ["params.id_tcc"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.BANCA, Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.EDITAR)
	async atualizaDefesa(
		@Param("id_tcc") idTcc: string,
		@Param("membro_banca") membroBanca: string,
		@Body("formData") formData: AtualizarDefesaDto,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		await this.exigirCoordenacaoOuOrientador(Number(idTcc), usuario.id as string);
		const sucesso = await this.defesasService.atualizarDefesa(Number(idTcc), membroBanca, formData);

		if (!sucesso) {
			throw new HttpException({ message: "Defesa não encontrada" }, 404);
		}

		return { message: "Defesa atualizada com sucesso" };
	}

	/** Deletar defesa: apenas coordenadores e admins. */
	@Delete(":id_tcc/:membro_banca/:fase")
	@EscopoCurso({ tcc: ["params.id_tcc"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.DELETAR)
	async deletaDefesa(
		@Param("id_tcc") idTcc: string,
		@Param("membro_banca") membroBanca: string,
		@Param("fase", FasePipe) fase: number,
	) {
		const resultado = await this.defesasService.deletarDefesa(Number(idTcc), membroBanca, fase);

		if (!resultado.sucesso) {
			throw new HttpException({ message: resultado.motivo }, 404);
		}

		return { message: "Defesa deletada com sucesso", disponibilidadesRestauradas: resultado.disponibilidadesRestauradas };
	}

	@Post("membro-externo")
	@EscopoCurso({ tcc: ["body.id_tcc"] })
	@HttpCode(HttpStatus.CREATED)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	async adicionarMembroExterno(@UsuarioAtual() usuario: UsuarioEntity, @Body() dados: AdicionarMembroExternoDto) {
		const resultado = await this.defesasService.adicionarMembroExterno(usuario.id as string, dados);
		return { message: "Membro externo adicionado à banca com sucesso", codigo_docente: resultado.codigo_docente };
	}

	@Get("ata/:id_tcc/:fase")
	@EscopoCurso({ tcc: ["params.id_tcc"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	@Header("Content-Type", "text/html; charset=utf-8")
	async gerarAtaDefesa(
		@Param("id_tcc") idTcc: string,
		@Param("fase", FasePipe) fase: number,
		@Query("local") local: string | undefined,
		@Res() res: Response,
		@UsuarioAtual() usuario: UsuarioEntity,
	) {
		// Equipe (coordenação nos próprios cursos, orientador/coorientadores do TCC) ou o discente dono.
		const liberado = await this.permissoesService.podeVerTccDaEquipe(
			usuario.id as string,
			Number(idTcc),
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		if (!liberado) {
			await this.exigirPropriedadeTcc(Number(idTcc), usuario.id as string);
		}

		const html = await this.defesasService.gerarAtaDefesa(Number(idTcc), fase, local);
		res.send(html);
	}

	@Get("externos/tcc/:id_tcc")
	@EscopoCurso({ tcc: ["params.id_tcc"] })
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR, Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS)
	async listarMembrosExternosTcc(@Param("id_tcc") idTcc: string, @UsuarioAtual() usuario: UsuarioEntity) {
		// Equipe (coordenação nos próprios cursos, orientador/coorientadores do TCC) ou o discente dono.
		const liberado = await this.permissoesService.podeVerTccDaEquipe(
			usuario.id as string,
			Number(idTcc),
			Permissoes.TRABALHO_CONCLUSAO.VISUALIZAR_TODOS,
		);

		if (!liberado) {
			await this.exigirPropriedadeTcc(Number(idTcc), usuario.id as string);
		}

		const membros = await this.defesasService.listarMembrosExternosTcc(Number(idTcc));
		return { membros };
	}

	@Delete("externo/:id_tcc/:codigo_docente/:fase")
	@EscopoCurso({ tcc: ["params.id_tcc"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	async removerMembroExterno(
		@UsuarioAtual() usuario: UsuarioEntity,
		@Param("id_tcc") idTcc: string,
		@Param("codigo_docente") codigoDocente: string,
		@Param("fase", FasePipe) fase: number,
	) {
		await this.defesasService.removerMembroExterno(usuario.id as string, Number(idTcc), codigoDocente, fase);
		return { message: "Membro externo removido da banca com sucesso" };
	}
}
