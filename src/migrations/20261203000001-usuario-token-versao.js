"use strict";

/**
 * Versão dos tokens do usuário: entra no JWT (`tv`) e é conferida a cada requisição. O logout
 * incrementa a versão, o que invalida todos os tokens já emitidos para o usuário (inclusive os
 * de outros dispositivos). Começa em 0: os tokens emitidos antes desta migration (sem `tv`)
 * valem como versão 0 e continuam válidos até o próximo logout ou o fim da validade.
 */
module.exports = {
	async up(queryInterface, Sequelize) {
		const tabela = await queryInterface.describeTable({ schema: "public", tableName: "usuario" });

		if (!tabela.token_versao) {
			await queryInterface.addColumn({ schema: "public", tableName: "usuario" }, "token_versao", {
				type: Sequelize.INTEGER,
				allowNull: false,
				defaultValue: 0,
			});
		}
	},

	async down(queryInterface) {
		await queryInterface.removeColumn({ schema: "public", tableName: "usuario" }, "token_versao");
	},
};
