"use strict";

module.exports = {
	async up(queryInterface, Sequelize) {
		const orientadores = [
			"docente65",
			"docente68",
			"docente63",
			"docente75",
			"docente74",
			"docente73",
			"docente64",
			"docente76",
			"docente72",
			"docente67",
			"docente66",
			"docente77",
			"docente69",
		];

		await queryInterface.bulkInsert(
			"orientador_curso",
			orientadores.map((codigo) => ({
				id_curso: 1,
				codigo_docente: codigo,
				createdAt: new Date(),
				updatedAt: new Date(),
			})),
			{},
		);
	},

	async down(queryInterface, Sequelize) {
		await queryInterface.bulkDelete("orientador_curso", null, {});
	},
};
