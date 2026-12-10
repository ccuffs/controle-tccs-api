import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, ValidateIf } from "class-validator";
import { LIMITES_TEXTO } from "../../common/limites-texto";

export class CriarConviteDto {
	@IsInt()
	id_tcc!: number;

	@IsString()
	codigo_docente!: string;

	@IsOptional()
	@IsInt()
	fase?: number;

	@IsOptional()
	@IsString()
	@MaxLength(LIMITES_TEXTO.mensagem_envio)
	mensagem_envio?: string;

	@IsOptional()
	@IsString()
	mensagem_feedback?: string;

	@IsOptional()
	data_feedback?: Date;

	@IsOptional()
	@IsBoolean()
	orientacao?: boolean;

	/** Tema do catálogo escolhido pelo discente (só em convite de orientação); o docente confirma no aceite. */
	@IsOptional()
	@ValidateIf((o: CriarConviteDto) => o.id_tema_tcc !== null)
	@IsInt()
	id_tema_tcc?: number | null;
}
