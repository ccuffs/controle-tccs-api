import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { ETAPA_MAXIMA } from "../../common/etapas-tcc";
import { LIMITES_TEXTO } from "../../common/limites-texto";

export class AtualizarTrabalhoConclusaoDto {
	@IsOptional()
	@IsInt()
	ano?: number;

	@IsOptional()
	@IsInt()
	semestre?: number;

	@IsOptional()
	@IsInt()
	id_curso?: number;

	@IsOptional()
	@IsInt()
	fase?: number;

	@IsOptional()
	@IsString()
	matricula?: string;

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

	@IsOptional()
	@IsString()
	@MaxLength(LIMITES_TEXTO.seminario_andamento)
	seminario_andamento?: string;

	@IsOptional()
	@IsInt()
	@Min(0)
	@Max(ETAPA_MAXIMA)
	etapa?: number;

	@IsOptional()
	@IsBoolean()
	aprovado_projeto?: boolean;

	@IsOptional()
	@IsBoolean()
	aprovado_tcc?: boolean;

	@IsOptional()
	@IsString()
	@MaxLength(LIMITES_TEXTO.comentarios_tcc)
	comentarios_tcc?: string;
}
