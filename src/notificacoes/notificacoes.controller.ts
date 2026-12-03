import { Controller, Get, HttpException, Param, Put, Query, UseGuards } from "@nestjs/common";
import { UsuarioAtual } from "../common/decorators/usuario-atual.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { UsuarioEntity } from "../database/entities";
import { NotificacoesService } from "./notificacoes.service";

const LIMITE_PADRAO = 30;
const LIMITE_MAXIMO = 100;

/** Notificações do próprio usuário: qualquer perfil autenticado, sempre restrito às suas. */
@Controller("notificacoes")
@UseGuards(JwtAuthGuard)
export class NotificacoesController {
	constructor(private readonly notificacoesService: NotificacoesService) {}

	@Get()
	async listar(
		@UsuarioAtual() usuario: UsuarioEntity,
		@Query("limite") limite?: string,
		@Query("nao_lidas") naoLidas?: string,
	) {
		const n = Number(limite);
		const max = Number.isInteger(n) && n > 0 ? Math.min(n, LIMITE_MAXIMO) : LIMITE_PADRAO;
		const notificacoes = await this.notificacoesService.listar(usuario.id as string, max, naoLidas === "true");
		return { notificacoes };
	}

	@Get("contagem")
	contagem(@UsuarioAtual() usuario: UsuarioEntity) {
		return this.notificacoesService.contar(usuario.id as string);
	}

	@Put("lidas")
	async marcarTodas(@UsuarioAtual() usuario: UsuarioEntity) {
		await this.notificacoesService.marcarTodas(usuario.id as string);
		return { message: "Notificações marcadas como lidas" };
	}

	@Put(":id/lida")
	async marcarLida(@Param("id") id: string, @UsuarioAtual() usuario: UsuarioEntity) {
		const n = Number(id);
		if (!Number.isInteger(n) || n <= 0) throw new HttpException({ message: "Notificação inválida" }, 400);
		if (!(await this.notificacoesService.marcarLida(usuario.id as string, n))) {
			throw new HttpException({ message: "Notificação não encontrada" }, 404);
		}
		return { message: "Notificação marcada como lida" };
	}
}
