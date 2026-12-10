import { IsInt, IsOptional, IsString, MaxLength } from "class-validator";
import { LIMITES_TEXTO } from "../../common/limites-texto";

export class CriarTrabalhoConclusaoDto {
	@IsInt()
	ano!: number;

	@IsInt()
	semestre!: number;

	@IsInt()
	id_curso!: number;

	@IsInt()
	fase!: number;

	@IsString()
	matricula!: string;

	@IsOptional()
	@IsString()
	@MaxLength(LIMITES_TEXTO.tema)
	tema?: string;

	@IsOptional()
	@IsString()
	@MaxLength(LIMITES_TEXTO.titulo)
	titulo?: string;

	@IsOptional()
	@IsString()
	@MaxLength(LIMITES_TEXTO.resumo)
	resumo?: string;
}
