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

/**
 * "AAAA-MM-DD" de uma coluna DATE (ex.: ano_semestre.inicio/fim). O Sequelize devolve um Date
 * mesmo em consultas `raw`, e `String(date)` vira "Mon Aug 10 2026 …", não "2026-08-10".
 * As datas são gravadas como meia-noite em UTC, então vale a parte UTC.
 */
export function dataIso(valor: unknown): string {
	if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? "" : valor.toISOString().slice(0, 10);
	return String(valor ?? "").slice(0, 10);
}

/**
 * Agora como hora de parede de Chapecó, "AAAA-MM-DDTHH:MM". Os horários de defesa e de
 * disponibilidade são gravados como hora de parede em UTC ("15:00" → 15:00Z): compare o texto
 * `data_defesa.toISOString().slice(0, 16)` (ou `${data}T${hora}`) com este valor.
 * Espelho no front: src/utils/prazos.ts.
 */
export function agoraParede(agora = new Date()): string {
	const partes = Object.fromEntries(
		new Intl.DateTimeFormat("en-CA", {
			timeZone: "America/Sao_Paulo",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		})
			.formatToParts(agora)
			.map((p) => [p.type, p.value]),
	);
	return `${partes.year}-${partes.month}-${partes.day}T${partes.hour}:${partes.minute}`;
}
