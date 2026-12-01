"use strict";

/**
 * convite.data_envio e convite.data_feedback eram "timestamp without time zone" com o instante
 * gravado em UTC. O driver pg lê esse tipo como horário local, e a API devolvia as datas 3 h
 * adiantadas. Passam a "timestamp with time zone" (como defesa.data_defesa), interpretando os
 * valores atuais como UTC para manter o mesmo instante.
 */
const COLUNAS = ["data_envio", "data_feedback"];
const TABELA = { schema: "public", tableName: "convite" };

module.exports = {
	async up(queryInterface) {
		const tabela = await queryInterface.describeTable(TABELA);
		for (const coluna of COLUNAS) {
			if (tabela[coluna] && !/WITH TIME ZONE/i.test(tabela[coluna].type)) {
				await queryInterface.sequelize.query(
					`ALTER TABLE public.convite ALTER COLUMN ${coluna} TYPE timestamp with time zone USING ${coluna} AT TIME ZONE 'UTC'`,
				);
			}
		}
	},

	async down(queryInterface) {
		const tabela = await queryInterface.describeTable(TABELA);
		for (const coluna of COLUNAS) {
			if (tabela[coluna] && /WITH TIME ZONE/i.test(tabela[coluna].type)) {
				await queryInterface.sequelize.query(
					`ALTER TABLE public.convite ALTER COLUMN ${coluna} TYPE timestamp without time zone USING ${coluna} AT TIME ZONE 'UTC'`,
				);
			}
		}
	},
};
