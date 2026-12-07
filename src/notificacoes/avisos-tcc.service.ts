import { Injectable, Logger } from "@nestjs/common";
import { InjectConnection } from "@nestjs/sequelize";
import { QueryTypes, Sequelize } from "sequelize";
import { CONVITE_ENCERRADO_COORDENACAO } from "../common/convites";
import { Destinatario, NotificacoesService } from "./notificacoes.service";

/** Membros e data da defesa de uma fase, lidos antes e depois de uma alteração. */
export interface SituacaoDefesa {
	membros: { codigo: string; orientador: boolean }[];
	/** ISO do horário gravado (horário local como UTC) ou null sem data. */
	data: string | null;
	local: string | null;
}

export interface ResultadoFase {
	fase: number;
	aprovado: boolean;
}

const rotuloFase = (fase: number) => (fase === 2 ? "TCC" : "Projeto");

/** "2026-12-03T14:00:00.000Z" → "03/12/2026 às 14:00" (o horário local é gravado como UTC). */
function dataHoraBr(iso: string): string {
	const d = new Date(iso);
	const p = (n: number) => String(n).padStart(2, "0");
	return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} às ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

const juntar = (...partes: (string | null | undefined)[]) => partes.filter(Boolean).join(" · ");

/**
 * Eventos do TCC que viram notificação (convites, orientação, defesas e resultado). Cada método é
 * chamado depois que a operação foi confirmada no banco e nunca lança erro.
 */
@Injectable()
export class AvisosTccService {
	private readonly logger = new Logger(AvisosTccService.name);

	constructor(
		private readonly notificacoes: NotificacoesService,
		@InjectConnection() private readonly sequelize: Sequelize,
	) {}

	private async seguro(nome: string, acao: () => Promise<void>): Promise<void> {
		try {
			await acao();
		} catch (erro) {
			this.logger.error(`Falha ao notificar ${nome}: ${(erro as Error).message}`);
		}
	}

	static chaveConvite(idTcc: number, codigoDocente: string, fase: number): string {
		return `convite:${idTcc}:${codigoDocente}:${fase}`;
	}

	/** Convite enviado e ainda sem resposta: avisa o docente convidado. */
	conviteCriado(idTcc: number, codigoDocente: string, fase: number, orientacao: boolean): Promise<void> {
		return this.seguro("convite criado", async () => {
			const tcc = await this.notificacoes.participantesTcc(idTcc);
			const nomes = await this.notificacoes.nomes([], tcc.discente?.matricula ? [tcc.discente.matricula] : []);
			const discente = tcc.discente?.matricula ? nomes.get(tcc.discente.matricula) : undefined;
			await this.notificacoes.notificar(
				{
					tipo: "convite",
					titulo: orientacao ? "Novo convite de orientação" : `Novo convite para banca (${rotuloFase(fase)})`,
					texto: juntar(discente, tcc.titulo),
					link: "convites",
					idTcc,
					chave: AvisosTccService.chaveConvite(idTcc, codigoDocente, fase),
				},
				[{ codigoDocente, perfil: "docente" }],
			);
		});
	}

	/** Resposta do convite: avisa o discente (e o orientador, se for de banca) e encerra o aviso do docente. */
	conviteRespondido(idTcc: number, codigoDocente: string, fase: number, aceito: boolean, mensagem?: string): Promise<void> {
		return this.seguro("convite respondido", async () => {
			const [convite] = await this.sequelize.query<{ orientacao: boolean }>(
				`SELECT orientacao FROM public.convite WHERE id_tcc = :idTcc AND codigo_docente = :codigoDocente AND fase = :fase`,
				{ replacements: { idTcc, codigoDocente, fase }, type: QueryTypes.SELECT },
			);
			const orientacao = convite?.orientacao !== false;
			await this.marcarConvitesRespondidos(idTcc);

			const tcc = await this.notificacoes.participantesTcc(idTcc);
			const nomes = await this.notificacoes.nomes([codigoDocente], tcc.discente?.matricula ? [tcc.discente.matricula] : []);
			const docente = nomes.get(codigoDocente) ?? "O docente";
			const discente = tcc.discente?.matricula ? nomes.get(tcc.discente.matricula) : undefined;
			if (!aceito && mensagem === CONVITE_ENCERRADO_COORDENACAO) {
				await this.conviteEncerrado(idTcc, codigoDocente, fase, orientacao, tcc, docente, discente);
				return;
			}
			const verbo = aceito ? "aceitou" : "recusou";
			const assunto = orientacao ? "o convite de orientação" : `o convite para a banca (${rotuloFase(fase)})`;
			const evento = {
				tipo: aceito ? "convite_aceito" : "convite_recusado",
				texto: aceito ? null : mensagem || null,
				idTcc,
				chave: `resposta:${AvisosTccService.chaveConvite(idTcc, codigoDocente, fase)}`,
			};
			if (tcc.discente) {
				await this.notificacoes.notificar(
					{ ...evento, titulo: `${docente} ${verbo} ${assunto}`, link: aceito ? "meu-tcc" : "convites" },
					[tcc.discente],
				);
			}
			if (!orientacao) {
				const orientadores = tcc.orientadores.filter((o) => o.codigoDocente !== codigoDocente);
				await this.notificacoes.notificar(
					{
						...evento,
						titulo: `${docente} ${verbo} ${assunto}`,
						texto: juntar(discente, aceito ? null : mensagem),
						link: "orientandos",
					},
					orientadores,
				);
			}
		});
	}

