import { HttpException, Injectable } from "@nestjs/common";
import { literal, Op } from "sequelize";
import { calcularProgresso, rotuloEtapa, rotuloFase } from "../common/etapas-tcc";
import { calcularAtrasosTcc, calcularPendenciasTcc } from "../common/pendencias-tcc";
import { type ContextoPrazos, PrazosTccService } from "../ofertas-tcc/prazos-tcc.service";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import { AcompanhamentoRepository } from "./acompanhamento.repository";
import { FiltrosAcompanhamentoDto } from "./dto/filtros-acompanhamento.dto";
import { aplicarDesde, periodoDesde } from "../common/periodo-desde";

interface DocenteResumo {
	/** id da linha em `orientacao` (para alterar/remover a orientação). */
	id_orientacao: number;
	codigo: string;
	nome: string;
}

interface OrientacaoJson {
	id: number;
	codigo_docente: string;
	orientador: boolean;
	docente?: { codigo?: string; nome?: string | null } | null;
}

interface ConviteJson {
	codigo_docente: string;
	fase: number;
	orientacao: boolean;
	data_feedback: string | Date | null;
	aceito: boolean;
}

interface DefesaJson {
	membro_banca: string;
	fase: number;
	avaliacao: number | null;
	orientador: boolean;
	data_defesa: string | Date | null;
}

interface TccJson {
	id: number;
	ano: number;
	semestre: number;
	id_curso: number;
	fase: number;
	matricula: string;
	tema: string | null;
	titulo: string | null;
	resumo: string | null;
	etapa: number | null;
	aprovado_projeto: boolean;
	aprovado_tcc: boolean;
	desistente_em?: string | Date | null;
	motivo_desistencia?: string | null;
	dicente?: { matricula?: string; nome?: string; email?: string | null } | null;
	orientacoes?: OrientacaoJson[];
	convites?: ConviteJson[];
	defesas?: DefesaJson[];
}

const LIMITE_PADRAO = 10;
const LIMITE_MAXIMO = 100;
/** Exportação: detalhes buscados em lotes, para não montar um IN gigante. */
const LOTE_EXPORTACAO = 500;

/**
 * Lista de acompanhamento das orientações (tela Orientações do coordenador e
 * Meus orientandos do docente): uma linha por TCC com etapa, progresso, orientador,
 * nota média e pendências calculadas no servidor.
 */
@Injectable()
export class AcompanhamentoService {
	constructor(
		private readonly acompanhamentoRepository: AcompanhamentoRepository,
		private readonly permissoesService: PermissoesService,
		private readonly prazosTccService: PrazosTccService,
	) {}

	async listar(filtros: FiltrosAcompanhamentoDto, idUsuario: string) {
		const { ids, codigoDocente } = await this.filtrarIds(filtros, idUsuario);

		const pagina = Math.max(parseInt(filtros.pagina || "1", 10) || 1, 1);
		const limite = Math.min(Math.max(parseInt(filtros.limite || String(LIMITE_PADRAO), 10) || LIMITE_PADRAO, 1), LIMITE_MAXIMO);

		const idsPagina = ids.slice((pagina - 1) * limite, pagina * limite);
		const itens = await this.montarItens(idsPagina);

		return {
			pagina,
			limite,
			total: ids.length,
			total_paginas: Math.max(Math.ceil(ids.length / limite), 1),
			codigo_docente: codigoDocente,
			itens,
		};
	}

	/** Todos os TCCs filtrados, sem paginação (exportação em planilha), na mesma ordem da tela. */
	async listarTodos(filtros: FiltrosAcompanhamentoDto, idUsuario: string) {
		const { ids } = await this.filtrarIds(filtros, idUsuario);
		const itens: Awaited<ReturnType<AcompanhamentoService["montarItens"]>> = [];
		for (let i = 0; i < ids.length; i += LOTE_EXPORTACAO) {
			itens.push(...(await this.montarItens(ids.slice(i, i + LOTE_EXPORTACAO))));
		}
		return itens;
	}

	/** Itens na ordem dos ids informados. */
	private async montarItens(ids: number[]) {
		const tccs = await this.acompanhamentoRepository.buscarDetalhes(ids);
		const porId = new Map(tccs.map((t) => [t.id, t]));
		const prazos = await this.prazosTccService.contexto(tccs);
		return ids
			.map((id) => porId.get(id))
			.filter((t): t is NonNullable<typeof t> => Boolean(t))
			.map((t) => this.montarItem(t.toJSON() as TccJson, prazos));
	}

