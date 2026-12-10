import { Injectable, Logger } from "@nestjs/common";
import * as ldap from "ldapjs";

export interface EntradaLdap {
	uid: string | null;
	cn: string | null;
	mail: string | null;
	uffsEmailAlternativo: string | null;
}

/** LDAP desabilitado (LDAP_ENABLED=false), fora do ar ou recusando a conexão/bind. */
export class LdapIndisponivelError extends Error {}

/**
 * Leitura única do LDAP_ENABLED (ignora maiúsculas e espaços):
 * "true", "1" ou ausente → ligado; "false" ou "0" → desligado.
 * Qualquer outro valor, inclusive vazio, lança erro: a API não sobe (ver main.ts),
 * em vez de cair no login local por um erro de digitação.
 */
export function ldapHabilitado(valor: string | undefined = process.env.LDAP_ENABLED): boolean {
	if (valor === undefined) return true;
	const normalizado = valor.trim().toLowerCase();
	if (normalizado === "true" || normalizado === "1") return true;
	if (normalizado === "false" || normalizado === "0") return false;
	throw new Error(`LDAP_ENABLED inválido ("${valor}"): use true, false, 1 ou 0 (ou remova a variável para ligar o LDAP).`);
}

const TEMPO_CONEXAO_MS = 3000;
const TEMPO_TOTAL_MS = 8000;

function primeiro(valor: unknown): string | null {
	if (Array.isArray(valor)) {
		return (valor[0] as string) ?? null;
	}
	return (valor as string) ?? null;
}

/** Escapa caracteres especiais de valores usados em filtros LDAP (RFC 4515). */
export function escaparFiltroLdap(valor: string | undefined | null): string {
	if (!valor) return "";
	return valor
		.replace(/\\/g, "\\5c")
		.replace(/\(/g, "\\28")
		.replace(/\)/g, "\\29")
		.replace(/\*/g, "\\2a")
		.replace(/\//g, "\\2f")
		.replace(/\0/g, "\\00");
}

/**
 * Consultas ao LDAP da UFFS (ldapjs). Usa as mesmas variáveis do login
 * (LDAP_URL, LDAP_SEARCH_BASE, LDAP_BIND_DN, LDAP_BIND_CREDENTIALS) e tem tempo
 * limite: com o servidor fora do ar, lança `LdapIndisponivelError` em vez de travar.
 */
@Injectable()
export class LdapService {
	private readonly logger = new Logger(LdapService.name);

	habilitado(): boolean {
		return ldapHabilitado();
	}

	/** Busca entradas pelo filtro já montado (valores devem vir escapados). */
	buscar(filtro: string, limite = 5): Promise<EntradaLdap[]> {
		if (!this.habilitado()) {
			return Promise.reject(new LdapIndisponivelError("LDAP desabilitado"));
		}

		const url = process.env.LDAP_URL || "ldap://localhost:389";
		const bindDN = process.env.LDAP_BIND_DN || "";
		const bindCredentials = process.env.LDAP_BIND_CREDENTIALS || "";
		const searchBase = process.env.LDAP_SEARCH_BASE || "dc=example,dc=com";

		return new Promise((resolve, reject) => {
			let encerrado = false;
			const client = ldap.createClient({
				url,
				connectTimeout: TEMPO_CONEXAO_MS,
				timeout: TEMPO_TOTAL_MS,
				reconnect: false,
			});

			const finalizar = (erro: Error | null, entradas?: EntradaLdap[]) => {
				if (encerrado) return;
				encerrado = true;
				clearTimeout(timer);
				try {
					client.unbind();
				} catch {
					// conexão já encerrada
				}
				try {
					client.destroy();
				} catch {
					// conexão já encerrada
				}
				if (erro) reject(erro);
				else resolve(entradas ?? []);
			};

			const indisponivel = (motivo: unknown) => {
				if (encerrado) return;
				const mensagem = motivo instanceof Error ? motivo.message : String(motivo ?? "");
				this.logger.warn(`LDAP indisponível: ${mensagem}`);
				finalizar(new LdapIndisponivelError(`LDAP indisponível: ${mensagem}`));
			};

			const timer = setTimeout(() => indisponivel("tempo esgotado"), TEMPO_TOTAL_MS);

			// Sem estes handlers, um ECONNREFUSED do ldapjs vira exceção não tratada e derruba a API.
			client.on("error", indisponivel);
			client.on("connectError", indisponivel);
			client.on("connectTimeout", () => indisponivel("tempo de conexão esgotado"));
			client.on("timeout", () => indisponivel("tempo de resposta esgotado"));

			client.bind(bindDN, bindCredentials, (erroBind) => {
				if (erroBind) {
					indisponivel(erroBind);
					return;
				}

				client.search(
					searchBase,
					{ filter: filtro, scope: "sub", attributes: ["uid", "cn", "mail", "uffsEmailAlternativo"], sizeLimit: limite },
					(erroBusca, res) => {
						if (erroBusca) {
							indisponivel(erroBusca);
							return;
						}

						const entradas: EntradaLdap[] = [];
						res.on("searchEntry", (entry) => {
							entradas.push({
								uid: primeiro(entry.object.uid),
								cn: primeiro(entry.object.cn),
								mail: primeiro(entry.object.mail),
								uffsEmailAlternativo: primeiro(entry.object.uffsEmailAlternativo),
							});
						});
						res.on("error", (erro) => {
							// Limite de tamanho excedido: devolve o que veio (basta para detectar homônimos).
							if (erro?.name === "SizeLimitExceededError") {
								finalizar(null, entradas);
								return;
							}
							indisponivel(erro);
						});
						res.on("end", () => finalizar(null, entradas));
					},
				);
			});
		});
	}
}
