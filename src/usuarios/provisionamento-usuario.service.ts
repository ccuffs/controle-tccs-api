import { ConflictException, Injectable, UnprocessableEntityException } from "@nestjs/common";
import { InjectConnection, InjectModel } from "@nestjs/sequelize";
import * as bcrypt from "bcrypt";
import { fn, col, Op, Sequelize, Transaction, where as condicao } from "sequelize";
import {
	BancaCursoEntity,
	DicenteEntity,
	DocenteEntity,
	OrientadorCursoEntity,
	TrabalhoConclusaoEntity,
	UsuarioCursoEntity,
	UsuarioEntity,
	UsuarioGrupoEntity,
} from "../database/entities";
import { EntradaLdap, escaparFiltroLdap, LdapIndisponivelError, LdapService } from "../ldap/ldap.service";
import { normalizarBusca } from "../common/busca-sem-acento";
import { Permissoes } from "../permissoes/permissoes.enum";

export type TipoPessoa = "discente" | "docente";

/**
 * Origem do ID UFFS (ou por que não foi obtido):
 * - existente/informado/email/ldap: ID vinculado (confirmado no LDAP, ou usuário já existente);
 * - nao_confirmado: discente com o LDAP indisponível — vinculado ao ID digitado ou do e-mail
 *   institucional, sem confirmação;
 * - nao_encontrado/ambiguo/ldap_indisponivel/em_uso: cadastro fica sem usuário.
 */
export type MotivoIdUffs =
	| "existente"
	| "informado"
	| "email"
	| "ldap"
	| "nao_confirmado"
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

/** Palavras do nome, sem acentos e em minúsculas, sem as partículas (da, de, do, das, dos, e). */
function palavrasDoNome(nome: string | null | undefined): string[] {
	return normalizarBusca(nome ?? "")
		.split(/[^a-z0-9]+/)
		.filter((p) => p && !["da", "de", "do", "das", "dos", "e"].includes(p));
}

/** Mesmo primeiro e último nome ("Maria Silva" = "MARIA DA SILVA"). */
export function mesmoNome(a: string | null | undefined, b: string | null | undefined): boolean {
	const pa = palavrasDoNome(a);
	const pb = palavrasDoNome(b);
	return pa.length > 0 && pb.length > 0 && pa[0] === pb[0] && pa[pa.length - 1] === pb[pb.length - 1];
}

const BCRYPT_SALT_ROUNDS = 10;

