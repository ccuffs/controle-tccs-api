import { Controller, Get, Param, ParseIntPipe, Query } from "@nestjs/common";
import { DashboardService } from "./dashboard.service";
import { AgendaPublicaDto } from "./dto/agenda-publica.dto";

/**
 * Rotas sem login. A agenda de defesas de um curso tem os mesmos dados da agenda do discente
 * (discente, título, orientador, avaliadores, local e horário), para divulgação por link.
 */
@Controller("publico")
export class AgendaPublicaController {
	constructor(private readonly dashboardService: DashboardService) {}

	@Get("agenda-defesas/:idCurso")
	async agendaDefesas(@Param("idCurso", ParseIntPipe) idCurso: number, @Query() query: AgendaPublicaDto) {
		return this.dashboardService.buscarAgendaPublicaCurso(idCurso, query);
	}
}
