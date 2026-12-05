import { IsInt, Matches, Max, Min } from "class-validator";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Datas do período letivo (AAAA-MM-DD). Ano e semestre nunca mudam depois de criados. */
export class AtualizarPeriodoLetivoDto {
	@Matches(DATA_ISO, { message: "inicio deve estar no formato AAAA-MM-DD" })
	inicio!: string;

	@Matches(DATA_ISO, { message: "fim deve estar no formato AAAA-MM-DD" })
	fim!: string;
}

export class CriarPeriodoLetivoDto extends AtualizarPeriodoLetivoDto {
	@IsInt()
	@Min(2000)
	@Max(2100)
	ano!: number;

	@IsInt()
	@Min(1)
	@Max(2)
	semestre!: number;
}
