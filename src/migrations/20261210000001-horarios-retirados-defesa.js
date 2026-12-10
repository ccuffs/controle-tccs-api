"use strict";

/**
 * Horários que o agendamento tirou da disponibilidade de cada membro da banca (hora da defesa e os
 * vizinhos de ±30 min que existiam). Ao cancelar ou mudar a defesa, só esses voltam para o docente.
 * NULL = defesa anterior a esta migration (devolve só a hora da defesa); '{}' = nada foi retirado.
 */
const TABELA = { schema: "public", tableName: "defesa" };

module.exports = {
	async up(queryInterface) {
		const table = await queryInterface.describeTable(TABELA);
		if (!table.horarios_retirados) {
			await queryInterface.sequelize.query(`ALTER TABLE public.defesa ADD COLUMN horarios_retirados TIME[] NULL`);
		}
	},

	async down(queryInterface) {
		const table = await queryInterface.describeTable(TABELA);
		if (table.horarios_retirados) await queryInterface.removeColumn(TABELA, "horarios_retirados");
	},
};
