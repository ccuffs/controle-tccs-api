import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Autor das escritas da requisição atual, usado para preencher "createdBy"/"updatedBy".
 *
 * O AuditoriaInterceptor abre um contexto por requisição com o login do usuário autenticado;
 * o hook afterPoolAcquire do Sequelize (database.module.ts) lê esse valor e o grava na variável
 * de sessão `app.usuario` da conexão, que o trigger registrar_autor_alteracao() consulta.
 */
interface ContextoAuditoria {
	usuario?: string;
}

/** Valor gravado quando a API escreve fora de uma requisição com usuário identificado. */
export const AUTOR_SISTEMA = "api:sistema";

export const armazenamentoAuditoria = new AsyncLocalStorage<ContextoAuditoria>();

/**
 * Define o autor das próximas escritas da requisição atual. Usado onde ainda não há `req.user`,
 * como no login, que provisiona o cadastro do próprio usuário.
 */
export function definirUsuarioAuditoria(usuario: string): void {
	const contexto = armazenamentoAuditoria.getStore();
	if (contexto) {
		contexto.usuario = usuario;
	}
}

export function usuarioAuditoriaAtual(): string | undefined {
	return armazenamentoAuditoria.getStore()?.usuario;
}
