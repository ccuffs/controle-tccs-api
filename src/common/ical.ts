/**
 * Gerador mínimo de calendário iCalendar (RFC 5545), sem dependências, para exportar a agenda
 * de defesas (Google Agenda, Outlook, Thunderbird etc.).
 *
 * As defesas guardam o horário local "como se fosse UTC" (ex.: 14:00 em Chapecó é gravado
 * 14:00Z). Por isso o horário sai como hora local de America/Sao_Paulo, sem conversão.
 */

/**
 * Exportação em iCalendar desligada por enquanto: só responde com AGENDA_ICS=true no .env.
 * Sem isso, `?formato=ics` responde 404, como se não existisse.
 */
export function icsHabilitado(): boolean {
	return process.env.AGENDA_ICS?.trim().toLowerCase() === "true";
}

/** Duração presumida de uma defesa, em minutos (a defesa não tem horário de término no banco). */
export const DURACAO_DEFESA_MIN = 60;

const FUSO = "America/Sao_Paulo";

/** Sem horário de verão desde 2019: deslocamento fixo de −03:00. */
const VTIMEZONE = [
	"BEGIN:VTIMEZONE",
	`TZID:${FUSO}`,
	"BEGIN:STANDARD",
	"DTSTART:19700101T000000",
	"TZOFFSETFROM:-0300",
	"TZOFFSETTO:-0300",
	"TZNAME:-03",
	"END:STANDARD",
	"END:VTIMEZONE",
];

export interface EventoCalendario {
	/** Identificador estável: remarcar a defesa atualiza o evento em vez de duplicá-lo. */
	uid: string;
	/** Data AAAA-MM-DD e hora HH:MM, no horário local. */
	data: string;
	hora: string;
	duracaoMin?: number;
	titulo: string;
	local?: string | null;
	descricao?: string;
}

/**
 * Escapa texto de propriedade (barra invertida, ponto e vírgula, vírgula e quebras de linha). Um `\r`
 * sozinho também vira `\n` e os demais caracteres de controle saem: no texto cru, encerrariam a linha
 * e permitiriam injetar propriedades ou eventos no calendário (o título vem do discente).
 */
function escaparTexto(valor: string): string {
	return valor
		.replace(/\\/g, "\\\\")
		.replace(/;/g, "\\;")
		.replace(/,/g, "\\,")
		.replace(/\r\n|\r|\n/g, "\\n")
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}

/** Quebra linhas com mais de 75 octetos (continuação começa com espaço), sem partir caracteres. */
function dobrarLinha(linha: string): string {
	const partes: string[] = [];
	let atual = "";
	let bytes = 0;
	for (const ch of linha) {
		const tamanho = Buffer.byteLength(ch, "utf8");
		const limite = partes.length === 0 ? 75 : 74; // a continuação já tem o espaço inicial
		if (bytes + tamanho > limite) {
			partes.push(atual);
			atual = "";
			bytes = 0;
		}
		atual += ch;
		bytes += tamanho;
	}
	partes.push(atual);
	return partes.join("\r\n ");
}

/** "2026-12-03" + "14:00" (+ minutos) → "20261203T140000", sem fuso. */
function dataHoraLocal(data: string, hora: string, somarMin = 0): string {
	const [ano, mes, dia] = data.split("-").map(Number);
	const [h, m] = hora.split(":").map(Number);
	// Aritmética em UTC só para somar minutos sem depender do fuso do servidor.
	const d = new Date(Date.UTC(ano ?? 1970, (mes ?? 1) - 1, dia ?? 1, h ?? 0, (m ?? 0) + somarMin));
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}00`;
}

function carimboUtc(agora: Date): string {
	return agora.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Monta o arquivo .ics com os eventos informados. */
export function gerarIcs(nomeCalendario: string, eventos: EventoCalendario[], agora = new Date()): string {
	const linhas = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//UFFS//Controle de TCCs//PT-BR",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		`X-WR-CALNAME:${escaparTexto(nomeCalendario)}`,
		`X-WR-TIMEZONE:${FUSO}`,
		...VTIMEZONE,
	];
	const carimbo = carimboUtc(agora);
	for (const e of eventos) {
		linhas.push(
			"BEGIN:VEVENT",
			`UID:${e.uid}`,
			`DTSTAMP:${carimbo}`,
			`DTSTART;TZID=${FUSO}:${dataHoraLocal(e.data, e.hora)}`,
			`DTEND;TZID=${FUSO}:${dataHoraLocal(e.data, e.hora, e.duracaoMin ?? DURACAO_DEFESA_MIN)}`,
			`SUMMARY:${escaparTexto(e.titulo)}`,
		);
		if (e.local) linhas.push(`LOCATION:${escaparTexto(e.local)}`);
		if (e.descricao) linhas.push(`DESCRIPTION:${escaparTexto(e.descricao)}`);
		linhas.push("END:VEVENT");
	}
	linhas.push("END:VCALENDAR");
	return linhas.map(dobrarLinha).join("\r\n") + "\r\n";
}
