import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import passport from "passport";
import { definirUsuarioAuditoria } from "../common/auditoria/contexto-auditoria";
import { UsuarioEntity } from "../database/entities";
import { ldapHabilitado } from "../ldap/ldap.service";
import { PermissoesService } from "../permissoes/permissoes.service";
import { ProvisionamentoUsuarioService } from "../usuarios/provisionamento-usuario.service";
import { AuthRepository } from "./auth.repository";
import { LocalStrategy } from "./strategies/local.strategy";
import { tokenComValidade, tokenDaVersaoAtual } from "./versao-token";

interface JwtPayload {
	userId: string;
	email: string | null;
	nome: string | null;
	iat: number;
	exp: number;
	/** Versão dos tokens do usuário na emissão (`usuario.token_versao`); ausente nos tokens antigos (= 0). */
	tv?: number;
	/** Início da sessão (login), mantido nas renovações; ausente nos tokens antigos (vale o `iat`). */
	sessao?: number;
}

/** Validade de cada token. */
const VALIDADE_TOKEN_SEGUNDOS = 60 * 60 * 24 * 7;
/** Tempo máximo de uma sessão: depois disso o /auth/refresh recusa e é preciso entrar de novo. */
const SESSAO_MAXIMA_SEGUNDOS = 60 * 60 * 24 * 30;

interface DadosLoginLdap {
	id: string;
	nome: string;
	email: string;
	emailsAlternativos: string[];
}

@Injectable()
export class AuthService implements OnModuleInit {
	private readonly logger = new Logger(AuthService.name);

	constructor(
		private readonly jwtService: JwtService,
		private readonly authRepository: AuthRepository,
		private readonly permissoesService: PermissoesService,
		private readonly localStrategy: LocalStrategy,
		private readonly provisionamento: ProvisionamentoUsuarioService,
	) {}

	onModuleInit(): void {
		if (!ldapHabilitado()) {
			this.logger.warn(
				"ATENÇÃO: LDAP desabilitado (LDAP_ENABLED=false). O login usa a senha local, " +
					"que pode ser igual ao ID. Não use assim em produção.",
			);
		}
	}

	/** `sessao`: início da sessão, mantido nas renovações (no login, agora). */
	gerarToken(usuario: UsuarioEntity, sessao?: number): string {
		const agora = Math.floor(Date.now() / 1000);
		const payload: JwtPayload = {
			userId: usuario.id as string,
			email: usuario.email as string | null,
			nome: usuario.nome as string | null,
			iat: agora,
			exp: agora + VALIDADE_TOKEN_SEGUNDOS,
			tv: Number(usuario.token_versao ?? 0),
			sessao: sessao ?? agora,
		};

		// Sem `expiresIn`: o payload já carrega iat/exp calculados manualmente, igual ao legado.
		return this.jwtService.sign(payload as unknown as Record<string, unknown>);
	}

	private autenticarLdap(userId: string, senha: string): Promise<DadosLoginLdap> {
		return new Promise((resolve, reject) => {
			const req = {
				body: {
					username: userId,
					password: senha,
				},
			};

			passport.authenticate(
				"ldapauth",
				{ session: false },
				(err: unknown, user: DadosLoginLdap | false) => {
					if (err) {
						reject(err as Error);
						return;
					}

					if (!user) {
						reject(new Error("Credenciais inválidas"));
						return;
					}

					resolve(user);
				},
			)(req as never);
		});
	}

	async fazerLogin(userId: string, senha: string | null = null) {
		const ldapEnabled = ldapHabilitado();

		if (ldapEnabled) {
			if (!senha) {
				throw new Error("Senha é obrigatória");
			}

			const dadosLdap = await this.autenticarLdap(userId, senha);
			// Ainda não há req.user: as escritas do login ("createdBy"/"updatedBy") são do próprio usuário.
			definirUsuarioAuditoria(dadosLdap.id);

			// Lazy binding: o login no LDAP comprova o ID UFFS, então o discente/docente sem
			// usuário com o mesmo e-mail é vinculado aqui (cadastrado com o LDAP fora do ar, ou
			// docente — ex.: membro de banca — cujo id_usuario nunca foi preenchido), já com
			// usuário, grupos e cursos. Falha aqui não bloqueia o login.
			try {
				await this.provisionamento.vincularNoLogin(dadosLdap.id, dadosLdap.nome, [
					dadosLdap.email,
					...dadosLdap.emailsAlternativos,
				]);
			} catch (erro) {
				this.logger.warn(`Falha ao vincular cadastro no login de ${dadosLdap.id}: ${(erro as Error).message}`);
			}

			const usuario = await this.authRepository.buscarUsuarioPorId(dadosLdap.id);

			if (!usuario) {
				throw new Error("Usuário não encontrado");
			}

			return this.montarRespostaLogin(usuario);
		}

		if (!senha) {
			throw new Error("Senha é obrigatória");
		}

		const usuario = await this.localStrategy.validate(userId, senha);
		definirUsuarioAuditoria(usuario.id as string);

		// Lazy binding para login local também: vincula o docente sem usuário com o mesmo e-mail,
		// só se ele for o único docente com o e-mail e o usuário ainda não tiver docente (SEG-07).
		if (usuario.email) {
			await this.vincularDocenteNoLoginLocal(usuario.email, usuario.id as string);
		}

		return this.montarRespostaLogin(usuario);
	}

