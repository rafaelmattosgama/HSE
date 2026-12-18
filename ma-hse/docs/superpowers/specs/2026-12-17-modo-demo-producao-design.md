# Modo demo em produção: desenho

Data: 2026-12-17 · Estado: aprovado pelo utilizador em conversa (partes 1–5) · Substitui a demo local descrita em `2026-11-18-demo-mode-design.md`

## 1. Objetivo e decisões

Qualquer utilizador da produção pode ligar um **modo demo** a partir do menu do utilizador. Em modo demo trabalha sobre dados fictícios (Demo Lisbon e Demo Porto), com um aviso sempre visível. Quando desliga o modo demo, volta à utilização normal. O modo demo faz parte da aplicação em produção: o endereço, o login e o deploy são os mesmos.

Decisões tomadas na conversa:

| Tema | Decisão |
|---|---|
| Identidade em demo | A própria conta, com o mesmo nível de perfil, aplicado às fábricas demo. |
| Dados demo | Um único ambiente partilhado por todos os utilizadores em modo demo. |
| Reinício | Automático todas as noites e botão "Reiniciar demo" para qualquer utilizador em modo demo. |
| Visitas guiadas | Não arrancam sozinhas. Ficam disponíveis no menu enquanto se está em modo demo. |
| Serviços externos | Emails sempre bloqueados. IA simulada (assistente em modo simulado; tradução e extração desligadas). |
| Demo local (`npm run demo`) | É retirada. |
| Isolamento | Um segundo processo da aplicação, só para a demo, atrás do mesmo endereço (abordagem 1). |

Abordagens rejeitadas:

- **Um só processo que escolhe a base de dados pedido a pedido.** Cada efeito externo (ficheiros, filas, emails, serviços de IA) teria de verificar se está em demo; um esquecimento bastaria para misturar dados.
- **Fábricas demo dentro da base de produção.** Os dados fictícios ficariam na base real e nos backups, e teriam de ser escondidos dos dashboards de grupo, dos relatórios por email, dos alertas e do assistente. O reinício apagaria registos na base de produção.

## 2. Experiência do utilizador

### Ativar

- O menu do utilizador ganha o item **"Modo demo"**, com um interruptor. Fica entre "Reiniciar visita guiada" e "Terminar sessão" e está disponível para todos os perfis.
- Ao ligar o interruptor, a página recarrega em `/app/demo-lis/dashboards` (Demo Lisbon). O utilizador aparece com o seu nome, o seu idioma e o seu nível de perfil.
- O seletor de fábrica mostra só as fábricas demo. A interface fica no idioma do utilizador; os dados demo estão em inglês.

### Em modo demo

- **Faixa âmbar fixa no topo de todas as páginas:**
  - texto: "MODO DEMO — dados fictícios. Nada do que fizer aqui afeta os dados reais.";
  - botão **"Sair do modo demo"**;
  - textos nas 7 línguas da aplicação.
- **Separador do browser:** o título começa por "DEMO · ".
- **Menu do utilizador:**
  - o interruptor aparece ligado;
  - "Iniciar apresentação", para todos;
  - "Iniciar formação", só para N0, N1 e N3 (os perfis com guião);
  - "Reiniciar demo", para todos.
- O modo demo aplica-se ao browser inteiro: um separador ainda em modo normal passa a demo na navegação seguinte.
- O modo demo termina quando o utilizador sai dele ou termina a sessão. **Um novo login começa sempre em modo normal.**

### Sair

- Pela faixa ou pelo interruptor no menu.
- A página recarrega em `/app`, que encaminha como no login (N0 → definições, N1 → corporate, restantes → dashboard da fábrica principal), já com os dados reais.

### Reiniciar

- O botão pede confirmação: "Isto repõe os dados demo para todos os utilizadores que estão em modo demo."
- Durante o reinício (cerca de 45 s), os outros utilizadores em demo veem a página "A demo está a ser reiniciada". Essa página atualiza-se sozinha e tem o botão "Voltar ao modo normal".
- Quem reiniciou continua em modo demo no fim, sem novo login, e volta ao dashboard da Demo Lisbon.
- Há também um reinício automático todos os dias às 03:00 (Europe/Lisbon).

