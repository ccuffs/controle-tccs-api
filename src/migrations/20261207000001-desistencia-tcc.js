"use strict";

/**
 * Desistência do TCC: o orientador principal, a coordenação ou o admin marcam o TCC (a linha do
 * período/fase) como desistente. O TCC é desistente quando `desistente_em` não é nulo.
 */
const TABELA = { schema: "public", tableName: "trabalho_conclusao" };

module.exports = {
	async up(queryInterface, Sequelize) {
		const table = await queryInterface.describeTable(TABELA);

		if (!table.desistente_em) {
			await queryInterface.addColumn(TABELA, "desistente_em", { type: Sequelize.DATE, allowNull: true });
		}
		if (!table.desistente_por) {
			await queryInterface.addColumn(TABELA, "desistente_por", { type: Sequelize.STRING(100), allowNull: true });
		}
		if (!table.motivo_desistencia) {
			await queryInterface.addColumn(TABELA, "motivo_desistencia", { type: Sequelize.TEXT, allowNull: true });
		}
	},

	async down(queryInterface) {
		const table = await queryInterface.describeTable(TABELA);
		for (const coluna of ["motivo_desistencia", "desistente_por", "desistente_em"]) {
			if (table[coluna]) await queryInterface.removeColumn(TABELA, coluna);
		}
	},
};
