import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { AnoSemestreModule } from "../ano-semestre/ano-semestre.module";
import {
	AnoSemestreEntity,
	BancaCursoEntity,
	ConviteEntity,
	CursoEntity,
	DatasDefesaTccEntity,
	DefesaEntity,
	DicenteEntity,
	DocenteEntity,
	DocenteDisponibilidadeBancaEntity,
	OrientacaoEntity,
	OrientadorCursoEntity,
	TrabalhoConclusaoEntity,
} from "../database/entities";
import { NotificacoesModule } from "../notificacoes/notificacoes.module";
import { OfertasTccModule } from "../ofertas-tcc/ofertas-tcc.module";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { AgendaPublicaController } from "./agenda-publica.controller";
import { DashboardController } from "./dashboard.controller";
import { DashboardRepository } from "./dashboard.repository";
import { DashboardService } from "./dashboard.service";
import { EscopoDocenteService } from "./escopo-docente.service";
import { LembretesService } from "./lembretes.service";

@Module({
	imports: [
		SequelizeModule.forFeature([
			TrabalhoConclusaoEntity,
			AnoSemestreEntity,
			ConviteEntity,
			OrientadorCursoEntity,
			OrientacaoEntity,
			DefesaEntity,
			DocenteDisponibilidadeBancaEntity,
			BancaCursoEntity,
			DatasDefesaTccEntity,
			DicenteEntity,
			CursoEntity,
			DocenteEntity,
		]),
		PermissoesModule,
		AnoSemestreModule,
		OfertasTccModule,
		NotificacoesModule,
	],
	controllers: [DashboardController, AgendaPublicaController],
	providers: [DashboardRepository, DashboardService, EscopoDocenteService, LembretesService],
})
export class DashboardModule {}
