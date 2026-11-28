import { ConflictException, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/sequelize";
import { Op, Transaction } from "sequelize";
import {
	DicenteEntity,
	DocenteEntity,
	UsuarioCursoEntity,
	UsuarioEntity,
	UsuarioGrupoEntity,
} from "../database/entities";
import { EntradaLdap, escaparFiltroLdap, LdapIndisponivelError, LdapService } from "../ldap/ldap.service";

export type TipoPessoa = "discente" | "docente";

/**
 * Origem do ID UFFS (ou por que não foi obtido):
 * - existente/informado/email/ldap: ID obtido;
 * - nao_encontrado/ambiguo/ldap_indisponivel: cadastro fica sem usuário.
 */
export type MotivoIdUffs =
	| "existente"
	| "informado"
	| "email"
	| "ldap"
	| "nao_encontrado"
	| "ambiguo"
	| "ldap_indisponivel"
	| "em_uso";

export interface ResultadoIdUffs {
	id: string | null;
	motivo: MotivoIdUffs;
	/** E-mail institucional (`mail`) do LDAP, quando a busca foi por lá. */
	emailLdap?: string | null;
}

/** Domínio cujo e-mail já traz o ID UFFS antes do "@". */
const DOMINIO_ID_UFFS: Record<TipoPessoa, string> = {
	docente: "@uffs.edu.br",
	discente: "@estudante.uffs.edu.br",
};

const normalizarId = (id: string) => id.trim().toLowerCase();

/** Mensagem para o aviso do front quando o cadastro ficou sem usuário. */
export function avisoSemUsuario(motivo: MotivoIdUffs): string | undefined {
	switch (motivo) {
		case "ldap_indisponivel":
			return "Cadastrado sem usuário: o LDAP está indisponível. Informe o ID UFFS editando o cadastro.";
		case "ambiguo":
			return "Cadastrado sem usuário: há mais de uma pessoa com este nome no LDAP. Informe o ID UFFS editando o cadastro.";
		case "nao_encontrado":
			return "Cadastrado sem usuário: o ID UFFS não foi encontrado no LDAP. Informe-o editando o cadastro.";
		case "em_uso":
			return "Cadastrado sem usuário: o ID UFFS encontrado já está vinculado a outro cadastro. Informe-o editando o cadastro.";
		default:
			return undefined;
	}
}

/**
 * Cria/garante o usuário (tabela `usuario`) de discentes e docentes cadastrados pela
 * coordenação/administração, com grupos e curso. O ID UFFS vem do e-mail institucional
 * ou do LDAP (por e-mail e, por fim, pelo nome — só com resultado único).
 */
@Injectable()
export class ProvisionamentoUsuarioService {
	constructor(
		private readonly ldapService: LdapService,
		@InjectModel(UsuarioEntity)
		private readonly usuarioModel: typeof UsuarioEntity,
		@InjectModel(UsuarioGrupoEntity)
		private readonly usuarioGrupoModel: typeof UsuarioGrupoEntity,
		@InjectModel(UsuarioCursoEntity)
		private readonly usuarioCursoModel: typeof UsuarioCursoEntity,
		@InjectModel(DicenteEntity)
		private readonly dicenteModel: typeof DicenteEntity,
		@InjectModel(DocenteEntity)
		private readonly docenteModel: typeof DocenteEntity,
	) {}

	/** ID UFFS pelo domínio do e-mail, sem consultar o LDAP. */
	idPeloEmail(email: string | null | undefined, tipo: TipoPessoa): string | null {
		const valor = (email ?? "").trim().toLowerCase();
		const dominio = DOMINIO_ID_UFFS[tipo];
		if (!valor.endsWith(dominio)) return null;
		const id = valor.slice(0, -dominio.length);
		return id && !id.includes("@") ? id : null;
	}

	async resolverIdUffs(dados: { email?: string | null; nome?: string | null; tipo: TipoPessoa }): Promise<ResultadoIdUffs> {
		const peloEmail = this.idPeloEmail(dados.email, dados.tipo);
		if (peloEmail) {
			return { id: peloEmail, motivo: "email" };
		}

		const email = (dados.email ?? "").trim();
		const nome = (dados.nome ?? "").trim();
		let ambiguo = false;

		try {
			if (email) {
				const e = escaparFiltroLdap(email);
				const r = this.unico(await this.ldapService.buscar(`(|(mail=${e})(uffsEmailAlternativo=${e}))`));
				if (r.entrada) return { id: normalizarId(r.entrada.uid!), motivo: "ldap", emailLdap: r.entrada.mail };
				ambiguo ||= r.ambiguo;
			}
			if (nome) {
				const r = this.unico(await this.ldapService.buscar(`(cn=${escaparFiltroLdap(nome)})`));
				if (r.entrada) return { id: normalizarId(r.entrada.uid!), motivo: "ldap", emailLdap: r.entrada.mail };
				ambiguo ||= r.ambiguo;
			}
		} catch (erro) {
			if (erro instanceof LdapIndisponivelError) {
				return { id: null, motivo: "ldap_indisponivel" };
			}
			throw erro;
		}

		return { id: null, motivo: ambiguo ? "ambiguo" : "nao_encontrado" };
	}

	private unico(entradas: EntradaLdap[]): { entrada: EntradaLdap | null; ambiguo: boolean } {
		const comUid = entradas.filter((e) => e.uid);
		const uids = new Set(comUid.map((e) => normalizarId(e.uid!)));
		if (uids.size === 1) return { entrada: comUid[0], ambiguo: false };
		return { entrada: null, ambiguo: uids.size > 1 };
	}

	/** Impede que o mesmo ID UFFS fique ligado a dois discentes (ou dois docentes). */
	async verificarIdLivre(id: string, tipo: TipoPessoa, chave: string, transaction?: Transaction): Promise<void> {
		if (tipo === "discente") {
			const outro = await this.dicenteModel.findOne({
				where: { id_usuario: id, matricula: { [Op.ne]: chave } },
				transaction,
			});
			if (outro) {
				throw new ConflictException({
					message: `O usuário ${id} já está vinculado ao discente ${outro.nome} (${outro.matricula}).`,
				});
			}
			return;
		}
		const outro = await this.docenteModel.findOne({
			where: { id_usuario: id, codigo: { [Op.ne]: chave } },
			transaction,
		});
		if (outro) {
			throw new ConflictException({
				message: `O usuário ${id} já está vinculado ao docente ${outro.nome ?? outro.codigo}.`,
			});
		}
	}

	/**
	 * ID informado à mão já em uso → 409. ID obtido automaticamente (e-mail/LDAP) já em
	 * uso → segue sem usuário (motivo "em_uso"), para não bloquear o cadastro.
	 */
	private async idLivreOuAviso(
		resultado: ResultadoIdUffs,
		tipo: TipoPessoa,
		chave: string,
		transaction: Transaction,
	): Promise<ResultadoIdUffs> {
		try {
			await this.verificarIdLivre(resultado.id!, tipo, chave, transaction);
			return resultado;
		} catch (erro) {
			if (erro instanceof ConflictException && resultado.motivo !== "informado") {
				return { id: null, motivo: "em_uso" };
			}
			throw erro;
		}
	}

	/** Cria o usuário se não existir (sem sobrescrever um existente) e garante grupos e curso. */
	async garantirUsuario(
		id: string,
		dados: { nome: string | null; email: string | null },
		grupos: number[],
		idCurso: number | number[] | null | undefined,
		transaction: Transaction,
	): Promise<UsuarioEntity> {
		const [usuario] = await this.usuarioModel.findOrCreate({
			where: { id },
			defaults: { id, nome: dados.nome, email: dados.email },
			transaction,
		});
		for (const idGrupo of grupos) {
			await this.usuarioGrupoModel.findOrCreate({
				where: { id_usuario: id, id_grupo: idGrupo },
				defaults: { id_usuario: id, id_grupo: idGrupo },
				transaction,
			});
		}
		const cursos = (Array.isArray(idCurso) ? idCurso : [idCurso]).filter((c): c is number => Boolean(c));
		for (const id_curso of new Set(cursos)) {
			await this.usuarioCursoModel.findOrCreate({
				where: { id_usuario: id, id_curso },
				defaults: { id_usuario: id, id_curso },
				transaction,
			});
		}
		return usuario;
	}

	/**
	 * Garante o usuário do discente (grupo ESTUDANTE) e grava `dicente.id_usuario`.
	 * Não altera um discente que já tem usuário além de garantir grupo/curso.
	 */
	async garantirAcessoDiscente(
		dicente: DicenteEntity,
		grupoEstudante: number,
		idCurso: number | null | undefined,
		transaction: Transaction,
		idInformado?: string | null,
	): Promise<ResultadoIdUffs> {
		let resultado: ResultadoIdUffs;
		if (dicente.id_usuario) resultado = { id: dicente.id_usuario, motivo: "existente" };
		else if (idInformado?.trim()) resultado = { id: normalizarId(idInformado), motivo: "informado" };
		else resultado = await this.resolverIdUffs({ email: dicente.email, nome: dicente.nome, tipo: "discente" });

		if (!resultado.id) return resultado;

		if (!dicente.id_usuario) {
			const livre = await this.idLivreOuAviso(resultado, "discente", String(dicente.matricula), transaction);
			if (!livre.id) return livre;
		}
		await this.garantirUsuario(
			resultado.id,
			{ nome: dicente.nome, email: resultado.emailLdap ?? dicente.email },
			[grupoEstudante],
			idCurso,
			transaction,
		);
		if (!dicente.id_usuario) {
			await dicente.update({ id_usuario: resultado.id }, { transaction });
		}
		return resultado;
	}

	/**
	 * Garante o usuário do docente com os grupos informados (ORIENTADOR/BANCA) e grava
	 * `docente.id_usuario`. Ordem: id_usuario do docente → ID informado → usuário já
	 * existente com o código ou o e-mail do docente → e-mail institucional/LDAP. Sem ID,
	 * não cria usuário (o front mostra o aviso para completar depois).
	 */
	async garantirAcessoDocente(
		docente: DocenteEntity,
		grupos: number[],
		idCurso: number | number[] | null | undefined,
		transaction: Transaction,
		idInformado?: string | null,
	): Promise<ResultadoIdUffs> {
		let resultado: ResultadoIdUffs;
		if (docente.id_usuario) {
			resultado = { id: docente.id_usuario, motivo: "existente" };
		} else if (idInformado?.trim()) {
			resultado = { id: normalizarId(idInformado), motivo: "informado" };
		} else {
			const existente =
				(await this.usuarioModel.findByPk(docente.codigo, { transaction })) ??
				(docente.email ? await this.usuarioModel.findOne({ where: { email: docente.email }, transaction }) : null);
			resultado = existente
				? { id: existente.id, motivo: "existente" }
				: await this.resolverIdUffs({ email: docente.email, nome: docente.nome, tipo: "docente" });
		}

		if (!resultado.id) return resultado;

		if (!docente.id_usuario) {
			const livre = await this.idLivreOuAviso(resultado, "docente", docente.codigo, transaction);
			if (!livre.id) return livre;
		}
		await this.garantirUsuario(
			resultado.id,
			{ nome: docente.nome, email: resultado.emailLdap ?? docente.email },
			grupos,
			idCurso,
			transaction,
		);
		if (!docente.id_usuario) {
			await docente.update({ id_usuario: resultado.id }, { transaction });
		}
		return resultado;
	}
}
