/**
 * Grafia de nomes próprios: "SOPHIA SILVEIRA MARQUES" → "Sophia Silveira Marques",
 * "JOÃO DA SILVA" → "João da Silva", "ANGEMYDELSON SAINT-BERT" → "Angemydelson Saint-Bert".
 * Também usada nos títulos de TCC das declarações.
 *
 * A migration 20261202000001-dicente-nome-proprio.js tem uma cópia em JS
 * (src/migrations/helpers/nome-proprio.js): mantenha as duas iguais.
 */

/** Partículas/preposições que permanecem em minúsculas (exceto no início). */
const PARTICULAS_PT = new Set([
	"a", "as", "o", "os", "e",
	"de", "da", "do", "das", "dos",
	"em", "na", "no", "nas", "nos",
	"para", "com", "por", "sob", "sobre",
	"entre", "sem", "ao", "aos", "à", "às",
	"pela", "pelo", "pelas", "pelos",
]);

function capitalizarPalavra(palavra: string): string {
	return palavra
		.split("-")
		.map((parte) => {
			if (!parte) return parte;
			const idxApostrofe = parte.search(/['’]/);
			if (idxApostrofe >= 0 && idxApostrofe < parte.length - 1) {
				// Os dois lados do apóstrofo capitalizam: D'Ávila, Sant'Anna, O'Brien (o caractere ' ou ’ é mantido).
				const prefixo = parte.slice(0, idxApostrofe + 1);
				const resto = parte.slice(idxApostrofe + 1);
				const capitalizar = (t: string) => t.charAt(0).toLocaleUpperCase("pt-BR") + t.slice(1).toLocaleLowerCase("pt-BR");
				return capitalizar(prefixo) + capitalizar(resto);
			}
			return parte.charAt(0).toLocaleUpperCase("pt-BR") + parte.slice(1).toLocaleLowerCase("pt-BR");
		})
		.join("-");
}

export function formatarNomeProprio(texto: string): string;
export function formatarNomeProprio(texto: string | null | undefined): string | null | undefined;
export function formatarNomeProprio(texto: string | null | undefined): string | null | undefined {
	if (!texto?.trim()) return texto;

	return texto
		.trim()
		.split(/\s+/)
		.map((palavra, index) => {
			const lower = palavra.toLocaleLowerCase("pt-BR");
			if (index > 0 && PARTICULAS_PT.has(lower)) return lower;
			return capitalizarPalavra(palavra);
		})
		.join(" ");
}
