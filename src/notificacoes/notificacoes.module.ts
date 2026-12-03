import { Module } from "@nestjs/common";
import { AnoSemestreModule } from "../ano-semestre/ano-semestre.module";
import { AvisosTccService } from "./avisos-tcc.service";
import { NotificacoesController } from "./notificacoes.controller";
import { NotificacoesService } from "./notificacoes.service";

@Module({
	imports: [AnoSemestreModule],
	controllers: [NotificacoesController],
	providers: [NotificacoesService, AvisosTccService],
	exports: [NotificacoesService, AvisosTccService],
})
export class NotificacoesModule {}