### Demo indisponível

- Se o processo demo não responder, aparece a página "O modo demo não está disponível neste momento", com o botão "Voltar ao modo normal".
- O modo normal nunca é afetado.

## 3. Arquitetura

### 3.1 Processos

| Serviço (compose) | Papel | Comando |
|---|---|---|
| `app` | Produção (existente). Recebe todos os pedidos e reencaminha os do modo demo. | `npm run start` |
| `worker` | Filas da produção (existente). | `npm run worker` |
| `app-demo` (novo) | A aplicação em modo demo. Sem porta publicada; só é acessível pela rede interna do compose. | `npm run start` com `DEMO_MODE=true` |
| `worker-demo` (novo) | Filas da demo e reinício noturno. | `npm run worker` com `DEMO_MODE=true` |

- `app-demo` e `worker-demo` usam as imagens já construídas para `app` e `worker` (`ma-hse-app` e `ma-hse-worker`), com `pull_policy: never`. Correm sempre a mesma versão que a produção.
- Os logs dos processos demo levam o campo `demo: true`.

### 3.2 Isolamento imposto pelo código

Com `DEMO_MODE=true`, `lib/env.ts` força os valores seguintes **depois de ler as variáveis de ambiente**. Um erro no compose não consegue ligar a demo a recursos reais.

| Recurso | Produção | Demo (forçado) |
|---|---|---|
| Base de dados | `DATABASE_URL` | O mesmo URL com a base `ehs_demo` (mesmo host, mesmas credenciais) |
| Redis | `REDIS_URL` (base 0) | O mesmo servidor, base **1** |
| Ficheiros | `S3_BUCKET` | `ehs-demo-attachments` |
| Bucket de backups | `S3_BACKUP_BUCKET` | Não usado (backup desligado, ver secção 6) |
| Email | Gateway SMTP | Suprimido em `sendViaSmtpGateway` (log `demo_email_suppressed`); `SMTP_GATEWAY_API_KEY` vazio |
| IA | Chaves reais | `OPENAI_API_KEY` e `ANTHROPIC_API_KEY` vazios, `AGENT_MOCK_MODE=true`, `TRANSLATION_PROVIDER=disabled`, `INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER=disabled` |
| Regeneração de QR | Conforme configuração | `REPORT_QR_REGENERATION_ENABLED=false` |

O compose define os mesmos valores em `environment` como segunda camada.

A guarda `assertDemoModeSafe` passa a exigir:

- que o nome da base seja `ehs_demo`;
- que o Redis use uma base diferente de 0;
- que o bucket seja `ehs-demo-attachments`.

Deixa de recusar `APP_ENV=production` e deixa de exigir hosts locais.

### 3.3 Encaminhamento (`proxy.ts`, só no processo de produção)

Para cada pedido, por esta ordem:

1. **Manutenção.** A verificação de manutenção (reposição de backup) mantém-se como hoje e vem primeiro.
2. **Rotas fixas.** Se o pedido for para uma rota que fica **sempre na produção**, segue normalmente:
   - `/login`, `/api/auth/signin/*`, `/api/auth/callback/*`;
   - `/api/demo-mode/*` (ativar, desativar e estado);
   - `/demo-mode/*` (página "indisponível");
   - `/api/health/*`, `/maintenance`;
   - ficheiros estáticos (`/_next/static`, `/_next/image`, `favicon.ico`, ficheiros de `public/`).
3. **Sem cookie.** Sem o cookie `maxsafety_demo`, o pedido segue normalmente.
4. **Cookie inválido.** O cookie é verificado (secção 3.4) contra a sessão do pedido (lida com `getToken` do next-auth). Se for inválido, o proxy apaga-o e o pedido segue normalmente.
5. **Demo indisponível.** Se o estado da demo (secção 3.5) não for "pronta":
   - as páginas são reencaminhadas para `/demo-mode/indisponivel?motivo=reiniciar|em-baixo`, servida pela produção;
   - as APIs recebem `503` com `errorCode: "DEMO_UNAVAILABLE"`.
