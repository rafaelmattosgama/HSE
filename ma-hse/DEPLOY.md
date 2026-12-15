# Deploy MA HSE em Linux

Este guia sobe a aplicacao em Docker, aplica migrations Prisma e, quando
necessario, importa o dump SQL de dados (`dump_dados_desenvolvimento.sql`).

A configuracao de producao usa `docker-compose.prod.yml`. Por padrao, apenas a
aplicacao e publicada no host (`APP_PORT`, normalmente `3004`). Postgres, Redis
e MinIO ficam apenas na rede Docker.

## Pre-requisitos

- Servidor Linux com Docker Engine e Docker Compose plugin.
- Acesso SSH ao servidor.
- Repositorio da aplicacao.
- Ficheiro `.env.production` completo.
- Dump SQL, se aplicavel: `dump_dados_desenvolvimento.sql`.

## Sobre MinIO / S3

S3 e uma API de armazenamento de ficheiros. MinIO e um servidor compativel com
essa API que pode correr no teu proprio servidor. Nesta aplicacao, ele guarda
anexos, evidencias e ficheiros enviados pelos utilizadores.

Em producao podes usar MinIO local ou trocar por AWS S3, Wasabi, Backblaze ou
outro storage compativel. Se mudares de provider, ajusta `S3_ENDPOINT`,
`S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET` e
`S3_FORCE_PATH_STYLE`.

## Preparar O Servidor

No servidor:

```bash
cd /opt
git clone <repo> ma-hse
cd /opt/ma-hse
cp .env.production.example .env.production
```

Editar `.env.production` e trocar todos os valores `CHANGE_ME_*`.

Gerar segredos:

```bash
openssl rand -base64 32
openssl rand -base64 32
```

Usa um valor para `NEXTAUTH_SECRET` e outro para `TOKEN_PEPPER`.

Importante: nao alterar `TOKEN_PEPPER` depois de gerar/importar tokens QR
publicos, porque os tokens existentes deixam de validar.

## Validar `.env.production`

O ficheiro `.env.production` deve estar dentro da pasta do projeto no servidor:

```bash
/opt/ma-hse/.env.production
```

Confirma que nao ha chaves duplicadas e que todas as chaves do exemplo existem:

```bash
grep -v '^\s*#' .env.production | grep -v '^\s*$' | cut -d= -f1 | sort | uniq -d

comm -23 \
  <(grep -v '^\s*#' .env.production.example | grep -v '^\s*$' | cut -d= -f1 | sort) \
  <(grep -v '^\s*#' .env.production | grep -v '^\s*$' | cut -d= -f1 | sort)
```

O primeiro comando deve nao imprimir nada. O segundo tambem deve nao imprimir
nada.

Variaveis obrigatorias principais:

```text
APP_PORT
NODE_ENV
APP_ENV
DEPLOY_VERSION
APP_URL
NEXT_PUBLIC_APP_URL
NEXTAUTH_URL
NEXTAUTH_SECRET
TOKEN_PEPPER
POSTGRES_USER
POSTGRES_PASSWORD
POSTGRES_DB
DATABASE_URL
REDIS_URL
MINIO_ROOT_USER
MINIO_ROOT_PASSWORD
S3_ENDPOINT
S3_REGION
S3_ACCESS_KEY
S3_SECRET_KEY
S3_BUCKET
S3_FORCE_PATH_STYLE
SMTP_HOST
SMTP_PORT
SMTP_USER
SMTP_PASS
SMTP_FROM
SMTP_GATEWAY_BASE_URL
SMTP_GATEWAY_API_KEY
TRANSLATION_PROVIDER
OPENAI_API_KEY
OPENAI_TRANSLATION_MODEL
OPENAI_BASE_URL
ANTHROPIC_API_KEY
ANTHROPIC_MODEL
ANTHROPIC_TRANSLATION_MODEL
AGENT_PROVIDER
INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER
RATE_LIMIT_POINTS
RATE_LIMIT_WINDOW_SEC
AUTH_LOGIN_RATE_LIMIT_POINTS
AUTH_LOGIN_RATE_LIMIT_WINDOW_SEC
AUTH_LOGIN_RATE_LIMIT_BURST
SEED_DEFAULT_PASSWORD
N0_ADMIN_EMAIL
```

Em producao, nao usar defaults de desenvolvimento como:

