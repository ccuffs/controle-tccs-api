import { ETAPA_CONVITE_BANCA } from "./etapas-tcc";
import { marcosDaFase } from "./prazos-tcc";

export interface PendenciaTcc {
	codigo: "SEM_CONVITE_ORIENTACAO" | "SEM_CONVITE_BANCA" | "CONVITE_BANCA_INCOMPLETO";
	descricao: string;
}

export interface ConvitePendencia {
	codigo_docente: string;
	fase: number;
	orientacao: boolean;
	data_feedback: string | Date | null;
	aceito: boolean;
}

export interface DefesaPendencia {
	membro_banca: string;
	fase: number;
	orientador: boolean;
	/** Só usado no cálculo de atrasos (marco de agendamento da defesa). */
	data_defesa?: string | Date | null;
}

interface DadosPendencia {
	fase: number;
	etapa: number;
	temOrientador: boolean;
	convites: ConvitePendencia[];
	/** Linhas de defesa do TCC (qualquer fase; só as da fase atual contam). */
	defesas: DefesaPendencia[];
	/** TCC marcado como desistente (src/common/desistencia.ts): sem pendências, atrasos nem próximo prazo. */
	desistente?: boolean;
}

const recusado = (c: ConvitePendencia) => c.data_feedback !== null && c.data_feedback !== undefined && !c.aceito;

/** Convite de orientação pendente ou aceito (o recusado não conta). */
export function temConviteOrientacaoValido(convites: ConvitePendencia[]): boolean {
	return convites.some((c) => c.orientacao && !recusado(c));
}

/** Membros da banca da fase: convites de banca não recusados mais os já incluídos na defesa. */
export function membrosBancaValidos(fase: number, convites: ConvitePendencia[], defesas: DefesaPendencia[]): Set<string> {
	const membros = new Set(
		convites.filter((c) => !c.orientacao && Number(c.fase) === fase && !recusado(c)).map((c) => c.codigo_docente),
	);
	for (const d of defesas) if (Number(d.fase) === fase && !d.orientador) membros.add(d.membro_banca);
	return membros;
}

/**
 * Pendências de um TCC, usadas no acompanhamento de orientações e no
 * "Requer atenção" do dashboard:
 * - SEM_CONVITE_ORIENTACAO: sem orientador e sem convite de orientação válido (pendente ou aceito);
 * - SEM_CONVITE_BANCA / CONVITE_BANCA_INCOMPLETO: com orientador, a partir da etapa de convite
 *   da banca da fase, com 0 ou 1 convite de banca válido. Membros já incluídos na defesa contam.
 */
export function calcularPendenciasTcc({ fase, etapa, temOrientador, convites, defesas, desistente }: DadosPendencia): PendenciaTcc[] {
	if (desistente) return [];
	if (!temOrientador) {
		return temConviteOrientacaoValido(convites)
			? []
			: [{ codigo: "SEM_CONVITE_ORIENTACAO", descricao: "Sem convite de orientação" }];
	}

	const etapaConvite = ETAPA_CONVITE_BANCA[fase];
	if (etapaConvite === undefined || etapa < etapaConvite) return [];

	const membros = membrosBancaValidos(fase, convites, defesas);

	if (membros.size === 0) return [{ codigo: "SEM_CONVITE_BANCA", descricao: "Sem convite de banca" }];
	if (membros.size === 1) return [{ codigo: "CONVITE_BANCA_INCOMPLETO", descricao: "Falta 1 convite de banca" }];
	return [];
}

/** Prazo cadastrado de um marco da oferta (AAAA-MM-DD). */
export interface PrazoMarco {
	marco: string;
	data_limite: string;
}

export interface PrazoTcc {
	marco: string;
	rotulo: string;
	data_limite: string;
}

export interface DadosAtraso extends DadosPendencia {
	tema: string | null;
	titulo: string | null;
	resumo: string | null;
	aprovado: boolean;
	/** Prazos da oferta do TCC. */
	prazos: PrazoMarco[];
	/** O TCC é do período letivo atual (os de períodos anteriores não acusam atraso). */
	periodoAtual: boolean;
	/** Hoje, AAAA-MM-DD (src/common/prazos-tcc.ts → hojeIso). */
	hoje: string;
}

