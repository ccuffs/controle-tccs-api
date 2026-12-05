"use strict";

const { formatarNomeProprio } = require("./helpers/nome-proprio");

/**
 * Os nomes dos discentes vinham em maiúsculas (importação por PDF/LDAP): "SOPHIA SILVEIRA MARQUES".
 * Passam a nome próprio, como os dos docentes: "Sophia Silveira Marques". Ajusta também o nome do
 * usuário dos discentes (o que aparece no cabeçalho após o login), exceto quando o usuário também
 * é de um docente. Daqui em diante a entidade Dicente grava o nome já formatado.
 *
 * Sem volta: a grafia original não é guardada (e nem todos os nomes estavam em maiúsculas).
 */
async function formatarTabela(sequelize, transaction, { selecionar, atualizar }) {
	const [linhas] = await sequelize.query(selecionar, { transaction });
	let alterados = 0;
	for (const { chave, nome } of linhas) {
		const formatado = formatarNomeProprio(nome);
		if (formatado && formatado !== nome) {
			await sequelize.query(atualizar, { replacements: { chave, nome: formatado }, transaction });
			alterados++;
		}
	}
	return alterados;
}

module.exports = {
	async up(queryInterface) {
		const { sequelize } = queryInterface;
		await sequelize.transaction(async (transaction) => {
			const discentes = await formatarTabela(sequelize, transaction, {
				selecionar: "SELECT matricula AS chave, nome FROM public.dicente WHERE nome IS NOT NULL",
				atualizar: "UPDATE public.dicente SET nome = :nome WHERE matricula = :chave",
			});
			const usuarios = await formatarTabela(sequelize, transaction, {
				selecionar: `SELECT u.id AS chave, u.nome FROM public.usuario u
					WHERE u.nome IS NOT NULL
					  AND EXISTS (SELECT 1 FROM public.dicente d WHERE d.id_usuario = u.id)
					  AND NOT EXISTS (SELECT 1 FROM public.docente doc WHERE doc.id_usuario = u.id)`,
				atualizar: "UPDATE public.usuario SET nome = :nome WHERE id = :chave",
			});
			console.log(`Nomes formatados: ${discentes} discente(s), ${usuarios} usuário(s).`);
		});
	},

	async down() {
		// Sem volta: a grafia anterior não foi guardada.
	},
};