	/** IDs ordenados dos TCCs que atendem aos filtros, já no escopo de quem pede. */
	private async filtrarIds(filtros: FiltrosAcompanhamentoDto, idUsuario: string) {
		const { codigoDocente, cursos } = await this.resolverEscopo(filtros.codigo_docente, idUsuario);

		const where: Record<string | symbol, unknown> = {};
		if (filtros.id_curso) where.id_curso = parseInt(filtros.id_curso, 10);
		if (cursos) {
			// Coordenação: sempre limitada aos próprios cursos (curso pedido fora deles não retorna nada).
			const pedido = filtros.id_curso ? parseInt(filtros.id_curso, 10) : null;
			where.id_curso = pedido !== null ? (cursos.includes(pedido) ? pedido : []) : cursos;
		}
		if (filtros.ano) where.ano = parseInt(filtros.ano, 10);
		if (filtros.semestre) where.semestre = parseInt(filtros.semestre, 10);
		aplicarDesde(where, periodoDesde(filtros.desde_ano, filtros.desde_semestre));
		if (filtros.fase) where.fase = parseInt(filtros.fase, 10);
		const extras: unknown[] = [];
		if (filtros.com_orientador === "true") {
			extras.push(
				literal('EXISTS (SELECT 1 FROM "public"."orientacao" o WHERE o.id_tcc = "TrabalhoConclusao"."id" AND o.orientador = true)'),
			);
		}
		if (filtros.sem_defesa === "true") {
			extras.push(
				literal(
					'NOT EXISTS (SELECT 1 FROM "public"."defesa" d WHERE d.id_tcc = "TrabalhoConclusao"."id" AND d.fase = "TrabalhoConclusao"."fase" AND d.data_defesa IS NOT NULL)',
				),
			);
		}
		// Situação: ativos (sem desistência), desistentes ou todos (padrão).
		if (filtros.situacao === "ativos") where.desistente_em = null;
		if (filtros.situacao === "desistentes") where.desistente_em = { [Op.ne]: null };
		if (extras.length) where[Op.and] = [...((where[Op.and] as unknown[] | undefined) ?? []), ...extras];

		if (codigoDocente) {
			where.id = await this.acompanhamentoRepository.buscarIdsTccsDoDocente(codigoDocente);
		}

		const ids = await this.acompanhamentoRepository.buscarIdsOrdenados(where, filtros.q);
		return { ids, codigoDocente };
	}

	/**
	 * Quem não pode ver todas as orientações só enxerga os TCCs do próprio docente. Quem pode
	 * (coordenação) fica nos próprios cursos; só o administrador vê todos. A lista dos próprios
	 * orientandos (perfil Orientador de quem também coordena) não é limitada por curso.
	 */
	private async resolverEscopo(
		codigoInformado: string | undefined,
		idUsuario: string,
	): Promise<{ codigoDocente: string | undefined; cursos: number[] | null }> {
		const permissoes = await this.permissoesService.buscarPermissoesDoUsuario(idUsuario);
		const veTodas = permissoes.some((p) => p.id === Permissoes.ORIENTACAO.VISUALIZAR_TODAS);
		const docente = await this.acompanhamentoRepository.buscarDocentePorUsuario(idUsuario);

		if (veTodas) {
			const codigoDocente = codigoInformado || undefined;
			const proprios = Boolean(codigoDocente && docente && codigoDocente === docente.codigo);
			return { codigoDocente, cursos: proprios ? null : await this.permissoesService.cursosDoEscopo(idUsuario) };
		}

		if (!docente) {
			throw new HttpException({ message: "Usuário não está vinculado a um docente" }, 403);
		}
		return { codigoDocente: docente.codigo, cursos: null };
	}

	private montarItem(t: TccJson, prazos: ContextoPrazos) {
		const fase = Number(t.fase);
		const etapa = t.etapa === null || t.etapa === undefined ? 0 : Number(t.etapa);
		const aprovado = fase === 2 ? Boolean(t.aprovado_tcc) : Boolean(t.aprovado_projeto);
		const desistente = Boolean(t.desistente_em);

		const orientacoes = t.orientacoes || [];
		const paraDocente = (o: OrientacaoJson): DocenteResumo => ({
			id_orientacao: o.id,
			codigo: o.docente?.codigo || o.codigo_docente,
			nome: o.docente?.nome || o.codigo_docente,
		});
		const linhaOrientador = orientacoes.find((o) => o.orientador);
		const orientador = linhaOrientador ? paraDocente(linhaOrientador) : null;
		const coorientadores = orientacoes.filter((o) => !o.orientador).map(paraDocente);

		const defesasFase = (t.defesas || []).filter((d) => Number(d.fase) === fase);
		const notas = defesasFase
			.map((d) => d.avaliacao)
			.filter((n): n is number => n !== null && n !== undefined)
			.map(Number);
		const notaMedia = notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10 : null;

		// Prazos do Calendário do semestre: só TCCs do período atual, ainda não aprovados.
		const { atrasos, proximo_prazo } = calcularAtrasosTcc({
			fase,
			etapa,
			temOrientador: Boolean(orientador),
			convites: t.convites || [],
			defesas: t.defesas || [],
			tema: t.tema,
			titulo: t.titulo,
			resumo: t.resumo,
			aprovado,
			prazos: prazos.prazosDe(t),
			periodoAtual: prazos.periodoAtual(t),
			hoje: prazos.hoje,
			desistente,
		});

		return {
			id_tcc: t.id,
			matricula: String(t.dicente?.matricula || t.matricula || ""),
			nome: t.dicente?.nome || "",
			email: t.dicente?.email || null,
			id_curso: t.id_curso,
			ano: t.ano,
			semestre: t.semestre,
			periodo: `${t.ano}/${t.semestre}`,
			fase,
			fase_label: rotuloFase(fase),
			etapa,
			etapa_label: rotuloEtapa(etapa, fase),
			progresso: calcularProgresso(fase, etapa, aprovado),
			aprovado,
			desistente,
			desistente_em: t.desistente_em ?? null,
			motivo_desistencia: t.motivo_desistencia ?? null,
			tema: t.tema || null,
			titulo: t.titulo || null,
			resumo: t.resumo || null,
			orientador,
			coorientadores,
			nota_media: notaMedia,
			pendencias: calcularPendenciasTcc({
				fase,
				etapa,
				temOrientador: Boolean(orientador),
				convites: t.convites || [],
				defesas: t.defesas || [],
				desistente,
			}),
			atrasos,
			proximo_prazo,
		};
	}
}
