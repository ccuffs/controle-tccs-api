"use strict";

/**
 * Cópia em JS de src/common/nome-proprio.ts (as migrations não importam TypeScript):
 * mantenha as duas iguais. "SOPHIA SILVEIRA MARQUES" → "Sophia Silveira Marques".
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

function capitalizarPalavra(palavra) {
	return palavra
		.split("-")
		.map((parte) => {
			if (!parte) return parte;
			const idxApostrofe = parte.search(/['’]/);
			if (idxApostrofe >= 0 && idxApostrofe < parte.length - 1) {
				// Os dois lados do apóstrofo capitalizam: D'Ávila, Sant'Anna, O'Brien (o caractere ' ou ’ é mantido).
				const prefixo = parte.slice(0, idxApostrofe + 1);
				const resto = parte.slice(idxApostrofe + 1);
				const capitalizar = (t) => t.charAt(0).toLocaleUpperCase("pt-BR") + t.slice(1).toLocaleLowerCase("pt-BR");
				return capitalizar(prefixo) + capitalizar(resto);
			}
			return parte.charAt(0).toLocaleUpperCase("pt-BR") + parte.slice(1).toLocaleLowerCase("pt-BR");
		})
		.join("-");
}

function formatarNomeProprio(texto) {
	if (!texto || !texto.trim()) return texto;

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

module.exports = { formatarNomeProprio };
