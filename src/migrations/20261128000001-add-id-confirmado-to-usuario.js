"use strict";

/**
 * `usuario.id_confirmado`: false quando o ID UFFS foi obtido do e-mail institucional
 * sem confirmação no LDAP (indisponível no cadastro). É confirmado no primeiro login via
 * LDAP ou ao salvar o cadastro com o LDAP disponível. Usuários existentes: true.
 */
module.exports = {
	async up(queryInterface, Sequelize) {
		const table = await queryInterface.describeTable({ schema: "public", tableName: "usuario" });

		if (!table.id_confirmado) {
			await queryInterface.addColumn({ schema: "public", tableName: "usuario" }, "id_confirmado", {
				type: Sequelize.BOOLEAN,
				allowNull: false,
				defaultValue: true,
			});
		}
	},

	async down(queryInterface) {
		await queryInterface.removeColumn({ schema: "public", tableName: "usuario" }, "id_confirmado");
	},
};
