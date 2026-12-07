import { Injectable, Logger } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { QueryTypes, Sequelize } from "sequelize";
import { AnoSemestreService } from "../ano-semestre/ano-semestre.service";
import { usuarioAuditoriaAtual } from "../common/auditoria/contexto-auditoria";

/** Perfil em que o link da notificação abre no front. */
export type PerfilNotificacao = "docente" | "discente" | "coordenacao";

/** Quem recebe: o usuário direto ou o docente/discente (resolvido para o usuário vinculado). */
export interface Destinatario {
	idUsuario?: string | null;
	codigoDocente?: string | null;
	matricula?: string | null;
	perfil: PerfilNotificacao;
}

export interface EventoNotificacao {
	tipo: string;
	titulo: string;
	texto?: string | null;
	/** Caminho dentro do perfil (ex.: "convites"). */
	link?: string | null;
	idTcc?: number | null;
	/**
	 * Identifica o assunto: com chave, a pessoa tem no máximo uma notificação daquele assunto (a nova
	 * substitui a antiga e volta a ficar não lida). Sem chave, cada evento gera uma notificação.
	 */
	chave?: string | null;
	/** Com chave: só substitui se a anterior tiver mais que isso (lembretes usam 20 h). Padrão 0. */
	intervaloHoras?: number;
	/** Notifica também quem fez a ação (padrão: não). */
	incluirAutor?: boolean;
}

export interface ResultadoNotificacao {
	enviados: number;
	/** Destinatários sem usuário no sistema (nunca entraram). */
	semAcesso: number;
	/** Já tinham notificação do assunto dentro do intervalo. */
	jaNotificados: number;
}

const LIMPEZA_INTERVALO_MS = 24 * 60 * 60 * 1000;
const TAMANHOS = { tipo: 40, titulo: 200, texto: 500, link: 300, chave: 150 } as const;

function cortar(valor: string | null | undefined, max: number): string | null {
	if (valor === null || valor === undefined) return null;
	return valor.length > max ? `${valor.slice(0, max - 1)}…` : valor;
}

/**
 * Notificações dentro do sistema (sino do topo). Os eventos são gravados depois que a operação
 * principal terminou (e foi confirmada no banco): uma falha aqui é registrada no log e nunca
 * desfaz nem interrompe a ação de quem a disparou.
 */
@Injectable()
export class NotificacoesService {
	private readonly logger = new Logger(NotificacoesService.name);
	private ultimaLimpeza = 0;

	constructor(
		@InjectConnection() private readonly sequelize: Sequelize,
		private readonly anoSemestreService: AnoSemestreService,
	) {}

	async notificar(evento: EventoNotificacao, destinatarios: Destinatario[]): Promise<ResultadoNotificacao> {
		const resultado: ResultadoNotificacao = { enviados: 0, semAcesso: 0, jaNotificados: 0 };
		try {
			const resolvidos = await this.resolver(destinatarios);
			const autor = evento.incluirAutor ? undefined : usuarioAuditoriaAtual();
			const vistos = new Set<string>();
			for (const d of resolvidos) {
				if (!d.idUsuario) {
					resultado.semAcesso++;
					continue;
				}
				if (d.idUsuario === autor || vistos.has(d.idUsuario)) continue;
				vistos.add(d.idUsuario);
				const gravou = await this.gravar(d.idUsuario, d.perfil, evento);
				if (gravou) resultado.enviados++;
				else resultado.jaNotificados++;
			}
		} catch (erro) {
			this.logger.error(`Falha ao gravar notificação "${evento.tipo}": ${(erro as Error).message}`);
		}
		return resultado;
	}

	/** Troca código do docente e matrícula pelo usuário vinculado (null quando nunca entrou no sistema). */
	private async resolver(destinatarios: Destinatario[]): Promise<{ idUsuario: string | null; perfil: PerfilNotificacao }[]> {
		const codigos = [...new Set(destinatarios.filter((d) => !d.idUsuario && d.codigoDocente).map((d) => d.codigoDocente as string))];
		const matriculas = [...new Set(destinatarios.filter((d) => !d.idUsuario && !d.codigoDocente && d.matricula).map((d) => d.matricula as string))];
		const porCodigo = new Map<string, string | null>();
		const porMatricula = new Map<string, string | null>();
		if (codigos.length) {
			const linhas = await this.sequelize.query<{ codigo: string; id_usuario: string | null }>(
				`SELECT codigo, id_usuario FROM public.docente WHERE codigo IN (:codigos)`,
				{ replacements: { codigos }, type: QueryTypes.SELECT },
			);
			for (const l of linhas) porCodigo.set(l.codigo, l.id_usuario);
		}
		if (matriculas.length) {
			const linhas = await this.sequelize.query<{ matricula: string; id_usuario: string | null }>(
				`SELECT matricula, id_usuario FROM public.dicente WHERE matricula IN (:matriculas)`,
				{ replacements: { matriculas }, type: QueryTypes.SELECT },
			);
			for (const l of linhas) porMatricula.set(String(l.matricula), l.id_usuario);
		}
		return destinatarios
			.filter((d) => d.idUsuario || d.codigoDocente || d.matricula)
			.map((d) => ({
				perfil: d.perfil,
				idUsuario: d.idUsuario
					? d.idUsuario
					: d.codigoDocente
						? (porCodigo.get(d.codigoDocente) ?? null)
						: (porMatricula.get(String(d.matricula)) ?? null),
			}));
	}

