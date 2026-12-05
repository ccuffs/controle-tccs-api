import { ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString } from "class-validator";

export const PAPEIS_DOCENTE = ["orientador", "banca"] as const;
export type PapelDocente = (typeof PAPEIS_DOCENTE)[number];

export class CriarDocenteDto {
	@IsString()
	codigo!: string;

	@IsString()
	email!: string;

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

	/** ID UFFS informado no drawer; sem ele, é obtido pelo e-mail ou no LDAP. */
	@IsOptional()
	@IsString()
	id_usuario?: string;

	/** Papéis no curso `id_curso`: orientador (orientadores_curso) e/ou banca (banca_curso). */
	@IsOptional()
	@IsArray()
	@ArrayUnique()
	@IsIn(PAPEIS_DOCENTE, { each: true })
	papeis?: PapelDocente[];

	@IsOptional()
	@IsInt()
	id_curso?: number;
}
