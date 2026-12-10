import { HttpException } from "@nestjs/common";
import { QueryTypes, Sequelize, Transaction } from "sequelize";

/**
 * Desistência do TCC (colunas `desistente_em`, `desistente_por`, `motivo_desistencia` em
 * trabalho_conclusao). Um TCC desistente sai das pendências, atrasos, lembretes e contagens e não
 * aceita mais convites nem agendamento de defesa. Espelho no front: src/utils/formatos.ts.
 */

/** `convite.mensagem_feedback` dos convites de banca encerrados pela desistência. */
export const CONVITE_ENCERRADO_DESISTENCIA = "Convite encerrado: discente desistiu do TCC";

export const MENSAGEM_TCC_DESISTENTE = "TCC marcado como desistente: não é possível alterar convites, banca, defesa, notas ou orientação";

/** Filtro SQL de TCC ativo (não desistente) para o alias informado. */
export const tccAtivoSql = (alias: string) => `${alias}.desistente_em IS NULL`;

/** Lança 409 se o TCC estiver marcado como desistente (TCC inexistente segue para a regra de quem chamou). */
export async function exigirTccAtivo(sequelize: Sequelize, idTcc: number, transaction?: Transaction): Promise<void> {
	if (!Number.isInteger(Number(idTcc))) return;
	const [linha] = await sequelize.query<{ desistente_em: Date | null }>(
		`SELECT desistente_em FROM public.trabalho_conclusao WHERE id = :idTcc`,
		{ replacements: { idTcc: Number(idTcc) }, type: QueryTypes.SELECT, transaction },
	);
	if (linha?.desistente_em) throw new HttpException({ message: MENSAGEM_TCC_DESISTENTE }, 409);
}
