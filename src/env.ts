// Carrega o .env escolhido pela variável ENV (ver src/config/carregar-env.js).
// Fica num módulo próprio porque o main.ts precisa importá-lo antes de tudo: o SWC (yarn dev)
// sobe todos os imports para o topo, então um require() solto no main.ts rodaria depois deles.
// O caminho passa por ../src porque o .js não é copiado para dist/ (src/ e dist/ são irmãs).
import path from "path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
require(path.join(__dirname, "..", "src", "config", "carregar-env.js"));
