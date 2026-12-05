"use strict";

/**
 * Calendário do semestre: administrador (1) e coordenação (2) precisam de OFERTA_TCC.* (26 a 30)
 * para abrir e fechar ofertas, cadastrar o período de defesas e os prazos. O seed já dá essas
 * permissões; aqui só se garante que existam em bancos que divergiram dele.
 */
module.exports = {
	async up(queryInterface) {
		await queryInterface.sequelize.query(`
			INSERT INTO public.grupo_permissao (id_grupo, id_permissao, "createdAt", "updatedAt")
			SELECT g.id, p.id, NOW(), NOW()
			FROM public.grupo g
			CROSS JOIN public.permissao p
			WHERE g.id IN (1, 2) AND p.id BETWEEN 26 AND 30
			ON CONFLICT (id_grupo, id_permissao) DO NOTHING;
		`);
	},

	// Sem desfazer: as linhas podem ter existido antes (seed).
	async down() {},
};
