import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { AnoSemestreModule } from "../ano-semestre/ano-semestre.module";
import { OfertaTccEntity, PrazoEtapaTccEntity, TrabalhoConclusaoEntity } from "../database/entities";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { OfertasTccController } from "./ofertas-tcc.controller";
import { OfertasTccRepository } from "./ofertas-tcc.repository";
import { OfertasTccService } from "./ofertas-tcc.service";
import { PrazosEtapaRepository } from "./prazos-etapa.repository";

@Module({
	imports: [
		SequelizeModule.forFeature([OfertaTccEntity, TrabalhoConclusaoEntity, PrazoEtapaTccEntity]),
		PermissoesModule,
		AnoSemestreModule,
	],
	controllers: [OfertasTccController],
	providers: [OfertasTccRepository, OfertasTccService, PrazosEtapaRepository],
	exports: [OfertasTccService],
})
export class OfertasTccModule {}