const preenchido = (v: string | null) => Boolean(v && v.trim());

/**
 * O marco foi cumprido? (sem registro próprio de entrega, a "entrega final" só se cumpre com a
 * aprovação, e TCCs aprovados não chegam a ser avaliados aqui).
 */
export function marcoCumprido(marco: string, d: DadosAtraso): boolean {
	switch (marco) {
		case "CONVITE_ORIENTADOR":
			return d.temOrientador || temConviteOrientacaoValido(d.convites);
		case "TEMA_TITULO_RESUMO":
			return (preenchido(d.tema) && preenchido(d.titulo) && preenchido(d.resumo)) || d.etapa >= (ETAPA_CONVITE_BANCA[1] ?? 4);
		case "SEMINARIO":
			return d.etapa >= (ETAPA_CONVITE_BANCA[2] ?? 7);
		case "CONVITE_BANCA":
			return membrosBancaValidos(d.fase, d.convites, d.defesas).size >= 2;
		case "AGENDAMENTO_DEFESA":
			return d.defesas.some((x) => Number(x.fase) === d.fase && x.data_defesa !== null && x.data_defesa !== undefined);
		case "ENTREGA_FINAL":
			return d.aprovado;
		default:
			return true;
	}
}

/** Situação de um marco da fase do TCC (jornada do discente: GET /trabalho-conclusao/:id/prazos). */
export interface MarcoTcc {
	marco: string;
	rotulo: string;
	/** Prazo cadastrado na oferta (AAAA-MM-DD); null sem prazo ou fora do período atual. */
	data_limite: string | null;
	/** Cumprido pela evidência (marcoCumprido) ou pela aprovação da fase. */
	cumprido: boolean;
	/** Prazo vencido sem o marco cumprido (só no período atual, antes da aprovação). */
	atrasado: boolean;
}

/**
 * Todos os marcos da fase, com prazo, cumprimento e atraso, e o próximo prazo ainda em aberto.
 * É a mesma regra do acompanhamento e do dashboard (calcularAtrasosTcc deriva daqui).
 */
export function calcularMarcosTcc(d: DadosAtraso): { marcos: MarcoTcc[]; proximo_prazo: PrazoTcc | null } {
	const porMarco = new Map(d.prazos.map((p) => [p.marco, p.data_limite]));
	const marcos = marcosDaFase(d.fase).map((m): MarcoTcc => {
		const data = porMarco.get(m.marco) ?? null;
		const cumprido = d.aprovado || marcoCumprido(m.marco, d);
		const atrasado = Boolean(d.periodoAtual && !d.aprovado && !d.desistente && data && d.hoje > data && !cumprido);
		return { marco: m.marco, rotulo: m.rotulo, data_limite: data, cumprido, atrasado };
	});
	const futuros = d.periodoAtual && !d.desistente
		? marcos
				.filter((m): m is MarcoTcc & { data_limite: string } => Boolean(m.data_limite && !m.cumprido && !m.atrasado))
				.map(({ marco, rotulo, data_limite }) => ({ marco, rotulo, data_limite }))
				.sort((a, b) => a.data_limite.localeCompare(b.data_limite))
		: [];
	return { marcos, proximo_prazo: futuros[0] ?? null };
}

/**
 * Etapas atrasadas (prazo vencido e marco não cumprido) e o próximo prazo ainda em aberto.
 * Só para TCCs do período atual que ainda não foram aprovados. Nada é bloqueado por isso.
 */
export function calcularAtrasosTcc(d: DadosAtraso): { atrasos: PrazoTcc[]; proximo_prazo: PrazoTcc | null } {
	if (!d.periodoAtual || d.aprovado || d.desistente || d.prazos.length === 0) return { atrasos: [], proximo_prazo: null };
	const { marcos, proximo_prazo } = calcularMarcosTcc(d);
	const atrasos = marcos
		.filter((m): m is MarcoTcc & { data_limite: string } => m.atrasado && Boolean(m.data_limite))
		.map(({ marco, rotulo, data_limite }) => ({ marco, rotulo, data_limite }));
	return { atrasos, proximo_prazo };
}
