"use strict";

/**
 * Autoria das linhas ("createdBy" / "updatedBy").
 *
 * O trigger é a única fonte do valor: lê a variável de sessão `app.usuario`, que a API define
 * a cada conexão tirada do pool (ver src/common/auditoria), e, se ela estiver vazia, grava o
 * usuário do banco com o prefixo "db:" (escritas diretas via psql, scripts e migrations).
 * A autoria da criação é imutável: num UPDATE, "createdBy" volta ao valor anterior.
 */

const COLUNAS = ["createdBy", "updatedBy"];

async function ensureAuditoriaFunction(sequelize) {
	await sequelize.query(`
		CREATE OR REPLACE FUNCTION public.registrar_autor_alteracao()
		RETURNS TRIGGER AS $func$
		DECLARE
			autor varchar := COALESCE(NULLIF(current_setting('app.usuario', true), ''), 'db:' || current_user);
		BEGIN
			IF TG_OP = 'INSERT' THEN
				NEW."createdBy" := autor;
			ELSE
				NEW."createdBy" := OLD."createdBy";
			END IF;
			NEW."updatedBy" := autor;
			RETURN NEW;
		END;
		$func$ LANGUAGE plpgsql;
	`);
}

async function ensureAuditoriaColumns(queryInterface, Sequelize, tableName) {
	const tabela = await queryInterface.describeTable({ schema: "public", tableName });
	for (const coluna of COLUNAS) {
		if (!tabela[coluna]) {
			await queryInterface.addColumn({ schema: "public", tableName }, coluna, {
				type: Sequelize.STRING(100),
				allowNull: true,
			});
		}
	}
}

async function ensureAuditoriaTrigger(sequelize, tableName) {
	const triggerName = `auditoria_${tableName}_autor`;
	await sequelize.query(`
		DROP TRIGGER IF EXISTS ${triggerName} ON public.${tableName};
		CREATE TRIGGER ${triggerName}
		BEFORE INSERT OR UPDATE ON public.${tableName}
		FOR EACH ROW
		EXECUTE FUNCTION public.registrar_autor_alteracao();
	`);
}

async function removeAuditoria(queryInterface, tableName) {
	await queryInterface.sequelize.query(`DROP TRIGGER IF EXISTS auditoria_${tableName}_autor ON public.${tableName};`);
	const tabela = await queryInterface.describeTable({ schema: "public", tableName });
	for (const coluna of COLUNAS) {
		if (tabela[coluna]) {
			await queryInterface.removeColumn({ schema: "public", tableName }, coluna);
		}
	}
}

async function removeAuditoriaFunction(sequelize) {
	await sequelize.query(`DROP FUNCTION IF EXISTS public.registrar_autor_alteracao();`);
}

module.exports = {
	ensureAuditoriaFunction,
	ensureAuditoriaColumns,
	ensureAuditoriaTrigger,
	removeAuditoria,
	removeAuditoriaFunction,
};