6. **Reencaminhamento.** Nos restantes casos, o pedido é reencaminhado com `NextResponse.rewrite` para `DEMO_UPSTREAM_URL` (por omissão `http://app-demo:3000`), mantendo o caminho e a query.

Notas:

- O `matcher` passa a abranger todos os caminhos exceto os estáticos.
- As páginas públicas (`/r/*` e `/scie/*`) seguem a regra geral:
  - quem não tem sessão (por exemplo, um telemóvel a ler um QR) vai sempre para a produção;
  - no browser de quem está em modo demo, vão para a demo. Assim, numa apresentação é possível mostrar o formulário público da Demo Lisbon.
- `/api/auth/session` segue a regra geral. Em modo demo, o `useSession` do cliente recebe os perfis da demo.
- `app-demo` corre o mesmo `proxy.ts`. Com `DEMO_MODE=true` não reencaminha nada; só aplica a regra de reinício (secção 3.5).

### 3.4 Cookie de modo demo

- **Nome:** `maxsafety_demo`.
- **Atributos:**
  - `HttpOnly`, `SameSite=Lax`, `Path=/`;
  - `Secure` quando `APP_URL` é https;
  - sem `Max-Age`.
- **Conteúdo:** `base64url(payload).base64url(HMAC-SHA256)`.
- **Payload:** `{ v: 1, uid, authTime, name, email, language, roles: [{ role, scope: "GLOBAL" | "PLANTS" }] }`.
- **Chave:** HMAC derivado de `NEXTAUTH_SECRET` com o rótulo `"maxsafety-demo-pass"`. A verificação usa Web Crypto, com comparação em tempo constante.
- **Validade:** só é válido se `uid === token.sub` **e** `authTime === token.authTime` da sessão atual. Um novo login gera um `authTime` diferente, o que invalida o cookie; por isso, um novo login começa sempre em modo normal.
- **Ativar** (`POST /api/demo-mode/activate`, produção):
  - exige sessão e lê o utilizador e os perfis da base real;
  - calcula os perfis demo (secção 4);
  - define o cookie e responde `{ redirectTo: "/app/demo-lis/dashboards" }`.
- **Desativar** (`POST /api/demo-mode/deactivate`, produção): apaga o cookie e responde `{ redirectTo: "/app" }`.
- **Terminar sessão:** o fluxo de logout chama primeiro `deactivate`. Mesmo sem isso, o cookie deixa de ser válido sem a sessão.

### 3.5 Estado da demo

- **`app-demo`** expõe `GET /api/demo-mode/status`, que responde `{ state: "ready" | "resetting" }`.
- **"A reiniciar":** é a chave `maxsafety:demo:resetting` no Redis da demo, com TTL de 5 minutos. O TTL evita que a demo fique presa nesse estado se o processo morrer a meio.
- **Produção:**
  - consulta esse endpoint com timeout de 1 s e guarda a resposta em memória durante 3 s;
  - sem resposta, o estado é "em baixo".
- **`app-demo`, durante o reinício:**
  - devolve `503` a todas as APIs, exceto `/api/demo-mode/status` e o próprio pedido de reinício;
  - reencaminha as páginas para a página de espera.

### 3.6 Arranque e deploy

O script de deploy do servidor (`/usr/local/sbin/deploy-ma-hse`) não muda. Faz `build`, `run --rm migrate` e `up -d app worker`.

- **Arranque dos serviços demo:**
  - `app` passa a ter `depends_on: { app-demo: { condition: service_started, required: false } }`;
  - `worker` passa a ter o mesmo para `worker-demo`.
  - O `up -d app worker` cria e atualiza os serviços demo. Se estes falharem, a produção arranca na mesma.
