import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsOptional, IsString, Matches, MaxLength, ValidateIf, ValidateNested } from "class-validator";

export class PrazoMarcoDto {
	@IsString()
	@MaxLength(40)
	marco!: string;

	/** AAAA-MM-DD; `null` (ou ausente) remove o prazo do marco. */
	@IsOptional()
	@ValidateIf((_, v) => v !== null)
	@Matches(/^\d{4}-\d{2}-\d{2}$/)
	data_limite?: string | null;
}

/** Prazos de todos os marcos da oferta: substituem os anteriores. */
export class SalvarPrazosDto {
	@IsArray()
	@ArrayMaxSize(20)
	@ValidateNested({ each: true })
	@Type(() => PrazoMarcoDto)
	prazos!: PrazoMarcoDto[];
}
