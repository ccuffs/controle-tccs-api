import { IsOptional, IsString, MaxLength } from "class-validator";

export class AlterarLocalDefesaDto {
	/** Sala ou link da defesa; vazio ou `null` limpa. */
	@IsOptional()
	@IsString()
	@MaxLength(255)
	local?: string | null;
}