```text
NEXTAUTH_SECRET=dev-secret-1234567890
TOKEN_PEPPER=dev-pepper-1234567890123456
DATABASE_URL=postgresql://ehs:ehs@localhost:5433/ehs
S3_ACCESS_KEY=minio
S3_SECRET_KEY=minio123
```

A aplicacao bloqueia o runtime em producao se esses defaults forem usados.

### Extracao de PDFs da Base de Conhecimento (Anthropic)

Com `INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER=anthropic`, o worker envia o **PDF
original** dos relatorios S-EWO importados para a API da Anthropic
(`ANTHROPIC_MODEL`, por omissao `claude-sonnet-5-5`) e recebe um rascunho
estruturado para revisao HSE. O Claude le cada pagina como imagem e texto, por
isso ve caixas assinaladas, circulos, fotografias, esquemas e PDFs digitalizados
sem camada de texto.

Privacidade (decisao validada em 2026-11-17): o PDF segue completo, incluindo
nomes/iniciais, assinaturas e fotografias. O que fica gravado e filtrado: as
instrucoes pedem ao modelo que nao copie nomes nem iniciais, os campos devolvidos
passam pela mesma sanitizacao do texto e o responsavel das acoes fica sempre
vazio. Se o PDF nao estiver disponivel ou exceder os limites, usa-se o caminho
anterior: so o texto, sanitizado antes do envio.

Requisitos:

- `ANTHROPIC_API_KEY` definido em `.env.production` (nunca versionar a chave).
- O container `worker` precisa de acesso HTTPS de saida a `api.anthropic.com`
  (porta 443). Confirmar com a equipa de rede antes do deploy.
- Sem chave, sem rede ou com o provider em `disabled`, a importacao continua a
  funcionar: os campos ficam vazios para preenchimento manual na revisao HSE.

Valores possiveis de `INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER`: `anthropic`,
`ollama` (apenas um Ollama em `localhost`) ou `disabled`.

### Agente interno com Claude (Anthropic)

Com `AGENT_PROVIDER=anthropic` (e `AGENT_ENABLED=true`, `AGENT_MOCK_MODE=false`),
o agente interno usa o Claude (`ANTHROPIC_MODEL`) com as mesmas ferramentas,
permissoes por perfil/planta, confirmacoes e auditoria dos outros providers.
As perguntas dos utilizadores e os resultados das ferramentas (acoes,
comunicacoes, S-EWO, KPIs da planta) sao enviados a API da Anthropic. O timeout
minimo por pedido e 60 s. O container `app` precisa de acesso HTTPS de saida a
`api.anthropic.com`. Sem `ANTHROPIC_API_KEY`, o agente responde
`AGENT_NOT_CONFIGURED` (503).

### Traducoes automaticas com Claude (Anthropic)

Com `TRANSLATION_PROVIDER=anthropic`, as traducoes de conteudo e de Plant
Master Data (e a detecao de idioma) usam o Claude (`ANTHROPIC_TRANSLATION_MODEL`,
ou `ANTHROPIC_MODEL` se estiver vazio) em vez da OpenAI. Correm na `app` e no
`worker`, que precisam de HTTPS de saida para `api.anthropic.com`. A
`OPENAI_API_KEY` continua necessaria para os embeddings da Base de
Conhecimento (`OPENAI_EMBEDDING_MODEL`).

O valor tem de estar em minusculas (`openai`, `anthropic` ou `disabled`): outro
valor impede a app de arrancar. Sem a variavel, vale `openai`. Ate a v.4.1.4 o
`.env.production.example` tinha as chaves `TRASNLATION_PROVIDER` e
`ANTROPHIC_MODEL`, com erros de escrita, que a aplicacao ignora. Se o
`.env.production` foi copiado desse ficheiro, corrigir os nomes das chaves.