	/**
	 * Convite pendente encerrado pela coordenação (T2-CCR-02): não é uma recusa do docente. O discente
	 * fica livre para convidar outro docente (ou o mesmo, que reabre o convite); o aviso do docente
	 * substitui o do convite (mesma chave), e os orientadores sabem do encerramento na banca.
	 */
	private async conviteEncerrado(
		idTcc: number,
		codigoDocente: string,
		fase: number,
		orientacao: boolean,
		tcc: { discente: Destinatario | null; orientadores: Destinatario[] },
		docente: string,
		discente: string | undefined,
	): Promise<void> {
		const chave = AvisosTccService.chaveConvite(idTcc, codigoDocente, fase);
		const assunto = orientacao ? "convite de orientação" : `convite para a banca (${rotuloFase(fase)})`;
		const evento = { tipo: "convite_encerrado", idTcc };
		if (tcc.discente) {
			await this.notificacoes.notificar(
				{
					...evento,
					titulo: `A coordenação encerrou seu convite para ${docente}`,
					texto: "Você já pode convidar outro docente",
					link: "convites",
					chave: `resposta:${chave}`,
				},
				[tcc.discente],
			);
		}
		await this.notificacoes.notificar(
			{
				...evento,
				titulo: `A coordenação encerrou o ${assunto} de ${discente ?? "um discente"}`,
				link: "convites",
				chave,
			},
			[{ codigoDocente, perfil: "docente" }],
		);
		if (!orientacao) {
			await this.notificacoes.notificar(
				{
					...evento,
					titulo: `A coordenação encerrou o ${assunto} de ${docente}`,
					texto: discente ?? null,
					link: "orientandos",
					chave: `resposta:${chave}`,
				},
				tcc.orientadores.filter((o) => o.codigoDocente !== codigoDocente),
			);
		}
	}

	/** Convite cancelado ou apagado: some o aviso do docente. */
	conviteExcluido(idTcc: number, codigoDocente: string, fase: number): Promise<void> {
		return this.seguro("convite excluído", () =>
			this.notificacoes.descartar(AvisosTccService.chaveConvite(idTcc, codigoDocente, fase)),
		);
	}

	/** Convites do TCC que já têm resposta (inclusive os encerrados quando o orientador foi definido). */
	private async marcarConvitesRespondidos(idTcc: number): Promise<void> {
		const respondidos = await this.sequelize.query<{ codigo_docente: string; fase: number }>(
			`SELECT codigo_docente, fase FROM public.convite WHERE id_tcc = :idTcc AND data_feedback IS NOT NULL`,
			{ replacements: { idTcc }, type: QueryTypes.SELECT },
		);
		for (const c of respondidos) {
			await this.notificacoes.marcarLidasPorChave(AvisosTccService.chaveConvite(idTcc, c.codigo_docente, Number(c.fase)));
		}
	}

