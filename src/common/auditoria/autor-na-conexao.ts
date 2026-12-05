import type { Sequelize } from "sequelize";
import { AUTOR_SISTEMA, usuarioAuditoriaAtual } from "./contexto-auditoria";

interface ConexaoPg {
	query(texto: string, valores: unknown[]): Promise<unknown>;
	__autorAuditoria?: string;
}

/**
 * Hook afterPoolAcquire do Sequelize: grava o autor da requisição atual na variável de sessão
 * `app.usuario` da conexão que acabou de sair do pool, antes de qualquer query (inclusive do
 * BEGIN de uma transação). Toda saída do pool regrava o valor quando ele muda, então o autor de
 * uma requisição não vaza para a seguinte. O valor fica guardado na conexão para evitar uma ida
 * ao banco quando ele não muda.
 *
 * Se o set_config falhar, a conexão é descartada: devolvê-la ao pool manteria o autor anterior
 * na sessão, e o Sequelize não a libera sozinho quando um hook de aquisição lança erro.
 */
export async function gravarAutorNaConexao(this: Sequelize, conexao: unknown): Promise<void> {
	const pg = conexao as ConexaoPg;
	const autor = usuarioAuditoriaAtual() ?? AUTOR_SISTEMA;

	if (pg.__autorAuditoria === autor) {
		return;
	}

	try {
		await pg.query("SELECT set_config('app.usuario', $1, false)", [autor]);
		pg.__autorAuditoria = autor;
	} catch (erro) {
		const gerenciador = (this as unknown as { connectionManager: { pool: { destroy(c: unknown): void } } })
			.connectionManager;
		gerenciador.pool.destroy(conexao);
		throw erro;
	}
}
