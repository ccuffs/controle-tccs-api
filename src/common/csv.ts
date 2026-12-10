import { StreamableFile } from "@nestjs/common";

/**
 * Planilhas CSV para o Excel em português: BOM UTF-8 (acentos), separador ";", linhas CRLF,
 * vírgula decimal e datas dd/mm/aaaa. Texto que começa com = + - @ (ou tabulação/CR) ganha um
 * apóstrofo na frente, para a planilha não o executar como fórmula (injeção de fórmula).
 */
export type ValorCsv = string | number | boolean | null | undefined;

const INICIO_DE_FORMULA = /^[=+\-@\t\r]/;

function celula(valor: ValorCsv): string {
	if (valor === null || valor === undefined) return "";
	let texto: string;
	if (typeof valor === "number") texto = Number.isFinite(valor) ? String(valor).replace(".", ",") : "";
	else if (typeof valor === "boolean") texto = valor ? "Sim" : "Não";
	else texto = INICIO_DE_FORMULA.test(valor) ? `'${valor}` : valor;
	return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export function gerarCsv(cabecalho: string[], linhas: ValorCsv[][]): string {
	return "﻿" + [cabecalho, ...linhas].map((linha) => linha.map(celula).join(";")).join("\r\n") + "\r\n";
}

/**
 * "2026-12-03" (ou ISO completo) → "03/12/2026". Só para datas puras e datas de parede (ex.: a data
 * da defesa, gravada como UTC): corta o ISO sem converter. Para carimbos (timestamptz), use dataEventoCsv.
 */
export function dataCsv(iso: string | Date | null | undefined): string {
	if (!iso) return "";
	const texto = iso instanceof Date ? iso.toISOString() : String(iso);
	const [ano, mes, dia] = texto.slice(0, 10).split("-");
	return ano && mes && dia ? `${dia}/${mes}/${ano}` : texto;
}

const FORMATO_DATA_CHAPECO = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Carimbo (timestamptz) → "dd/mm/aaaa" no fuso de Chapecó: 22 h de 09/12 continua 09/12. */
export function dataEventoCsv(valor: string | Date | null | undefined): string {
	if (!valor) return "";
	const data = valor instanceof Date ? valor : new Date(valor);
	return Number.isNaN(data.getTime()) ? "" : FORMATO_DATA_CHAPECO.format(data);
}

/** Resposta de download (Content-Type e Content-Disposition) com o CSV. */
export function arquivoCsv(nomeArquivo: string, cabecalho: string[], linhas: ValorCsv[][]): StreamableFile {
	return new StreamableFile(Buffer.from(gerarCsv(cabecalho, linhas), "utf8"), {
		type: "text/csv; charset=utf-8",
		disposition: `attachment; filename="${nomeArquivo.replace(/[^\w.-]/g, "_")}"`,
	});
}
