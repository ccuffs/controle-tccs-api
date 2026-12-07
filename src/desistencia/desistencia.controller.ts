import { Body, Controller, Delete, HttpException, Param, Post, UseGuards } from "@nestjs/common";
import { RequerGrupo } from "../common/decorators/grupos.decorator";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { EscopoCurso } from "../common/escopo-curso/escopo-curso";
import { GruposGuard } from "../common/guards/grupos.guard";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { UsuarioEntity } from "../database/entities";
import { Permissoes } from "../permissoes/permissoes.enum";
import { PermissoesService } from "../permissoes/permissoes.service";
import { DesistenciaService } from "./desistencia.service";
import { MarcarDesistenciaDto } from "./dto/marcar-desistencia.dto";

/** Marcar e desfazer a desistência do TCC: orientador principal, coordenação (no próprio curso) e admin. */
@Controller("trabalho-conclusao")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class DesistenciaController {
	constructor(
		private readonly desistenciaService: DesistenciaService,
		private readonly permissoesService: PermissoesService,
	) {}

	private async exigirEquipe(idTcc: number, usuario: UsuarioEntity): Promise<void> {
		if (!Number.isInteger(idTcc)) throw new HttpException({ message: "Parâmetros inválidos" }, 400);
		const userId = usuario.id as string;
		const liberado =
			(await this.permissoesService.ehCoordenacaoOuAdmin(userId)) ||
			(await this.permissoesService.orientadorPrincipalDoTcc(userId, idTcc));
		if (!liberado) {
			throw new HttpException({ message: "Permissão negada: só o orientador do TCC ou a coordenação marcam a desistência" }, 403);
		}
	}

	@Post(":id/desistencia")
	@EscopoCurso({ tcc: ["params.id"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.EDITAR)
	async marcar(@Param("id") id: string, @Body() dados: MarcarDesistenciaDto, @UsuarioAtual() usuario: UsuarioEntity) {
		await this.exigirEquipe(Number(id), usuario);
		const resultado = await this.desistenciaService.marcar(Number(id), dados.motivo);
		return { message: "TCC marcado como desistente", ...resultado };
	}

	@Delete(":id/desistencia")
	@EscopoCurso({ tcc: ["params.id"] })
	@UseGuards(GruposGuard)
	@RequerGrupo(Permissoes.GRUPOS.ORIENTADOR, Permissoes.GRUPOS.PROFESSOR_CCR, Permissoes.GRUPOS.ADMIN)
	@RequerPermissao(Permissoes.TRABALHO_CONCLUSAO.EDITAR)
	async desfazer(@Param("id") id: string, @UsuarioAtual() usuario: UsuarioEntity) {
		await this.exigirEquipe(Number(id), usuario);
		await this.desistenciaService.desfazer(Number(id));
		return { message: "Desistência desfeita" };
	}
}
