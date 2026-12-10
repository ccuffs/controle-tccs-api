"use strict";

module.exports = {
	async up(queryInterface, Sequelize) {
		await queryInterface.bulkInsert(
			"usuario_grupo",
			[
				{
					id_grupo: 1,
					id_usuario: "docente65",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 2,
					id_usuario: "docente73",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente72",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente68",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente63",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente75",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente74",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente64",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente76",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente67",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente66",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente77",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 4,
					id_usuario: "discente01",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 4,
					id_usuario: "discente02",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente65",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
				{
					id_grupo: 3,
					id_usuario: "docente73",
					createdAt: new Date(),
					updatedAt: new Date(),
				},
			],
			{},
		);
	},

	async down(queryInterface, Sequelize) {
		await queryInterface.bulkDelete("usuario_grupo", null, {});
	},
};