	/** Orientação registrada pela coordenação: avisa o docente e o discente. */
	orientacaoDefinida(idTcc: number, codigoDocente: string, orientador: boolean): Promise<void> {
		return this.seguro("orientação definida", async () => {
			await this.marcarConvitesRespondidos(idTcc);
			const tcc = await this.notificacoes.participantesTcc(idTcc);
			const nomes = await this.notificacoes.nomes([codigoDocente], tcc.discente?.matricula ? [tcc.discente.matricula] : []);
			const docente = nomes.get(codigoDocente) ?? codigoDocente;
			const discente = tcc.discente?.matricula ? nomes.get(tcc.discente.matricula) : undefined;
			const papel = orientador ? "orientador" : "coorientador";
			const chave = AvisosTccService.chaveOrientacao(idTcc, codigoDocente);
			// Novo orientador principal: o "A coordenação removeu sua orientação" (troca) perde o sentido.
			if (orientador) await this.notificacoes.descartar(AvisosTccService.chaveOrientacaoRemovida(idTcc));
			await this.notificacoes.notificar(
				{ tipo: "orientacao", titulo: `Você foi registrado como ${papel}`, texto: juntar(discente, tcc.titulo), link: "orientandos", idTcc, chave },
				[{ codigoDocente, perfil: "docente" }],
			);
			if (tcc.discente) {
				await this.notificacoes.notificar(
					{ tipo: "orientacao", titulo: `${docente} foi registrado como seu ${papel}`, link: "meu-tcc", idTcc, chave },
					[tcc.discente],
				);
			}
		});
	}

	static chaveOrientacao(idTcc: number, codigoDocente: string): string {
		return `orientacao:${idTcc}:${codigoDocente}`;
	}

	static chaveOrientacaoRemovida(idTcc: number): string {
		return `orientacao-removida:${idTcc}`;
	}

	/**
	 * Orientação removida pela coordenação (D2-04). O docente que saiu recebe um aviso que substitui o
	 * "Você foi registrado como ..." (mesma chave); o do discente sobre esse docente é apagado. Sem
	 * orientador principal, o discente é avisado para convidar outro. Na troca de orientador (o front
	 * remove e depois registra o novo), orientacaoDefinida apaga esse aviso do discente.
	 */
	orientacaoRemovida(idTcc: number, codigoDocente: string, orientador: boolean): Promise<void> {
		return this.seguro("orientação removida", async () => {
			const chave = AvisosTccService.chaveOrientacao(idTcc, codigoDocente);
			await this.notificacoes.descartar(chave);
			const tcc = await this.notificacoes.participantesTcc(idTcc);
			const nomes = await this.notificacoes.nomes([], tcc.discente?.matricula ? [tcc.discente.matricula] : []);
			const discente = tcc.discente?.matricula ? nomes.get(tcc.discente.matricula) : undefined;
			await this.notificacoes.notificar(
				{
					tipo: "orientacao_removida",
					titulo: `Você não é mais ${orientador ? "orientador" : "coorientador"} de ${discente ?? "um discente"}`,
					texto: tcc.titulo,
					link: "orientandos",
					idTcc,
					chave,
				},
				[{ codigoDocente, perfil: "docente" }],
			);
			if (orientador && tcc.discente) {
				await this.notificacoes.notificar(
					{
						tipo: "orientacao_removida",
						titulo: "A coordenação removeu sua orientação",
						texto: "Convide um novo orientador",
						link: "meu-tcc",
						idTcc,
						chave: AvisosTccService.chaveOrientacaoRemovida(idTcc),
					},
					[tcc.discente],
				);
			}
		});
	}

	/** Membros, data e local da defesa da fase (para comparar antes e depois de uma alteração). */
	async situacaoDefesa(idTcc: number, fase: number): Promise<SituacaoDefesa | null> {
		try {
			const linhas = await this.sequelize.query<{ membro_banca: string; orientador: boolean; data_defesa: Date | null; local: string | null }>(
				`SELECT membro_banca, orientador, data_defesa, local FROM public.defesa WHERE id_tcc = :idTcc AND fase = :fase`,
				{ replacements: { idTcc, fase }, type: QueryTypes.SELECT },
			);
			const comData = linhas.find((l) => l.data_defesa);
			return {
				membros: linhas.map((l) => ({ codigo: l.membro_banca, orientador: !!l.orientador })),
				data: comData?.data_defesa ? new Date(comData.data_defesa).toISOString() : null,
				local: linhas.find((l) => l.local)?.local ?? null,
			};
		} catch (erro) {
			this.logger.error(`Falha ao ler a defesa do TCC ${idTcc}: ${(erro as Error).message}`);
			return null;
		}
	}

