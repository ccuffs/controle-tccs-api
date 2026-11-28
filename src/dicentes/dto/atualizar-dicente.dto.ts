import { IsInt, IsOptional, IsString } from "class-validator";

export class AtualizarDicenteDto {
	@IsOptional()
	@IsString()
	matricula?: string;

	@IsOptional()
	@IsString()
	nome?: string;

	@IsOptional()
	@IsString()
	email?: string;

	/** Só é usado enquanto o discente ainda não tem usuário. */
	@IsOptional()
	@IsString()
	id_usuario?: string;

	@IsOptional()
	@IsInt()
	id_curso?: number;
}
