# Etapa 1: compila o TypeScript (precisa das devDependencies)
FROM node:20-alpine AS build
WORKDIR /app

# Só os arquivos de dependência: a camada do install fica em cache enquanto o yarn.lock não mudar
COPY package.json yarn.lock ./
# Cache do yarn fora da imagem (BuildKit): se o yarn.lock mudar, só baixa os pacotes novos.
# sharing=locked evita que as etapas build e prod-deps usem o cache ao mesmo tempo.
RUN --mount=type=cache,target=/usr/local/share/.cache/yarn,sharing=locked \
	yarn install --frozen-lockfile

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN yarn build

# Etapa 2: apenas as dependências de produção (também em cache pelo yarn.lock)
FROM node:20-alpine AS prod-deps
WORKDIR /app
COPY package.json yarn.lock ./
RUN --mount=type=cache,target=/usr/local/share/.cache/yarn,sharing=locked \
	yarn install --frozen-lockfile --production

# Etapa 3: imagem final
FROM node:20-alpine
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5001

# Usuário não-root (mesmo UID/GID usados até aqui, por causa do volume de uploads)
RUN addgroup -S -g 1001 appgroup && adduser -S -u 1001 appuser -G appgroup

# Os arquivos já entram com o dono certo: nada de chown/chmod recursivo depois.
# Só o que o dist lê em execução: src/config (carregar-env.js), src/reports (atas e declarações)
# e src/public (estáticos). Migrations, seeders e scripts/ rodam da máquina do desenvolvedor.
COPY --chown=appuser:appgroup package.json ./
COPY --chown=appuser:appgroup src/config ./src/config
COPY --chown=appuser:appgroup src/reports ./src/reports
COPY --chown=appuser:appgroup src/public ./src/public
COPY --from=prod-deps --chown=appuser:appgroup /app/node_modules ./node_modules
COPY --from=build --chown=appuser:appgroup /app/dist ./dist

# Pasta de uploads (no servidor é sobreposta pelo volume do docker compose)
RUN mkdir -p /app/uploads && chown appuser:appgroup /app/uploads && chmod 775 /app/uploads

USER appuser

EXPOSE 5001

# node direto (e não yarn start) para o processo receber o SIGTERM do docker stop
CMD ["node", "dist/main.js"]
