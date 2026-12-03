import { IsIn, IsNumberString, IsOptional } from "class-validator";

/** Filtros da agenda pública de defesas: só período e fase (nada de docente, curso pela rota). */
export class AgendaPublicaDto {
	@IsOptional()
	@IsNumberString()
	ano?: string;

	@IsOptional()
	@IsIn(["1", "2"])
	semestre?: string;

	@IsOptional()
	@IsIn(["1", "2"])
	fase?: string;

	/** "ics": agenda do curso em iCalendar, para assinar ou importar num calendário. */
	@IsOptional()
	@IsIn(["json", "ics"])
	formato?: "json" | "ics";
}
