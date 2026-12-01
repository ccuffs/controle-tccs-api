#!/usr/bin/env node

/**
 * Grava a aprovação dos TCCs já avaliados a partir das notas da defesa.
 *
 * Desde que a API passou a gravar a aprovação ao salvar as notas, aprovado_projeto (fase 1)
 * e aprovado_tcc (fase 2) seguem a regra da ata: com todos os membros da banca avaliados,
 * média ≥ 6,0 aprova e média < 6,0 reprova. Este script aplica a mesma regra, uma vez,
 * às defesas avaliadas antes dessa mudança.
 *
 * - Só considera fases em que todos os membros da banca têm nota.
 * - Por padrão só APROVA (grava true onde está false). Desfazer uma aprovação já gravada,
 *   quando a média é menor que 6,0, exige --incluir-reprovacoes.
 * - Tudo numa transação: se algo falhar, nada é gravado.
 *
 * Uso:
 *   node scripts/sincronizar-aprovacao-notas.js --dry-run                         # só lista
 *   node scripts/sincronizar-aprovacao-notas.js                                   # aprova
 *   node scripts/sincronizar-aprovacao-notas.js --incluir-reprovacoes [--dry-run] # aprova e reprova
 */

const { Client } = require("pg");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const DRY_RUN = process.argv.includes("--dry-run");
const INCLUIR_REPROVACOES = process.argv.includes("--incluir-reprovacoes");
const MEDIA_APROVACAO = 6;

const dbConfig = {
	host: process.env.DBHOST || "localhost",
	port: parseInt(process.env.DBPORT || "5432", 10),
	user: process.env.DBUSER,
	password: process.env.DBPASS,
	database: process.env.DBNAME,
};

const formatar = (n) => Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Fases com todas as notas lançadas, com a média e a aprovação gravada hoje. */
async function buscarFasesAvaliadas(client) {
	const { rows } = await client.query(`
		SELECT
			tc.id AS id_tcc,
			tc.matricula,
			dc.nome,
			tc.ano,
			tc.semestre,
			d.fase,
			COUNT(*)::int AS membros,
			AVG(d.avaliacao) AS media,
			CASE WHEN d.fase = 2 THEN tc.aprovado_tcc ELSE tc.aprovado_projeto END AS aprovado_atual
		FROM public.defesa d
		INNER JOIN public.trabalho_conclusao tc ON tc.id = d.id_tcc
		LEFT JOIN public.dicente dc ON dc.matricula = tc.matricula
		GROUP BY tc.id, tc.matricula, dc.nome, tc.ano, tc.semestre, d.fase, tc.aprovado_tcc, tc.aprovado_projeto
		HAVING COUNT(*) > 0 AND COUNT(d.avaliacao) = COUNT(*)
		ORDER BY tc.ano, tc.semestre, tc.id, d.fase
	`);
	return rows;
}

async function gravarAprovacao(client, idTcc, fase, aprovado) {
	const campo = Number(fase) === 2 ? "aprovado_tcc" : "aprovado_projeto";
	await client.query(`UPDATE public.trabalho_conclusao SET ${campo} = $2, "updatedAt" = NOW() WHERE id = $1`, [idTcc, aprovado]);
}

function descrever(f) {
	const campo = Number(f.fase) === 2 ? "aprovado_tcc" : "aprovado_projeto";
	return `TCC ${f.id_tcc} · ${f.nome || "?"} (${f.matricula}) · ${f.ano}/${f.semestre} · fase ${f.fase} · ${f.membros} notas · média ${formatar(f.media)} · ${campo}`;
}

async function main() {
	console.log("=".repeat(70));
	console.log("Aprovação dos TCCs já avaliados (regra da ata: média ≥ 6,0)");
	console.log("=".repeat(70));
	if (DRY_RUN) console.log("MODO DRY-RUN: nenhuma alteração será gravada no banco.");
	if (!INCLUIR_REPROVACOES) console.log("Aprovações já gravadas não serão desfeitas (use --incluir-reprovacoes).");

	const client = new Client(dbConfig);
	await client.connect();
	console.log(`Conectado ao banco: ${dbConfig.database} em ${dbConfig.host}\n`);

	try {
		const fases = await buscarFasesAvaliadas(client);
		const aprovar = fases.filter((f) => Number(f.media) >= MEDIA_APROVACAO && f.aprovado_atual !== true);
		const reprovar = fases.filter((f) => Number(f.media) < MEDIA_APROVACAO && f.aprovado_atual === true);
		const corretas = fases.length - aprovar.length - reprovar.length;

		console.log(`Fases com todas as notas: ${fases.length} (já corretas: ${corretas})\n`);

		console.log(`A APROVAR (média ≥ 6,0, aprovação não gravada): ${aprovar.length}`);
		aprovar.forEach((f) => console.log(`  ✓  ${descrever(f)}: false → true`));

		console.log(`\nAPROVADOS COM MÉDIA < 6,0: ${reprovar.length}${INCLUIR_REPROVACOES ? "" : " (mantidos; use --incluir-reprovacoes para desfazer)"}`);
		reprovar.forEach((f) => console.log(`  ${INCLUIR_REPROVACOES ? "✗ " : "⚠️"}  ${descrever(f)}${INCLUIR_REPROVACOES ? ": true → false" : ""}`));

		const alteracoes = [...aprovar.map((f) => [f, true]), ...(INCLUIR_REPROVACOES ? reprovar.map((f) => [f, false]) : [])];

		if (DRY_RUN || alteracoes.length === 0) {
			console.log(`\n${alteracoes.length} alteração(ões) ${DRY_RUN ? "seriam gravadas (dry-run)" : "a gravar"}.`);
			return;
		}

		await client.query("BEGIN");
		try {
			for (const [f, aprovado] of alteracoes) await gravarAprovacao(client, f.id_tcc, f.fase, aprovado);
			await client.query("COMMIT");
		} catch (err) {
			await client.query("ROLLBACK");
			throw err;
		}
		console.log(`\n${alteracoes.length} alteração(ões) gravada(s).`);
	} finally {
		await client.end();
	}
}

main().catch((err) => {
	console.error("Erro fatal:", err.message);
	process.exit(1);
});
