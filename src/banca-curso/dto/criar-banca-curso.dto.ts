import { IsInt, IsString } from "class-validator";

export class CriarBancaCursoDto {
	@IsInt()
	id_curso!: number;

	@IsString()
	codigo_docente!: string;
}
