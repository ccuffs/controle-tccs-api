import { IsBoolean, IsInt, IsOptional, IsString } from "class-validator";

export class AtualizarDocenteDto {
	@IsString()
	codigo!: string;

	@IsOptional()
	@IsString()
	email?: string;

	@IsOptional()
	@IsString()
	nome?: string;

	@IsOptional()
	@IsInt()
	sala?: number;

	@IsOptional()
	@IsInt()
	siape?: number;

	@IsOptional()
	@IsBoolean()
	externo?: boolean;

	@IsOptional()
	@IsString()
	instituicao?: string;

	/** Só é usado enquanto o docente ainda não tem usuário. */
	@IsOptional()
	@IsString()
	id_usuario?: string;
}
