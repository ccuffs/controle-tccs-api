"use strict";

module.exports = {
	async up(queryInterface, Sequelize) {
		// Helper para criar disponibilidades para um docente em múltiplas datas e horários
		const criarDisponibilidades = (
			codigo_docente,
			fase,
			datas,
			horarios,
		) => {
			const disponibilidades = [];
			for (const data of datas) {
				for (const hora of horarios) {
					disponibilidades.push({
						ano: 2025,
						semestre: 2,
						id_curso: 1,
						fase,
						codigo_docente,
						data_defesa: data,
						hora_defesa: hora,
						createdAt: new Date(),
						updatedAt: new Date(),
					});
				}
			}
			return disponibilidades;
		};

		const todasDisponibilidades = [];

		// Docente 65 - Fase 1
		const datasDocente65Fase1 = [
			"2025-12-11",
			"2025-12-12",
			"2025-12-13",
			"2025-12-14",
			"2025-12-15",
		];
		const horasDocente65Fase1 = [
			"13:30:00",
			"14:00:00",
			"14:30:00",
			"15:00:00",
			"15:30:00",
			"16:00:00",
			"16:30:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades("docente65", 1, datasDocente65Fase1, horasDocente65Fase1),
		);

		// Docente 65 - Fase 1 - mais datas
		const datasDocente65Fase1B = ["2025-12-08", "2025-12-09"];
		todasDisponibilidades.push(
			...criarDisponibilidades("docente65", 1, datasDocente65Fase1B, horasDocente65Fase1),
		);

		// Docente 74 - Fase 2
		const horariosDocente74 = [
			"13:30:00",
			"14:00:00",
			"14:30:00",
			"15:00:00",
			"15:30:00",
			"16:00:00",
			"16:30:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente74",
				2,
				["2025-12-01"],
				horariosDocente74,
			),
		);

		// Docente 73 - Fase 2
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				2,
				["2025-12-02"],
				["21:30:00"],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				2,
				["2025-12-01"],
				["17:00:00", "17:30:00", "18:00:00"],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				2,
				["2025-12-02"],
				["15:30:00", "16:00:00", "16:30:00", "17:00:00"],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				2,
				["2025-12-12"],
				["14:30:00", "15:00:00", "16:30:00"],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				2,
				["2025-12-13"],
				[
					"13:30:00",
					"14:00:00",
					"14:30:00",
					"15:00:00",
					"15:30:00",
					"16:00:00",
					"16:30:00",
					"17:00:00",
					"17:30:00",
					"18:00:00",
					"18:30:00",
					"19:00:00",
					"19:30:00",
					"20:00:00",
					"20:30:00",
					"21:00:00",
					"21:30:00",
				],
			),
		);

		// Docente 72 - Fase 2
		const datasDocente72Fase2 = ["2025-12-03", "2025-12-04"];
		const horasDocente72Fase2 = [
			"13:30:00",
			"14:00:00",
			"14:30:00",
			"15:00:00",
			"15:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades("docente72", 2, datasDocente72Fase2, horasDocente72Fase2),
		);

		const horasDocente72Fase2B = [
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente72",
				2,
				["2025-12-03"],
				horasDocente72Fase2B,
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente72",
				2,
				["2025-12-04"],
				["19:30:00", "20:00:00", "20:30:00", "21:00:00", "21:30:00"],
			),
		);

		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente72",
				2,
				["2025-12-01"],
				[
					"15:00:00",
					"15:30:00",
					"16:00:00",
					"16:30:00",
					"17:00:00",
					"17:30:00",
					"18:00:00",
					"18:30:00",
					"19:00:00",
					"19:30:00",
					"20:00:00",
					"20:30:00",
					"21:00:00",
					"21:30:00",
				],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente72",
				2,
				["2025-12-02"],
				[
					"15:00:00",
					"15:30:00",
					"16:00:00",
					"16:30:00",
					"17:00:00",
					"17:30:00",
					"18:00:00",
					"18:30:00",
					"19:00:00",
					"19:30:00",
					"21:30:00",
				],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente72",
				2,
				["2025-12-12"],
				["15:30:00", "16:00:00", "16:30:00"],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente72",
				2,
				["2025-12-13"],
				["13:30:00", "14:00:00", "15:00:00", "18:00:00"],
			),
		);

		// Docente 74 - Fase 1
		const horariosDocente74Fase1 = [
			"13:30:00",
			"14:00:00",
			"14:30:00",
			"15:00:00",
			"15:30:00",
			"16:00:00",
			"16:30:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente74",
				1,
				["2025-12-08", "2025-12-09"],
				horariosDocente74Fase1,
			),
		);

		// Docente 73 - Fase 1
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				1,
				["2025-12-09"],
				["13:30:00"],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				1,
				["2025-12-08"],
				["15:00:00"],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				1,
				["2025-12-10"],
				["15:30:00", "16:00:00"],
			),
		);

		const horasDocente73Fase1 = [
			"16:30:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				1,
				["2025-12-09", "2025-12-10"],
				horasDocente73Fase1,
			),
		);

		const horasDocente73Fase1B = [
			"13:30:00",
			"14:00:00",
			"14:30:00",
			"15:00:00",
			"15:30:00",
			"16:00:00",
			"16:30:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente73",
				1,
				["2025-12-11"],
				horasDocente73Fase1B,
			),
		);

		// Docente 72 - Fase 1
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente72",
				1,
				["2025-12-08", "2025-12-10"],
				["13:30:00"],
			),
		);
		todasDisponibilidades.push(
			...criarDisponibilidades("docente72", 1, ["2025-12-08"], ["16:30:00"]),
		);

		const horasDocente72Fase1 = [
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades("docente72", 1, ["2025-12-08"], horasDocente72Fase1),
		);

		const horasDocente72Fase1B = [
			"16:00:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente72",
				1,
				["2025-12-10"],
				horasDocente72Fase1B,
			),
		);

		// Docente 65 - Fase 2
		const datasDocente65Fase2 = ["2025-12-01"];
		const horasDocente65Fase2 = [
			"15:00:00",
			"15:30:00",
			"16:00:00",
			"16:30:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades("docente65", 2, datasDocente65Fase2, horasDocente65Fase2),
		);

		const datasDocente65Fase2B = ["2025-12-02"];
		const horasDocente65Fase2B = [
			"13:30:00",
			"14:00:00",
			"14:30:00",
			"15:00:00",
			"15:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades("docente65", 2, datasDocente65Fase2B, horasDocente65Fase2B),
		);

		const datasDocente65Fase2C = ["2025-12-12", "2025-12-13"];
		const horasDocente65Fase2C = [
			"13:30:00",
			"14:00:00",
			"14:30:00",
			"15:00:00",
			"15:30:00",
			"16:00:00",
			"16:30:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades("docente65", 2, datasDocente65Fase2C, horasDocente65Fase2C),
		);

		// Docente 68 - Fase 2
		const datasDocente68 = ["2025-12-01", "2025-12-02", "2025-12-03"];
		const horasDocente68 = [
			"13:30:00",
			"14:00:00",
			"14:30:00",
			"15:00:00",
			"15:30:00",
			"16:00:00",
			"16:30:00",
			"17:00:00",
			"17:30:00",
			"18:00:00",
			"18:30:00",
			"19:00:00",
			"19:30:00",
			"20:00:00",
			"20:30:00",
			"21:00:00",
			"21:30:00",
		];
		todasDisponibilidades.push(
			...criarDisponibilidades(
				"docente68",
				2,
				datasDocente68,
				horasDocente68,
			),
		);

		await queryInterface.bulkInsert(
			"docente_disponibilidade_banca",
			todasDisponibilidades,
			{},
		);
	},

	async down(queryInterface, Sequelize) {
		await queryInterface.bulkDelete(
			"docente_disponibilidade_banca",
			null,
			{},
		);
	},
};
