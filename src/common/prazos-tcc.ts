/**
 * Marcos (etapas com prazo) de cada fase do TCC, cadastrados por oferta no Calendário do semestre
 * (tabela `prazo_etapa_tcc`). Os prazos só sinalizam atraso; nenhuma ação é bloqueada por eles.
 * Espelho no front: src/utils/prazos.ts.
 */
export type MarcoPrazo =
	| "CONVITE_ORIENTADOR"
	| "TEMA_TITULO_RESUMO"
	| "CONVITE_BANCA"
	| "AGENDAMENTO_DEFESA"
	| "SEMINARIO"
	| "ENTREGA_FINAL";

export interface DefinicaoMarco {
	marco: MarcoPrazo;
	rotulo: string;
}

/** Marcos de cada fase, na ordem da jornada. */
export const MARCOS_POR_FASE: Record<1 | 2, DefinicaoMarco[]> = {
	1: [
		{ marco: "CONVITE_ORIENTADOR", rotulo: "Convite ao orientador" },
		{ marco: "TEMA_TITULO_RESUMO", rotulo: "Tema, título e resumo" },
		{ marco: "CONVITE_BANCA", rotulo: "Convite da banca do projeto" },
		{ marco: "AGENDAMENTO_DEFESA", rotulo: "Agendamento da defesa do projeto" },
		{ marco: "ENTREGA_FINAL", rotulo: "Entrega da versão final do projeto" },
	],
	2: [
		{ marco: "SEMINARIO", rotulo: "Seminário de andamento" },
		{ marco: "CONVITE_BANCA", rotulo: "Convite da banca final" },
		{ marco: "AGENDAMENTO_DEFESA", rotulo: "Agendamento da defesa final" },
		{ marco: "ENTREGA_FINAL", rotulo: "Entrega da versão final do TCC" },
	],
};

export function marcosDaFase(fase: number): DefinicaoMarco[] {
	return MARCOS_POR_FASE[fase === 2 ? 2 : 1];
}

export function rotuloMarco(fase: number, marco: string): string {
	return marcosDaFase(fase).find((m) => m.marco === marco)?.rotulo ?? marco;
}

/** Data de hoje (AAAA-MM-DD) no fuso de Chapecó, para comparar com os prazos (DATEONLY). */
export function hojeIso(agora = new Date()): string {
	return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}
