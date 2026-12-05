#!/usr/bin/env node

/**
 * Script de correção: convites de banca de TCC I duplicados em TCCs de TCC II
 *
 * TCCs importados direto no TCC II (alunos que começaram antes do sistema) passavam,
 * no front antigo, pela etapa "Banca do projeto", que grava o convite com fase = 1.
 * Depois a banca final era registrada com fase = 2 e os mesmos docentes, e o docente
 * via dois convites aceitos do mesmo aluno em "Convites recebidos".
 *
 * Remove o convite de banca (orientacao = false) de fase = 1 de um TCC de fase = 2 quando:
 *   - o TCC não tem defesa de fase = 1 (preserva o histórico real do TCC I dos TCCs no
 *     formato antigo, ver corrigir-tccs-fase1-fase2.js); e
 *   - o mesmo docente tem convite de banca de fase = 2 no mesmo TCC (só duplicatas: TCCs
 *     que têm apenas os convites de fase 1 ficam como estão).
 *
 * Usa SQL direto: nenhum aviso é enviado aos docentes.
 *
 * Uso:
 *   node scripts/remover-convites-banca-fase1-duplicados.js            # remove
 *   node scripts/remover-convites-banca-fase1-duplicados.js --dry-run  # apenas lista
 */

const { Client } = require("pg");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const DRY_RUN = process.argv.includes("--dry-run");

const dbConfig = {
	host: process.env.DBHOST || "localhost",
	port: parseInt(process.env.DBPORT || "5432", 10),
	user: process.env.DBUSER,
	password: process.env.DBPASS,
	database: process.env.DBNAME,
};

const FILTRO = `
	c.orientacao = false
	AND c.fase = 1
	AND t.fase = 2
	AND NOT EXISTS (SELECT 1 FROM public.defesa d WHERE d.id_tcc = t.id AND d.fase = 1)
	AND EXISTS (
		SELECT 1 FROM public.convite c2
		WHERE c2.id_tcc = c.id_tcc
		  AND c2.codigo_docente = c.codigo_docente
		  AND c2.orientacao = false
		  AND c2.fase = 2
	)
`;

async function main() {
	const client = new Client(dbConfig);
	await client.connect();
	console.log(`Base: ${dbConfig.database}@${dbConfig.host}${DRY_RUN ? " (dry-run: nada será alterado)" : ""}\n`);

	try {
		await client.query("BEGIN");

		const { rows } = await client.query(`
			SELECT c.id_tcc, c.codigo_docente, c.aceito, c.data_envio, c.mensagem_envio,
			       t.ano, t.semestre, t.matricula, di.nome
			FROM public.convite c
			JOIN public.trabalho_conclusao t ON t.id = c.id_tcc
			LEFT JOIN public.dicente di ON di.matricula = t.matricula
			WHERE ${FILTRO}
			ORDER BY c.id_tcc, c.codigo_docente
		`);

		if (rows.length === 0) {
			console.log("Nenhum convite duplicado encontrado.");
			await client.query("ROLLBACK");
			return;
		}

		let tccAtual = null;
		for (const r of rows) {
			if (r.id_tcc !== tccAtual) {
				tccAtual = r.id_tcc;
				console.log(`TCC ${r.id_tcc} · ${r.ano}/${r.semestre} · ${r.nome ?? "?"} (${r.matricula})`);
			}
			const resposta = r.aceito === true ? "aceito" : r.aceito === false ? "não aceito" : "sem resposta";
			const mensagem = (r.mensagem_envio ?? "").replace(/\s+/g, " ").slice(0, 60);
			console.log(`  →  ${r.codigo_docente} · ${resposta} · enviado em ${new Date(r.data_envio).toLocaleDateString("pt-BR")} · "${mensagem}"`);
		}
		const tccs = new Set(rows.map((r) => r.id_tcc)).size;
		console.log(`\n${rows.length} convite(s) de banca de TCC I em ${tccs} TCC(s).`);

		if (DRY_RUN) {
			await client.query("ROLLBACK");
			console.log("Dry-run: nada foi removido.");
			return;
		}

		const { rowCount } = await client.query(`
			DELETE FROM public.convite c
			USING public.trabalho_conclusao t
			WHERE t.id = c.id_tcc AND ${FILTRO}
		`);
		if (rowCount !== rows.length) {
			throw new Error(`Removeria ${rowCount} convite(s), mas ${rows.length} foram listados. Nada foi alterado.`);
		}
		await client.query("COMMIT");
		console.log(`  ✓  ${rowCount} convite(s) removido(s).`);
	} catch (erro) {
		await client.query("ROLLBACK").catch(() => {});
		throw erro;
	} finally {
		await client.end();
	}
}

main().catch((erro) => {
	console.error("Erro:", erro.message);
	process.exit(1);
});
