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
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { UsuarioEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { AcompanhamentoService } from "./acompanhamento.service";
import { AtualizarOrientacaoDto } from "./dto/atualizar-orientacao.dto";
import { CriarOrientacaoDto } from "./dto/criar-orientacao.dto";
import { FiltrosAcompanhamentoDto } from "./dto/filtros-acompanhamento.dto";
import { FiltrosOrientacoes } from "./orientacoes.repository";
import { OrientacoesService } from "./orientacoes.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { arquivoCsv, dataCsv, dataEventoCsv } from "../common/csv";

/** Porta de src/resources/orientacoes-resource.js + src/services/orientacao-service.js. */
@Controller("orientacoes")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class OrientacoesController {
	constructor(
		private readonly orientacoesService: OrientacoesService,
		private readonly acompanhamentoService: AcompanhamentoService,
	) {}

	/** Tabela de acompanhamento (Orientações / Meus orientandos), paginada e filtrada no servidor. */
	@Get("acompanhamento")
	@RequerPermissao(Permissoes.ORIENTACAO.VISUALIZAR, Permissoes.ORIENTACAO.VISUALIZAR_TODAS)
	async listarAcompanhamento(@Query() query: FiltrosAcompanhamentoDto, @UsuarioAtual() usuario: UsuarioEntity) {
		if (query.formato !== "csv") return this.acompanhamentoService.listar(query, usuario.id as string);
		const itens = await this.acompanhamentoService.listarTodos(query, usuario.id as string);
		const periodo = query.ano && query.semestre ? `-${query.ano}-${query.semestre}` : "";
		return arquivoCsv(
			`orientacoes${periodo}.csv`,
			[
				"Período",
				"Fase",
				"Matrícula",
				"Discente",
				"E-mail",
				"Etapa",
				"Progresso (%)",
				"Aprovado",
				"Desistente",
				"Orientador",
				"Coorientadores",
				"Tema",
				"Título",
				"Nota média",
				"Pendências",
				"Etapas atrasadas",
			],
			itens.map((i) => [
				i.periodo,
				i.fase_label,
				i.matricula,
				i.nome,
				i.email,
				i.etapa_label,
				i.progresso,
				i.aprovado,
				i.desistente ? dataEventoCsv(i.desistente_em) : "",
				i.orientador?.nome ?? "",
				i.coorientadores.map((c) => c.nome).join(", "),
				i.tema,
				i.titulo,
				i.nota_media,
				i.pendencias.map((p) => p.descricao).join(", "),
				i.atrasos.map((a) => `${a.rotulo} (prazo ${dataCsv(a.data_limite)})`).join(", "),
			]),
		);
	}

	/**
	 * Lista geral de orientações (com nome, e-mail e matrícula dos discentes): só coordenação e
	 * administrador. Orientador e banca usam o acompanhamento, que já filtra os próprios TCCs.
	 */
	@Get()
	@EscopoCurso({ tcc: ["query.id_tcc"], consultaPorCurso: true })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.ORIENTACAO.VISUALIZAR, Permissoes.ORIENTACAO.VISUALIZAR_TODAS)
	async retornaTodasOrientacoes(@Query() query: FiltrosOrientacoes) {
		const orientacoes = await this.orientacoesService.obterTodasOrientacoes(query);
		return { orientacoes };
	}

	/**
	 * Só a coordenação e o administrador: quem cria a orientação vira orientador do TCC e passa a
	 * ver e alterar tudo dele. A permissão ORIENTACAO.CRIAR sozinha dependeria de `grupo_permissao`.
	 */
	@Post()
	@EscopoCurso({ tcc: ["body.formData.id_tcc"] })
	@HttpCode(HttpStatus.CREATED)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.ORIENTACAO.CRIAR)
	async criaOrientacao(@Body("formData") formData: CriarOrientacaoDto) {
		const orientacao = await this.orientacoesService.criarOrientacao(formData);
		return { message: "Orientação criada com sucesso", id: orientacao.id };
	}

	/**
	 * Só a coordenação e o administrador: o DTO troca docente e TCC da orientação, e o orientador
	 * (que tem ORIENTACAO.EDITAR) poderia se colocar como orientador de qualquer TCC.
	 */
	@Put()
	@EscopoCurso({ orientacao: ["body.formData.id"], tcc: ["body.formData.id_tcc"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.ORIENTACAO.EDITAR)
	async atualizaOrientacao(@Body("formData") formData: AtualizarOrientacaoDto) {
		await this.orientacoesService.atualizarOrientacao(formData);
		return { message: "Orientação atualizada com sucesso" };
	}

	@Delete(":id")
	@EscopoCurso({ orientacao: ["params.id"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.ORIENTACAO.DELETAR)
	async deletaOrientacaoPorId(@Param("id") id: string) {
		const sucesso = await this.orientacoesService.deletarOrientacao(Number(id));

		if (!sucesso) {
			throw new HttpException({ message: "Orientação não encontrada" }, 404);
		}

		return { message: "Orientação deletada com sucesso" };
	}
}
