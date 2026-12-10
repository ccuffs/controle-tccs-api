import { Allow, IsBoolean } from "class-validator";

/**
 * Corpo de `PUT /convites/:id/:codigo_docente/:fase`. `aceito` precisa ser booleano (SEG-12);
 * `mensagem_feedback` e `id_tema_tcc` são conferidos no controller (regras próprias).
 */
export class ResponderConviteDto {
	@IsBoolean()
	aceito!: boolean;

	@Allow()
	mensagem_feedback?: unknown;

	@Allow()
	id_tema_tcc?: unknown;
}