/** Mensagem para o aviso do front quando o cadastro ficou sem usuário. */
export function avisoUsuario(r: ResultadoIdUffs): string | undefined {
	if (r.id) {
		return r.motivo === "nao_confirmado"
			? `Usuário ${r.id} criado sem confirmação no LDAP (indisponível). Confira se o ID UFFS está correto.`
			: undefined;
	}
	switch (r.motivo) {
		case "ldap_indisponivel":
			return "Cadastrado sem usuário: o LDAP está indisponível para confirmar o ID UFFS. Ele é vinculado no primeiro login da pessoa (se o e-mail do cadastro for o mesmo do LDAP) ou ao salvar o cadastro com o LDAP disponível.";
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

/** Resposta de criação/edição para o front: ID vinculado e, sem ele, o aviso. */
export interface RespostaUsuario {
	id_usuario: string | null;
	aviso?: string;
}

export const respostaUsuario = (r: ResultadoIdUffs): RespostaUsuario => ({
	id_usuario: r.id,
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
 * institucional ou do LDAP (por e-mail e, por fim, pelo nome — só com resultado único).
 *
 * Regra: `docente.id_usuario` só é preenchido com um ID confirmado no LDAP; com o LDAP fora,
 * o cadastro fica sem usuário e é vinculado no primeiro login da pessoa (`vincularNoLogin`,
 * pelo e-mail) ou ao salvar o cadastro com o LDAP disponível. Discente com o LDAP fora (ou
 * desativado) recebe o usuário do ID digitado ou do e-mail institucional, sem confirmação.
 *
 * Todo usuário criado aqui (discente ou docente) tem senha para o login local: o próprio ID,
 * com hash bcrypt.
 */
@Injectable()
export class ProvisionamentoUsuarioService {
	constructor(
		private readonly ldapService: LdapService,
		@InjectConnection() private readonly sequelize: Sequelize,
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
		@InjectModel(OrientadorCursoEntity)
		private readonly orientadorCursoModel: typeof OrientadorCursoEntity,
		@InjectModel(BancaCursoEntity)
		private readonly bancaCursoModel: typeof BancaCursoEntity,
		@InjectModel(TrabalhoConclusaoEntity)
		private readonly tccModel: typeof TrabalhoConclusaoEntity,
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
	 * ID UFFS de uma pessoa ainda sem usuário, sempre confirmado no LDAP (fora do ar →
	 * `ldap_indisponivel`, sem ID):
	 * 1. e-mail institucional → uid no LDAP;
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
				if (entrada) return { id: doEmail, motivo: "email", emailLdap: entrada.mail };
			}
			if (email) {
				const e = escaparFiltroLdap(email);
				const r = this.unico(await this.ldapService.buscar(`(|(mail=${e})(uffsEmailAlternativo=${e}))`));
				// Achado só pelo e-mail alternativo (informado pela própria pessoa no ID UFFS): exige o
				// mesmo nome, senão quem cadastrasse o e-mail de outra pessoa receberia o cadastro dela.
				// Sem o nome, segue para a busca pelo nome (e, sem resultado, o ID é informado à mão).
				const peloAlternativo = r.entrada && (r.entrada.mail ?? "").trim().toLowerCase() !== email.toLowerCase();
				if (r.entrada && (!peloAlternativo || mesmoNome(r.entrada.cn, nome))) {
					return { id: normalizarId(r.entrada.uid!), motivo: "ldap", emailLdap: r.entrada.mail };
				}
				ambiguo ||= r.ambiguo;
			}
			if (nome) {
				const r = this.unico(await this.ldapService.buscar(`(cn=${escaparFiltroLdap(nome)})`));
				if (r.entrada) {
					return { id: normalizarId(r.entrada.uid!), motivo: "ldap", emailLdap: r.entrada.mail };
				}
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

	/** ID digitado no formulário: precisa existir no LDAP (fora do ar → sem ID, com aviso). */
	private async verificarInformado(idInformado: string): Promise<ResultadoIdUffs> {
		const id = normalizarId(idInformado);
		try {
			const entrada = await this.buscarUid(id);
			if (!entrada) {
				throw new UnprocessableEntityException({ message: `O ID UFFS ${id} não foi encontrado no LDAP.` });
			}
			return { id, motivo: "informado", emailLdap: entrada.mail };
		} catch (erro) {
			if (erro instanceof LdapIndisponivelError) return { id: null, motivo: "ldap_indisponivel" };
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
		digitado = resultado.motivo === "informado",
	): Promise<ResultadoIdUffs> {
		try {
			await this.verificarIdLivre(resultado.id!, registro.tipo, registro.chave, transaction);
			return resultado;
		} catch (erro) {
			if (erro instanceof ConflictException && !digitado) {
				return { id: null, motivo: "em_uso" };
			}
			throw erro;
		}
	}

	/**
	 * Cria o usuário se não existir (sem sobrescrever nome/e-mail de um existente) e garante grupos
	 * e cursos. Senha do login local (discentes e docentes) = o próprio ID com hash bcrypt, gravada
	 * se o usuário ainda não tiver senha.
	 */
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
		if (!usuario.passwd) {
			await usuario.update({ passwd: await bcrypt.hash(id, BCRYPT_SALT_ROUNDS) }, { transaction });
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

	/**
	 * Usuário já cadastrado com o código ou o e-mail do docente (SEG-06). Nunca vincula
	 * quem já é discente ou admin (`em_uso`). Com o LDAP ligado, o usuário só é aceito se o
	 * LDAP confirmar o uid e o e-mail do docente for o `mail` dele (ou o `uffsEmailAlternativo`,
	 * com o mesmo nome); sem confirmação, segue a busca normal (`resolverIdUffs`). Com o LDAP
	 * desligado (homologação/local), vale o usuário encontrado.
	 */
	private async usuarioExistenteDoDocente(docente: DocenteEntity, transaction: Transaction): Promise<ResultadoIdUffs | null> {
		const usuario =
			(await this.usuarioModel.findByPk(docente.codigo, { transaction })) ??
			(docente.email ? await this.usuarioModel.findOne({ where: { email: docente.email }, transaction }) : null);
		if (!usuario) return null;
		const id = usuario.id as string;

		const [discente, gruposBloqueados] = await Promise.all([
			this.dicenteModel.count({ where: { id_usuario: id }, transaction }),
			this.usuarioGrupoModel.count({
				where: { id_usuario: id, id_grupo: [Permissoes.GRUPOS.ADMIN, Permissoes.GRUPOS.ESTUDANTE] },
				transaction,
			}),
		]);
		if (discente > 0 || gruposBloqueados > 0) return { id: null, motivo: "em_uso" };

		if (!this.ldapService.habilitado()) return { id, motivo: "existente" };

		try {
			const entrada = await this.buscarUid(normalizarId(id));
			const email = (docente.email ?? "").trim().toLowerCase();
			const igual = (e: string | null) => Boolean(email) && (e ?? "").trim().toLowerCase() === email;
			if (entrada && (igual(entrada.mail) || (igual(entrada.uffsEmailAlternativo) && mesmoNome(entrada.cn, docente.nome)))) {
				return { id, motivo: "existente", emailLdap: entrada.mail };
			}
			return null;
		} catch (erro) {
			if (erro instanceof LdapIndisponivelError) return { id: null, motivo: "ldap_indisponivel" };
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
		existente?: () => Promise<ResultadoIdUffs | null>,
	): Promise<ResultadoIdUffs> {
		let resultado: ResultadoIdUffs;
		const vincular = !registro.idUsuario;
		const discente = registro.tipo === "discente";
		// O front preenche o campo com o ID do e-mail: esse valor segue a regra do e-mail
		// (se o LDAP não o tiver, busca por e-mail/nome) em vez da do ID digitado (recusado).
		if (idInformado && normalizarId(idInformado) === this.idPeloEmail(registro.email, registro.tipo)) {
			idInformado = null;
		}

		// Discente com o LDAP indisponível: vale, sem confirmação, o ID digitado ou o do e-mail
		// institucional (o do e-mail, preenchido pelo front, não conta como digitado).
		const digitado = Boolean(idInformado?.trim());
		const semConfirmacao = digitado ? normalizarId(idInformado!) : this.idPeloEmail(registro.email, registro.tipo);

		if (registro.idUsuario) {
			// Já vinculado: o ID não muda (o front trava o campo); só garante grupos e cursos.
			resultado = { id: registro.idUsuario, motivo: "existente" };
		} else if (idInformado?.trim()) {
			resultado = await this.verificarInformado(idInformado);
		} else {
			const encontrado = existente ? await existente() : null;
			resultado =
				encontrado ?? (await this.resolverIdUffs({ email: registro.email, nome: registro.nome, tipo: registro.tipo }));
		}

		if (!resultado.id && resultado.motivo === "ldap_indisponivel" && discente && semConfirmacao) {
			resultado = { id: semConfirmacao, motivo: "nao_confirmado" };
		}

		if (!resultado.id) return resultado;

		if (vincular) {
			const livre = await this.idLivreOuAviso(
				resultado,
				registro,
				transaction,
				resultado.motivo === "informado" || (resultado.motivo === "nao_confirmado" && digitado),
			);
			if (!livre.id) return livre;
		}

		await this.garantirUsuario(
			resultado.id,
			{ nome: registro.nome, email: resultado.emailLdap ?? registro.email },
			grupos,
			idCurso,
			transaction,
		);
		if (vincular) await registro.vincular(resultado.id, transaction);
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
	 * existente com o código ou o e-mail do docente (ver `usuarioExistenteDoDocente`) →
	 * e-mail institucional/LDAP. Sem ID,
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
			() => this.usuarioExistenteDoDocente(docente, transaction),
		);
	}

	/**
	 * Login via LDAP (que comprova o ID UFFS): vincula o discente e o docente ainda sem
	 * usuário cujo e-mail no cadastro é um dos e-mails da pessoa no LDAP (mail ou
	 * uffsEmailAlternativo), criando o usuário com os grupos e cursos que o cadastro indica:
	 * discente → ESTUDANTE e os cursos dos TCCs; docente → ORIENTADOR/BANCA e os cursos dos
	 * vínculos. Só vincula quando há um único cadastro com o e-mail e o ID ainda está livre.
	 * Pelo e-mail alternativo (que a própria pessoa informa no ID UFFS), exige também o mesmo nome
	 * (primeiro e último, sem acentos): sem isso, bastaria cadastrar como alternativo o e-mail de
	 * outra pessoa para assumir o cadastro dela (TCC do discente, grupos do docente).
	 * `emails[0]` é o `mail` institucional; os demais, os alternativos. Retorna se algo foi vinculado.
	 */
	async vincularNoLogin(uid: string, nome: string | null, emails: (string | null | undefined)[]): Promise<boolean> {
		const id = normalizarId(uid);
		const normalizarEmail = (e: string | null | undefined) => (e?.trim() ? e.trim().toLowerCase() : null);
		const principal = normalizarEmail(emails[0]);
		const lista = [...new Set(emails.map(normalizarEmail).filter((e): e is string => e !== null))];
		if (!id || lista.length === 0) return false;
		const emailLdap = principal ?? lista[0];
		const doEmail = condicao(fn("lower", fn("trim", col("email"))), { [Op.in]: lista });
		// Cadastro com o e-mail institucional vale direto; com um alternativo, só se o nome bater.
		const confiavel = (cadastro: { email?: string | null; nome?: string | null }) =>
			(principal !== null && normalizarEmail(cadastro.email) === principal) || mesmoNome(cadastro.nome, nome);

		return this.sequelize.transaction(async (transaction) => {
			let vinculou = false;

			const [discentesDoEmail, discenteComId] = await Promise.all([
				this.dicenteModel.findAll({ where: { id_usuario: null, [Op.and]: [doEmail] }, transaction }),
				this.dicenteModel.count({ where: { id_usuario: id }, transaction }),
			]);
			const discentes = discentesDoEmail.filter(confiavel);
			if (discentes.length === 1 && discenteComId === 0) {
				const [dicente] = discentes;
				const tccs = await this.tccModel.findAll({
					where: { matricula: dicente.matricula },
					attributes: ["id_curso"],
					transaction,
				});
				await this.garantirUsuario(
					id,
					{ nome: dicente.nome ?? nome, email: emailLdap },
					[Permissoes.GRUPOS.ESTUDANTE],
					tccs.map((t) => t.id_curso),
					transaction,
				);
				await dicente.update({ id_usuario: id }, { transaction });
				vinculou = true;
			}

			const [docentesDoEmail, docenteComId] = await Promise.all([
				this.docenteModel.findAll({ where: { id_usuario: null, [Op.and]: [doEmail] }, transaction }),
				this.docenteModel.count({ where: { id_usuario: id }, transaction }),
			]);
			const docentes = docentesDoEmail.filter(confiavel);
			if (docentes.length === 1 && docenteComId === 0) {
				const [docente] = docentes;
				const [orientador, banca] = await Promise.all([
					this.orientadorCursoModel.findAll({ where: { codigo_docente: docente.codigo }, transaction }),
					this.bancaCursoModel.findAll({ where: { codigo_docente: docente.codigo }, transaction }),
				]);
				await this.garantirUsuario(
					id,
					{ nome: docente.nome ?? nome, email: emailLdap },
					[
						...(orientador.length ? [Permissoes.GRUPOS.ORIENTADOR] : []),
						...(banca.length ? [Permissoes.GRUPOS.BANCA] : []),
					],
					[...orientador, ...banca].map((v) => v.id_curso),
					transaction,
				);
				await docente.update({ id_usuario: id }, { transaction });
				vinculou = true;
			}

			return vinculou;
		});
	}
}
