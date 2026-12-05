"use strict";

/**
 * `ano_semestre.publicado` existe na entity e no seeder, mas não em nenhuma migration: bancos
 * criados só pelas migrations não a têm. Cria a coluna quando falta (o banco legado já a tem).
 */
module.exports = {
	async up(queryInterface, Sequelize) {
		const tabela = await queryInterface.describeTable({ schema: "public", tableName: "ano_semestre" });
		if (!tabela.publicado) {
			await queryInterface.addColumn({ schema: "public", tableName: "ano_semestre" }, "publicado", {
				type: Sequelize.BOOLEAN,
				allowNull: true,
				defaultValue: false,
			});
		}
	},

	// Sem desfazer: a coluna pode ter existido antes desta migration (banco legado).
	async down() {},
};