Se o provider falhar (chave em falta, sem rede, erro da API), as paginas
mostram o texto original e o log regista o aviso
`viewer translation failed; showing the original text`, com o motivo:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=200 app | grep "viewer translation failed"
```

Depois de alterar o `.env.production`, recriar a `app` e o `worker` com
`up -d --force-recreate app worker`: `restart` nao volta a ler o ficheiro.

## Build Das Imagens

Antes de cada publicacao, editar `.env.production` e definir manualmente a
identificacao que deve aparecer no rodape do login:

```text
APP_ENV=production
DEPLOY_VERSION=Release 2026.07
```

`DEPLOY_VERSION` aceita uma versao semantica ou um nome de release. O valor e
incorporado no build; por isso, deve ser atualizado antes do comando `build`.
Se estiver vazio, o build apresenta um aviso claro, mas a pagina de login e o
processo de autenticacao continuam disponiveis sem texto de versao.

```bash
cd /opt/ma-hse
docker compose --env-file .env.production -f docker-compose.prod.yml build
```

## Primeira Subida Sem Importar Dump

Usa este fluxo se queres uma base vazia/seed local de exemplo.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d postgres redis minio minio-init
docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm migrate
docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm scheduler
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app worker
```

Opcionalmente, para dados seed:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm app npm run db:seed
```

O seed cria o N0 definido por `N0_ADMIN_EMAIL` com a password
`SEED_DEFAULT_PASSWORD`.

Nao executes seed se vais importar o dump de dados, porque o dump ja contem
utilizadores, plantas, roles, tokens e dados operacionais.

## Primeira Subida Com Importacao Do Dump SQL

Este e o fluxo recomendado quando vais importar
`dump_dados_desenvolvimento.sql`.

### 1. Copiar O Dump Para O Servidor

No servidor:

```bash
cd /opt/ma-hse
mkdir -p import backups
```

No teu computador:

```bash
scp dump_dados_desenvolvimento.sql <user>@<servidor>:/opt/ma-hse/import/
```

No servidor:

```bash
cd /opt/ma-hse
ls -lh import/dump_dados_desenvolvimento.sql
```

### 2. Subir Infraestrutura

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d postgres redis minio minio-init
docker compose --env-file .env.production -f docker-compose.prod.yml ps
```

Espera `postgres`, `redis` e `minio` ficarem `healthy`.

### 3. Aplicar Migrations

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm migrate
```

### 4. Validar Encoding Do Dump

Antes de gerar `dump_dados_import.sql`, valida se o dump nao ja traz
mojibake (`S├ôNIA`, `prote├º├úo`, `ÔÇÖ`).

Verificacao rapida:

```bash
grep -n 'S├\|ÔÇ\|┬\|Ã' import/dump_dados_desenvolvimento.sql | head -20
```

Se este comando nao imprimir nada, segue para o passo seguinte.

Se imprimir linhas, corrige primeiro o dump:

```bash
python3 - <<'PY'
from pathlib import Path

source = Path("import/dump_dados_desenvolvimento.sql")
target = Path("import/dump_dados_desenvolvimento.fixed.sql")

text = source.read_text(encoding="utf-8")
fixed = text.encode("cp850").decode("utf-8")

target.write_text(fixed, encoding="utf-8")
print(f"written {target}")
PY

grep -n 'SÓNIA\|proteção\|não' import/dump_dados_desenvolvimento.fixed.sql | head -20
```

Se geraste `dump_dados_desenvolvimento.fixed.sql`, usa esse ficheiro nos
proximos passos em vez do original.

### 5. Preparar O Dump Para Importacao

O dump recebido e um dump de dados. Ele inclui tambem dados da tabela interna
`_prisma_migrations`. Como as migrations ja foram aplicadas no passo anterior,
esse bloco deve ser removido antes da importacao.

Gerar uma copia filtrada:

```bash
SOURCE_DUMP=import/dump_dados_desenvolvimento.sql
[ -f import/dump_dados_desenvolvimento.fixed.sql ] && SOURCE_DUMP=import/dump_dados_desenvolvimento.fixed.sql

awk '
  /^COPY public\._prisma_migrations / { skip=1; next }
  skip && /^\\\.$/ { skip=0; next }
  !skip { print }
' "$SOURCE_DUMP" > import/dump_dados_import.sql
```

### 6. Importar Dados

Importar na base criada pelas migrations:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' \
  < import/dump_dados_import.sql
```

Se este comando falhar, nao continues o deploy. Corrige a causa, recria a base
ou restaura backup, e repete migrations + import.

### 7. Validar Dados Importados

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
select 'Plant' as table_name, count(*) from "Plant"
union all select 'User', count(*) from "User"
union all select 'Communication', count(*) from "Communication"
union all select 'Action', count(*) from "Action"
union all select 'SEWO', count(*) from "SEWO"
union all select 'PlantMonthlyInput', count(*) from "PlantMonthlyInput"
order by table_name;
SQL
```

Para o dump validado localmente, as contagens esperadas principais eram:

```text
Action: 30
Communication: 250
Plant: 20
PlantMonthlyInput: 104
SEWO: 4
User: 19
```

Confirma tambem o encoding e locale efetivos da base:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "
    SHOW server_encoding;
    SHOW client_encoding;
    SHOW lc_collate;
    SHOW lc_ctype;
  "'
```

