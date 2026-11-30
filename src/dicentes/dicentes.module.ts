import { Module } from "@nestjs/common";
import { SequelizeModule } from "@nestjs/sequelize";
import { DicenteEntity, OrientacaoEntity, TrabalhoConclusaoEntity } from "../database/entities";
import { PermissoesModule } from "../permissoes/permissoes.module";
import { DicentesController } from "./dicentes.controller";
import { DicentesRepository } from "./dicentes.repository";
import { DicentesService } from "./dicentes.service";
import { PdfDicentesService } from "./pdf-dicentes.service";
import { UsuariosModule } from "../usuarios/usuarios.module";
import { OrientacoesModule } from "../orientacoes/orientacoes.module";

@Module({
	imports: [
		SequelizeModule.forFeature([DicenteEntity, TrabalhoConclusaoEntity, OrientacaoEntity]),
		PermissoesModule,
		UsuariosModule,
		OrientacoesModule,
	],
	controllers: [DicentesController],
	providers: [DicentesRepository, DicentesService, PdfDicentesService],
})
export class DicentesModule {}