	/**
	 * Compara a defesa antes e depois: agendada, remarcada, local alterado ou desmarcada (discente,
	 * orientadores e banca); quem entrou ou saiu da banca recebe um aviso próprio.
	 */
	defesaAlterada(idTcc: number, fase: number, antes: SituacaoDefesa | null, depois: SituacaoDefesa | null): Promise<void> {
		return this.seguro("defesa alterada", async () => {
			if (!antes || !depois) return;
			const tcc = await this.notificacoes.participantesTcc(idTcc);
			const codigosAntes = new Set(antes.membros.map((m) => m.codigo));
			const codigosDepois = new Set(depois.membros.map((m) => m.codigo));
			const entraram = depois.membros.filter((m) => !m.orientador && !codigosAntes.has(m.codigo)).map((m) => m.codigo);
			const sairam = antes.membros.filter((m) => !m.orientador && !codigosDepois.has(m.codigo)).map((m) => m.codigo);

			const nomes = await this.notificacoes.nomes([], tcc.discente?.matricula ? [tcc.discente.matricula] : []);
			const discente = tcc.discente?.matricula ? nomes.get(tcc.discente.matricula) : undefined;
			const quando = depois.data ? dataHoraBr(depois.data) : null;
			const chaveDefesa = `defesa:${idTcc}:${fase}`;
			const etiqueta = `(${rotuloFase(fase)})`;

			let titulo: string | null = null;
			if (!antes.data && depois.data) titulo = `Defesa agendada ${etiqueta}`;
			else if (antes.data && !depois.data) titulo = `Defesa desmarcada ${etiqueta}`;
			else if (antes.data && depois.data && antes.data !== depois.data) titulo = `Defesa remarcada ${etiqueta}`;
			else if (depois.data && (antes.local ?? null) !== (depois.local ?? null)) titulo = `Local da defesa alterado ${etiqueta}`;

			if (titulo) {
				const banca = (depois.data ? depois.membros : antes.membros)
					.filter((m) => !entraram.includes(m.codigo))
					.map((m): Destinatario => ({ codigoDocente: m.codigo, perfil: "docente" }));
				const texto = depois.data ? juntar(quando, depois.local) : null;
				await this.notificacoes.notificar(
					{ tipo: "defesa", titulo, texto: juntar(discente, texto), link: "defesas", idTcc, chave: chaveDefesa },
					[...tcc.orientadores, ...banca],
				);
				if (tcc.discente) {
					await this.notificacoes.notificar(
						{ tipo: "defesa", titulo, texto, link: "meu-tcc", idTcc, chave: chaveDefesa },
						[tcc.discente],
					);
				}
			}
			if (entraram.length) {
				await this.notificacoes.notificar(
					{
						tipo: "banca",
						titulo: `Você foi incluído na banca ${etiqueta}`,
						texto: juntar(discente, quando, depois.data ? depois.local : null),
						link: "defesas",
						idTcc,
						chave: `banca:${idTcc}:${fase}`,
					},
					entraram.map((codigoDocente) => ({ codigoDocente, perfil: "docente" as const })),
				);
			}
			if (sairam.length) {
				await this.notificacoes.notificar(
					{
						tipo: "banca",
						titulo: `Você não faz mais parte da banca ${etiqueta}`,
						texto: discente ?? null,
						link: "defesas",
						idTcc,
						chave: `banca:${idTcc}:${fase}`,
					},
					sairam.map((codigoDocente) => ({ codigoDocente, perfil: "docente" as const })),
				);
			}
		});
	}

	/** Resultado da fase (todas as notas lançadas): avisa o discente e os orientadores. */
	resultadoDefesa(idTcc: number, resultados: ResultadoFase[]): Promise<void> {
		return this.seguro("resultado da defesa", async () => {
			if (!resultados.length) return;
			const tcc = await this.notificacoes.participantesTcc(idTcc);
			const nomes = await this.notificacoes.nomes([], tcc.discente?.matricula ? [tcc.discente.matricula] : []);
			const discente = tcc.discente?.matricula ? nomes.get(tcc.discente.matricula) : undefined;
			for (const r of resultados) {
				const titulo = `Resultado da defesa (${rotuloFase(r.fase)}): ${r.aprovado ? "aprovado" : "reprovado"}`;
				const chave = `resultado:${idTcc}:${r.fase}`;
				if (tcc.discente) {
					await this.notificacoes.notificar({ tipo: "resultado", titulo, link: "meu-tcc", idTcc, chave }, [tcc.discente]);
				}
				await this.notificacoes.notificar(
					{ tipo: "resultado", titulo, texto: discente ?? null, link: "orientandos", idTcc, chave },
					tcc.orientadores,
				);
			}
		});
	}

	static chaveDesistencia(idTcc: number): string {
		return `desistencia:${idTcc}`;
	}

