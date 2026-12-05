import { Injectable } from "@nestjs/common";
import { NotificacoesService, ResultadoNotificacao } from "../notificacoes/notificacoes.service";
import { DashboardService } from "./dashboard.service";
import { FiltrosDashboardDto } from "./dto/filtros-dashboard.dto";

/** Cada pessoa recebe no máximo um lembrete do mesmo assunto nesse intervalo. */
export const INTERVALO_LEMBRETE_HORAS = 20;

const dataBr = (ymd: string | null | undefined) => (ymd ? String(ymd).slice(0, 10).split("-").reverse().join("/") : null);

function resposta(r: ResultadoNotificacao) {
	return { enviados: r.enviados, sem_acesso: r.semAcesso, ja_lembrados: r.jaNotificados };
}

/** Lembretes da coordenação (Requer atenção): a lista é sempre recalculada aqui, nunca vem do front. */
@Injectable()
export class LembretesService {
	constructor(
		private readonly dashboardService: DashboardService,
		private readonly notificacoes: NotificacoesService,
	) {}

	async lembrarDocentesSemDisponibilidade(filtros: FiltrosDashboardDto, codigos?: string[]) {
		const lista = await this.dashboardService.calcularDocentesSemDisponibilidadeBanca(filtros);
		const alvo = lista.itens.filter((d) => !codigos || codigos.includes(d.codigo_docente));
		const periodo = `${lista.ano}/${lista.semestre}`;
		const r = await this.notificacoes.notificar(
			{
				tipo: "lembrete",
				titulo: "Cadastre sua disponibilidade para bancas",
				texto: `Você tem convite de banca aceito em ${periodo} e ainda não informou os horários disponíveis.`,
				link: "disponibilidade",
				chave: `lembrete:disponibilidade:${periodo}`,
				intervaloHoras: INTERVALO_LEMBRETE_HORAS,
				incluirAutor: true,
			},
			alvo.map((d) => ({ codigoDocente: d.codigo_docente, perfil: "docente" as const })),
		);
		return { total: alvo.length, ...resposta(r) };
	}

	async lembrarEstudantesSemConviteBanca(filtros: FiltrosDashboardDto, matriculas?: string[]) {
		const lista = await this.dashboardService.calcularEstudantesSemConviteBanca(filtros);
		const alvo = lista.itens.filter((e) => !matriculas || matriculas.includes(e.matricula));
		const total: ResultadoNotificacao = { enviados: 0, semAcesso: 0, jaNotificados: 0 };
		// Um por TCC: o texto leva o prazo do convite da banca de cada oferta.
		for (const e of alvo) {
			const prazo = dataBr(e.prazo_convite);
			const r = await this.notificacoes.notificar(
				{
					tipo: "lembrete",
					titulo: "Convide os membros da sua banca",
					texto: prazo
						? `O prazo para os convites da banca (${e.faseLabel}) é ${prazo}.`
						: `Sua banca (${e.faseLabel}) ainda não tem os convites necessários.`,
					link: "meu-tcc",
					idTcc: e.id_tcc,
					chave: `lembrete:convite-banca:${e.id_tcc}`,
					intervaloHoras: INTERVALO_LEMBRETE_HORAS,
					incluirAutor: true,
				},
				[{ matricula: e.matricula, perfil: "discente" }],
			);
			total.enviados += r.enviados;
			total.semAcesso += r.semAcesso;
			total.jaNotificados += r.jaNotificados;
		}
		return { total: alvo.length, ...resposta(total) };
	}
}
