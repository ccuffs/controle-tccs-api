"use strict";
const { ensureUpdatedAtTrigger } = require("./helpers/updated-at");
const { ensureForeignKey } = require("./helpers/foreign-key");
const { ensureAuditoriaColumns, ensureAuditoriaTrigger } = require("./helpers/auditoria");

/**
 * Vagas de orientação por área e por tema (além do total do docente em docente_oferta).
 * Sem linha = o nível segue o de cima (área → geral; tema → área → geral); 0 = por demanda.
 * As vagas são as restantes: o aceite de um convite de orientação desconta 1 de cada nível.
 * convite.id_tema_tcc: tema sugerido pelo discente e confirmado (ou trocado) pelo docente no aceite.
 */
const TABELAS = [
	{ tabela: "vaga_area_oferta", coluna: "id_area_tcc", alvo: "area_tcc" },
	{ tabela: "vaga_tema_oferta", coluna: "id_tema_tcc", alvo: "tema_tcc" },
];

async function tabelaExiste(sequelize, nome) {
	const [r] = await sequelize.query(
		"SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = :nome",
		{ replacements: { nome } },
	);
	return r.length > 0;
}

module.exports = {
	async up(queryInterface, Sequelize) {
		const sequelize = queryInterface.sequelize;
		for (const { tabela, coluna, alvo } of TABELAS) {
			if (!(await tabelaExiste(sequelize, tabela))) {
				await queryInterface.createTable(
					{ schema: "public", tableName: tabela },
					{
						ano: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
						semestre: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
						id_curso: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
						fase: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false, defaultValue: 1 },
						[coluna]: { type: Sequelize.INTEGER, primaryKey: true, allowNull: false },
						vagas: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
						createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
						updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
					},
				);
			}
			await ensureForeignKey(
				sequelize,
				`fk_oferta_tcc_to_${tabela}`,
				`ALTER TABLE public.${tabela} ADD CONSTRAINT fk_oferta_tcc_to_${tabela}
				 FOREIGN KEY (ano, semestre, id_curso, fase) REFERENCES public.oferta_tcc(ano, semestre, id_curso, fase)
				 ON UPDATE CASCADE ON DELETE CASCADE;`,
			);
			await ensureForeignKey(
				sequelize,
				`fk_${alvo}_to_${tabela}`,
				`ALTER TABLE public.${tabela} ADD CONSTRAINT fk_${alvo}_to_${tabela}
				 FOREIGN KEY (${coluna}) REFERENCES public.${alvo}(id) ON UPDATE CASCADE ON DELETE CASCADE;`,
			);
			await ensureForeignKey(
				sequelize,
				`ck_${tabela}_vagas`,
				`ALTER TABLE public.${tabela} ADD CONSTRAINT ck_${tabela}_vagas CHECK (vagas >= 0);`,
			);
			await ensureUpdatedAtTrigger(sequelize, tabela, `update_${tabela}_updated_at`);
			await ensureAuditoriaColumns(queryInterface, Sequelize, tabela);
			await ensureAuditoriaTrigger(sequelize, tabela);
		}

		const colunas = await queryInterface.describeTable({ schema: "public", tableName: "convite" });
		if (!colunas.id_tema_tcc) {
			await queryInterface.addColumn({ schema: "public", tableName: "convite" }, "id_tema_tcc", {
				type: Sequelize.INTEGER,
				allowNull: true,
			});
		}
		await ensureForeignKey(
			sequelize,
			"fk_tema_tcc_to_convite",
			`ALTER TABLE public.convite ADD CONSTRAINT fk_tema_tcc_to_convite
			 FOREIGN KEY (id_tema_tcc) REFERENCES public.tema_tcc(id) ON UPDATE CASCADE ON DELETE SET NULL;`,
		);
	},

	async down(queryInterface) {
		const sequelize = queryInterface.sequelize;
		await sequelize.query("ALTER TABLE public.convite DROP CONSTRAINT IF EXISTS fk_tema_tcc_to_convite;");
		await sequelize.query("ALTER TABLE public.convite DROP COLUMN IF EXISTS id_tema_tcc;");
		for (const { tabela } of TABELAS) {
			await sequelize.query(`DROP TABLE IF EXISTS public.${tabela};`);
		}
	},
};