O esperado e `UTF8` no `server_encoding`.

### 8. Agendar Jobs E Subir App

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm scheduler
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app worker
```

## Validacao Pos-Deploy

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
curl -f http://localhost:${APP_PORT:-3004}/api/health/live
curl -f http://localhost:${APP_PORT:-3004}/api/health/ready
```

Valida headers e charset HTTP:

```bash
curl -sD - http://localhost:${APP_PORT:-3004}/ -o /dev/null | grep -i content-type
```

## Reparar Uma Base Ja Corrompida

Se a app ja estiver em producao e os dados na base aparecerem como
`S├ôNIA`, faz primeiro um backup:

```bash
mkdir -p backups
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > backups/backup-before-encoding-fix-$(date +%Y%m%d-%H%M%S).sql
```

Executa depois um dry-run do reparador:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm app \
  npm run db:repair:encoding -- --table EmployeeDirectory
```

Se o resultado estiver correto, aplica em toda a base:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm app \
  npm run db:repair:encoding -- --apply
```

No fim, confirma:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc "psql -U \"$POSTGRES_USER\" -d \"$POSTGRES_DB\" -P pager=off -c '
    SELECT id, name
    FROM \"EmployeeDirectory\"
    WHERE name LIKE ''%├%'' OR name LIKE ''%ÔÇ%'' OR name LIKE ''%Ã%''
    LIMIT 20;
  '"
```

O endpoint `/api/health/ready` deve responder:

```json
{
  "ok": true,
  "status": "ready",
  "checks": {
    "database": "ok",
    "redis": "ok",
    "storage": "ok"
  }
}
```

Testar login com um utilizador importado e trocar as senhas padrao quando
aplicavel.

### Reparar/Criar O N0 De Producao

Se o login N0 falhar apos importacao de dump ou deploy, repara explicitamente o
N0 sem correr o seed completo:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm app npm run admin:ensure-n0
```

Este comando garante que `N0_ADMIN_EMAIL` existe, fica ativo, tem role
`N0_ADMIN` com `plantId=null`, e atualiza a password para
`SEED_DEFAULT_PASSWORD`.

## Reimportar Dump Em Ambiente Ja Inicializado

Se ja subiste app/seed/dados antes, nao importes por cima de uma base com dados:
vao ocorrer conflitos de chaves primarias e unicas.

Antes de reimportar em pre-producao ou antes do go-live:

```bash
cd /opt/ma-hse
mkdir -p backups
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > backups/backup-before-reimport-$(date +%Y%m%d-%H%M%S).sql

docker compose --env-file .env.production -f docker-compose.prod.yml stop app worker
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc 'dropdb -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'

docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm migrate
```

Depois repete os passos de preparacao/importacao do dump e volta a subir:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm scheduler
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app worker
```

Usa este procedimento apenas se tens certeza de que a base pode ser substituida.

## Deploy De Atualizacao

Para atualizar codigo sem reimportar dados:

Primeiro, atualizar `DEPLOY_VERSION` em `.env.production` para o nome da nova
publicacao. Depois executar:

```bash
cd /opt/ma-hse
git pull
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm migrate
docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm scheduler
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app worker
```

Validar:

```bash
curl -f http://localhost:${APP_PORT:-3004}/api/health/ready
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=100 app worker
```

## Migrar O PostgreSQL Para pgvector (v2.2.1+)

A partir da migracao `20261028120000_add_incident_knowledge_base` a base de
dados precisa da extensao `vector`. A imagem `postgres:16` nao a tem; o
`docker-compose.prod.yml` usa agora `pgvector/pgvector:0.8.7-pg16-trixie`.
Sem esta troca, `migrate` falha (P3018) e os deploys seguintes ficam
bloqueados com P3009.

Reparacao automatica: o servico `migrate` corre primeiro
`npm run db:repair:pgvector-migration`
(`scripts/repair-failed-pgvector-migration.mjs`). Se esta migracao estiver
marcada como falhada, a extensao `vector` estiver disponivel e nenhum objeto
`IncidentKnowledge*` tiver sido criado, o script marca-a como revertida e o
`prisma migrate deploy` volta a aplica-la. Se o postgres ainda nao tiver
pgvector, para com a mensagem `[pgvector-repair] STOP`. Basta entao recriar o
container (passo 4) e voltar a fazer deploy. Mesmo com a reparacao automatica,
fazer os passos 1 e 3 (sistema da imagem e backup) antes do primeiro deploy.

Procedimento manual, a executar uma unica vez, em `/opt/ma-hse`, depois de `git pull`:

```bash
cd /opt/ma-hse
DC="docker compose --env-file .env.production -f docker-compose.prod.yml"