- **`minio-init`:** cria também o bucket `ehs-demo-attachments`, sem acesso anónimo. Os passos dos buckets demo ficam em `( … ) || echo 'AVISO: …'`: o `app` espera que o `minio-init` termine com sucesso, e isso depende só dos buckets da produção.
- **`migrate`:** acrescenta no fim `timeout 900 npm run db:demo:provision || echo 'AVISO: ...'`, para que uma falha ou um bloqueio não travem o deploy (ver secção 5).
- **Memória:** `app-demo` e `worker-demo` têm `mem_limit: 1g` (o seed do reinício corre dentro deles), para que um pico não leve o OOM killer do servidor a escolher o `app` ou o `postgres` da produção. Valor provisório, a calibrar com `docker stats` durante um reinício.
- **A confirmar antes do primeiro deploy:**
  - a versão do Docker Compose no servidor suporta `required: false` (Compose 2.20 ou superior);
  - há memória livre para mais dois processos (estimativa de 500–700 MB).
  - Se o `required` não for suportado, o Compose recusa o ficheiro inteiro (não conhece a chave), e não só essas entradas. A alternativa tem duas partes: retirar do `docker-compose.prod.yml` as entradas `app-demo` (no `app`) e `worker-demo` (no `worker`) do `depends_on`, as que têm `required: false`; e o administrador acrescentar `app-demo worker-demo` à linha `up -d` do script de deploy.

## 4. Identidade: conta-sombra

### Perfis demo

São calculados na ativação a partir dos `UserPlantRole` da produção, já filtrados como na sessão (fábricas ativas):

- **N0_ADMIN e N1_CORPORATE:** o mesmo papel, com `plantId: null`.
- **N2 a N6:** cada papel distinto aplica-se à **Demo Lisbon e à Demo Porto**, sem departamento.
- **Sem nenhum papel:** a ativação é recusada com uma mensagem ("A sua conta não tem perfil atribuído").

### Criação da conta

A função `ensureDemoShadowUser(pass)` corre no `app-demo`:

- **Quando:** no callback `session` do next-auth, antes de ler os perfis. Lê o cookie através de `cookies()`.
- **Upsert do `User` pelo `id` da conta real**, com:
  - nome, email e idioma do cookie;
  - `isActive: true`, `passwordHash: null`, `forcePasswordChange: false`;
  - a visita guiada inicial marcada como `DISMISSED`, para não arrancar sozinha.
- **Conflito de email:** se já existir outra conta na base demo com o mesmo email, essa conta é apagada antes.
- **Perfis:** o `UserPlantRole` é sincronizado com os perfis do cookie (acrescenta e retira).
- **Custo:** só escreve quando a conta não existe ou quando nome, idioma ou perfis mudaram. O resultado fica em memória durante 60 s por `uid`.
- **Depois de um reinício:** a conta é recriada no pedido seguinte. Ninguém tem de voltar a fazer login.

### Regras da conta-sombra

- Não tem password e o login é sempre feito na produção. Por isso, **não há forma de entrar diretamente na demo.**
- Como o `app-demo` partilha o `NEXTAUTH_SECRET` com a produção, uma sessão emitida pela demo seria aceite pela produção. Por isso, em defesa em profundidade:
  - o callback `signIn` do next-auth recusa sempre com `DEMO_MODE` (credenciais e email);
  - o `proxy.ts` da produção compara as rotas fixas com o caminho descodificado (`/api/auth/%63allback/…` fica na produção);
  - o `proxy.ts` do `app-demo` responde 404 a `/api/auth/signin/*` e `/api/auth/callback/*`;
  - a sincronização da conta-sombra repõe sempre `passwordHash: null` e `forcePasswordChange: false`, mesmo que alguém lhe tenha definido uma password na demo.
- As contas de fundo do seed (`demo.*@maxsafety.demo`) mantêm-se como responsáveis e aprovadores, sem password.
- **Guiões:**
  - deixam de ser escolhidos pelo email (`getDemoScriptForEmail`) e passam a ser escolhidos pelo perfil;
  - a apresentação está disponível para todos;
  - `demo-training-n0`, `demo-training-n1` e `demo-training-n3` estão disponíveis para os perfis respetivos.

