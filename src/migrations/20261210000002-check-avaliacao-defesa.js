"use strict";

/**
 * Nota da defesa entre 0 e 10 (ou nula), sem NaN nem infinito (SEG-10). A API já valida no DTO;
 * a CHECK protege contra gravações por outros caminhos. Antes de criar, aborta se houver notas
 * fora da faixa, listando as linhas para correção manual (nada é alterado automaticamente).
 * Em double precision, NaN e Infinity ficam fora de BETWEEN 0 AND 10.
 */
const RESTRICAO = "defesa_avaliacao_faixa";

module.exports = {
	async up(queryInterface) {
		const [existe] = await queryInterface.sequelize.query(
			`SELECT 1 FROM pg_constraint WHERE conname = :nome AND conrelid = 'public.defesa'::regclass`,
			{ replacements: { nome: RESTRICAO }, type: queryInterface.sequelize.QueryTypes.SELECT },
		);
		if (existe) return;

		const fora = await queryInterface.sequelize.query(
			`SELECT id_tcc, membro_banca, fase, avaliacao::text AS avaliacao
			   FROM public.defesa
			  WHERE NOT (avaliacao IS NULL OR avaliacao BETWEEN 0 AND 10)
			  ORDER BY id_tcc, fase, membro_banca`,
			{ type: queryInterface.sequelize.QueryTypes.SELECT },
		);
		if (fora.length > 0) {
			const linhas = fora
				.map((d) => `TCC ${d.id_tcc}, fase ${d.fase}, ${d.membro_banca}: ${d.avaliacao}`)
				.join("; ");
			throw new Error(`Há ${fora.length} nota(s) de defesa fora de 0–10 ou NaN. Corrija antes de migrar: ${linhas}`);
		}

		await queryInterface.sequelize.query(
			`ALTER TABLE public.defesa ADD CONSTRAINT ${RESTRICAO} CHECK (avaliacao IS NULL OR avaliacao BETWEEN 0 AND 10)`,
		);
	},

	async down(queryInterface) {
		await queryInterface.sequelize.query(`ALTER TABLE public.defesa DROP CONSTRAINT IF EXISTS ${RESTRICAO}`);
	},
};
