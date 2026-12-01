"use strict";

const {
	ensureAuditoriaFunction,
	ensureAuditoriaColumns,
	ensureAuditoriaTrigger,
	removeAuditoria,
	removeAuditoriaFunction,
} = require("./helpers/auditoria");

/**
 * Adiciona "createdBy" e "updatedBy" a todas as tabelas, preenchidas pelo trigger
 * registrar_autor_alteracao(): login do usuário quando a escrita vem da API, "db:<usuário do banco>"
 * quando vem direto do banco. As linhas existentes ficam com NULL (autor desconhecido).
 */
const TABELAS = [
	"usuario",
	"grupo",
	"categoria_permissao",
	"permissao",
	"ano_semestre",
	"docente",
	"curso",
	"grupo_permissao",
	"usuario_grupo",
	"docente_curso",
	"usuario_curso",
	"oferta_tcc",
	"orientadores_curso",
	"docente_oferta",
	"dicente",
	"trabalho_conclusao",
	"area_tcc",
	"tema_tcc",
	"convite",
	"orientacao",
	"datas_defesa_tccs",
	"docente_disponibilidade_banca",
	"defesa",
	"banca_curso",
];

module.exports = {
	async up(queryInterface, Sequelize) {
		await ensureAuditoriaFunction(queryInterface.sequelize);
		for (const tabela of TABELAS) {
			await ensureAuditoriaColumns(queryInterface, Sequelize, tabela);
			await ensureAuditoriaTrigger(queryInterface.sequelize, tabela);
		}
	},

	async down(queryInterface) {
		for (const tabela of TABELAS) {
			await removeAuditoria(queryInterface, tabela);
		}
		await removeAuditoriaFunction(queryInterface.sequelize);
	},
};
