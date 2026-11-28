import { ConflictException, Injectable, UnprocessableEntityException } from "@nestjs/common";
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
 * - existente/informado/email/ldap: ID obtido (ver `confirmado`);
 * - nao_existe_ldap: ID vinculado, mas o LDAP diz que ele não existe;
 * - nao_encontrado/ambiguo/ldap_indisponivel/em_uso: cadastro fica sem usuário.
 */
export type MotivoIdUffs =
	| "existente"
	| "informado"
	| "email"
	| "ldap"
	| "nao_existe_ldap"
	| "nao_encontrado"
	| "ambiguo"
	| "ldap_indisponivel"
	| "em_uso";

export interface ResultadoIdUffs {
	id: string | null;
	motivo: MotivoIdUffs;
	/** O LDAP confirmou que o ID existe (false: LDAP indisponível ou ID não encontrado nele). */
	confirmado: boolean;
	/** E-mail institucional (`mail`) do LDAP, quando a busca foi por lá. */
	emailLdap?: string | null;
}

/** Domínio cujo e-mail já traz o ID UFFS antes do "@". */
const DOMINIO_ID_UFFS: Record<TipoPessoa, string> = {
	docente: "@uffs.edu.br",
	discente: "@estudante.uffs.edu.br",
};

const normalizarId = (id: string) => id.trim().toLowerCase();