# 1. Confirmar o sistema da imagem atual. Tem de dizer Debian 13 (trixie).
#    Se disser 12 (bookworm), usar pgvector/pgvector:0.8.7-pg16-bookworm no
#    docker-compose.prod.yml, para nao mudar a collation do volume existente.
$DC exec -T postgres cat /etc/os-release | grep VERSION_CODENAME

# 2. Ver a migracao falhada (se existir) e o motivo.
$DC exec -T postgres psql -U ehs -d ehs -c "select migration_name, started_at, logs from _prisma_migrations where finished_at is null and rolled_back_at is null;"

# 3. Backup antes de trocar a imagem (ver seccao Backups).
mkdir -p backups
$DC exec -T postgres pg_dump -U ehs -d ehs -Fc > backups/ehs-before-pgvector-$(date +%Y%m%d-%H%M%S).dump

# 4. Recriar apenas o container do postgres com a nova imagem (o volume mantem-se).
$DC pull postgres
$DC up -d postgres
$DC exec -T postgres psql -U ehs -d ehs -c "select datname, datcollversion, pg_database_collation_actual_version(oid) from pg_database where datname = 'ehs';"
#    As duas versoes de collation devem ser iguais.

# 5. Se o passo 2 mostrou a migracao falhada, marca-la como revertida.
$DC --profile tasks run --rm migrate npx prisma migrate resolve --rolled-back 20261028120000_add_incident_knowledge_base

# 6. Aplicar as migracoes e seguir o "Deploy De Atualizacao" normal.
$DC --profile tasks run --rm migrate
$DC --profile tasks run --rm scheduler
$DC up -d app worker
```

So e possivel marcar como revertida porque a migracao falha logo na primeira
instrucao (`CREATE EXTENSION`), sem criar tabelas. Se o passo 2 mostrar outro
erro nos `logs`, parar e analisar antes de continuar.

## Baixa e dias perdidos (v.4.1)

Depois do deploy (a migracao `add_communication_expected_return_date` e aplicada
pelo `prisma migrate deploy`), corrigir os acidentes existentes com o script
`scripts/leave-backfill.ts`. A imagem de producao inclui `tsx` e `scripts/`, por
isso corre dentro do contentor `app`. Em `/opt/ma-hse`:

```bash
DC="docker compose --env-file .env.production -f docker-compose.prod.yml"

# 1. Dry-run: nao grava nada. Mostra, por acidente, o antes e o depois, e a
#    lista dos acidentes sem baixa (passam a contar como primeiros socorros).
$DC exec -T app npx tsx scripts/leave-backfill.ts

# 2. Rever a saida. Se estiver correta, gravar:
$DC exec -T app npx tsx scripts/leave-backfill.ts --apply
```

O worker recalcula todos os dias, as 02:00 (hora de cada fabrica), os dias
perdidos e a classificacao das baixas em curso.

## Medidas aplicadas na base de conhecimento (v.4.1.1)

1. A migracao `20261207120000_add_action_knowledge_entry` corre no deploy
   (`prisma migrate deploy`).
2. Reiniciar o worker e correr o scheduler: ha uma nova fila
   (`action-knowledge-sync`) e uma reconciliacao diaria as 03:00 UTC.
3. Carga inicial das medidas ja existentes. Em `/opt/ma-hse`:

```bash
DC="docker compose --env-file .env.production -f docker-compose.prod.yml"

# Modo de teste: nao poe nada na fila. Mostra as contagens.
$DC exec -T app npx tsx scripts/action-knowledge-backfill.ts

