import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { RequerPermissao } from "../common/decorators/permissoes.decorator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { PermissoesGuard } from "../common/guards/permissoes.guard";
import { Permissoes } from "../permissoes/permissoes.enum";
import { ProvisionamentoUsuarioService, TipoPessoa } from "./provisionamento-usuario.service";

@Controller("usuarios")
@UseGuards(JwtAuthGuard, PermissoesGuard)
export class UsuariosController {
	constructor(private readonly provisionamento: ProvisionamentoUsuarioService) {}

	/** Sugere o ID UFFS (e-mail institucional ou LDAP) para o drawer de cadastro. */
	@Get("id-uffs")
	@RequerPermissao(
		Permissoes.DICENTE.CRIAR,
		Permissoes.DICENTE.EDITAR,
		Permissoes.DOCENTE.CRIAR,
		Permissoes.DOCENTE.EDITAR,
	)
	async buscarIdUffs(
		@Query("email") email?: string,
		@Query("nome") nome?: string,
		@Query("tipo") tipo?: string,
	) {
		const tipoPessoa: TipoPessoa = tipo === "docente" ? "docente" : "discente";
		const { id, motivo, confirmado } = await this.provisionamento.resolverIdUffs({ email, nome, tipo: tipoPessoa });
		return { id_usuario: id, motivo, confirmado };
	}
}