/** Mensagem para o aviso do front quando o cadastro ficou sem usuário ou com ID não confirmado. */
export function avisoUsuario(r: ResultadoIdUffs): string | undefined {
	if (r.id) {
		if (r.confirmado) return undefined;
		if (r.motivo === "nao_existe_ldap") {
			return `O ID UFFS ${r.id} não foi encontrado no LDAP. Confira e corrija-o no campo Usuário.`;
		}
		return `ID UFFS ${r.id} vinculado, mas não confirmado: o LDAP está indisponível. Ele será confirmado no primeiro login ou ao salvar o cadastro com o LDAP disponível.`;
	}
	switch (r.motivo) {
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

/** Resposta de criação/edição para o front: ID vinculado, se foi confirmado e o aviso. */
export interface RespostaUsuario {
	id_usuario: string | null;
	id_confirmado?: boolean;
	aviso?: string;
}

export const respostaUsuario = (r: ResultadoIdUffs): RespostaUsuario => ({
	id_usuario: r.id,
	id_confirmado: r.id ? r.confirmado : undefined,
	aviso: avisoUsuario(r),
});

/** Registro (discente ou docente) que recebe o usuário. */
interface Registro {
	tipo: TipoPessoa;
	/** Matrícula do discente ou código do docente. */
	chave: string;
	idUsuario: string | null;
	nome: string | null;
	email: string | null;
	vincular: (idUsuario: string, transaction: Transaction) => Promise<unknown>;
}

/**
 * Cria/garante o usuário (tabela `usuario`) de discentes e docentes cadastrados pela
 * coordenação/administração, com grupos e curso. O ID UFFS vem do formulário, do e-mail
 * institucional ou do LDAP (por e-mail e, por fim, pelo nome — só com resultado único),
 * e é confirmado no LDAP sempre que ele está disponível.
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

	/** Entrada do LDAP com este uid (null se não existe). Lança LdapIndisponivelError. */
	private async buscarUid(uid: string): Promise<EntradaLdap | null> {
		const entradas = await this.ldapService.buscar(`(uid=${escaparFiltroLdap(uid)})`, 2);
		return entradas.find((e) => e.uid && normalizarId(e.uid) === uid) ?? null;
	}

	/**
	 * ID UFFS de uma pessoa ainda sem usuário:
	 * 1. e-mail institucional → confirmado pelo uid no LDAP (com o LDAP fora, aceito sem confirmação);
	 * 2. LDAP pelo e-mail (mail/uffsEmailAlternativo) e 3. pelo nome — só com resultado único.
	 */
	async resolverIdUffs(dados: { email?: string | null; nome?: string | null; tipo: TipoPessoa }): Promise<ResultadoIdUffs> {
		const doEmail = this.idPeloEmail(dados.email, dados.tipo);
		const email = (dados.email ?? "").trim();
		const nome = (dados.nome ?? "").trim();
		let ambiguo = false;

		try {
			if (doEmail) {
				const entrada = await this.buscarUid(doEmail);
				if (entrada) return { id: doEmail, motivo: "email", confirmado: true, emailLdap: entrada.mail };
			}
			if (email) {
				const e = escaparFiltroLdap(email);
				const r = this.unico(await this.ldapService.buscar(`(|(mail=${e})(uffsEmailAlternativo=${e}))`));
				if (r.entrada) {
					return { id: normalizarId(r.entrada.uid!), motivo: "ldap", confirmado: true, emailLdap: r.entrada.mail };
				}
				ambiguo ||= r.ambiguo;
			}
			if (nome) {
				const r = this.unico(await this.ldapService.buscar(`(cn=${escaparFiltroLdap(nome)})`));
				if (r.entrada) {
					return { id: normalizarId(r.entrada.uid!), motivo: "ldap", confirmado: true, emailLdap: r.entrada.mail };
				}
				ambiguo ||= r.ambiguo;
			}
		} catch (erro) {
			if (erro instanceof LdapIndisponivelError) {
				return doEmail
					? { id: doEmail, motivo: "email", confirmado: false }
					: { id: null, motivo: "ldap_indisponivel", confirmado: false };
			}
			throw erro;
		}

		return { id: null, motivo: ambiguo ? "ambiguo" : "nao_encontrado", confirmado: false };
	}

	/** ID digitado no formulário: com o LDAP no ar, precisa existir nele. */
	private async verificarInformado(idInformado: string): Promise<ResultadoIdUffs> {
		const id = normalizarId(idInformado);
		try {
			const entrada = await this.buscarUid(id);
			if (!entrada) {
				throw new UnprocessableEntityException({ message: `O ID UFFS ${id} não foi encontrado no LDAP.` });
			}
			return { id, motivo: "informado", confirmado: true, emailLdap: entrada.mail };
		} catch (erro) {
			if (erro instanceof LdapIndisponivelError) return { id, motivo: "informado", confirmado: false };
			throw erro;
		}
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
		registro: Registro,
		transaction: Transaction,
	): Promise<ResultadoIdUffs> {
		try {
			await this.verificarIdLivre(resultado.id!, registro.tipo, registro.chave, transaction);
			return resultado;
		} catch (erro) {
			if (erro instanceof ConflictException && resultado.motivo !== "informado") {
				return { id: null, motivo: "em_uso", confirmado: false };
			}
			throw erro;
		}
	}

	/**
	 * Cria o usuário se não existir (sem sobrescrever nome/e-mail de um existente), marca-o
	 * como confirmado quando o LDAP confirmou e garante grupos e cursos.
	 */
	async garantirUsuario(
		id: string,
		dados: { nome: string | null; email: string | null },
		grupos: number[],
		idCurso: number | number[] | null | undefined,
		transaction: Transaction,
		confirmado = true,
	): Promise<UsuarioEntity> {
		const [usuario, criado] = await this.usuarioModel.findOrCreate({
			where: { id },
			defaults: { id, nome: dados.nome, email: dados.email, id_confirmado: confirmado },
			transaction,
		});
		if (!criado && confirmado && !usuario.id_confirmado) {
			await usuario.update({ id_confirmado: true }, { transaction });
		}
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

	/** Remove um usuário não confirmado que ficou sem discente/docente (ID corrigido). */
	private async removerUsuarioOrfao(id: string, transaction: Transaction): Promise<void> {
		const usuario = await this.usuarioModel.findByPk(id, { transaction });
		if (!usuario || usuario.id_confirmado) return;
		const [discentes, docentes] = await Promise.all([
			this.dicenteModel.count({ where: { id_usuario: id }, transaction }),
			this.docenteModel.count({ where: { id_usuario: id }, transaction }),
		]);
		if (discentes + docentes > 0) return;
		await this.usuarioGrupoModel.destroy({ where: { id_usuario: id }, transaction });
		await this.usuarioCursoModel.destroy({ where: { id_usuario: id }, transaction });
		await usuario.destroy({ transaction });
	}

	/**
	 * Já tem usuário: se ele não está confirmado, troca pelo ID informado (quando diferente)
	 * ou tenta confirmá-lo no LDAP.
	 */
	private async revisarExistente(
		registro: Registro,
		transaction: Transaction,
		idInformado?: string | null,
	): Promise<{ resultado: ResultadoIdUffs; trocar: boolean }> {
		const id = registro.idUsuario!;
		const usuario = await this.usuarioModel.findByPk(id, { transaction });
		if (!usuario || usuario.id_confirmado) {
			return { resultado: { id, motivo: "existente", confirmado: true }, trocar: false };
		}
		if (idInformado?.trim() && normalizarId(idInformado) !== id) {
			return { resultado: await this.verificarInformado(idInformado), trocar: true };
		}
		try {
			const entrada = await this.buscarUid(id);
			return entrada
				? { resultado: { id, motivo: "existente", confirmado: true, emailLdap: entrada.mail }, trocar: false }
				: { resultado: { id, motivo: "nao_existe_ldap", confirmado: false }, trocar: false };
		} catch (erro) {
			if (erro instanceof LdapIndisponivelError) {
				return { resultado: { id, motivo: "existente", confirmado: false }, trocar: false };
			}
			throw erro;
		}
	}

	/** Núcleo comum de discentes e docentes. `existente`: busca de usuário já cadastrado (docentes). */
	private async garantirAcesso(
		registro: Registro,
		grupos: number[],
		idCurso: number | number[] | null | undefined,
		transaction: Transaction,
		idInformado?: string | null,
		existente?: () => Promise<UsuarioEntity | null>,
	): Promise<ResultadoIdUffs> {
		let resultado: ResultadoIdUffs;
		let vincular = !registro.idUsuario;
		const anterior = registro.idUsuario;
		// O front preenche o campo com o ID do e-mail: esse valor segue a regra do e-mail
		// (se o LDAP não o tiver, busca por e-mail/nome) em vez da do ID digitado (recusado).
		if (idInformado && normalizarId(idInformado) === this.idPeloEmail(registro.email, registro.tipo)) {
			idInformado = null;
		}

		if (registro.idUsuario) {
			const revisao = await this.revisarExistente(registro, transaction, idInformado);
			resultado = revisao.resultado;
			vincular = revisao.trocar;
		} else if (idInformado?.trim()) {
			resultado = await this.verificarInformado(idInformado);
		} else {
			const encontrado = existente ? await existente() : null;
			resultado = encontrado
				? { id: encontrado.id, motivo: "existente", confirmado: encontrado.id_confirmado }
				: await this.resolverIdUffs({ email: registro.email, nome: registro.nome, tipo: registro.tipo });
		}

		if (!resultado.id) return resultado;

		if (vincular) {
			const livre = await this.idLivreOuAviso(resultado, registro, transaction);
			if (!livre.id) return livre;
		}

		await this.garantirUsuario(
			resultado.id,
			{ nome: registro.nome, email: resultado.emailLdap ?? registro.email },
			grupos,
			idCurso,
			transaction,
			resultado.confirmado,
		);
		if (vincular) {
			await registro.vincular(resultado.id, transaction);
			if (anterior && anterior !== resultado.id) await this.removerUsuarioOrfao(anterior, transaction);
		}
		return resultado;
	}

	/** Garante o usuário do discente (grupo ESTUDANTE) e grava `dicente.id_usuario`. */
	garantirAcessoDiscente(
		dicente: DicenteEntity,
		grupoEstudante: number,
		idCurso: number | null | undefined,
		transaction: Transaction,
		idInformado?: string | null,
	): Promise<ResultadoIdUffs> {
		return this.garantirAcesso(
			{
				tipo: "discente",
				chave: String(dicente.matricula),
				idUsuario: dicente.id_usuario,
				nome: dicente.nome,
				email: dicente.email,
				vincular: (id, t) => dicente.update({ id_usuario: id }, { transaction: t }),
			},
			[grupoEstudante],
			idCurso,
			transaction,
			idInformado,
		);
	}

	/**
	 * Garante o usuário do docente com os grupos informados (ORIENTADOR/BANCA) e grava
	 * `docente.id_usuario`. Ordem: id_usuario do docente → ID informado → usuário já
	 * existente com o código ou o e-mail do docente → e-mail institucional/LDAP. Sem ID,
	 * não cria usuário (o front mostra o aviso para completar depois).
	 */
	garantirAcessoDocente(
		docente: DocenteEntity,
		grupos: number[],
		idCurso: number | number[] | null | undefined,
		transaction: Transaction,
		idInformado?: string | null,
	): Promise<ResultadoIdUffs> {
		return this.garantirAcesso(
			{
				tipo: "docente",
				chave: docente.codigo,
				idUsuario: docente.id_usuario,
				nome: docente.nome,
				email: docente.email,
				vincular: (id, t) => docente.update({ id_usuario: id }, { transaction: t }),
			},
			grupos,
			idCurso,
			transaction,
			idInformado,
			async () =>
				(await this.usuarioModel.findByPk(docente.codigo, { transaction })) ??
				(docente.email ? await this.usuarioModel.findOne({ where: { email: docente.email }, transaction }) : null),
		);
	}
}
