import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { AnoSemestreModule } from "../ano-semestre/ano-semestre.module";
import {
	AreaTccEntity,
	DocenteOfertaEntity,
	OrientacaoEntity,
	TemaTccEntity,
	TrabalhoConclusaoEntity,
	VagaAreaOfertaEntity,
	VagaTemaOfertaEntity,
} from "../database/entities";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { TemasTccController } from "./temas-tcc.controller";
import { TemasTccRepository } from "./temas-tcc.repository";
import { TemasTccService } from "./temas-tcc.service";

@Module({
	imports: [
		SequelizeModule.forFeature([
			TemaTccEntity,
			AreaTccEntity,
			DocenteOfertaEntity,
			OrientacaoEntity,
			TrabalhoConclusaoEntity,
			VagaAreaOfertaEntity,
			VagaTemaOfertaEntity,
		]),
		PermissoesModule,
		AnoSemestreModule,
	],
	controllers: [TemasTccController],
	providers: [TemasTccRepository, TemasTccService],
	exports: [TemasTccService, TemasTccRepository],
})
export class TemasTccModule {}
