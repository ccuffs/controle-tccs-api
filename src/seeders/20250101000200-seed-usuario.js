"use strict";

module.exports = {
	async up(queryInterface, Sequelize) {
		await queryInterface.bulkInsert(
			"usuario",
			[
				{
					id: "docente65",
					nome: "Docente 65",
					email: "docente65@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente73",
					nome: "Docente 73",
					email: "docente73@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente72",
					nome: "Docente 72",
					email: "docente72@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "discente01",
					nome: "Discente 01",
					email: null,
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "discente02",
					nome: "Discente 02",
					email: null,
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente68",
					nome: "Docente 68",
					email: "docente68@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente63",
					nome: "Docente 63",
					email: "docente63@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente75",
					nome: "Docente 75",
					email: "docente75@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente74",
					nome: "Docente 74",
					email: "docente74@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente64",
					nome: "Docente 64",
					email: "docente64@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente76",
					nome: "Docente 76",
					email: "docente76@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente67",
					nome: "Docente 67",
					email: "docente67@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente66",
					nome: "Docente 66",
					email: "docente66@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente77",
					nome: "Docente 77",
					email: "docente77@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id: "docente69",
					nome: "Docente 69",
					email: "docente69@exemplo.edu.br",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
			],
			{},
		);
	},

	async down(queryInterface, Sequelize) {
		await queryInterface.bulkDelete("usuario", null, {});
	},
};
