import { UsuarioEntity } from "../database/entities";

/**
 * O token foi emitido na versão atual dos tokens do usuário, isto é, não foi revogado por um
 * logout. Tokens sem `tv` (emitidos antes da revogação existir) valem como versão 0.
 */
export function tokenDaVersaoAtual(payload: { tv?: number }, usuario: UsuarioEntity): boolean {
	return Number(payload.tv ?? 0) === Number(usuario.token_versao ?? 0);
}

/**
 * O token traz `exp` e `iat` numéricos (SEG-05): sem `exp` ele nunca venceria, e sem `iat` a
 * sessão não teria início. O `gerarToken` sempre emite os dois.
 */
export function tokenComValidade(payload: { exp?: unknown; iat?: unknown }): boolean {
	return Number.isFinite(payload.exp) && Number.isFinite(payload.iat);
}
