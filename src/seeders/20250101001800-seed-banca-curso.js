"use strict";

module.exports = {
	async up(queryInterface, Sequelize) {
		const docentes = [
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
			"docente70",
			"docente71",
		];

		await queryInterface.bulkInsert(
			"banca_curso",
			docentes.map((codigo) => ({
				id_curso: 1,
				codigo_docente: codigo,
				createdAt: new Date(),
				updatedAt: new Date(),
			})),
			{},
		);
	},

	async down(queryInterface, Sequelize) {
		await queryInterface.bulkDelete("banca_curso", null, {});
	},
};
