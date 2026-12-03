"use strict";
const { ensureUpdatedAtTrigger } = require("./helpers/updated-at");
const { ensureForeignKey } = require("./helpers/foreign-key");
const { ensureAuditoriaColumns, ensureAuditoriaTrigger } = require("./helpers/auditoria");

/**
 * Prazos por etapa de cada oferta (curso, período e fase), cadastrados no Calendário do semestre.
 * Só sinalizam atraso; nenhuma ação é bloqueada por eles. Os marcos válidos de cada fase ficam em
 * src/common/prazos-tcc.ts.
 */
const MARCOS = ["CONVITE_ORIENTADOR", "TEMA_TITULO_RESUMO", "CONVITE_BANCA", "AGENDAMENTO_DEFESA", "SEMINARIO", "ENTREGA_FINAL"];

module.exports = {
	table: { schema: "public", tableName: "prazo_etapa_tcc" },

	async up(queryInterface, Sequelize) {
		const [existe] = await queryInterface.sequelize.query(
			"SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'prazo_etapa_tcc'",
		);
		if (existe.length === 0) {
			await queryInterface.createTable(this.table, {
				ano: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
				semestre: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
				id_curso: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
				fase: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
				marco: { type: Sequelize.STRING(40), primaryKey: true, allowNull: false },
				data_limite: { type: Sequelize.DATEONLY, allowNull: false },
				createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
				updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
			});
		}

		await ensureForeignKey(
			queryInterface.sequelize,
			"fk_oferta_tcc_to_prazo_etapa_tcc",
			`
			ALTER TABLE public.prazo_etapa_tcc
			ADD CONSTRAINT fk_oferta_tcc_to_prazo_etapa_tcc
			FOREIGN KEY (ano, semestre, id_curso, fase)
			REFERENCES public.oferta_tcc(ano, semestre, id_curso, fase)
			ON UPDATE CASCADE ON DELETE CASCADE;
		`,
		);
		await ensureForeignKey(
			queryInterface.sequelize,
			"ck_prazo_etapa_tcc_marco",
			`ALTER TABLE public.prazo_etapa_tcc ADD CONSTRAINT ck_prazo_etapa_tcc_marco CHECK (marco IN (${MARCOS.map((m) => `'${m}'`).join(", ")}));`,
		);

		await ensureUpdatedAtTrigger(queryInterface.sequelize, "prazo_etapa_tcc", "update_prazo_etapa_tcc_updated_at");
		await ensureAuditoriaColumns(queryInterface, Sequelize, "prazo_etapa_tcc");
		await ensureAuditoriaTrigger(queryInterface.sequelize, "prazo_etapa_tcc");
	},

	async down(queryInterface) {
		await queryInterface.sequelize.query(`
			DROP TRIGGER IF EXISTS update_prazo_etapa_tcc_updated_at ON public.prazo_etapa_tcc;
			DROP TRIGGER IF EXISTS auditoria_prazo_etapa_tcc_autor ON public.prazo_etapa_tcc;
		`);
		await queryInterface.dropTable(this.table);
	},
};