## 5. Dados e reinício

### Criação da base (`npm run db:demo:provision`, `scripts/demo-provision.ts`)

1. Liga-se ao Postgres com o `DATABASE_URL` da produção e cria a base `ehs_demo` se não existir.
2. Corre `prisma migrate deploy` com o URL da demo.
3. Se a base não tiver fábricas demo, corre o seed (`prisma/demo-seed.ts`). As datas são relativas ao dia da carga.
4. Se as migrações falharem:
   - apaga a base e recria-a, repetindo os passos 2–3;
   - só apaga uma base cujo nome seja exatamente `ehs_demo`.
5. É idempotente e pode correr em qualquer deploy.

### Reinício (`resetDemoData`)

Corre no `app-demo` (botão, `POST /api/demo/reset`) e no `worker-demo` (job agendado `demo-reset`, cron `0 3 * * *`, Europe/Lisbon, registado com `upsertJobScheduler` no arranque do `worker-demo`).

1. Adquire o lock `maxsafety:demo:reset-lock` (`SET NX` com TTL de 10 minutos). Se já houver um reinício em curso, responde `409` "o reinício já está a decorrer".
2. Marca `maxsafety:demo:resetting`.
3. `TRUNCATE ... RESTART IDENTITY CASCADE` de todas as tabelas públicas da `ehs_demo`, exceto `_prisma_migrations`.
4. `FLUSHDB` **só na base 1 do Redis** (hoje é `FLUSHALL`, que em produção apagaria as filas e os limites de login reais). Logo a seguir, volta a marcar `resetting` e o lock.
5. Esvazia o bucket `ehs-demo-attachments`.
6. Corre o seed.
7. Retira `resetting` e o lock.

- Antes de cada passo que apaga, a guarda confirma: `DEMO_MODE`, base `ehs_demo`, Redis numa base diferente de 0 e bucket `ehs-demo-attachments`.
- O log regista o `uid` de quem pediu o reinício (ou `scheduler`) e a duração.
- A rota de reinício aceita qualquer utilizador autenticado no `app-demo`. Deixa de exigir uma conta demo.

### Filas da demo

- O `worker-demo` trata as filas no Redis da demo: notificações (emails suprimidos), recálculo de baixas, sincronizações, etc.
- Não processa a fila `system-backup` (secção 6).
- Os relatórios agendados (resumo semanal, mensal, anual) e os alertas periódicos **não são agendados na demo**. O `scheduler` só corre para a produção.

## 6. Funcionalidades desligadas em modo demo

| Funcionalidade | Comportamento em demo | Porquê |
|---|---|---|
| Backup e reposição (`/app/settings/backup`, APIs de backup, fila `system-backup`) | A página mostra "Indisponível em modo demo"; as APIs devolvem 404; o `worker-demo` não regista o worker desta fila. | O bucket de backups é partilhado com a produção. Um N0 em demo não pode listar nem repor backups reais. |
| Envio de email | Suprimido e registado no log. | As contas-sombra têm emails reais. |
| IA (assistente, sugestões, tradução, extração de PDF, embeddings) | Assistente simulado; o resto desligado. | Decisão 4. |
| Regeneração de QR | Desligada. | Não é necessária em demo. |
| Alerta flutuante de S-EWO por aprovar | Desligado (como hoje). | Os dados demo têm sempre S-EWO pendentes. |

## 7. Retirar a demo local

**Sai:**

- `npm run demo`, `demo:seed` e `demo:reset`;
- `scripts/demo.mjs`, `scripts/demo-run.mjs`, `scripts/demo-env.mjs` e `scripts/demo-is-empty.ts` (a verificação passa para o `demo-provision`);
- `docker-compose.demo.yml` e `.env.demo`;
- `components/layout/demo-accounts.tsx` e o seu uso na página de login;
- `DEMO_ACCOUNTS` como lista de login e `DEMO_PASSWORD`;
- `NEXT_PUBLIC_DEMO_MODE`;
- a regra de idioma própria da demo em `lib/i18n/pick-locale.ts` (a demo passa a seguir a mesma regra do modo normal).

