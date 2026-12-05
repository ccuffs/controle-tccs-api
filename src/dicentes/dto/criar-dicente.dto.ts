import { IsInt, IsOptional, IsString } from "class-validator";

export class CriarDicenteDto {
	@IsString()
	matricula!: string;

	@IsString()
	nome!: string;

	@IsString()
	email!: string;

	/** ID UFFS informado no drawer; sem ele, é obtido pelo e-mail ou no LDAP. */
	@IsOptional()
	@IsString()
	id_usuario?: string;

	/** Curso a vincular ao usuário (usuario_curso). */
	@IsOptional()
	@IsInt()
	id_curso?: number;
}
