import { Injectable } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import LdapApiStrategy from "passport-ldapauth";

interface LdapUser {
	uid: string;
	cn: string;
	mail: string;
	uffsEmailAlternativo?: string | string[];
}

/**
 * Porta de src/middleware/auth.js (estratégia LDAP do Passport). Registrada com o
 * nome "ldapauth" na instância global do passport, para ser chamada
 * programaticamente por AuthService.fazerLogin (igual ao código legado).
 */
@Injectable()
export class LdapStrategy extends PassportStrategy(LdapApiStrategy, "ldapauth") {
	constructor() {
		super({
			server: {
				url: process.env.LDAP_URL || "ldap://localhost:389",
				bindDN: process.env.LDAP_BIND_DN || "",
				bindCredentials: process.env.LDAP_BIND_CREDENTIALS || "",
				searchBase: process.env.LDAP_SEARCH_BASE || "dc=example,dc=com",
				searchFilter: process.env.LDAP_SEARCH_FILTER || "(uid={{username}})",
				searchAttributes: ["uid", "cn", "mail", "uffsEmailAlternativo"],
			},
		});
	}

	async validate(user: LdapUser): Promise<{ id: string; nome: string; email: string; emailsAlternativos: string[] }> {
		const alternativo = user.uffsEmailAlternativo;
		return {
			id: user.uid,
			nome: user.cn,
			email: user.mail,
			// Usados para vincular, no login, o cadastro feito com o e-mail pessoal.
			emailsAlternativos: (Array.isArray(alternativo) ? alternativo : alternativo ? [alternativo] : []).filter(Boolean),
		};
	}
}