**Fica:**

- `prisma/demo-seed.ts` e `prisma/demo-data/*`;
- os guiões (`components/onboarding/demo-scripts/*`);
- a supressão de email;
- o assistente simulado;
- a rota `/api/demo/reset`.

**Muda:**

- `DemoBanner` e o menu deixam de usar `NEXT_PUBLIC_DEMO_MODE`, que fica fixo no build. O layout raiz lê `env.DEMO_MODE` em tempo de execução e passa-o a um `DemoModeProvider`.
- O prefixo "DEMO · " do título é aplicado no `metadata` do layout raiz.

**Desenvolvimento:**

- `npm run dev:demo` (`scripts/dev-demo.mjs`):
  - cria a base `ehs_demo` no Postgres de desenvolvimento, se for preciso (através do `demo-provision`);
  - arranca `next dev` na porta 3100 com `DEMO_MODE=true` e `NEXT_DIST_DIR=.next-demo`;
  - arranca o worker demo.
- O `npm run dev:all` usa `DEMO_UPSTREAM_URL=http://127.0.0.1:3100`.
- `npm run dev:demo -- reset` reinicia a demo de desenvolvimento.
- `npm run dev:demo -- backup-check` corre o teste de ida-e-volta do backup (`scripts/backup-roundtrip-check.ts`) contra a base demo de desenvolvimento, como fazia antes com a demo local.
- `docs/modo-demo.md` e as notas sobre `DEMO_MODE` em `AGENTS.md` são reescritos.

## 8. Erros e casos-limite

| Situação | Comportamento |
|---|---|
| `app-demo` em baixo ou a arrancar | Página "indisponível" com "Voltar ao modo normal"; APIs `503 DEMO_UNAVAILABLE`. |
| Reinício em curso | Página de espera (atualiza a cada 5 s); APIs `503`. |
| Reinício falha a meio | O lock e a marca expiram (TTL). A rota devolve erro com a mensagem. O botão pode voltar a ser usado. O seed é idempotente. |
| Cookie alterado, de outro utilizador ou de um login antigo | É apagado; o pedido segue em modo normal. |
| Perfil mudado na produção durante o modo demo | É aplicado na próxima ativação. Não há atualização a meio, porque o cookie guarda os perfis do momento da ativação. |
| Utilizador desativado na produção | Igual ao modo normal de hoje: a desativação só é verificada no login, por isso o acesso termina quando a sessão terminar. |
| Reposição de backup na produção | A manutenção bloqueia `/app/*` e `/api/plants/*` para toda a gente, incluindo quem está em modo demo. Os outros pedidos de quem está em modo demo continuam a chegar ao `app-demo`, que tem base, Redis e buckets próprios, que a reposição não toca. No fim, as sessões antigas caem e o cookie deixa de ser válido. |
| Deploy com migração que falha na demo | A base demo é recriada. Se mesmo assim falhar: aviso no log; a produção arranca; a demo fica "indisponível". |
| Pedido grande (upload) em modo demo | O limite de corpo do proxy (`proxyClientMaxBodySize` ou equivalente no Next 16) é configurado com pelo menos o tamanho máximo de anexo aceite. |

## 9. Testes

**Unitários (Vitest):**

- **Cookie:** assina e verifica; recusa assinatura alterada, `uid` diferente e `authTime` diferente.
- **Perfis:** N0 e N1 globais; N2–N6 nas duas fábricas; vários papéis; sem papéis.
- **Proxy:**
  - caminhos sempre na produção;
  - sem cookie;
  - cookie inválido (apaga-o);
  - demo indisponível (página versus API);
  - reencaminhamento com caminho e query;
  - processo demo não reencaminha.
- **`env` com `DEMO_MODE`:** base `ehs_demo`, Redis base 1, bucket demo, chaves de IA vazias, modo simulado.
- **Guarda e reinício:**
  - recusa a base de produção, o Redis na base 0 e o bucket real;
  - usa `FLUSHDB` e não `FLUSHALL`;
  - o lock impede dois reinícios em simultâneo.