# Rever as contagens. Se estiverem corretas, pôr na fila:
$DC exec -T app npx tsx scripts/action-knowledge-backfill.ts --apply
```

4. `OPENAI_API_KEY` tem de estar definida. Sem ela, as medidas so tem pesquisa
   por texto.

## Catálogos base em inglês (riscos profissionais e tipos de lesão)

Os 54 riscos profissionais e os 59 tipos de lesão por defeito passam a ter o
texto base (guardado) em inglês, como os restantes catálogos base. Os utilizadores
em português (e noutras línguas) continuam a ver exatamente o mesmo texto: o
script guarda o nome português como tradução manual dos riscos, e os tipos de
lesão continuam a ser traduzidos por código. Só são renomeadas as linhas que
ainda têm o nome português por defeito; nomes personalizados não são tocados.
Os códigos não mudam.

O serviço `migrate` corre o script automaticamente em cada deploy
(`npm run db:catalogs:english -- --apply`, depois das migrações). O log do deploy
mostra as contagens. O script é idempotente: depois da primeira vez, as
contagens ficam a 0. Se falhar, o deploy continua e o log mostra
`AVISO: catalogos base em ingles falharam`, com o erro antes.

Para correr à mão, em `/opt/ma-hse`:

```bash
DC="docker compose --env-file .env.production -f docker-compose.prod.yml"

# Modo de teste: nao altera nada. Mostra as contagens.
$DC exec -T app npx tsx scripts/default-catalogs-english.ts

# Aplicar:
$DC exec -T app npx tsx scripts/default-catalogs-english.ts --apply
```

## Nginx Opcional

Se usares Nginx/HTTPS, podes manter a porta `3004` apenas local alterando o
compose para:

```yaml
ports:
  - "127.0.0.1:3004:3000"
```

Nesse caso, `APP_URL`, `NEXT_PUBLIC_APP_URL` e `NEXTAUTH_URL` devem apontar para
o dominio HTTPS final, por exemplo:

```text
https://hse.seudominio.com
```

## Firewall

Se nao houver Nginx na frente:

```bash
sudo ufw allow 3004/tcp
```

Se houver Nginx, publica apenas `80/443` e deixa a app restrita a
`127.0.0.1:3004`.

Muito importante: nesse cenario, `APP_URL`, `NEXT_PUBLIC_APP_URL` e
`NEXTAUTH_URL` devem apontar para o dominio HTTPS final sem a porta interna
`3004`. Exemplo correto:

```text
APP_URL=https://maxsafety.maportugal.com
NEXT_PUBLIC_APP_URL=https://maxsafety.maportugal.com
NEXTAUTH_URL=https://maxsafety.maportugal.com
```

Configuracao incorreta que quebra logout e redirects do NextAuth:

```text
APP_URL=https://maxsafety.maportugal.com:3004
NEXT_PUBLIC_APP_URL=https://maxsafety.maportugal.com:3004
NEXTAUTH_URL=https://maxsafety.maportugal.com:3004
```

## Backups

Backup minimo antes de atualizacoes importantes:

```bash
mkdir -p backups
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > backups/backup-ma-hse-$(date +%Y%m%d-%H%M%S).sql
```

Tambem preservar o volume `minio_data`, pois ele contem anexos/evidencias.

Para restaurar um backup SQL numa base vazia:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -lc 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' \
  < backups/backup.sql
```

## Backup e reposição pela página do N0

A página **Definições → Backup** (só N0) cria um ficheiro `.mxbk` cifrado com a base de dados e os anexos, e repõe a plataforma a partir desse ficheiro.

Requisitos no servidor:

