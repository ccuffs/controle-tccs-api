import { IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, Max, Min } from "class-validator";

/** Nota de 0 a 10, sem NaN nem infinito (SEG-10). */
export function NotaDefesa(): PropertyDecorator {
	return (alvo, propriedade) => {
		IsNumber({ allowNaN: false, allowInfinity: false })(alvo, propriedade);
		Min(0)(alvo, propriedade);
		Max(10)(alvo, propriedade);
	};
}

export class AtualizarDefesaDto {
	@IsOptional()
	@IsDateString()
	data_defesa?: string;

	/** `null` limpa a nota (o `IsOptional` aceita null e undefined). */
	@IsOptional()
	@NotaDefesa()
	avaliacao?: number | null;

	@IsOptional()
	@IsBoolean()
	orientador?: boolean;

	@IsOptional()
	@IsInt()
	fase?: number;
}

/** Corpo de `PUT /defesas/avaliacao/:id_tcc`. */
export class RegistrarAvaliacaoDto {
	@NotaDefesa()
	avaliacao!: number;
}