	/**
	 * TCC marcado como desistente: avisa o discente e os orientadores; cada defesa desmarcada avisa a
	 * banca (e os orientadores) com "Defesa desmarcada"; quem teve o convite de banca encerrado e não
	 * estava na defesa recebe aviso próprio. O lembrete de convite de banca do discente é descartado.
	 */
	tccDesistente(
		idTcc: number,
		defesas: { fase: number; antes: SituacaoDefesa }[],
		convitesEncerrados: { codigo: string; fase: number }[],
	): Promise<void> {
		return this.seguro("TCC desistente", async () => {
			await this.notificacoes.descartar(`lembrete:convite-banca:${idTcc}`);
			const tcc = await this.notificacoes.participantesTcc(idTcc);
			const nomes = await this.notificacoes.nomes([], tcc.discente?.matricula ? [tcc.discente.matricula] : []);
			const discente = tcc.discente?.matricula ? nomes.get(tcc.discente.matricula) : undefined;
			const avisados = new Set<string>();

			for (const { fase, antes } of defesas) {
				const banca = antes.membros.filter((m) => !m.orientador).map((m) => m.codigo);
				banca.forEach((c) => avisados.add(c));
				const etiqueta = `(${rotuloFase(fase)})`;
				const titulo = antes.data ? `Defesa desmarcada ${etiqueta}: discente desistiu` : `Banca encerrada ${etiqueta}: discente desistiu`;
				const texto = juntar(discente, antes.data ? dataHoraBr(antes.data) : null);
				await this.notificacoes.notificar(
					{ tipo: "defesa", titulo, texto, link: "defesas", idTcc, chave: `defesa:${idTcc}:${fase}` },
					[...tcc.orientadores, ...banca.map((codigoDocente): Destinatario => ({ codigoDocente, perfil: "docente" }))],
				);
				if (tcc.discente && antes.data) {
					await this.notificacoes.notificar(
						{ tipo: "defesa", titulo: `Defesa desmarcada ${etiqueta}`, link: "meu-tcc", idTcc, chave: `defesa:${idTcc}:${fase}` },
						[tcc.discente],
					);
				}
			}

			for (const c of convitesEncerrados) {
				const chave = AvisosTccService.chaveConvite(idTcc, c.codigo, c.fase);
				if (avisados.has(c.codigo)) {
					await this.notificacoes.marcarLidasPorChave(chave);
					continue;
				}
				await this.notificacoes.notificar(
					{
						tipo: "convite",
						titulo: `Convite de banca encerrado (${rotuloFase(c.fase)}): discente desistiu`,
						texto: discente ?? null,
						link: "convites",
						idTcc,
						chave,
					},
					[{ codigoDocente: c.codigo, perfil: "docente" }],
				);
			}

			const chave = AvisosTccService.chaveDesistencia(idTcc);
			if (tcc.discente) {
				await this.notificacoes.notificar(
					{ tipo: "desistencia", titulo: "Seu TCC foi encerrado por desistência", texto: tcc.titulo, link: "meu-tcc", idTcc, chave },
					[tcc.discente],
				);
			}
			await this.notificacoes.notificar(
				{ tipo: "desistencia", titulo: "TCC marcado como desistente", texto: juntar(discente, tcc.titulo), link: "orientandos", idTcc, chave },
				tcc.orientadores,
			);
		});
	}

	/** Desistência desfeita: avisa o discente e os orientadores (bancas e convites não voltam). */
	tccReativado(idTcc: number): Promise<void> {
		return this.seguro("TCC reativado", async () => {
			const tcc = await this.notificacoes.participantesTcc(idTcc);
			const nomes = await this.notificacoes.nomes([], tcc.discente?.matricula ? [tcc.discente.matricula] : []);
			const discente = tcc.discente?.matricula ? nomes.get(tcc.discente.matricula) : undefined;
			const chave = AvisosTccService.chaveDesistencia(idTcc);
			if (tcc.discente) {
				await this.notificacoes.notificar(
					{ tipo: "desistencia", titulo: "Seu TCC foi reativado", texto: "Convide a banca e agende a defesa novamente", link: "meu-tcc", idTcc, chave },
					[tcc.discente],
				);
			}
			await this.notificacoes.notificar(
				{ tipo: "desistencia", titulo: "Desistência do TCC desfeita", texto: juntar(discente, tcc.titulo), link: "orientandos", idTcc, chave },
				tcc.orientadores,
			);
		});
	}
}
