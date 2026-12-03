"use strict";
const { ensureUpdatedAtTrigger } = require("./helpers/updated-at");
const { ensureForeignKey, ensureIndex } = require("./helpers/foreign-key");
const { ensureAuditoriaColumns, ensureAuditoriaTrigger } = require("./helpers/auditoria");

/**
 * Notificações dentro do sistema (sino do topo). Uma linha por destinatário; `chave` evita
 * repetir o mesmo aviso (convite, resultado, lembrete) e, com ela, o aviso é atualizado em vez de
 * duplicado. Lidas há mais de 90 dias e qualquer uma com mais de 180 dias são apagadas pela API.
 */
module.exports = {
	table: { schema: "public", tableName: "notificacao" },

	async up(queryInterface, Sequelize) {
		const [existe] = await queryInterface.sequelize.query(
			"SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'notificacao'",
		);
		if (existe.length === 0) {
			await queryInterface.createTable(this.table, {
				id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
				id_usuario: { type: Sequelize.STRING, allowNull: false },
				tipo: { type: Sequelize.STRING(40), allowNull: false },
				titulo: { type: Sequelize.STRING(200), allowNull: false },
				texto: { type: Sequelize.STRING(500), allowNull: true },
				/** Perfil em que o link abre: docente (orientador ou banca), discente ou coordenacao. */
				perfil: { type: Sequelize.STRING(20), allowNull: false },
				/** Caminho dentro do perfil (ex.: "convites", "meu-tcc"). */
				link: { type: Sequelize.STRING(300), allowNull: true },
				id_tcc: { type: Sequelize.INTEGER, allowNull: true },
				chave: { type: Sequelize.STRING(150), allowNull: true },
				lida_em: { type: Sequelize.DATE, allowNull: true },
				createdAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
				updatedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
			});
		}

		await ensureForeignKey(
			queryInterface.sequelize,
			"fk_usuario_to_notificacao",
			`ALTER TABLE public.notificacao ADD CONSTRAINT fk_usuario_to_notificacao
			 FOREIGN KEY (id_usuario) REFERENCES public.usuario(id) ON UPDATE CASCADE ON DELETE CASCADE;`,
		);
		await ensureForeignKey(
			queryInterface.sequelize,
			"fk_tcc_to_notificacao",
			`ALTER TABLE public.notificacao ADD CONSTRAINT fk_tcc_to_notificacao
			 FOREIGN KEY (id_tcc) REFERENCES public.trabalho_conclusao(id) ON UPDATE CASCADE ON DELETE CASCADE;`,
		);
		await ensureIndex(
			queryInterface.sequelize,
			"uq_notificacao_usuario_chave",
			`CREATE UNIQUE INDEX uq_notificacao_usuario_chave ON public.notificacao (id_usuario, chave);`,
		);
		await ensureIndex(
			queryInterface.sequelize,
			"ix_notificacao_usuario_data",
			`CREATE INDEX ix_notificacao_usuario_data ON public.notificacao (id_usuario, "createdAt" DESC);`,
		);
		await ensureIndex(
			queryInterface.sequelize,
			"ix_notificacao_nao_lidas",
			`CREATE INDEX ix_notificacao_nao_lidas ON public.notificacao (id_usuario) WHERE lida_em IS NULL;`,
		);

		await ensureUpdatedAtTrigger(queryInterface.sequelize, "notificacao", "update_notificacao_updated_at");
		await ensureAuditoriaColumns(queryInterface, Sequelize, "notificacao");
		await ensureAuditoriaTrigger(queryInterface.sequelize, "notificacao");
	},

	async down(queryInterface) {
		await queryInterface.sequelize.query(`
			DROP TRIGGER IF EXISTS update_notificacao_updated_at ON public.notificacao;
			DROP TRIGGER IF EXISTS auditoria_notificacao_autor ON public.notificacao;
		`);
		await queryInterface.dropTable(this.table);
	},
};
