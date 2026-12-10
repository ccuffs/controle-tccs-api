"use strict";

module.exports = {
	async up(queryInterface, Sequelize) {
		const usuarios = [
			"docente65",
			"discente01",
			"docente73",
			"docente72",
			"discente02",
			"docente68",
			"docente63",
			"docente75",
			"docente74",
			"docente64",
			"docente76",
			"docente67",
			"docente66",
			"docente77",
			"docente69",
		];

		await queryInterface.bulkInsert(
			"usuario_curso",
			usuarios.map((id) => ({
				id_curso: 1,
				id_usuario: id,
				createdAt: new Date(),
				updatedAt: new Date(),
			})),
			{},
		);
	},

	async down(queryInterface, Sequelize) {
		await queryInterface.bulkDelete("usuario_curso", null, {});
	},
};
