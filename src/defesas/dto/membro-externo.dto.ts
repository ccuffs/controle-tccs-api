import { Type } from "class-transformer";
import { IsEmail, IsInt, IsObject, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";

export class DadosDocenteExternoDto {
	@IsOptional()
	@IsString()
	codigo?: string;

	@IsOptional()
	@IsString()
	nome?: string;

	@IsOptional()
	@IsEmail()
	@MaxLength(255)
	email?: string;

	@IsOptional()
	@IsInt()
	siape?: number;

	@IsOptional()
	@IsString()
	instituicao?: string;
}

export class AdicionarMembroExternoDto {
	@IsOptional()
	@IsInt()
	id_tcc?: number;

	@IsOptional()
	@IsInt()
	fase?: number;

	@IsOptional()
	@IsString()
	data_hora_defesa?: string;

	// Sem ValidateNested o objeto passava sem nenhuma validação (o whitelist não entra nele).
	@IsOptional()
	@IsObject()
	@ValidateNested()
	@Type(() => DadosDocenteExternoDto)
	docente?: DadosDocenteExternoDto;
}
