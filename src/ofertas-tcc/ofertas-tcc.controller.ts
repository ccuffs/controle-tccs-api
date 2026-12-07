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
import { GruposGuard } from "../common/guards/grupos.guard";
import { marcosDaFase } from "../common/prazos-tcc";
import { CriarOfertaTccDto } from "./dto/criar-oferta-tcc.dto";
import { SalvarPrazosDto } from "./dto/salvar-prazos.dto";
import type { OfertaTccChave } from "./ofertas-tcc.repository";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { FiltrosOfertaTcc, OfertasTccService } from "./ofertas-tcc.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { UsuarioEntity } from "../database/entities";
import { PermissoesService } from "../permissoes/permissoes.service";

/** Chave da oferta nos parâmetros da rota (só dígitos; fase 1 ou 2). */
function chaveDaRota(ano: string, semestre: string, idCurso: string, fase: string): OfertaTccChave {
	if (![ano, semestre, idCurso, fase].every((v) => /^\d+$/.test(v)) || !["1", "2"].includes(fase)) {
		throw new HttpException({ message: "Dados inválidos: oferta." }, 400);
	}
	return { ano: Number(ano), semestre: Number(semestre), id_curso: Number(idCurso), fase: Number(fase) };
}

function inteiroOpcional(valor: string | undefined, campo: string): number | undefined {
	if (valor === undefined || valor === "") return undefined;
	if (!/^\d+$/.test(valor)) throw new HttpException({ message: `Dados inválidos: ${campo}.` }, 400);
	return Number(valor);
}

/**
 * Porta de src/resources/ofertas-tcc-resource.js (`/` e `/ultima`), mais o Calendário do semestre:
 * abrir e fechar oferta e os prazos de cada etapa (coordenação do curso e administrador).
 */
@Controller("ofertas-tcc")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class OfertasTccController {
	constructor(
		private readonly ofertasTccService: OfertasTccService,
		private readonly permissoesService: PermissoesService,
	) {}

	@Get()
	@EscopoCurso({ consultaPorCurso: true })
	@RequerPermissao(Permissoes.OFERTA_TCC.VISUALIZAR, Permissoes.OFERTA_TCC.VISUALIZAR_TODAS)
	async retornaTodasOfertasTcc(@Query() query: FiltrosOfertaTcc) {
		const ofertas = await this.ofertasTccService.obterTodasOfertasTcc(query);
		return { ofertas };
	}

	/**
	 * Última oferta até o período atual. `?id_curso=` limita ao curso; sem ele, usa o curso do
	 * usuário quando há um só vínculo em `usuario_curso` (senão, a última de qualquer curso).
	 */
	@Get("ultima")
	@EscopoCurso({ curso: ["query.id_curso"] })
	@RequerPermissao(Permissoes.OFERTA_TCC.VISUALIZAR, Permissoes.OFERTA_TCC.VISUALIZAR_TODAS)
	async buscarUltimaOfertaTcc(@Query("id_curso") idCursoQuery: string | undefined, @UsuarioAtual() usuario: UsuarioEntity) {
		let idCurso = idCursoQuery ? Number(idCursoQuery) : undefined;
		if (idCurso !== undefined && !Number.isInteger(idCurso)) {
			throw new HttpException({ message: "Dados inválidos: id_curso." }, 400);
		}
		if (idCurso === undefined) {
			const cursos = await this.permissoesService.cursosDoUsuario(usuario.id as string);
			if (cursos.length === 1) idCurso = cursos[0];
		}

		const ultimaOferta = await this.ofertasTccService.obterUltimaOfertaTcc(idCurso);

		if (!ultimaOferta) {
			throw new HttpException({ message: "Nenhuma oferta TCC encontrada" }, 404);
		}

		return ultimaOferta;
	}

	/** Prazos por etapa (marco) das ofertas; todos que veem a oferta veem os prazos. */
	@Get("prazos")
	@EscopoCurso({ consultaPorCurso: true })
	@RequerPermissao(Permissoes.OFERTA_TCC.VISUALIZAR, Permissoes.OFERTA_TCC.VISUALIZAR_TODAS)
	async listarPrazos(
		@Query("ano") ano: string | undefined,
		@Query("semestre") semestre: string | undefined,
		@Query("id_curso") idCurso: string | undefined,
		@Query("fase") fase: string | undefined,
	) {
		const prazos = await this.ofertasTccService.obterPrazos({
			ano: inteiroOpcional(ano, "ano"),
			semestre: inteiroOpcional(semestre, "semestre"),
			id_curso: inteiroOpcional(idCurso, "id_curso"),
			fase: inteiroOpcional(fase, "fase"),
		});
		return { prazos };
	}

	/** Abre a oferta (curso e fase) num período já cadastrado. */
	@Post()
	@EscopoCurso({ curso: ["body.id_curso"] })
	@HttpCode(HttpStatus.CREATED)
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.OFERTA_TCC.CRIAR)
	async criarOferta(@Body() dados: CriarOfertaTccDto) {
		const resultado = await this.ofertasTccService.criarOfertaTcc(dados);
		return { message: "Oferta TCC criada com sucesso", ...resultado };
	}

	/**
	 * Fecha a oferta: só sem TCCs e disponibilidades de banca. A janela de defesas, os prazos e as
	 * vagas (geral, áreas e temas) da oferta saem junto.
	 */
	@Delete(":ano/:semestre/:id_curso/:fase")
	@EscopoCurso({ curso: ["params.id_curso"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.OFERTA_TCC.DELETAR)
	async deletarOferta(
		@Param("ano") ano: string,
		@Param("semestre") semestre: string,
		@Param("id_curso") idCurso: string,
		@Param("fase") fase: string,
	) {
		await this.ofertasTccService.deletarOfertaTcc(chaveDaRota(ano, semestre, idCurso, fase));
		return { message: "Oferta TCC removida com sucesso" };
	}

	/** Substitui os prazos da oferta (`data_limite: null` remove o prazo do marco). */
	@Put(":ano/:semestre/:id_curso/:fase/prazos")
	@EscopoCurso({ curso: ["params.id_curso"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.OFERTA_TCC.EDITAR)
	async salvarPrazos(
		@Param("ano") ano: string,
		@Param("semestre") semestre: string,
		@Param("id_curso") idCurso: string,
		@Param("fase") fase: string,
		@Body() dados: SalvarPrazosDto,
	) {
		const chave = chaveDaRota(ano, semestre, idCurso, fase);
		const prazos = await this.ofertasTccService.salvarPrazos(chave, dados.prazos);
		return { message: "Prazos salvos com sucesso", prazos, marcos: marcosDaFase(chave.fase) };
	}
}