- **Conta-sombra:** cria; atualiza perfis; resolve o conflito de email; marca a visita guiada como `DISMISSED`.
- **Rotas:**
  - `activate` exige sessão e recusa contas sem perfil;
  - `deactivate`;
  - `status`;
  - `reset` (404 fora da demo; aceita qualquer sessão na demo).
- **UI:** interruptor no menu, opções em modo demo, faixa, prefixo do título, escolha do guião pelo perfil.
- **Backup:** em demo, as APIs devolvem 404 e a página mostra o aviso.
- **Testes atuais:** os testes da demo são atualizados (`demo-mode`, `demo-reset-route`, `demo-ui`, `smtp-gateway-demo-mode`, `pick-locale` e outros).

## 10. Verificação e entrada em produção

1. **Primeiro passo da implementação: prova do encaminhamento.**
   - Arrancar dois processos `next start` do mesmo build atrás do `proxy.ts`.
   - Confirmar que funcionam pelo proxy:
     - a sessão (`/api/auth/session`, renovação do cookie de sessão);
     - as **server actions** (verificação de `Origin` e `Host`);
     - um upload de anexo;
     - as respostas em streaming do assistente;
     - os cabeçalhos `Set-Cookie`.
   - Se alguma não funcionar, a implementação para e o desenho é revisto com o utilizador.
2. **Stack de produção em Docker Desktop**, com uma env de teste:
   - construir a imagem e arrancar `app`, `app-demo`, `worker` e `worker-demo` com `migrate`;
   - percorrer o fluxo: ativar, navegar, criar uma comunicação com anexo, assistente, iniciar a apresentação, reiniciar, sair;
   - confirmar que a base `ehs` não mudou (contagens antes e depois).
3. **No servidor, antes do deploy** (só leitura): `docker compose version` e `free -m`.
4. **Deploy normal.** Depois confirmar:
   - `/api/health/ready`;
   - ativar o modo demo com uma conta real;
   - a faixa visível;
   - sair do modo demo.

## 11. Ficheiros principais

| Tipo | Ficheiros |
|---|---|
| Novos | `lib/demo-pass.ts` (cookie), `lib/demo-roles.ts` (perfis demo), `lib/demo-shadow-user.ts`, `lib/demo-status.ts`, `app/api/demo-mode/{activate,deactivate,status}/route.ts`, `app/demo-mode/indisponivel/page.tsx`, `components/layout/demo-mode-provider.tsx`, `components/layout/demo-mode-toggle.tsx`, `scripts/demo-provision.ts`, `scripts/dev-demo.mjs` |
| Alterados | `proxy.ts`, `lib/env.ts`, `lib/demo-mode.ts`, `lib/demo-reset.ts`, `lib/auth/options.ts`, `lib/i18n/pick-locale.ts`, `lib/i18n/request.ts`, `lib/user-menu-ui.ts`, `components/layout/demo-banner.tsx`, `components/layout/user-menu.tsx`, `app/layout.tsx`, `app/(secure)/app/layout.tsx`, `app/(auth)/login/page.tsx`, `app/api/demo/reset/route.ts`, `components/onboarding/demo-scripts/index.ts`, páginas e APIs de backup, `jobs/worker.ts`, `prisma/demo-seed.ts`, `docker-compose.prod.yml`, `docker-compose.yml` (bucket demo), `next.config.ts`, `package.json`, `docs/modo-demo.md`, `AGENTS.md` |
| Removidos | `scripts/demo.mjs`, `scripts/demo-run.mjs`, `scripts/demo-env.mjs`, `scripts/demo-is-empty.ts`, `docker-compose.demo.yml`, `.env.demo`, `components/layout/demo-accounts.tsx` |

## 12. Fora do âmbito

- Uma demo separada por utilizador.
- Guiões para N2, N4, N5 e N6.
- IA real em modo demo.
- Demonstração sem ligação ao servidor (a demo local é retirada).
