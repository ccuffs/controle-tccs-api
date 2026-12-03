import { IsIn, IsNumberString, IsOptional, IsString } from "class-validator";

/**
 * Os decoradores são obrigatórios: com `ValidationPipe({ whitelist: true })` global,
 * propriedades sem metadados do class-validator são removidas da query.
 */
export class FiltrosDashboardDto {
	@IsOptional()
	@IsNumberString()
	ano?: string;

	@IsOptional()
	@IsNumberString()
	semestre?: string;

	/** defesas-agendadas com incluir_historico: só períodos >= desde_ano/desde_semestre. */
	@IsOptional()
	@IsNumberString()
	desde_ano?: string;

	@IsOptional()
	@IsIn(["1", "2"])
	desde_semestre?: string;

	@IsOptional()
	@IsNumberString()
	id_curso?: string;

	@IsOptional()
	@IsNumberString()
	fase?: string;

	@IsOptional()
	@IsString()
	codigo_docente?: string;

	/** defesas-agendadas: apenas defesas entre agora e agora + `dias`. */
	@IsOptional()
	@IsNumberString()
	dias?: string;

	/** convites-por-periodo: janela móvel dos últimos N meses, agrupada por mês (ignora ano/semestre). */
	@IsOptional()
	@IsNumberString()
	meses?: string;

	/** convites-*-status: idade mínima (em dias) para um convite pendente contar como antigo. Padrão 5. */
	@IsOptional()
	@IsNumberString()
	dias_pendencia?: string;

	/** defesas-agendadas: filtra pelo status derivado da defesa. */
	@IsOptional()
	@IsIn(["agendada", "aguardando_confirmacao", "concluida"])
	status?: "agendada" | "aguardando_confirmacao" | "concluida";

	/** defesas-agendadas: "true" busca em todos os períodos (ano/semestre viram filtros opcionais). */
	@IsOptional()
	@IsIn(["true", "false"])
	incluir_historico?: string;

	/**
	 * defesas-agendadas: "true" traz a agenda completa dos cursos do docente, e não só as defesas
	 * de que ele participa (perfil Orientador; somente leitura). Na coordenação não muda nada.
	 */
	@IsOptional()
	@IsIn(["true", "false"])
	agenda_geral?: string;

	/** defesas-agendadas com agenda_geral: só as defesas de que este docente participa (orientador ou banca). */
	@IsOptional()
	@IsString()
	codigo_participante?: string;

	/** Formato da resposta: JSON (padrão), planilha CSV ou calendário iCalendar (defesas-agendadas). */
	@IsOptional()
	@IsIn(["json", "csv", "ics"])
	formato?: "json" | "csv" | "ics";
}