- A imagem da aplicação inclui `postgresql16-client` (Dockerfile). O worker é que corre o backup e a reposição: tem de estar a correr.
- O bucket `S3_BACKUP_BUCKET` (por defeito `ehs-backups`) é criado pelo `minio-init`.
- **Permissões na base de dados:** o utilizador do `DATABASE_URL` tem de ser dono da base de dados e ter `CREATEDB` (ou ser superutilizador). A reposição cria `<db>_restore`, renomeia bases de dados, termina ligações e apaga com `WITH (FORCE)` (PostgreSQL 13 ou superior). O nome da base de dados só pode conter `[A-Za-z0-9_]`. Se o utilizador não for superutilizador, tem também de poder criar a extensão `vector` (pgvector): o dump reposto em `<db>_restore` executa `CREATE EXTENSION vector`; sem essa permissão a reposição falha na fase "A repor a base de dados" (antes da troca, sem perda de dados).
- **Modo docker:** com `BACKUP_PG_DOCKER_CONTAINER` definido, `pg_dump`, `pg_restore` e `psql` correm com `docker exec` dentro desse contentor, pelo socket local de confiança.
- **Espaço em disco em `BACKUP_TMP_DIR`** (por defeito a pasta temporária do sistema, no contentor do worker): no backup cabe o dump mais o ficheiro cifrado (cerca de 2× o tamanho do backup). Na reposição coexistem o ficheiro carregado, o conteúdo extraído e o backup automático do estado atual (conte com cerca de 3× o tamanho do backup).
- **Espaço em disco no volume do Postgres** (à parte de `BACKUP_TMP_DIR`): durante a reposição coexistem a base ativa, a `<db>_prev` da reposição anterior e a nova `<db>_restore`. Conte com cerca de 3× o tamanho da base de dados. A `<db>_prev` antiga só é apagada imediatamente antes da troca; depois da troca ficam 2× (base ativa + nova `<db>_prev`).
- **Nginx (se existir):** o bloco `location ^~ /api/admin/backup/` de `deploy/nginx/maxsafety-security.conf` (partes de 8 MB, downloads longos).

Depois de uma reposição:

- A base anterior fica como `<db>_prev`, sem ligações permitidas, até à reposição seguinte. Recuo manual (com a aplicação e o worker parados, ligado com `psql` à base `postgres`; exemplo para a base `ehs`):

  ```sql
  ALTER DATABASE ehs RENAME TO ehs_failed;
  ALTER DATABASE ehs_prev RENAME TO ehs;
  ALTER DATABASE ehs WITH ALLOW_CONNECTIONS true;
  ```

  Sem o último comando a base recuperada continua a recusar ligações. Os anexos não voltam atrás com este recuo (o backup automático feito antes da reposição, na página de backup, repõe base e anexos). Depois de confirmar, apague `ehs_failed` (`DROP DATABASE ehs_failed WITH (FORCE);`).
- Se a reposição falhar depois da troca da base de dados, todos os utilizadores ficam sem sessão. O N0 entra de novo, a página de backup mostra o erro (durante 24 horas) e o N0 volta a carregar o ficheiro.
- Se o worker continuar preso numa reposição, a manutenção deixa de ser renovada 3 horas depois do início e termina, no máximo, 2 horas mais tarde (validade da marca no Redis).
- Se o backup vier de outra instalação, com fábricas diferentes, volte a registar os agendamentos com `docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm scheduler`.
- Fora de produção, o envio de emails fica desligado após a reposição até o N0 o voltar a ligar na página de backup.
- Em produção, a reposição mantém o envio de emails ligado: as notificações e lembretes da base reposta voltam a ser enviados normalmente.
- `S3_BACKUP_BUCKET` tem de ser diferente de `S3_BUCKET` (a aplicação não arranca se forem iguais): a reposição apaga do bucket de anexos tudo o que não está no backup.

Em local (`npm run dev:all`), defina `BACKUP_PG_DOCKER_CONTAINER=ehs-postgres` no `.env`: as ferramentas do PostgreSQL correm dentro do contentor.

## Validacao Tecnica Feita Localmente

Antes de atualizar este guia, foi validado localmente:

- `prisma validate`: schema valido.
- Base temporaria criada com todas as migrations atuais.
- Importacao do dump `dump_dados_desenvolvimento.sql` passou apos remover o
  bloco `_prisma_migrations`.
- O dump contem dados para 59 tabelas publicas. 
- **Nota:** A correção de sequências via SQL (passo 6.1) é essencial para evitar erros de Primary Key.

## Notas De Seguranca

- Nao publicar portas de Postgres, Redis, MinIO API ou console em producao.
- Usar senhas fortes para Postgres e MinIO.
- Usar SMTP real com TLS quando possivel.
- Trocar senhas de utilizadores importados apos o primeiro acesso.
- Proteger `.env.production`; ele contem segredos de producao.
- Nao versionar dumps reais nem `.env.production`.
- O formulario publico via QR Code permite anexar fotografias. Ver
  `docs/public-report-photo-uploads.md` para limites, storage e validacao.
- `npm audit` ainda reporta `nodemailer` via `next-auth` v4. O codigo nao usa
  as opcoes vulneraveis `name` ou `envelope.size`, mas a dependencia deve ser
  revista quando houver versao compativel do NextAuth/Auth.js.
