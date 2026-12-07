import { IsOptional, IsString, MaxLength } from "class-validator";

export class MarcarDesistenciaDto {
	@IsOptional()
	@IsString()
	@MaxLength(1000)
	motivo?: string | null;
}
