import { ArrayMaxSize, IsArray, IsOptional, IsString } from "class-validator";

/** Sem lista, lembra todos os itens da lista recalculada no servidor; com ela, só os informados (que estejam na lista). */
export class LembrarDocentesDto {
	@IsOptional()
	@IsArray()
	@ArrayMaxSize(500)
	@IsString({ each: true })
	codigos?: string[];
}

export class LembrarEstudantesDto {
	@IsOptional()
	@IsArray()
	@ArrayMaxSize(500)
	@IsString({ each: true })
	matriculas?: string[];
}
