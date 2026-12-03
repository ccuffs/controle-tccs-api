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
import { OfertasTccModule } from "../ofertas-tcc/ofertas-tcc.module";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { AgendaPublicaController } from "./agenda-publica.controller";
import { DashboardController } from "./dashboard.controller";
import { DashboardRepository } from "./dashboard.repository";
import { DashboardService } from "./dashboard.service";
import { EscopoDocenteService } from "./escopo-docente.service";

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
	],
	controllers: [DashboardController, AgendaPublicaController],
	providers: [DashboardRepository, DashboardService, EscopoDocenteService],
})
export class DashboardModule {}