	/** Insere ou substitui (pela chave) a notificação; false quando a anterior ainda está no intervalo. */
	private async gravar(idUsuario: string, perfil: PerfilNotificacao, evento: EventoNotificacao): Promise<boolean> {
		const valores = {
			id_usuario: idUsuario,
			tipo: cortar(evento.tipo, TAMANHOS.tipo),
			titulo: cortar(evento.titulo, TAMANHOS.titulo),
			texto: cortar(evento.texto, TAMANHOS.texto),
			perfil,
			link: cortar(evento.link, TAMANHOS.link),
			id_tcc: evento.idTcc ?? null,
			chave: cortar(evento.chave, TAMANHOS.chave),
			intervalo: Math.max(0, evento.intervaloHoras ?? 0),
		};
		if (!valores.chave) {
			await this.sequelize.query(
				`INSERT INTO public.notificacao (id_usuario, tipo, titulo, texto, perfil, link, id_tcc, "createdAt", "updatedAt")
				 VALUES (:id_usuario, :tipo, :titulo, :texto, :perfil, :link, :id_tcc, now(), now())`,
				{ replacements: valores },
			);
			return true;
		}
		const linhas = await this.sequelize.query<{ id: number }>(
			`INSERT INTO public.notificacao (id_usuario, tipo, titulo, texto, perfil, link, id_tcc, chave, "createdAt", "updatedAt")
			 VALUES (:id_usuario, :tipo, :titulo, :texto, :perfil, :link, :id_tcc, :chave, now(), now())
			 ON CONFLICT (id_usuario, chave) DO UPDATE SET
				tipo = EXCLUDED.tipo, titulo = EXCLUDED.titulo, texto = EXCLUDED.texto, perfil = EXCLUDED.perfil,
				link = EXCLUDED.link, id_tcc = EXCLUDED.id_tcc, lida_em = NULL, "createdAt" = now(), "updatedAt" = now()
			 WHERE notificacao."createdAt" <= now() - make_interval(hours => :intervalo)
			 RETURNING id`,
			{ replacements: valores, type: QueryTypes.SELECT },
		);
		return linhas.length > 0;
	}

	/** Apaga as notificações do assunto (ex.: convite cancelado antes da resposta). */
	async descartar(chave: string): Promise<void> {
		try {
			await this.sequelize.query(`DELETE FROM public.notificacao WHERE chave = :chave`, { replacements: { chave } });
		} catch (erro) {
			this.logger.error(`Falha ao descartar notificação: ${(erro as Error).message}`);
		}
	}

	/** Marca como lidas as notificações do assunto (ex.: convite já respondido). */
	async marcarLidasPorChave(chave: string): Promise<void> {
		try {
			await this.sequelize.query(
				`UPDATE public.notificacao SET lida_em = now() WHERE chave = :chave AND lida_em IS NULL`,
				{ replacements: { chave } },
			);
		} catch (erro) {
			this.logger.error(`Falha ao marcar notificação como lida: ${(erro as Error).message}`);
		}
	}

	/** Discente (dono) e orientadores do TCC, já como destinatários. */
	async participantesTcc(idTcc: number): Promise<{ titulo: string | null; discente: Destinatario | null; orientadores: Destinatario[] }> {
		try {
			const [tcc] = await this.sequelize.query<{ titulo: string | null; matricula: string }>(
				`SELECT titulo, matricula FROM public.trabalho_conclusao WHERE id = :idTcc`,
				{ replacements: { idTcc }, type: QueryTypes.SELECT },
			);
			const orientadores = await this.sequelize.query<{ codigo_docente: string }>(
				`SELECT codigo_docente FROM public.orientacao WHERE id_tcc = :idTcc ORDER BY orientador DESC`,
				{ replacements: { idTcc }, type: QueryTypes.SELECT },
			);
			return {
				titulo: tcc?.titulo ?? null,
				discente: tcc ? { matricula: String(tcc.matricula), perfil: "discente" } : null,
				orientadores: orientadores.map((o) => ({ codigoDocente: o.codigo_docente, perfil: "docente" as const })),
			};
		} catch (erro) {
			this.logger.error(`Falha ao buscar participantes do TCC ${idTcc}: ${(erro as Error).message}`);
			return { titulo: null, discente: null, orientadores: [] };
		}
	}

