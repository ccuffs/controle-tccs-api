import { Controller, Get, NotFoundException, Param, ParseIntPipe, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { icsHabilitado } from "../common/ical";
import { DashboardService } from "./dashboard.service";
import { AgendaPublicaDto } from "./dto/agenda-publica.dto";
import { LimiteAgendaPublicaGuard } from "./limite-agenda-publica.guard";

/**
 * Rotas sem login. A agenda de defesas de um curso tem os mesmos dados da agenda do discente
 * (discente, título, orientador, avaliadores, local e horário), para divulgação por link.
 * Limitada por IP (LimiteAgendaPublicaGuard).
 */
@Controller("publico")
@UseGuards(LimiteAgendaPublicaGuard)
export class AgendaPublicaController {
	constructor(private readonly dashboardService: DashboardService) {}

	@Get("agenda-defesas/:idCurso")
	async agendaDefesas(
		@Param("idCurso", ParseIntPipe) idCurso: number,
		@Query() query: AgendaPublicaDto,
		@Res({ passthrough: true }) res: Response,
	) {
		// `?formato=ics`: a mesma agenda em iCalendar, para assinar no Google Agenda, Outlook etc.
		if (query.formato === "ics") {
			if (!icsHabilitado()) throw new NotFoundException("Formato indisponível");
			const { nome, ics } = await this.dashboardService.agendaPublicaCursoIcs(idCurso);
			res.setHeader("Content-Type", "text/calendar; charset=utf-8");
			res.setHeader("Content-Disposition", `inline; filename="${nome}.ics"`);
			return ics;
		}
		return this.dashboardService.buscarAgendaPublicaCurso(idCurso, query);
	}
}
