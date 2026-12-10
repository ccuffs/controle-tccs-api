// Carrega as variáveis de ambiente de um único arquivo, escolhido pela variável ENV:
//   ENV=homolog npm run dev   → .env.homolog
//   npm run dev               → .env (comportamento padrão)
// Usado pela API (main.ts), pelo sequelize-cli (database.js) e pelos scripts.
const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

const raiz = path.join(__dirname, "..", "..");
const ambiente = process.env.ENV;
const arquivo = path.join(raiz, ambiente ? `.env.${ambiente}` : ".env");

if (ambiente && !fs.existsSync(arquivo)) {
	// Na imagem Docker (NODE_ENV=production) nenhum .env entra: as variáveis chegam pelo
	// env_file do docker compose. Ali, a falta do arquivo só gera um aviso.
	if (process.env.NODE_ENV !== "production") {
		throw new Error(`Arquivo .env.${ambiente} não encontrado em ${raiz} (ENV=${ambiente}).`);
	}
	console.warn(`[env] .env.${ambiente} não encontrado (ENV=${ambiente}): usando só as variáveis do ambiente.`);
} else {
	dotenv.config({ path: arquivo });

	if (ambiente) {
		console.log(`[env] variáveis carregadas de .env.${ambiente}`);
	}
}

module.exports = arquivo;