	/** Silencioso: um conflito ou falha não bloqueia o login. */
	private async vincularDocenteNoLoginLocal(email: string, idUsuario: string): Promise<void> {
		try {
			const docentes = await this.authRepository.buscarDocentesPorEmail(email);
			if (docentes.length !== 1 || docentes[0].id_usuario) return;
			const [docente] = docentes;
			await this.provisionamento.verificarIdLivre(idUsuario, "docente", docente.codigo);
			await docente.update({ id_usuario: idUsuario });
		} catch {
			// ID já vinculado a outro docente (ConflictException) ou falha de banco: segue sem vincular.
		}
	}

	private montarRespostaLogin(usuario: UsuarioEntity) {
		const token = this.gerarToken(usuario);
		const grupos = usuario.grupos ?? [];

		return {
			token,
			usuario: {
				id: usuario.id,
				nome: usuario.nome,
				email: usuario.email,
				grupos: grupos.map((grupo) => ({
					id: grupo.id,
					nome: grupo.nome,
					descricao: grupo.descricao,
					consulta_todos: (grupo as unknown as { consulta_todos?: unknown }).consulta_todos,
				})),
				// Mesmos cursos de /auth/me: a coordenação precisa deles logo após o login.
				cursos: usuario.cursos ?? [],
			},
		};
	}

	validarToken(token: string): JwtPayload {
		let payload: JwtPayload;
		try {
			payload = this.jwtService.verify<JwtPayload>(token, { algorithms: ["HS256"] });
		} catch {
			throw new Error("Token inválido");
		}
		if (!tokenComValidade(payload)) {
			throw new Error("Token inválido");
		}
		return payload;
	}

	/** Assinatura, validade e versão (token não revogado por logout). */
	async validarTokenAtivo(token: string): Promise<JwtPayload> {
		const payload = this.validarToken(token);
		const usuario = await this.authRepository.buscarUsuarioPorIdSimples(payload.userId);
		if (!usuario || !tokenDaVersaoAtual(payload, usuario)) {
			throw new Error("Token inválido");
		}
		return payload;
	}

	/** Novo token da mesma sessão; recusa token revogado e sessão com mais de 30 dias. */
	async renovarToken(token: string): Promise<string> {
		const payload = this.validarToken(token);
		const usuario = await this.authRepository.buscarUsuarioPorIdSimples(payload.userId);

		if (!usuario || !tokenDaVersaoAtual(payload, usuario)) {
			throw new Error("Token inválido");
		}

		const sessao = payload.sessao ?? payload.iat;
		if (!Number.isFinite(sessao) || Math.floor(Date.now() / 1000) - sessao > SESSAO_MAXIMA_SEGUNDOS) {
			throw new Error("Token inválido");
		}

		return this.gerarToken(usuario, sessao);
	}

	/** Logout: invalida todos os tokens já emitidos para o usuário (em qualquer dispositivo). */
	async revogarTokens(userId: string): Promise<void> {
		await this.authRepository.incrementarVersaoToken(userId);
	}

	async buscarDadosUsuario(userId: string) {
		const usuario = await this.authRepository.buscarUsuarioPorId(userId);

		if (!usuario) {
			throw new Error("Usuário não encontrado");
		}

		const permissoes = await this.permissoesService.buscarPermissoesDoUsuario(userId);
		const temConsultaTodos = await this.permissoesService.verificarConsultaTodos(userId);

		return {
			id: usuario.id,
			nome: usuario.nome,
			email: usuario.email,
			grupos: usuario.grupos,
			cursos: usuario.cursos,
			permissoes,
			temConsultaTodos,
		};
	}

	async buscarPermissoesUsuario(userId: string) {
		const permissoes = await this.permissoesService.buscarPermissoesDoUsuario(userId);
		const temConsultaTodos = await this.permissoesService.verificarConsultaTodos(userId);

		return { permissoes, temConsultaTodos };
	}
}
