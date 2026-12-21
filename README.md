# Controle TCCs API

API REST para gerenciamento de Trabalhos de Conclusão de Curso (TCCs) da UFFS.

## Descrição

Sistema backend para controle e gestão de TCCs, incluindo gerenciamento de orientações, bancas examinadoras, defesas, convites, disponibilidades e declarações. A aplicação oferece suporte completo ao fluxo de trabalho de TCCs, desde a proposta inicial até a defesa final.

## Tecnologias

- Node.js
- NestJS
- PostgreSQL
- Sequelize ORM (migrations e seeders via `sequelize-cli`)
- Passport JWT (autenticação)
- LDAP (autenticação institucional, opcional em desenvolvimento)
- Helmet (segurança)
- Multer (upload de arquivos)

## Pré-requisitos

- Node.js 20 ou superior (a imagem Docker usa Node 20)
- PostgreSQL
- Yarn ou npm

## Instalação

```bash
yarn install
```

ou

```bash
npm install
```

## Configuração

1. Configure as variáveis de ambiente criando um arquivo `.env` na raiz do projeto:

```env
SERVERPORT=porta_servidor
DBHOST=endereco_postgres
DBPORT=porta_postgres
DBNAME=nome_banco
DBUSER=usuario_banco
DBPASS=sua_senha
# Mínimo de 32 caracteres: a API não inicia com um segredo menor.
JWT_SECRET=sua_chave_secreta_com_32_caracteres_ou_mais
# Em desenvolvimento, LDAP_ENABLED=false faz o login usar a senha local (não use em produção).
# Com LDAP_ENABLED=true, defina também LDAP_URL, LDAP_SEARCH_BASE, LDAP_SEARCH_FILTER,
# LDAP_BIND_DN e LDAP_BIND_CREDENTIALS.
LDAP_ENABLED=false
# Opcional: true liga o log das consultas SQL (padrão: desligado).
# DB_LOG=true
# Opcional, atrás de proxy reverso: número de proxies (ex.: 1) ou endereços confiáveis.
# Faz os limites por IP (agenda pública e tentativas de login) contarem pelo IP do visitante.
TRUST_PROXY=1
# Opcional: libera a exportação da agenda de defesas em iCalendar (?formato=ics). Desligada por padrão.
# AGENDA_ICS=true
```

   Há um modelo em `.env.example`. Para usar outro arquivo, defina `ENV` (por exemplo, `ENV=homolog npm run dev` carrega `.env.homolog`).

2. Crie um banco PostgreSQL vazio com o nome definido em `DBNAME`. Por exemplo, com Docker:

```bash
docker run -d --name tccs-pg -e POSTGRES_USER=usuario -e POSTGRES_PASSWORD=senha \
  -e POSTGRES_DB=tccs -p 5432:5432 postgres:16
```

3. Crie as tabelas e, opcionalmente, carregue os dados de exemplo:

```bash
npm run migrate                 # cria/atualiza a estrutura do banco
npx sequelize-cli db:seed:all   # grupos, permissões, cursos, docentes etc. de exemplo
```

   Rode o seed uma única vez por banco: o `sequelize-cli` não registra os seeders executados, então repetir o comando causa erros de registro duplicado.

   O diagrama do banco está em `database.erd.json` (extensão ERD Editor, para visualização).


## Execução

Para iniciar o servidor:

```bash
npm run dev     # desenvolvimento, com recarga automática
```

Para produção, use `npm run build` e depois `npm start`.

O servidor estará disponível na porta definida em `SERVERPORT` (por exemplo, `http://localhost:5001`), e as rotas ficam sob o prefixo `/api`.

## Estrutura do Projeto

```
src/
├── main.ts / app.module.ts  # Ponto de entrada e módulo raiz (NestJS)
├── <módulo>/                # Um módulo por domínio (controller, service, DTOs):
│                            # auth, docentes, dicentes, orientacoes, defesas, convites, ...
├── common/                  # Guards, decorators, interceptors, pipes e utilitários
├── config/                  # Carga do .env e configuração do sequelize-cli
├── database/                # Conexão e entities do Sequelize
├── migrations/              # Migrations do banco
└── seeders/                 # Dados de exemplo
```

## Endpoints Principais

### Autenticação
- `POST /api/auth/login` - Login de usuário
- `POST /api/auth/refresh` - Renovar token

### Docentes
- `GET /api/docentes` - Listar docentes
- `POST /api/docentes` - Criar docente
- `PUT /api/docentes/:id` - Atualizar docente
- `DELETE /api/docentes/:id` - Remover docente

### Dicentes
- `GET /api/dicentes` - Listar dicentes
- `POST /api/dicentes` - Criar dicente
- `PUT /api/dicentes/:id` - Atualizar dicente
- `DELETE /api/dicentes/:id` - Remover dicente

### Orientações
- `GET /api/orientacoes` - Listar orientações
- `POST /api/orientacoes` - Criar orientação
- `PUT /api/orientacoes/:id` - Atualizar orientação
- `DELETE /api/orientacoes/:id` - Remover orientação

### Defesas
- `GET /api/defesas` - Listar defesas
- `POST /api/defesas` - Agendar defesa
- `PUT /api/defesas/:id` - Atualizar defesa
- `DELETE /api/defesas/:id` - Cancelar defesa

### Convites
- `GET /api/convites` - Listar convites
- `POST /api/convites` - Criar convite
- `PUT /api/convites/:id` - Atualizar convite
- `DELETE /api/convites/:id` - Remover convite

### Disponibilidade de Banca
- `GET /api/disponibilidade-banca` - Listar disponibilidades
- `POST /api/disponibilidade-banca` - Registrar disponibilidade
- `PUT /api/disponibilidade-banca/:id` - Atualizar disponibilidade
- `DELETE /api/disponibilidade-banca/:id` - Remover disponibilidade

### Dashboard
- `GET /api/dashboard/estatisticas` - Obter estatísticas gerais

### Declarações
- `GET /api/declaracoes` - Gerar declarações

## Autenticação

A API utiliza autenticação JWT (JSON Web Token) via Passport. Para acessar endpoints protegidos, inclua o token no header da requisição:

```
Authorization: Bearer seu_token_jwt
```

## Autorização

O sistema implementa controle de permissões baseado em grupos e categorias. Verifique o código em `src/middleware/` para mais detalhes.

## Licença

MIT

## Autor(s)

Giancarlo Salton - gian@uffs.edu.br

## Repositório

https://github.com/ccuffs/controle-tccs-api
