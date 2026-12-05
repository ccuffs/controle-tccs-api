import { Body, Controller, Get, HttpCode, NotFoundException, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { icsHabilitado } from "../common/ical";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { UsuarioEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { DashboardService } from "./dashboard.service";
import { FiltrosDashboardDto } from "./dto/filtros-dashboard.dto";
import { LembrarDocentesDto, LembrarEstudantesDto } from "./dto/lembrar.dto";
import { LembretesService } from "./lembretes.service";
import { EscopoDocenteService } from "./escopo-docente.service";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";

/** Porta de src/resources/dashboard-resource.js + src/services/dashboard-service.js. */
@Controller("dashboard")
@UseGuards(JwtAuthGuard, GruposGuard)
@RequerGrupo(
	Permissoes.GRUPOS.ADMIN,
	Permissoes.GRUPOS.PROFESSOR_CCR,
	Permissoes.GRUPOS.ORIENTADOR,
	Permissoes.GRUPOS.PROFESSOR,
	Permissoes.GRUPOS.BANCA,
)
export class DashboardController {
	constructor(
		private readonly dashboardService: DashboardService,
		private readonly escopo: EscopoDocenteService,
		private readonly lembretes: LembretesService,
	) {}

	@Get("orientadores-definidos")
	@EscopoCurso({ consultaPorCurso: true })
	async contarDicentesComOrientador(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularDicentesComOrientador(await this.escopo.aplicar(usuario.id as string, query));
	}

	@Get("convites-banca-status")
	@EscopoCurso({ consultaPorCurso: true })
	async contarConvitesBancaStatus(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularConvitesBancaStatus(await this.escopo.aplicar(usuario.id as string, query));
	}

	@Get("defesas-agendadas")
	@EscopoCurso({ consultaPorCurso: true })
	async listarDefesasAgendadas(
		@Query() query: FiltrosDashboardDto,
		@UsuarioAtual() usuario: UsuarioEntity,
		@Res({ passthrough: true }) res: Response,
	) {
		let filtros: FiltrosDashboardDto;
		let opcoes: { agendaGeral?: boolean; cursos?: number[] } = {};
		if (query.agenda_geral === "true") {
			const geral = await this.escopo.aplicarAgendaGeral(usuario.id as string, query);
			filtros = geral.filtros;
			opcoes = { agendaGeral: true, cursos: geral.cursos };
		} else {
			filtros = await this.escopo.aplicar(usuario.id as string, query);
		}
		if (query.formato === "ics") {
			if (!icsHabilitado()) throw new NotFoundException("Formato indisponível");
			// Baixada com o token (não é assinatura por URL): a mesma agenda da tela, em iCalendar.
			res.setHeader("Content-Type", "text/calendar; charset=utf-8");
			res.setHeader("Content-Disposition", 'attachment; filename="defesas.ics"');
			return this.dashboardService.defesasAgendadasIcs(filtros, opcoes);
		}
		if (query.formato === "csv") return this.dashboardService.defesasAgendadasCsv(filtros, opcoes);
		return this.dashboardService.buscarDefesasAgendadas(filtros, opcoes);
	}

	/**
	 * Agenda de defesas para o discente: todas as defesas dos cursos dele no período, só com dados
	 * públicos (data, local, discente, título, orientador e avaliadores; sem notas nem matrículas).
	 */
	@Get("agenda-defesas")
	@RequerGrupo(Permissoes.GRUPOS.ESTUDANTE)
	async agendaDefesasDiscente(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		const { cursos, matricula } = await this.escopo.cursosDoDiscente(usuario.id as string, query.id_curso);
		return this.dashboardService.buscarAgendaDefesasPublica(
			{ ano: query.ano, semestre: query.semestre, fase: query.fase, incluir_historico: "true" },
			cursos,
			matricula,
		);
	}

	@Get("tcc-por-etapa")
	@EscopoCurso({ consultaPorCurso: true })
	async contarTccPorEtapa(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularTccPorEtapa(await this.escopo.aplicar(usuario.id as string, query));
	}

	@Get("convites-por-periodo")
	@EscopoCurso({ consultaPorCurso: true })
	async contarConvitesPorPeriodo(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularConvitesPorPeriodo(await this.escopo.aplicar(usuario.id as string, query));
	}

	@Get("convites-orientacao-status")
	@EscopoCurso({ consultaPorCurso: true })
	async contarConvitesOrientacaoStatus(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularConvitesOrientacaoStatus(await this.escopo.aplicar(usuario.id as string, query));
	}

	@Get("orientandos-por-docente")
	@EscopoCurso({ consultaPorCurso: true })
	async contarOrientandosPorDocente(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		const filtros = await this.escopo.aplicar(usuario.id as string, query);
		// CSV: orientandos e bancas aceitas por docente numa planilha só.
		if (query.formato === "csv") return this.dashboardService.docentesCsv(filtros);
		return this.dashboardService.calcularOrientandosPorDocente(filtros);
	}

	@Get("defesas-aceitas-por-docente")
	@EscopoCurso({ consultaPorCurso: true })
	async contarDefesasAceitasPorDocente(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularDefesasAceitasPorDocente(await this.escopo.aplicar(usuario.id as string, query));
	}

	@Get("estudantes-sem-convite-banca")
	@EscopoCurso({ consultaPorCurso: true })
	async listarEstudantesSemConviteBanca(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularEstudantesSemConviteBanca(await this.escopo.aplicar(usuario.id as string, query));
	}

	/** Lembrete no sistema aos discentes da lista (no máximo um a cada 20 h por discente). */
	@Post("estudantes-sem-convite-banca/lembrar")
	@HttpCode(200)
	@RequerGrupo(Permissoes.GRUPOS.ADMIN, Permissoes.GRUPOS.PROFESSOR_CCR)
	@EscopoCurso({ consultaPorCurso: true })
	lembrarEstudantesSemConviteBanca(@Query() query: FiltrosDashboardDto, @Body() corpo: LembrarEstudantesDto) {
		return this.lembretes.lembrarEstudantesSemConviteBanca(query, corpo?.matriculas);
	}

	/** Discentes com etapa atrasada pelos prazos do Calendário do semestre (período atual). */
	@Get("etapas-atrasadas")
	@EscopoCurso({ consultaPorCurso: true })
	async listarEtapasAtrasadas(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularEtapasAtrasadas(await this.escopo.aplicar(usuario.id as string, query));
	}

	@Get("docentes-sem-disponibilidade-banca")
	@EscopoCurso({ consultaPorCurso: true })
	async listarDocentesSemDisponibilidadeBanca(@Query() query: FiltrosDashboardDto, @UsuarioAtual() usuario: UsuarioEntity) {
		return this.dashboardService.calcularDocentesSemDisponibilidadeBanca(await this.escopo.aplicar(usuario.id as string, query));
	}

	/** Lembrete no sistema aos docentes da lista (no máximo um a cada 20 h por docente). */
	@Post("docentes-sem-disponibilidade-banca/lembrar")
	@HttpCode(200)
	@RequerGrupo(Permissoes.GRUPOS.ADMIN, Permissoes.GRUPOS.PROFESSOR_CCR)
	@EscopoCurso({ consultaPorCurso: true })
	lembrarDocentesSemDisponibilidade(@Query() query: FiltrosDashboardDto, @Body() corpo: LembrarDocentesDto) {
		return this.lembretes.lembrarDocentesSemDisponibilidade(query, corpo?.codigos);
	}
}
