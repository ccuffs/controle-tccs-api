import { Module } from "@nestjs/common";
import { AnoSemestreModule } from "../ano-semestre/ano-semestre.module";
import { NotificacoesModule } from "../notificacoes/notificacoes.module";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { DesistenciaController } from "./desistencia.controller";
import { DesistenciaService } from "./desistencia.service";

@Module({
	imports: [PermissoesModule, NotificacoesModule, AnoSemestreModule],
	controllers: [DesistenciaController],
	providers: [DesistenciaService],
})
export class DesistenciaModule {}