	/** Nome do docente e do discente para compor textos (sem falhar). */
	async nomes(codigos: string[], matriculas: string[] = []): Promise<Map<string, string>> {
		const mapa = new Map<string, string>();
		try {
			if (codigos.length) {
				const linhas = await this.sequelize.query<{ codigo: string; nome: string }>(
					`SELECT codigo, nome FROM public.docente WHERE codigo IN (:codigos)`,
					{ replacements: { codigos }, type: QueryTypes.SELECT },
				);
				for (const l of linhas) mapa.set(l.codigo, l.nome);
			}
			if (matriculas.length) {
				const linhas = await this.sequelize.query<{ matricula: string; nome: string }>(
					`SELECT matricula, nome FROM public.dicente WHERE matricula IN (:matriculas)`,
					{ replacements: { matriculas }, type: QueryTypes.SELECT },
				);
				for (const l of linhas) mapa.set(String(l.matricula), l.nome);
			}
		} catch {
			// Os textos saem sem nome.
		}
		return mapa;
	}

	listar(idUsuario: string, limite: number, somenteNaoLidas: boolean) {
		return this.sequelize.query<{
			id: number;
			tipo: string;
			titulo: string;
			texto: string | null;
			perfil: string;
			link: string | null;
			id_tcc: number | null;
			lida_em: Date | null;
			createdAt: Date;
		}>(
			`SELECT id, tipo, titulo, texto, perfil, link, id_tcc, lida_em, "createdAt"
			   FROM public.notificacao
			  WHERE id_usuario = :idUsuario ${somenteNaoLidas ? "AND lida_em IS NULL" : ""}
			  ORDER BY "createdAt" DESC, id DESC
			  LIMIT :limite`,
			{ replacements: { idUsuario, limite }, type: QueryTypes.SELECT },
		);
	}

	/** Não lidas e convites pendentes do docente (TCCs do período atual em diante). */
	async contar(idUsuario: string): Promise<{ nao_lidas: number; convites_pendentes: number }> {
		void this.limparAntigas();
		const [{ total }] = await this.sequelize.query<{ total: string }>(
			`SELECT count(*) AS total FROM public.notificacao WHERE id_usuario = :idUsuario AND lida_em IS NULL`,
			{ replacements: { idUsuario }, type: QueryTypes.SELECT },
		);
		const { ano, semestre } = await this.anoSemestreService.calcularAnoSemestreAtual();
		const [{ convites }] = await this.sequelize.query<{ convites: string }>(
			`SELECT count(*) AS convites
			   FROM public.convite c
			   JOIN public.docente d ON d.codigo = c.codigo_docente
			   JOIN public.trabalho_conclusao t ON t.id = c.id_tcc
			  WHERE d.id_usuario = :idUsuario
			    AND c.data_feedback IS NULL
			    AND t.desistente_em IS NULL
			    AND (t.ano > :ano OR (t.ano = :ano AND t.semestre >= :semestre))`,
			{ replacements: { idUsuario, ano, semestre }, type: QueryTypes.SELECT },
		);
		return { nao_lidas: Number(total), convites_pendentes: Number(convites) };
	}

	async marcarLida(idUsuario: string, id: number): Promise<boolean> {
		const linhas = await this.sequelize.query<{ id: number }>(
			`UPDATE public.notificacao SET lida_em = COALESCE(lida_em, now())
			  WHERE id = :id AND id_usuario = :idUsuario
			  RETURNING id`,
			{ replacements: { id, idUsuario }, type: QueryTypes.SELECT },
		);
		return linhas.length > 0;
	}

	async marcarTodas(idUsuario: string): Promise<void> {
		await this.sequelize.query(
			`UPDATE public.notificacao SET lida_em = now() WHERE id_usuario = :idUsuario AND lida_em IS NULL`,
			{ replacements: { idUsuario } },
		);
	}

	/** No máximo uma vez por dia: lidas com mais de 90 dias e qualquer uma com mais de 180. */
	private async limparAntigas(): Promise<void> {
		const agora = Date.now();
		if (agora - this.ultimaLimpeza < LIMPEZA_INTERVALO_MS) return;
		this.ultimaLimpeza = agora;
		try {
			await this.sequelize.query(
				`DELETE FROM public.notificacao
				  WHERE (lida_em IS NOT NULL AND "createdAt" < now() - interval '90 days')
				     OR "createdAt" < now() - interval '180 days'`,
			);
		} catch (erro) {
			this.logger.error(`Falha na limpeza de notificações: ${(erro as Error).message}`);
		}
	}
}
