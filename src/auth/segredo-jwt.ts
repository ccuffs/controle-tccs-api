/**
 * Segredo dos tokens JWT, lido de `JWT_SECRET`. Sem a variável o servidor não sobe: um valor
 * padrão no código permitiria a qualquer um assinar tokens válidos para qualquer usuário.
 * É chamado na definição do AuthModule (em tempo de import): `main.ts` carrega o `.env` antes.
 */
export function segredoJwt(): string {
	const segredo = process.env.JWT_SECRET?.trim();
	if (!segredo || segredo.length < 32) {
		throw new Error(
			"JWT_SECRET ausente ou curto demais (mínimo de 32 caracteres): defina-o no .env antes de iniciar a API.",
		);
	}
	return segredo;
}
