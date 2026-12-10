/**
 * Tamanho máximo dos textos livres (SEG-11). As colunas são varchar sem limite: os valores
 * são folgados e ficam acima do maior valor gravado na produção em 10/12/2026 (título 189,
 * tema 2056, resumo 9819, seminário 3506, parecer 225, mensagem do convite 925).
 * Espelho no front: src/utils/limites-texto.ts.
 */
export const LIMITES_TEXTO = {
	titulo: 500,
	tema: 5000,
	resumo: 20000,
	seminario_andamento: 10000,
	comentarios_tcc: 10000,
	mensagem_envio: 5000,
} as const;
