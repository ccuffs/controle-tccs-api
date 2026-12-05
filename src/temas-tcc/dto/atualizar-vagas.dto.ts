import { Type } from "class-transformer";
import { IsArray, IsInt, IsOptional, Min, ValidateIf, ValidateNested } from "class-validator";

/** Vagas de uma área do docente; null apaga o limite próprio (a área volta a seguir o geral). */
export class VagasAreaDto {
	@IsInt()
	id_area_tcc!: number;

	@ValidateIf((o: VagasAreaDto) => o.vagas !== null)
	@IsInt()
	@Min(0)
	vagas!: number | null;
}

/** Vagas de um tema do docente; null apaga o limite próprio (o tema volta a seguir a área ou o geral). */
export class VagasTemaDto {
	@IsInt()
	id_tema_tcc!: number;

	@ValidateIf((o: VagasTemaDto) => o.vagas !== null)
	@IsInt()
	@Min(0)
	vagas!: number | null;
}

/**
 * Corpo de PATCH /temas-tcc/docente/:codigo/curso/:id/vagas. Tudo opcional: só muda o que vier.
 * `vagas` é o total do docente (docente_oferta); `areas` e `temas`, os limites próprios.
 */
export class AtualizarVagasDto {
	@IsOptional()
	@IsInt()
	@Min(0)
	vagas?: number;

	@IsOptional()
	@IsArray()
	@ValidateNested({ each: true })
	@Type(() => VagasAreaDto)
	areas?: VagasAreaDto[];

	@IsOptional()
	@IsArray()
	@ValidateNested({ each: true })
	@Type(() => VagasTemaDto)
	temas?: VagasTemaDto[];

	/** Período das vagas (seletor do topo); sem os dois, vale o atual. */
	@IsOptional()
	ano?: number | string;

	@IsOptional()
	semestre?: number | string;
}
