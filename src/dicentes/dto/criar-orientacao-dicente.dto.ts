import { IsIn, IsInt, IsString } from "class-validator";

/** TCC + orientação para um discente já cadastrado (mesma regra da importação por PDF). */
export class CriarOrientacaoDicenteDto {
	@IsInt()
	ano!: number;

	@IsInt()
	@IsIn([1, 2])
	semestre!: number;

	@IsInt()
	@IsIn([1, 2])
	fase!: number;

	@IsInt()
	id_curso!: number;

	@IsString()
	codigo_docente!: string;
}
