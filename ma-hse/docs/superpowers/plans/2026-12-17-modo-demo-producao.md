# Modo demo em produção: plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIO: usar superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para executar este plano tarefa a tarefa. Os passos usam checkboxes (`- [ ]`) para acompanhamento.

**Objetivo:** qualquer utilizador da produção liga e desliga um modo demo no menu do utilizador. Em modo demo trabalha sobre dados fictícios, com um aviso sempre visível, sem nunca tocar nos dados reais.

**Arquitetura:**
- **Processos demo:** `app-demo` e `worker-demo` correm a mesma imagem que a produção. O wrapper `scripts/demo-instance.mjs` arranca-os com um ambiente demo derivado do de produção:
  - base de dados `ehs_demo`;
  - Redis na base 1;
  - bucket próprio;
  - sem email e sem IA real.
- **Encaminhamento:** o `proxy.ts` da produção reencaminha (`NextResponse.rewrite`) para o `app-demo` os pedidos de quem tem o cookie assinado `maxsafety_demo`, ligado à sessão atual.
- **Conta-sombra:** na base demo, cada utilizador tem uma conta-sombra com o mesmo `id` da conta real. Assim a sessão e as permissões funcionam sem alterações.

**Stack:** Next.js 16.2 (App Router, `proxy.ts`), NextAuth v4 (JWT), Prisma 6.19, PostgreSQL 16 + pgvector, BullMQ/Redis (ioredis), MinIO (S3), Vitest + Testing Library, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-17-modo-demo-producao-design.md` (ler antes de começar)

## Restrições globais

- **Commits:**
  - um commit no fim de cada tarefa, no ramo `correcoesluis`;
  - mensagem: `v.4.2.0` (nomenclatura do utilizador; confirmar o número com o utilizador antes da primeira tarefa), seguida de uma linha em branco e de `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  - **nunca** fazer push, merge nem deploy. Isso fica com o utilizador.
- **Produção:** nada é executado no servidor de produção. As únicas exceções são os comandos só de leitura da Tarefa 13, depois de autorizados pelo utilizador.
- **Isolamento:** um processo com `DEMO_MODE=true` só arranca ligado a:
  - base `ehs_demo`;
  - Redis numa base diferente de 0;
  - buckets `ehs-demo-attachments` e `ehs-demo-backups`;
  - chaves de email e de IA vazias;
  - `AGENT_MOCK_MODE=true`.

  Qualquer outro valor impede o arranque.
- **Nomes fixos** (copiar tal e qual):

  | O quê | Valor |
  |---|---|
  | Base de dados demo | `ehs_demo` |
  | Base Redis da demo | `1` |
  | Bucket de anexos da demo | `ehs-demo-attachments` |
  | Bucket de backups da demo | `ehs-demo-backups` |
  | Cookie do modo demo | `maxsafety_demo` |
  | Cookie do guião escolhido | `maxsafety_demo_script` |
  | Chave "a reiniciar" | `maxsafety:demo:resetting` (TTL 300 s) |
  | Lock do reinício | `maxsafety:demo:reset-lock` (TTL 600 s) |
  | Fila do reinício noturno | `demo-reset`, cron `0 3 * * *`, `Europe/Lisbon` |
  | Upstream demo | `DEMO_UPSTREAM_URL`, por omissão `http://127.0.0.1:3100`; em produção `http://app-demo:3000` |
  | Página "indisponível" | `/demo-mode/indisponivel?motivo=reiniciar|em-baixo` |
  | Destino ao ativar | `/app/demo-lis/dashboards` |
  | Fábricas demo | `demo-lis` (Demo Lisbon) e `demo-opo` (Demo Porto) |

- **Textos de interface:** existem nas 7 línguas da aplicação (`pt`, `en`, `it`, `pl`, `de`, `ro`, `fr`).
- **Testes de componentes:** ficam em ficheiros `.ts`, porque o Vitest só inclui `tests/unit/**/*.test.ts`. Usam `createElement`, como `tests/unit/demo-ui.test.ts`.
- **Validação no fim de cada tarefa:**
  - os testes novos e alterados passam;
  - `npx tsc --noEmit -p .` não tem mais erros do que a linha de base da Tarefa 0;
  - `npx eslint <ficheiros alterados>` não dá erros.

### Ambiente local (Windows)

- **Node.js:** esta máquina não tinha Node.js instalado. O recomendado é instalar o Node 22 LTS, a mesma versão da imagem Docker:

  ```powershell
  winget install OpenJS.NodeJS.LTS
  ```

  As Tarefas 1, 10 e 12 precisam de `npx next dev` ou de Docker.
- **Alternativa, só para os testes unitários e o `tsc`:** usar o Node incluído no VS Code.

  ```powershell
  $env:ELECTRON_RUN_AS_NODE="1"
  & "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" node_modules\vitest\vitest.mjs run --no-file-parallelism <ficheiros>
  & "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" node_modules\typescript\bin\tsc --noEmit -p .
  ```

  Sem `--no-file-parallelism`, o esbuild falha com "The service was stopped".
- **Docker Desktop:** tem de estar a correr. Os contentores de desenvolvimento (`docker compose up -d postgres redis minio minio-init`) servem as bases `ehs` e `ehs_demo`.

## Diferenças em relação à especificação

Ao preparar o plano, o código mostrou que algumas partes da especificação não funcionariam como estavam escritas. As alterações abaixo mantêm o objetivo de cada ponto:

| Spec | O que muda | Porquê |
|---|---|---|
| §3.2 | O `lib/env.ts` não força os valores da demo: **recusa arrancar** se não forem os da demo. Quem os define é o wrapper `scripts/demo-instance.mjs`, que os coloca em `process.env` antes de arrancar o Next ou o worker. No compose, `DEMO_MODE: "true"` fica como segunda camada. | O seed cria os seus próprios clientes Prisma (`prisma/seed-helpers.ts`), que leem `process.env.DATABASE_URL`. Valores forçados só dentro do `env` deixariam o seed a escrever na base de produção. Se alguém arrancar o serviço sem o wrapper, o processo recusa arrancar. |
| §3.2, §3.6 | A demo tem também o bucket `ehs-demo-backups`, e o `minio-init` cria os dois buckets. | O `env` exige que `S3_BACKUP_BUCKET` seja diferente de `S3_BUCKET`, e o `npm run dev:demo -- backup-check` precisa de um bucket de backups só da demo. |
| §3.3 | Os ficheiros de `public/` também são reencaminhados para o `app-demo`. Só `_next/static`, `_next/image` e `favicon.ico` ficam de fora. | O `app-demo` usa a mesma imagem e serve os mesmos ficheiros. Excluir todos os caminhos com ponto apanharia também rotas da API. |
| §3.4 | A assinatura do cookie usa `node:crypto`. As respostas seguem o envelope da API: `{ ok: true, data: { redirectTo } }`. | No Next 16, o `proxy.ts` corre em Node. O envelope é a convenção do projeto (AGENTS.md). |
| §4 | Se outra conta da base demo tiver o mesmo email, perde o email (fica `null`) em vez de ser apagada. Não há cache de 60 s: a conta é lida, comparada e só escrita quando muda. | Apagar a conta falharia, ou apagaria em cascata, por causa dos registos que tem. Uma cache em memória ficaria errada depois de um reinício, porque os ids das fábricas mudam. |
| §5, passo 4 | `SCAN` + `DEL` na base 1 do Redis em vez de `FLUSHDB`. Ficam o lock, a marca e as chaves `bull:demo-reset:*`. | O `FLUSHDB` apagaria o agendamento noturno e o próprio job que corre o reinício. A base 0 continua sem ser tocada. |
| §5, §8 | O botão "Reiniciar demo" recebe `202` de imediato e o reinício termina em segundo plano (`after()`). Se o reinício falhar, fica só no log. | Um pedido de cerca de 45 s ultrapassaria o timeout do proxy. Depois de uma falha: carregar outra vez no botão, ou esperar pelo reinício das 03:00 ou pelo próximo deploy (`--if-empty`). |
| §7 | Não há `DemoModeProvider`. O layout raiz lê `env.DEMO_MODE` e mostra a faixa; o layout seguro passa as props ao menu. | Faz o mesmo com menos peças. |
| §8 | O proxy da produção aplica, antes de reencaminhar, o mesmo corte do callback `jwt` (`sessionsValidAfter`). | O `app-demo` lê a base demo e não sabe de uma reposição feita na produção. |
| §11 | `components/onboarding/demo-scripts/index.ts` não muda. | Já recebe o guião e a fábrica como parâmetros. |

## Mapa de ficheiros

| Ficheiro | Responsabilidade |
|---|---|
| `lib/demo-instance-env.mjs` (novo) | Constantes da demo e `deriveDemoEnv()`: o ambiente de um processo demo, derivado do de produção. É JavaScript puro, partilhado pela app e pelos scripts Node. |
| `lib/demo-mode.ts` | `assertDemoInstanceSafe()`, `isDemoMode()`, fábricas demo, destino ao ativar, cookie e escolha do guião |
| `lib/demo-roles.ts` (novo) | Perfis da produção → perfis demo |
| `lib/demo-pass.ts` (novo) | Cookie assinado do modo demo (assinar, verificar, ligar à sessão) |
| `app/api/demo-mode/{activate,deactivate,status}/route.ts` (novos) | Ativar e desativar (produção); estado da demo (`app-demo`) |
| `lib/demo-state.ts` (novo) | Chaves Redis "a reiniciar" e lock do reinício |
| `lib/demo-routing.ts`, `lib/demo-upstream.ts` (novos) | Decisão de encaminhamento na produção; estado do `app-demo` com cache |
| `lib/demo-instance-routing.ts` (novo) | Regras próprias do `app-demo`: backup bloqueado, espera durante o reinício |
| `proxy.ts` | Liga as regras acima; a manutenção mantém o âmbito atual |
| `next.config.ts` | Limites do proxy: corpo de 60 MB e timeout de 120 s |
| `lib/demo-shadow-user.ts` (novo) | Conta-sombra na base demo |
| `lib/auth/options.ts` | Sincroniza a conta-sombra no callback `session` (só no `app-demo`) |
| `scripts/demo-instance.mjs` (novo) | Arranca `next start` ou o worker com o ambiente demo |
| `lib/demo-reset.ts`, `app/api/demo/reset/route.ts`, `scripts/demo-reset.ts` | Reinício com lock, assíncrono no botão |
| `jobs/demo-reset-schedule.ts` (novo), `jobs/worker.ts` | Reinício noturno; sem worker de backup na demo |
| `scripts/demo-provision.ts` (novo), `prisma/demo-data/seed-target.ts` (novo), `prisma/demo-seed.ts` | Criar, migrar e carregar a base demo |
| `lib/demo-mode-ui.ts`, `lib/demo-mode-client.ts` (novos) | Textos (7 línguas) e chamadas de ativação no cliente |
| `components/layout/demo-banner.tsx`, `demo-mode-toggle.tsx` (novo), `demo-unavailable-actions.tsx` (novo), `user-menu.tsx` | Faixa, interruptor, ações da página "indisponível", menu |
| `app/demo-mode/indisponivel/page.tsx` (novo), `app/layout.tsx`, `lib/page-metadata.ts`, `app/(secure)/app/layout.tsx`, `app/(secure)/app/settings/backup/page.tsx` | Página "indisponível", faixa em todas as páginas e prefixo "DEMO · " (layout raiz), menu e guiões (layout seguro), backup desligado |
| `scripts/dev-demo.mjs` (novo), `package.json`, `docs/modo-demo.md`, `AGENTS.md` | Desenvolvimento e documentação |
| `docker-compose.prod.yml`, `docker-compose.yml` | Serviços `app-demo` e `worker-demo`, buckets, `migrate` |
| Removidos | `scripts/demo.mjs`, `scripts/demo-run.mjs`, `scripts/demo-env.mjs`, `scripts/demo-is-empty.ts`, `docker-compose.demo.yml`, `.env.demo`, `components/layout/demo-accounts.tsx`, `tests/unit/demo-ui.test.ts` |

---

### Tarefa 0: Preparação e linha de base

**Ficheiros:** nenhum.

- [ ] **Passo 1: Confirmar o ramo e o estado**

  Correr:

  ```bash
  git -C c:/PROJETOS/HSE status -sb
  ```

  Esperado: `## correcoesluis`, sem alterações por guardar. Se houver alterações, parar e perguntar ao utilizador.

- [ ] **Passo 2: Confirmar o número de versão dos commits**

  Perguntar ao utilizador se os commits deste plano usam `v.4.2.0`. Usar o número que ele indicar em todas as tarefas.

- [ ] **Passo 3: Arrancar a infraestrutura de desenvolvimento**

  Correr, a partir de `ma-hse`:

  ```bash
  docker compose up -d postgres redis minio minio-init
  ```

  Esperado: os contentores `ehs-postgres`, `ehs-redis` e `ehs-minio` ficam a correr.

- [ ] **Passo 4: Registar a linha de base**

  Correr:

  ```bash
  npx tsc --noEmit -p . 2>&1 | grep -c "error TS"
  npx vitest run
  ```

  Anotar:
  - o número de erros do `tsc`, que é o limite de todas as tarefas;
  - os testes que já falham. Já se sabe de um: `tests/unit/group-safety-dashboard.test.ts`, "uses the whole live month instead of adding an imported record…". Não é para corrigir neste plano.

---

### Tarefa 1: Prova do encaminhamento (descartável) — PONTO DE PARAGEM

O objetivo é confirmar, antes de construir o resto, que um `NextResponse.rewrite` do `proxy.ts` para um segundo processo Next funciona com:
- a sessão;
- as server actions;
- uploads acima de 10 MB;
- o assistente;
- `Set-Cookie`.

**Nenhum código desta tarefa fica.** No fim, tudo é revertido.

**Ficheiros (temporários):** `proxy.ts`, `next.config.ts`

- [ ] **Passo 1: Encaminhamento temporário**

  Em `proxy.ts`, no início de `proxy()`, a seguir a `const pathname = …`, acrescentar:

  ```ts
  // SPIKE (Tarefa 1): reverter no fim da tarefa.
  const spikeUpstream = process.env.SPIKE_UPSTREAM;
  if (
    spikeUpstream &&
    request.cookies.get("spike_demo")?.value === "1" &&
    !pathname.startsWith("/login") &&
    !pathname.startsWith("/api/auth/signin") &&
    !pathname.startsWith("/api/auth/callback")
  ) {
    const spikeHeaders = new Headers(request.headers);
    spikeHeaders.set("x-forwarded-host", request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host);
    spikeHeaders.set("x-forwarded-proto", request.nextUrl.protocol.replace(/:$/, ""));
    return NextResponse.rewrite(new URL(`${pathname}${request.nextUrl.search}`, spikeUpstream), { request: { headers: spikeHeaders } });
  }
  ```

  Mudar o `matcher` para:

  ```ts
  export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
  ```

  Em `next.config.ts`, dentro de `nextConfig`, acrescentar:

  ```ts
  experimental: { proxyClientMaxBodySize: "60mb", proxyTimeout: 120_000 },
  ```

- [ ] **Passo 2: Arrancar dois processos Next sobre a mesma base de desenvolvimento**

  Terminal A (PowerShell, pasta `ma-hse`):

  ```powershell
  $env:SPIKE_UPSTREAM="http://127.0.0.1:3100"; npx next dev --port 3000
  ```

  Terminal B:

  ```powershell
  $env:NEXT_DIST_DIR=".next-demo"; npx next dev --port 3100
  ```

  Esperado: os dois arrancam. O terminal B passa a mostrar as linhas `GET …` dos pedidos que lhe chegam.

- [ ] **Passo 3: Verificar com o utilizador, no browser**

  Pedir ao utilizador que faça estes passos e diga o resultado de cada um:
  1. Entrar em `http://localhost:3000` com uma conta N0 ou N1 de desenvolvimento.
  2. Na consola do browser (F12), correr `document.cookie = "spike_demo=1; path=/"` e recarregar a página.
  3. **Navegação:** abrir o dashboard de uma fábrica. Os pedidos têm de aparecer no terminal B, e a página tem de mostrar o nome do utilizador.
  4. **Server action:** em `/app/corporate/reports`, gerar um relatório. Tem de funcionar, sem o erro "Invalid Server Actions request" no terminal B.
  5. **Upload acima de 10 MB:** numa ação, anexar uma evidência de 12 MB (por exemplo um PDF). O ficheiro tem de ficar anexado e ter o tamanho correto ao descarregar.
  6. **Assistente:** abrir o assistente e enviar uma mensagem. Tem de chegar resposta.
  7. **`Set-Cookie`:** mudar o idioma no perfil. O idioma tem de mudar depois de recarregar.
  8. Correr `document.cookie = "spike_demo=; path=/; max-age=0"`. Os pedidos voltam ao terminal A.

- [ ] **Passo 4: Decidir**

  - **Se os 8 pontos funcionarem:** anotar o resultado no fim deste ficheiro, na secção "Registo da Tarefa 1", e continuar.
  - **Se algum falhar:** **parar**. Reverter (Passo 5) e explicar ao utilizador:
    - o que falhou;
    - a mensagem de erro;
    - a alternativa (por exemplo, o administrador acrescentar um encaminhamento no nginx).

    Não avançar sem a decisão do utilizador.

- [ ] **Passo 5: Reverter**

  ```bash
  git -C c:/PROJETOS/HSE restore ma-hse/proxy.ts ma-hse/next.config.ts
  ```

  Parar os dois processos (Ctrl+C nos terminais A e B). Não há commit de código; só fica o registo no plano:

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/docs/superpowers/plans/2026-12-17-modo-demo-producao.md
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 2: Ambiente da instância demo e guarda

**Ficheiros:**
- Criar: `lib/demo-instance-env.mjs`
- Alterar: `lib/demo-mode.ts`, `lib/env.ts`, `lib/logger.ts`, `lib/demo-reset.ts` (só a importação da guarda), `prisma/demo-seed.ts` (só a guarda), `scripts/backup-roundtrip-check.ts` (só a guarda)
- Testes: `tests/unit/demo-instance-env.test.ts` (novo), `tests/unit/demo-mode.test.ts` (alterar)

**Interfaces:**
- **Produz** (`lib/demo-instance-env.mjs`):
  - constantes `DEMO_DATABASE_NAME`, `DEMO_REDIS_DB`, `DEMO_S3_BUCKET`, `DEMO_S3_BACKUP_BUCKET` e `DEMO_ENV_OVERRIDES`;
  - `databaseNameOf(url: string): string`;
  - `redisDbOf(url: string): number`;
  - `demoDatabaseUrl(url: string): string`;
  - `demoRedisUrl(url: string): string`;
  - `deriveDemoEnv(base: Record<string, string | undefined>): Record<string, string>`.
- **Produz** (`lib/demo-mode.ts`):
  - tipo `DemoInstanceEnv`;
  - `assertDemoInstanceSafe(input: DemoInstanceEnv): void`, que substitui `assertDemoModeSafe`.
- **Produz** (`lib/env.ts`): `env.DEMO_UPSTREAM_URL: string`.

> Nota: a partir desta tarefa, `npm run demo` (a demo local) deixa de arrancar, porque o `.env.demo` usa o Redis na base 0. É retirado na Tarefa 10.

- [ ] **Passo 1: Escrever o teste que falha**

  Criar `tests/unit/demo-instance-env.test.ts`:

  ```ts
  import { describe, expect, it } from "vitest";
  import {
    DEMO_S3_BACKUP_BUCKET,
    DEMO_S3_BUCKET,
    databaseNameOf,
    demoDatabaseUrl,
    demoRedisUrl,
    deriveDemoEnv,
    redisDbOf,
  } from "@/lib/demo-instance-env.mjs";

  const production = {
    DATABASE_URL: "postgresql://ehs:s%40cret@postgres:5432/ehs?schema=public",
    REDIS_URL: "redis://redis:6379",
    S3_BUCKET: "ehs-attachments",
    S3_BACKUP_BUCKET: "ehs-backups",
    SMTP_GATEWAY_API_KEY: "real-key",
    OPENAI_API_KEY: "sk-real",
    ANTHROPIC_API_KEY: "sk-ant-real",
    AGENT_MOCK_MODE: "false",
    NEXTAUTH_SECRET: "keep-me",
    UNSET: undefined,
  };

  describe("demo instance environment", () => {
    it("points the database at ehs_demo, keeping host, credentials and options", () => {
      expect(demoDatabaseUrl(production.DATABASE_URL)).toBe("postgresql://ehs:s%40cret@postgres:5432/ehs_demo?schema=public");
      expect(databaseNameOf(demoDatabaseUrl(production.DATABASE_URL))).toBe("ehs_demo");
    });

    it("moves Redis to database 1", () => {
      expect(demoRedisUrl("redis://redis:6379")).toBe("redis://redis:6379/1");
      expect(demoRedisUrl("redis://:pw@redis:6379/0")).toBe("redis://:pw@redis:6379/1");
      expect(redisDbOf("redis://redis:6379")).toBe(0);
      expect(redisDbOf("redis://redis:6379/1")).toBe(1);
    });

    it("derives a demo environment without email or AI keys", () => {
      const env = deriveDemoEnv(production);
      expect(env).toMatchObject({
        DEMO_MODE: "true",
        DATABASE_URL: "postgresql://ehs:s%40cret@postgres:5432/ehs_demo?schema=public",
        REDIS_URL: "redis://redis:6379/1",
        S3_BUCKET: DEMO_S3_BUCKET,
        S3_BACKUP_BUCKET: DEMO_S3_BACKUP_BUCKET,
        SMTP_GATEWAY_API_KEY: "",
        OPENAI_API_KEY: "",
        ANTHROPIC_API_KEY: "",
        AGENT_MOCK_MODE: "true",
        TRANSLATION_PROVIDER: "disabled",
        INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER: "disabled",
        REPORT_QR_REGENERATION_ENABLED: "false",
        NEXTAUTH_SECRET: "keep-me",
      });
      expect("UNSET" in env).toBe(false);
    });

    it("refuses to derive without a database or Redis URL", () => {
      expect(() => deriveDemoEnv({ REDIS_URL: "redis://r:6379" })).toThrow(/DATABASE_URL/);
      expect(() => deriveDemoEnv({ DATABASE_URL: "postgresql://a@b/c" })).toThrow(/REDIS_URL/);
    });
  });
  ```

  Substituir o conteúdo de `tests/unit/demo-mode.test.ts`. O teste das contas mantém-se até à Tarefa 10:

  ```ts
  import { describe, expect, it } from "vitest";
  import { assertDemoInstanceSafe, getDemoScriptForEmail, DEMO_ACCOUNTS } from "@/lib/demo-mode";

  const safe = {
    DEMO_MODE: true,
    DATABASE_URL: "postgresql://ehs:pw@postgres:5432/ehs_demo?schema=public",
    REDIS_URL: "redis://redis:6379/1",
    S3_BUCKET: "ehs-demo-attachments",
    S3_BACKUP_BUCKET: "ehs-demo-backups",
    SMTP_GATEWAY_API_KEY: undefined,
    OPENAI_API_KEY: "",
    ANTHROPIC_API_KEY: undefined,
    AGENT_MOCK_MODE: true,
  };

  describe("assertDemoInstanceSafe", () => {
    it("accepts a process wired to demo resources only", () => {
      expect(() => assertDemoInstanceSafe(safe)).not.toThrow();
    });

    it("does nothing outside demo mode", () => {
      expect(() =>
        assertDemoInstanceSafe({ ...safe, DEMO_MODE: false, DATABASE_URL: "postgresql://x@postgres:5432/ehs", REDIS_URL: "redis://redis:6379" }),
      ).not.toThrow();
    });

    it("refuses the production database, Redis db 0 and the real buckets", () => {
      expect(() => assertDemoInstanceSafe({ ...safe, DATABASE_URL: "postgresql://ehs:pw@postgres:5432/ehs" })).toThrow(/ehs_demo/);
      expect(() => assertDemoInstanceSafe({ ...safe, REDIS_URL: "redis://redis:6379" })).toThrow(/Redis/);
      expect(() => assertDemoInstanceSafe({ ...safe, REDIS_URL: "redis://redis:6379/0" })).toThrow(/Redis/);
      expect(() => assertDemoInstanceSafe({ ...safe, S3_BUCKET: "ehs-attachments" })).toThrow(/bucket/);
      expect(() => assertDemoInstanceSafe({ ...safe, S3_BACKUP_BUCKET: "ehs-backups" })).toThrow(/bucket/);
    });

    it("refuses email or AI keys and a real assistant", () => {
      expect(() => assertDemoInstanceSafe({ ...safe, SMTP_GATEWAY_API_KEY: "k" })).toThrow(/keys/);
      expect(() => assertDemoInstanceSafe({ ...safe, OPENAI_API_KEY: "sk" })).toThrow(/keys/);
      expect(() => assertDemoInstanceSafe({ ...safe, ANTHROPIC_API_KEY: "sk" })).toThrow(/keys/);
      expect(() => assertDemoInstanceSafe({ ...safe, AGENT_MOCK_MODE: false })).toThrow(/mock/);
    });

    it("refuses invalid URLs", () => {
      expect(() => assertDemoInstanceSafe({ ...safe, DATABASE_URL: "not a url" })).toThrow(/DATABASE_URL/);
      expect(() => assertDemoInstanceSafe({ ...safe, REDIS_URL: "not a url" })).toThrow(/REDIS_URL/);
    });
  });

  describe("demo accounts", () => {
    it("maps each demo account to its script, case-insensitively", () => {
      expect(getDemoScriptForEmail("DEMO.Safety@maxsafety.demo")).toBe("demo-training-n3");
      expect(getDemoScriptForEmail("someone@real.com")).toBeNull();
      expect(new Set(DEMO_ACCOUNTS.map((account) => account.script)).size).toBe(4);
    });
  });
  ```

- [ ] **Passo 2: Correr os testes e ver que falham**

  ```bash
  npx vitest run tests/unit/demo-instance-env.test.ts tests/unit/demo-mode.test.ts
  ```

  Esperado: FAIL. O módulo `@/lib/demo-instance-env.mjs` não existe e `assertDemoInstanceSafe` não está exportado.

- [ ] **Passo 3: Criar `lib/demo-instance-env.mjs`**

  ```js
  // Values every demo process (app-demo, worker-demo, npm run dev:demo) runs with.
  // Plain JavaScript so the node scripts (scripts/demo-instance.mjs, scripts/dev-demo.mjs)
  // and the app share one definition. See docs/superpowers/specs/2026-12-17-modo-demo-producao-design.md.

  export const DEMO_DATABASE_NAME = "ehs_demo";
  export const DEMO_REDIS_DB = 1;
  export const DEMO_S3_BUCKET = "ehs-demo-attachments";
  export const DEMO_S3_BACKUP_BUCKET = "ehs-demo-backups";

  /** Fixed values of a demo process: no email, no paid AI, no QR regeneration, no backups. */
  export const DEMO_ENV_OVERRIDES = Object.freeze({
    DEMO_MODE: "true",
    S3_BUCKET: DEMO_S3_BUCKET,
    S3_BACKUP_BUCKET: DEMO_S3_BACKUP_BUCKET,
    SMTP_GATEWAY_API_KEY: "",
    OPENAI_API_KEY: "",
    ANTHROPIC_API_KEY: "",
    AGENT_ENABLED: "true",
    AGENT_MOCK_MODE: "true",
    TRANSLATION_PROVIDER: "disabled",
    INCIDENT_KNOWLEDGE_EXTRACTION_PROVIDER: "disabled",
    REPORT_QR_REGENERATION_ENABLED: "false",
    BACKUP_PG_DOCKER_CONTAINER: "",
  });

  /** @param {string} databaseUrl */
  export function databaseNameOf(databaseUrl) {
    return new URL(databaseUrl).pathname.replace(/^\//, "");
  }

  /** @param {string} redisUrl @returns {number} */
  export function redisDbOf(redisUrl) {
    const path = new URL(redisUrl).pathname.replace(/^\//, "");
    return path === "" ? 0 : Number(path);
  }

  /** @param {string} databaseUrl */
  export function demoDatabaseUrl(databaseUrl) {
    const url = new URL(databaseUrl);
    url.pathname = `/${DEMO_DATABASE_NAME}`;
    return url.toString();
  }

  /** @param {string} redisUrl */
  export function demoRedisUrl(redisUrl) {
    const url = new URL(redisUrl);
    url.pathname = `/${DEMO_REDIS_DB}`;
    return url.toString();
  }

  /**
   * The environment of a demo process, derived from the production one: same Postgres,
   * Redis and MinIO servers, but the ehs_demo database, Redis db 1 and the demo buckets.
   * @param {Record<string, string | undefined>} base
   * @returns {Record<string, string>}
   */
  export function deriveDemoEnv(base) {
    if (!base.DATABASE_URL) throw new Error("DATABASE_URL is required to derive the demo environment.");
    if (!base.REDIS_URL) throw new Error("REDIS_URL is required to derive the demo environment.");
    /** @type {Record<string, string>} */
    const env = {};
    for (const [key, value] of Object.entries(base)) {
      if (typeof value === "string") env[key] = value;
    }
    return {
      ...env,
      ...DEMO_ENV_OVERRIDES,
      DATABASE_URL: demoDatabaseUrl(base.DATABASE_URL),
      REDIS_URL: demoRedisUrl(base.REDIS_URL),
    };
  }
  ```

- [ ] **Passo 4: Substituir a guarda em `lib/demo-mode.ts`**

  1. Trocar o comentário do topo por:

     ```ts
     // Demo mode. Pure module: no server-only imports, so it is safe in client components too.
     // It must never import "@/lib/env" (env imports it). See docs/modo-demo.md.
     import {
       DEMO_DATABASE_NAME,
       DEMO_S3_BACKUP_BUCKET,
       DEMO_S3_BUCKET,
       databaseNameOf,
       redisDbOf,
     } from "./demo-instance-env.mjs";
     ```

  2. Apagar `LOCAL_HOSTS` e a função `assertDemoModeSafe` inteira. No lugar dela, colar:

     ```ts
     export type DemoInstanceEnv = {
       DEMO_MODE: boolean;
       DATABASE_URL: string;
       REDIS_URL: string;
       S3_BUCKET: string;
       S3_BACKUP_BUCKET: string;
       SMTP_GATEWAY_API_KEY?: string;
       OPENAI_API_KEY?: string;
       ANTHROPIC_API_KEY?: string;
       AGENT_MOCK_MODE: boolean;
     };

     /**
      * A demo process (DEMO_MODE=true) only starts wired to demo resources: the ehs_demo
      * database, a Redis db other than 0, the demo buckets, no email key, no AI keys and the
      * mock assistant. scripts/demo-instance.mjs derives these values; anything else is refused.
      */
     export function assertDemoInstanceSafe(input: DemoInstanceEnv) {
       if (!input.DEMO_MODE) return;

       let databaseName: string;
       try {
         databaseName = databaseNameOf(input.DATABASE_URL);
       } catch {
         throw new Error("DEMO_MODE: invalid DATABASE_URL.");
       }
       let redisDb: number;
       try {
         redisDb = redisDbOf(input.REDIS_URL);
       } catch {
         throw new Error("DEMO_MODE: invalid REDIS_URL.");
       }

       if (databaseName !== DEMO_DATABASE_NAME) {
         throw new Error(`DEMO_MODE: the database must be ${DEMO_DATABASE_NAME} (got "${databaseName}").`);
       }
       if (!Number.isInteger(redisDb) || redisDb === 0) {
         throw new Error("DEMO_MODE: Redis must use a database other than 0.");
       }
       if (input.S3_BUCKET !== DEMO_S3_BUCKET) {
         throw new Error(`DEMO_MODE: the attachments bucket must be ${DEMO_S3_BUCKET}.`);
       }
       if (input.S3_BACKUP_BUCKET !== DEMO_S3_BACKUP_BUCKET) {
         throw new Error(`DEMO_MODE: the backup bucket must be ${DEMO_S3_BACKUP_BUCKET}.`);
       }
       if (input.SMTP_GATEWAY_API_KEY || input.OPENAI_API_KEY || input.ANTHROPIC_API_KEY) {
         throw new Error("DEMO_MODE: email and AI keys must be empty.");
       }
       if (!input.AGENT_MOCK_MODE) {
         throw new Error("DEMO_MODE: the assistant must run in mock mode (AGENT_MOCK_MODE=true).");
       }
     }
     ```

- [ ] **Passo 5: Ligar a guarda em `lib/env.ts`**

  - Linha 2: trocar `import { assertDemoModeSafe } from "@/lib/demo-mode";` por `import { assertDemoInstanceSafe } from "@/lib/demo-mode";`.
  - Trocar o bloco do `DEMO_MODE` (comentário e campo) por:

    ```ts
        // Demo instance (app-demo / worker-demo / npm run dev:demo); see lib/demo-mode.ts and docs/modo-demo.md.
        DEMO_MODE: z.string().optional().transform((value) => value === "true"),
        // Where the production proxy forwards demo-mode requests (compose: http://app-demo:3000).
        DEMO_UPSTREAM_URL: z.string().url().default("http://127.0.0.1:3100"),
    ```

  - Última linha: trocar `assertDemoModeSafe(env);` por `assertDemoInstanceSafe(env);`.

- [ ] **Passo 6: Marcar os logs dos processos demo em `lib/logger.ts`**

  Trocar `base: undefined,` por:

  ```ts
    base: env.DEMO_MODE ? { demo: true } : undefined,
  ```

- [ ] **Passo 7: Atualizar os outros usos da guarda antiga**

  1. **`lib/demo-reset.ts`:**
     - trocar `import { assertDemoModeSafe, isDemoMode } from "@/lib/demo-mode";` por `import { assertDemoInstanceSafe, isDemoMode } from "@/lib/demo-mode";`;
     - trocar `assertDemoModeSafe(env);` por `assertDemoInstanceSafe(env);`.

     O resto do ficheiro é reescrito na Tarefa 7.
  2. **`scripts/backup-roundtrip-check.ts`:** mesmas duas substituições.
  3. **`prisma/demo-seed.ts`:**
     - tirar `assertDemoModeSafe` da importação de `../lib/demo-mode`;
     - acrescentar `import { DEMO_DATABASE_NAME, databaseNameOf } from "../lib/demo-instance-env.mjs";`;
     - em `seedDemo`, trocar o bloco `assertDemoModeSafe({ … });` por:

       ```ts
         let targetDatabase = "";
         try {
           targetDatabase = databaseNameOf(process.env.DATABASE_URL ?? "");
         } catch {
           targetDatabase = "";
         }
         if (targetDatabase !== DEMO_DATABASE_NAME) {
           throw new Error(`demo-seed only writes to ${DEMO_DATABASE_NAME} (DATABASE_URL points at "${targetDatabase}").`);
         }
       ```

       Na Tarefa 8, este bloco passa a ser a guarda completa.

- [ ] **Passo 8: Correr os testes**

  ```bash
  npx vitest run tests/unit/demo-instance-env.test.ts tests/unit/demo-mode.test.ts tests/unit/smtp-gateway-demo-mode.test.ts tests/unit/backup-maintenance-wiring.test.ts
  npx tsc --noEmit -p .
  ```

  Esperado: PASS. O `tsc` não pode ter mais erros do que a linha de base.

- [ ] **Passo 9: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add -A ma-hse/lib/demo-instance-env.mjs ma-hse/lib/demo-mode.ts ma-hse/lib/env.ts ma-hse/lib/logger.ts ma-hse/lib/demo-reset.ts ma-hse/prisma/demo-seed.ts ma-hse/scripts/backup-roundtrip-check.ts ma-hse/tests/unit/demo-instance-env.test.ts ma-hse/tests/unit/demo-mode.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 3: Cookie do modo demo e perfis demo

**Ficheiros:**
- Criar: `lib/demo-roles.ts`, `lib/demo-pass.ts`
- Testes: `tests/unit/demo-roles.test.ts`, `tests/unit/demo-pass.test.ts`

**Interfaces:**
- **Produz** (`lib/demo-roles.ts`):
  - `type DemoRoleGrant = { role: RoleCode; scope: "GLOBAL" | "PLANTS" }`;
  - `type ProductionRoleEntry = { role: RoleCode; plantActive: boolean }`;
  - `mapProductionRolesToDemo(entries: ProductionRoleEntry[]): DemoRoleGrant[]`.
- **Produz** (`lib/demo-pass.ts`):
  - `DEMO_PASS_COOKIE = "maxsafety_demo"`;
  - `type DemoPass = { v: 1; uid: string; authTime: number; name: string; email: string | null; language: string; roles: DemoRoleGrant[] }`;
  - `signDemoPass(pass, secret): string`;
  - `verifyDemoPass(value, secret): DemoPass | null`;
  - `isDemoPassForSession(pass, token): pass is DemoPass`;
  - `demoPassCookieOptions(appUrl)`.

- [ ] **Passo 1: Escrever os testes que falham**

  `tests/unit/demo-roles.test.ts`:

  ```ts
  import { RoleCode } from "@prisma/client";
  import { describe, expect, it } from "vitest";
  import { mapProductionRolesToDemo } from "@/lib/demo-roles";

  describe("mapProductionRolesToDemo", () => {
    it("keeps N0 and N1 global", () => {
      expect(mapProductionRolesToDemo([{ role: RoleCode.N1_CORPORATE, plantActive: false }])).toEqual([
        { role: RoleCode.N1_CORPORATE, scope: "GLOBAL" },
      ]);
      expect(mapProductionRolesToDemo([{ role: RoleCode.N0_ADMIN, plantActive: false }])).toEqual([
        { role: RoleCode.N0_ADMIN, scope: "GLOBAL" },
      ]);
    });

    it("applies each plant role once to the demo plants, ignoring inactive plants", () => {
      expect(
        mapProductionRolesToDemo([
          { role: RoleCode.N6_HR, plantActive: true },
          { role: RoleCode.N3_SAFETY, plantActive: true },
          { role: RoleCode.N3_SAFETY, plantActive: true },
          { role: RoleCode.N2_PLANT_MANAGER, plantActive: false },
        ]),
      ).toEqual([
        { role: RoleCode.N3_SAFETY, scope: "PLANTS" },
        { role: RoleCode.N6_HR, scope: "PLANTS" },
      ]);
    });

    it("returns nothing for an account without roles", () => {
      expect(mapProductionRolesToDemo([])).toEqual([]);
    });
  });
  ```

  `tests/unit/demo-pass.test.ts`:

  ```ts
  import { RoleCode } from "@prisma/client";
  import { describe, expect, it } from "vitest";
  import { demoPassCookieOptions, isDemoPassForSession, signDemoPass, verifyDemoPass, type DemoPass } from "@/lib/demo-pass";

  const secret = "test-secret-1234567890";
  const pass: DemoPass = {
    v: 1,
    uid: "user-1",
    authTime: 1_700_000_000,
    name: "Ana Real",
    email: "ana@example.com",
    language: "pt",
    roles: [{ role: RoleCode.N3_SAFETY, scope: "PLANTS" }],
  };

  describe("demo pass", () => {
    it("round-trips a signed pass", () => {
      expect(verifyDemoPass(signDemoPass(pass, secret), secret)).toEqual(pass);
    });

    it("rejects a tampered payload, another secret and malformed values", () => {
      const value = signDemoPass(pass, secret);
      const [, signature] = value.split(".");
      const forged = Buffer.from(JSON.stringify({ ...pass, roles: [{ role: "N0_ADMIN", scope: "GLOBAL" }] })).toString("base64url");
      expect(verifyDemoPass(`${forged}.${signature}`, secret)).toBeNull();
      expect(verifyDemoPass(value, "another-secret-123456")).toBeNull();
      expect(verifyDemoPass("", secret)).toBeNull();
      expect(verifyDemoPass(undefined, secret)).toBeNull();
      expect(verifyDemoPass("a.b.c", secret)).toBeNull();
      expect(verifyDemoPass("not-a-pass", secret)).toBeNull();
    });

    it("only matches the session it was issued for", () => {
      expect(isDemoPassForSession(pass, { sub: "user-1", authTime: 1_700_000_000 })).toBe(true);
      expect(isDemoPassForSession(pass, { sub: "user-2", authTime: 1_700_000_000 })).toBe(false);
      expect(isDemoPassForSession(pass, { sub: "user-1", authTime: 1_700_000_001 })).toBe(false);
      expect(isDemoPassForSession(pass, { sub: "user-1" })).toBe(false);
      expect(isDemoPassForSession(pass, null)).toBe(false);
      expect(isDemoPassForSession(null, { sub: "user-1", authTime: 1_700_000_000 })).toBe(false);
    });

    it("uses secure cookies on https only", () => {
      expect(demoPassCookieOptions("https://maxsafety.example")).toEqual({ httpOnly: true, sameSite: "lax", path: "/", secure: true });
      expect(demoPassCookieOptions("http://localhost:3000").secure).toBe(false);
    });
  });
  ```

- [ ] **Passo 2: Correr os testes e ver que falham**

  ```bash
  npx vitest run tests/unit/demo-roles.test.ts tests/unit/demo-pass.test.ts
  ```

  Esperado: FAIL. Os módulos não existem.

- [ ] **Passo 3: Criar `lib/demo-roles.ts`**

  ```ts
  import type { RoleCode } from "@prisma/client";

  export type DemoRoleGrant = { role: RoleCode; scope: "GLOBAL" | "PLANTS" };
  export type ProductionRoleEntry = { role: RoleCode; plantActive: boolean };

  const GLOBAL_ROLES: ReadonlySet<string> = new Set(["N0_ADMIN", "N1_CORPORATE"]);
  const ROLE_ORDER = [
    "N0_ADMIN",
    "N1_CORPORATE",
    "N2_PLANT_MANAGER",
    "N3_SAFETY",
    "N4_SUPERVISOR",
    "N5_OPERATOR",
    "N6_HR",
  ] as const satisfies readonly RoleCode[];

  /**
   * Spec §4: N0/N1 stay global; every other role the user has (in an active plant, as the
   * session counts it) applies to both demo plants, without a department.
   */
  export function mapProductionRolesToDemo(entries: ProductionRoleEntry[]): DemoRoleGrant[] {
    const roles = new Set<string>();
    for (const entry of entries) {
      if (GLOBAL_ROLES.has(entry.role) || entry.plantActive) roles.add(entry.role);
    }
    return ROLE_ORDER.filter((role) => roles.has(role)).map((role) => ({
      role,
      scope: GLOBAL_ROLES.has(role) ? "GLOBAL" : "PLANTS",
    }));
  }
  ```

- [ ] **Passo 4: Criar `lib/demo-pass.ts`**

  ```ts
  // The demo-mode cookie: who is in demo mode and with which demo roles, signed with a key
  // derived from NEXTAUTH_SECRET and bound to one login (uid + authTime). Server only.
  import { createHmac, timingSafeEqual } from "node:crypto";
  import type { DemoRoleGrant } from "@/lib/demo-roles";

  export const DEMO_PASS_COOKIE = "maxsafety_demo";
  const KEY_LABEL = "maxsafety-demo-pass";

  export type DemoPass = {
    v: 1;
    uid: string;
    authTime: number;
    name: string;
    email: string | null;
    language: string;
    roles: DemoRoleGrant[];
  };

  function signature(payload: string, secret: string) {
    const key = createHmac("sha256", secret).update(KEY_LABEL).digest();
    return createHmac("sha256", key).update(payload).digest("base64url");
  }

  export function signDemoPass(pass: DemoPass, secret: string) {
    const payload = Buffer.from(JSON.stringify(pass)).toString("base64url");
    return `${payload}.${signature(payload, secret)}`;
  }

  export function verifyDemoPass(value: string | null | undefined, secret: string): DemoPass | null {
    if (!value) return null;
    const parts = value.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const [payload, actual] = parts;
    const expected = Buffer.from(signature(payload, secret));
    const received = Buffer.from(actual);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
    try {
      const pass = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as DemoPass;
      if (pass?.v !== 1 || typeof pass.uid !== "string" || typeof pass.authTime !== "number" || !Array.isArray(pass.roles)) {
        return null;
      }
      return pass;
    } catch {
      return null;
    }
  }

  /** A pass only counts for the login it was issued in: a new sign-in gets a new authTime. */
  export function isDemoPassForSession(
    pass: DemoPass | null,
    token: { sub?: string | null; authTime?: number | null } | null | undefined,
  ): pass is DemoPass {
    return Boolean(
      pass && token?.sub && pass.uid === token.sub && typeof token.authTime === "number" && pass.authTime === token.authTime,
    );
  }

  export function demoPassCookieOptions(appUrl: string) {
    return { httpOnly: true, sameSite: "lax" as const, path: "/", secure: appUrl.startsWith("https://") };
  }
  ```

- [ ] **Passo 5: Correr os testes**

  ```bash
  npx vitest run tests/unit/demo-roles.test.ts tests/unit/demo-pass.test.ts
  ```

  Esperado: PASS.

- [ ] **Passo 6: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/lib/demo-roles.ts ma-hse/lib/demo-pass.ts ma-hse/tests/unit/demo-roles.test.ts ma-hse/tests/unit/demo-pass.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 4: Ativar e desativar o modo demo

**Ficheiros:**
- Criar: `app/api/demo-mode/activate/route.ts`, `app/api/demo-mode/deactivate/route.ts`
- Alterar: `lib/demo-mode.ts` (constantes `DEMO_HOME_PATH` e `DEMO_SCRIPT_COOKIE`)
- Teste: `tests/unit/demo-mode-activation.test.ts`

**Interfaces:**
- **Consome:** `mapProductionRolesToDemo`, `signDemoPass`, `DEMO_PASS_COOKIE`, `demoPassCookieOptions` (Tarefa 3).
- **Produz:**
  - `DEMO_HOME_PATH = "/app/demo-lis/dashboards"`;
  - `DEMO_SCRIPT_COOKIE = "maxsafety_demo_script"`;
  - `POST /api/demo-mode/activate`:
    - sucesso: `200 { ok: true, data: { redirectTo } }` e o cookie definido;
    - erros: `401 UNAUTHORIZED`, `409 DEMO_SESSION_TOO_OLD`, `403 DEMO_NO_ROLE`, `404` no `app-demo`;
  - `POST /api/demo-mode/deactivate`: `200 { ok: true, data: { redirectTo: "/app" } }` e os dois cookies apagados.

- [ ] **Passo 1: Escrever o teste que falha**

  `tests/unit/demo-mode-activation.test.ts`:

  ```ts
  import { NextRequest } from "next/server";
  import { RoleCode } from "@prisma/client";
  import { beforeEach, describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({ session: vi.fn(), token: vi.fn(), findUser: vi.fn() }));
  vi.mock("@/lib/auth/session", () => ({ getServerAuthSession: mocks.session }));
  vi.mock("next-auth/jwt", () => ({ getToken: mocks.token }));
  vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUser } } }));

  import { POST as activate } from "@/app/api/demo-mode/activate/route";
  import { POST as deactivate } from "@/app/api/demo-mode/deactivate/route";
  import { DEMO_PASS_COOKIE, verifyDemoPass } from "@/lib/demo-pass";

  const secret = process.env.NEXTAUTH_SECRET!;
  const request = () => new NextRequest("http://localhost/api/demo-mode/activate", { method: "POST" });
  const user = (roles: Array<{ code: RoleCode; isActive: boolean | null }>) => ({
    id: "user-1",
    name: "Ana Real",
    email: "ana@example.com",
    language: "pt",
    plantRoles: roles.map((role) => ({ role: { code: role.code }, plant: role.isActive === null ? null : { isActive: role.isActive } })),
  });

  beforeEach(() => {
    mocks.session.mockReset().mockResolvedValue({ user: { id: "user-1" } });
    mocks.token.mockReset().mockResolvedValue({ sub: "user-1", authTime: 1_700_000_000 });
    mocks.findUser.mockReset().mockResolvedValue(user([{ code: RoleCode.N3_SAFETY, isActive: true }]));
  });

  describe("POST /api/demo-mode/activate", () => {
    it("requires a session", async () => {
      mocks.session.mockResolvedValue(null);
      expect((await activate(request())).status).toBe(401);
    });

    it("asks for a new login when the session has no authTime", async () => {
      mocks.token.mockResolvedValue({ sub: "user-1" });
      const response = await activate(request());
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ errorCode: "DEMO_SESSION_TOO_OLD" });
    });

    it("refuses an account without roles", async () => {
      mocks.findUser.mockResolvedValue(user([{ code: RoleCode.N3_SAFETY, isActive: false }]));
      const response = await activate(request());
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ errorCode: "DEMO_NO_ROLE" });
    });

    it("sets a signed pass bound to the login and sends the user to Demo Lisbon", async () => {
      const response = await activate(request());
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, data: { redirectTo: "/app/demo-lis/dashboards" } });
      const pass = verifyDemoPass(response.cookies.get(DEMO_PASS_COOKIE)?.value, secret);
      expect(pass).toEqual({
        v: 1,
        uid: "user-1",
        authTime: 1_700_000_000,
        name: "Ana Real",
        email: "ana@example.com",
        language: "pt",
        roles: [{ role: RoleCode.N3_SAFETY, scope: "PLANTS" }],
      });
      expect(response.cookies.get(DEMO_PASS_COOKIE)?.httpOnly).toBe(true);
    });
  });

  describe("POST /api/demo-mode/deactivate", () => {
    it("clears the demo cookies and sends the user home", async () => {
      const response = await deactivate();
      expect(await response.json()).toEqual({ ok: true, data: { redirectTo: "/app" } });
      const cookies = response.headers.get("set-cookie") ?? "";
      expect(cookies).toMatch(/maxsafety_demo=;/);
      expect(cookies).toMatch(/maxsafety_demo_script=;/);
      expect(cookies).toMatch(/Max-Age=0/);
    });
  });
  ```

- [ ] **Passo 2: Correr o teste e ver que falha**

  ```bash
  npx vitest run tests/unit/demo-mode-activation.test.ts
  ```

  Esperado: FAIL. As rotas não existem.

- [ ] **Passo 3: Acrescentar as constantes a `lib/demo-mode.ts`**

  A seguir a `DEMO_PLANTS`:

  ```ts
  /** Where a user lands when demo mode is turned on (spec §2). */
  export const DEMO_HOME_PATH = `/app/${DEMO_PLANTS[0].code}/dashboards`;
  /** The guided script picked in the user menu while in demo mode (spec §4). */
  export const DEMO_SCRIPT_COOKIE = "maxsafety_demo_script";
  ```

- [ ] **Passo 4: Criar `app/api/demo-mode/activate/route.ts`**

  ```ts
  import { getToken } from "next-auth/jwt";
  import { NextResponse, type NextRequest } from "next/server";
  import { fail } from "@/lib/api";
  import { getServerAuthSession } from "@/lib/auth/session";
  import { DEMO_HOME_PATH } from "@/lib/demo-mode";
  import { DEMO_PASS_COOKIE, demoPassCookieOptions, signDemoPass } from "@/lib/demo-pass";
  import { mapProductionRolesToDemo } from "@/lib/demo-roles";
  import { env } from "@/lib/env";
  import { logger } from "@/lib/logger";
  import { prisma } from "@/lib/prisma";

  // Production only: reads the real account and gives the browser a signed demo pass.
  export async function POST(request: NextRequest) {
    if (env.DEMO_MODE) return fail("NOT_FOUND", "Not found", 404);

    const session = await getServerAuthSession();
    if (!session?.user?.id) return fail("UNAUTHORIZED", "Login required", 401);

    const token = await getToken({ req: request, secret: env.NEXTAUTH_SECRET });
    if (!token?.sub || token.sub !== session.user.id || typeof token.authTime !== "number") {
      return fail("DEMO_SESSION_TOO_OLD", "Sign out and sign in again to use demo mode.", 409);
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        name: true,
        email: true,
        language: true,
        plantRoles: { select: { role: { select: { code: true } }, plant: { select: { isActive: true } } } },
      },
    });
    if (!user) return fail("UNAUTHORIZED", "Login required", 401);

    const roles = mapProductionRolesToDemo(
      user.plantRoles.map((entry) => ({ role: entry.role.code, plantActive: Boolean(entry.plant?.isActive) })),
    );
    if (!roles.length) return fail("DEMO_NO_ROLE", "Your account has no role assigned.", 403);

    const value = signDemoPass(
      { v: 1, uid: user.id, authTime: token.authTime, name: user.name, email: user.email, language: user.language, roles },
      env.NEXTAUTH_SECRET,
    );
    const response = NextResponse.json({ ok: true, data: { redirectTo: DEMO_HOME_PATH } });
    response.cookies.set(DEMO_PASS_COOKIE, value, demoPassCookieOptions(env.APP_URL));
    logger.info({ userId: user.id, roles: roles.map((grant) => grant.role) }, "demo_mode_activated");
    return response;
  }
  ```

- [ ] **Passo 5: Criar `app/api/demo-mode/deactivate/route.ts`**

  ```ts
  import { NextResponse } from "next/server";
  import { DEMO_SCRIPT_COOKIE } from "@/lib/demo-mode";
  import { DEMO_PASS_COOKIE, demoPassCookieOptions } from "@/lib/demo-pass";
  import { env } from "@/lib/env";

  // Always served by production (proxy.ts never forwards /api/demo-mode/*).
  export async function POST() {
    const response = NextResponse.json({ ok: true, data: { redirectTo: "/app" } });
    response.cookies.set(DEMO_PASS_COOKIE, "", { ...demoPassCookieOptions(env.APP_URL), maxAge: 0 });
    response.cookies.set(DEMO_SCRIPT_COOKIE, "", { path: "/", sameSite: "lax", maxAge: 0 });
    return response;
  }
  ```

- [ ] **Passo 6: Correr os testes**

  ```bash
  npx vitest run tests/unit/demo-mode-activation.test.ts
  ```

  Esperado: PASS.

- [ ] **Passo 7: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/app/api/demo-mode ma-hse/lib/demo-mode.ts ma-hse/tests/unit/demo-mode-activation.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 5: Estado da demo e encaminhamento no proxy

**Ficheiros:**
- Criar: `lib/demo-state.ts`, `lib/demo-routing.ts`, `lib/demo-upstream.ts`, `app/api/demo-mode/status/route.ts`
- Alterar: `proxy.ts`, `next.config.ts`
- Testes: `tests/unit/demo-state.test.ts`, `tests/unit/demo-routing.test.ts`, `tests/unit/demo-upstream.test.ts`, `tests/unit/demo-status-route.test.ts`, `tests/unit/demo-proxy.test.ts`. O teste existente `tests/unit/backup-maintenance-wiring.test.ts` tem de continuar a passar.

**Interfaces:**
- **Produz** (`lib/demo-state.ts`):
  - constantes `DEMO_RESETTING_KEY` e `DEMO_RESET_LOCK_KEY`;
  - `isDemoResetting(): Promise<boolean>` (lança uma exceção se o Redis falhar);
  - `acquireDemoResetLock(owner: string): Promise<boolean>`;
  - `markDemoResetting(): Promise<void>`;
  - `finishDemoReset(): Promise<void>`.
- **Produz** (`lib/demo-routing.ts`):
  - `type DemoUpstreamState = "ready" | "resetting" | "down"`;
  - `DEMO_UNAVAILABLE_PATH = "/demo-mode/indisponivel"`;
  - `isAlwaysProductionPath(pathname)`;
  - `type DemoRoutingDeps`;
  - `routeDemoRequest(request, forwardHeaders, deps): Promise<NextResponse | null>`.
- **Produz** (`lib/demo-upstream.ts`): `readDemoUpstreamState(upstreamUrl, now?, fetchImpl?)` e `resetDemoUpstreamCache()`.
- **Produz:** `GET /api/demo-mode/status`, que responde `200 { ok: true, data: { state } }` no `app-demo` e `404` na produção.

- [ ] **Passo 1: Escrever os testes que falham**

  `tests/unit/demo-state.test.ts`:

  ```ts
  import { beforeEach, describe, expect, it, vi } from "vitest";

  const redis = vi.hoisted(() => ({ exists: vi.fn(), set: vi.fn(), del: vi.fn() }));
  vi.mock("@/lib/backup/redis", () => ({ getReadyBackupRedis: vi.fn(async () => redis) }));

  import { DEMO_RESET_LOCK_KEY, DEMO_RESETTING_KEY, acquireDemoResetLock, finishDemoReset, isDemoResetting, markDemoResetting } from "@/lib/demo-state";

  beforeEach(() => {
    redis.exists.mockReset();
    redis.set.mockReset();
    redis.del.mockReset();
  });

  describe("demo state", () => {
    it("reads the resetting flag", async () => {
      redis.exists.mockResolvedValue(1);
      expect(await isDemoResetting()).toBe(true);
      redis.exists.mockResolvedValue(0);
      expect(await isDemoResetting()).toBe(false);
      expect(redis.exists).toHaveBeenCalledWith(DEMO_RESETTING_KEY);
    });

    it("takes the reset lock only once", async () => {
      redis.set.mockResolvedValueOnce("OK").mockResolvedValueOnce(null);
      expect(await acquireDemoResetLock("user-1")).toBe(true);
      expect(await acquireDemoResetLock("user-2")).toBe(false);
      expect(redis.set).toHaveBeenCalledWith(DEMO_RESET_LOCK_KEY, "user-1", "EX", 600, "NX");
    });

    it("marks and clears the reset", async () => {
      await markDemoResetting();
      expect(redis.set).toHaveBeenCalledWith(DEMO_RESETTING_KEY, "1", "EX", 300);
      await finishDemoReset();
      expect(redis.del).toHaveBeenCalledWith(DEMO_RESETTING_KEY, DEMO_RESET_LOCK_KEY);
    });
  });
  ```

  `tests/unit/demo-routing.test.ts`:

  ```ts
  import { NextRequest } from "next/server";
  import { RoleCode } from "@prisma/client";
  import { describe, expect, it, vi } from "vitest";
  import { signDemoPass, type DemoPass } from "@/lib/demo-pass";
  import { isAlwaysProductionPath, routeDemoRequest, type DemoRoutingDeps } from "@/lib/demo-routing";

  const secret = "test-secret-1234567890";
  const pass: DemoPass = { v: 1, uid: "u1", authTime: 100, name: "Ana", email: "a@x.pt", language: "pt", roles: [{ role: RoleCode.N3_SAFETY, scope: "PLANTS" }] };

  function deps(overrides: Partial<DemoRoutingDeps> = {}): DemoRoutingDeps {
    return {
      secret,
      upstreamUrl: "http://app-demo:3000",
      readToken: vi.fn(async () => ({ sub: "u1", authTime: 100 })),
      readState: vi.fn(async () => "ready" as const),
      ...overrides,
    };
  }

  function request(path: string, cookie?: string) {
    return new NextRequest(`http://localhost${path}`, {
      headers: { "x-forwarded-host": "maxsafety.example", ...(cookie ? { cookie: `maxsafety_demo=${cookie}` } : {}) },
    });
  }

  describe("isAlwaysProductionPath", () => {
    it("keeps login, auth callbacks, demo-mode endpoints, health and maintenance in production", () => {
      for (const path of ["/login", "/api/auth/signin/credentials", "/api/auth/callback/credentials", "/api/demo-mode/activate", "/demo-mode/indisponivel", "/api/health/ready", "/maintenance", "/favicon.ico"]) {
        expect(isAlwaysProductionPath(path)).toBe(true);
      }
      for (const path of ["/app/demo-lis/dashboards", "/api/auth/session", "/api/plants/demo-lis/actions", "/r/abc"]) {
        expect(isAlwaysProductionPath(path)).toBe(false);
      }
    });
  });

  describe("routeDemoRequest", () => {
    it("lets requests without the cookie, or for production-only paths, through", async () => {
      expect(await routeDemoRequest(request("/app/x"), new Headers(), deps())).toBeNull();
      expect(await routeDemoRequest(request("/login", signDemoPass(pass, secret)), new Headers(), deps())).toBeNull();
    });

    it("clears an invalid or foreign cookie and continues in production", async () => {
      const forged = await routeDemoRequest(request("/app/x", "forged.value"), new Headers(), deps());
      expect(forged?.headers.get("set-cookie")).toMatch(/maxsafety_demo=;.*Max-Age=0/);
      expect(forged?.headers.get("x-middleware-rewrite")).toBeNull();

      const otherLogin = await routeDemoRequest(
        request("/app/x", signDemoPass(pass, secret)),
        new Headers(),
        deps({ readToken: vi.fn(async () => ({ sub: "u1", authTime: 999 })) }),
      );
      expect(otherLogin?.headers.get("set-cookie")).toMatch(/maxsafety_demo=;/);
    });

    it("shows the unavailable page or a 503 when the demo is down or resetting", async () => {
      const value = signDemoPass(pass, secret);
      const down = await routeDemoRequest(request("/app/x", value), new Headers(), deps({ readState: vi.fn(async () => "down" as const) }));
      expect(down?.headers.get("x-middleware-rewrite")).toBe("http://localhost/demo-mode/indisponivel?motivo=em-baixo");

      const resetting = await routeDemoRequest(request("/app/x", value), new Headers(), deps({ readState: vi.fn(async () => "resetting" as const) }));
      expect(resetting?.headers.get("x-middleware-rewrite")).toBe("http://localhost/demo-mode/indisponivel?motivo=reiniciar");

      const api = await routeDemoRequest(request("/api/plants/demo-lis/actions", value), new Headers(), deps({ readState: vi.fn(async () => "down" as const) }));
      expect(api?.status).toBe(503);
      expect(await api?.json()).toMatchObject({ ok: false, errorCode: "DEMO_UNAVAILABLE" });
    });

    it("forwards to the demo upstream, keeping path, query and the public host", async () => {
      const response = await routeDemoRequest(request("/app/demo-lis/dashboards?year=2026", signDemoPass(pass, secret)), new Headers({ "x-module": "1" }), deps());
      expect(response?.headers.get("x-middleware-rewrite")).toBe("http://app-demo:3000/app/demo-lis/dashboards?year=2026");
      expect(response?.headers.get("x-middleware-request-x-forwarded-host")).toBe("maxsafety.example");
      expect(response?.headers.get("x-middleware-request-x-module")).toBe("1");
    });
  });
  ```

  `tests/unit/demo-upstream.test.ts`:

  ```ts
  import { beforeEach, describe, expect, it, vi } from "vitest";
  import { readDemoUpstreamState, resetDemoUpstreamCache } from "@/lib/demo-upstream";

  const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  beforeEach(() => resetDemoUpstreamCache());

  describe("readDemoUpstreamState", () => {
    it("reads the state the demo instance reports", async () => {
      expect(await readDemoUpstreamState("http://app-demo:3000", 1_000, reply(200, { ok: true, data: { state: "ready" } }))).toBe("ready");
      resetDemoUpstreamCache();
      expect(await readDemoUpstreamState("http://app-demo:3000", 1_000, reply(200, { ok: true, data: { state: "resetting" } }))).toBe("resetting");
    });

    it("treats errors, timeouts and unknown answers as down", async () => {
      expect(await readDemoUpstreamState("http://app-demo:3000", 1_000, reply(503, {}))).toBe("down");
      resetDemoUpstreamCache();
      expect(await readDemoUpstreamState("http://app-demo:3000", 1_000, vi.fn(async () => { throw new Error("ECONNREFUSED"); }))).toBe("down");
    });

    it("caches the answer for 3 seconds", async () => {
      const fetchImpl = reply(200, { ok: true, data: { state: "ready" } });
      await readDemoUpstreamState("http://app-demo:3000", 1_000, fetchImpl);
      await readDemoUpstreamState("http://app-demo:3000", 3_999, fetchImpl);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      await readDemoUpstreamState("http://app-demo:3000", 4_000, fetchImpl);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    });
  });
  ```

  `tests/unit/demo-status-route.test.ts`:

  ```ts
  import { beforeEach, describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({ demo: { value: true }, resetting: vi.fn() }));
  vi.mock("@/lib/env", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/env")>();
    return { env: new Proxy(actual.env, { get: (target, key) => (key === "DEMO_MODE" ? mocks.demo.value : Reflect.get(target, key)) }) };
  });
  vi.mock("@/lib/demo-state", () => ({ isDemoResetting: mocks.resetting }));

  import { GET } from "@/app/api/demo-mode/status/route";

  beforeEach(() => {
    mocks.demo.value = true;
    mocks.resetting.mockReset().mockResolvedValue(false);
  });

  describe("GET /api/demo-mode/status", () => {
    it("does not exist in production", async () => {
      mocks.demo.value = false;
      expect((await GET()).status).toBe(404);
    });

    it("reports ready or resetting", async () => {
      expect(await (await GET()).json()).toEqual({ ok: true, data: { state: "ready" } });
      mocks.resetting.mockResolvedValue(true);
      expect(await (await GET()).json()).toEqual({ ok: true, data: { state: "resetting" } });
    });

    it("answers 503 when Redis cannot be read", async () => {
      mocks.resetting.mockRejectedValue(new Error("redis down"));
      expect((await GET()).status).toBe(503);
    });
  });
  ```

  `tests/unit/demo-proxy.test.ts`:

  ```ts
  import { NextRequest } from "next/server";
  import { RoleCode } from "@prisma/client";
  import { beforeEach, describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({ token: vi.fn(), state: vi.fn() }));
  vi.mock("next-auth/jwt", () => ({ getToken: mocks.token }));
  vi.mock("@/lib/demo-upstream", () => ({ readDemoUpstreamState: mocks.state }));

  import { isMaintenanceActive } from "@/lib/backup/maintenance";
  import { getSessionsValidAfter } from "@/lib/backup/platform-flags";
  import { signDemoPass } from "@/lib/demo-pass";
  import { proxy } from "@/proxy";

  const pass = signDemoPass(
    { v: 1, uid: "u1", authTime: 100, name: "Ana", email: null, language: "pt", roles: [{ role: RoleCode.N1_CORPORATE, scope: "GLOBAL" }] },
    process.env.NEXTAUTH_SECRET!,
  );

  beforeEach(() => {
    vi.mocked(isMaintenanceActive).mockResolvedValue(false);
    mocks.token.mockReset().mockResolvedValue({ sub: "u1", authTime: 100 });
    mocks.state.mockReset().mockResolvedValue("ready");
  });

  describe("proxy and demo mode", () => {
    it("keeps maintenance to the app and plant APIs", async () => {
      vi.mocked(isMaintenanceActive).mockResolvedValue(true);
      expect((await proxy(new NextRequest("http://localhost/login"))).headers.get("location")).toBeNull();
      expect((await proxy(new NextRequest("http://localhost/api/health/live"))).status).toBe(200);
      expect((await proxy(new NextRequest("http://localhost/app/pl01/dashboards"))).headers.get("location")).toBe("http://localhost/maintenance");
    });

    it("forwards a valid demo request to the demo upstream", async () => {
      const response = await proxy(new NextRequest("http://localhost/app/demo-lis/dashboards", { headers: { cookie: `maxsafety_demo=${pass}` } }));
      expect(response.headers.get("x-middleware-rewrite")).toBe("http://127.0.0.1:3100/app/demo-lis/dashboards");
    });

    it("keeps production behaviour without the cookie", async () => {
      const response = await proxy(new NextRequest("http://localhost/app/pl01/dashboards"));
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(mocks.token).not.toHaveBeenCalled();
    });

    it("does not let a session dropped by a restore into the demo", async () => {
      // authTime 100 s is before the cut-off (200 000 ms): same rule as the jwt callback.
      vi.mocked(getSessionsValidAfter).mockResolvedValueOnce(200_000);
      const response = await proxy(new NextRequest("http://localhost/app/demo-lis/dashboards", { headers: { cookie: `maxsafety_demo=${pass}` } }));
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(response.headers.get("set-cookie")).toMatch(/maxsafety_demo=;/);
    });
  });
  ```

- [ ] **Passo 2: Correr os testes e ver que falham**

  ```bash
  npx vitest run tests/unit/demo-state.test.ts tests/unit/demo-routing.test.ts tests/unit/demo-upstream.test.ts tests/unit/demo-status-route.test.ts tests/unit/demo-proxy.test.ts
  ```

  Esperado: FAIL. Os módulos não existem e o proxy ainda não reencaminha.

- [ ] **Passo 3: Criar `lib/demo-state.ts`**

  ```ts
  // Demo reset state, kept in the demo Redis (db 1): "resetting" flag and the reset lock.
  import { getReadyBackupRedis } from "@/lib/backup/redis";

  export const DEMO_RESETTING_KEY = "maxsafety:demo:resetting";
  export const DEMO_RESET_LOCK_KEY = "maxsafety:demo:reset-lock";
  // TTLs so a process that dies mid-reset never leaves the demo stuck.
  const RESETTING_TTL_SECONDS = 300;
  const LOCK_TTL_SECONDS = 600;

  /** Throws when Redis cannot be read: callers decide (the status route answers 503). */
  export async function isDemoResetting() {
    return (await (await getReadyBackupRedis()).exists(DEMO_RESETTING_KEY)) === 1;
  }

  export async function acquireDemoResetLock(owner: string) {
    const redis = await getReadyBackupRedis();
    return (await redis.set(DEMO_RESET_LOCK_KEY, owner, "EX", LOCK_TTL_SECONDS, "NX")) === "OK";
  }

  export async function markDemoResetting() {
    await (await getReadyBackupRedis()).set(DEMO_RESETTING_KEY, "1", "EX", RESETTING_TTL_SECONDS);
  }

  export async function finishDemoReset() {
    await (await getReadyBackupRedis()).del(DEMO_RESETTING_KEY, DEMO_RESET_LOCK_KEY);
  }
  ```

- [ ] **Passo 4: Criar `lib/demo-routing.ts`**

  ```ts
  // Production side of demo mode: which requests go to the demo instance (spec §3.3).
  import { NextResponse, type NextRequest } from "next/server";
  import { DEMO_PASS_COOKIE, isDemoPassForSession, verifyDemoPass } from "@/lib/demo-pass";

  export type DemoUpstreamState = "ready" | "resetting" | "down";
  export const DEMO_UNAVAILABLE_PATH = "/demo-mode/indisponivel";

  const ALWAYS_PRODUCTION_EXACT = new Set(["/login", "/maintenance", "/favicon.ico"]);
  const ALWAYS_PRODUCTION_PREFIXES = [
    "/api/auth/signin",
    "/api/auth/callback",
    "/api/demo-mode/",
    "/demo-mode/",
    "/api/health/",
    "/_next/static/",
    "/_next/image",
  ];

  export function isAlwaysProductionPath(pathname: string) {
    return ALWAYS_PRODUCTION_EXACT.has(pathname) || ALWAYS_PRODUCTION_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  }

  export type DemoRoutingDeps = {
    secret: string;
    upstreamUrl: string;
    readToken: (request: NextRequest) => Promise<{ sub?: string | null; authTime?: number | null } | null>;
    readState: () => Promise<DemoUpstreamState>;
  };

  /** The response for someone in demo mode, or null to carry on in production. */
  export async function routeDemoRequest(request: NextRequest, forwardHeaders: Headers, deps: DemoRoutingDeps) {
    const pathname = request.nextUrl.pathname;
    const cookie = request.cookies.get(DEMO_PASS_COOKIE)?.value;
    if (!cookie || isAlwaysProductionPath(pathname)) return null;

    const pass = verifyDemoPass(cookie, deps.secret);
    const token = pass ? await deps.readToken(request) : null;
    if (!isDemoPassForSession(pass, token)) {
      const response = NextResponse.next({ request: { headers: forwardHeaders } });
      response.cookies.set(DEMO_PASS_COOKIE, "", { path: "/", maxAge: 0 });
      return response;
    }

    const state = await deps.readState();
    if (state !== "ready") {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { ok: false, errorCode: "DEMO_UNAVAILABLE", message: "Demo mode is not available right now." },
          { status: 503 },
        );
      }
      const target = new URL(DEMO_UNAVAILABLE_PATH, request.url);
      target.searchParams.set("motivo", state === "resetting" ? "reiniciar" : "em-baixo");
      return NextResponse.rewrite(target);
    }

    const headers = new Headers(forwardHeaders);
    // Server actions compare Origin with x-forwarded-host: keep the public host.
    headers.set("x-forwarded-host", request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host);
    headers.set("x-forwarded-proto", request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(/:$/, ""));
    return NextResponse.rewrite(new URL(`${pathname}${request.nextUrl.search}`, deps.upstreamUrl), { request: { headers } });
  }
  ```

- [ ] **Passo 5: Criar `lib/demo-upstream.ts`**

  ```ts
  // Production side: is the demo instance up? Cached for 3 s so it costs one call per few seconds.
  import type { DemoUpstreamState } from "@/lib/demo-routing";

  const CACHE_MS = 3_000;
  const TIMEOUT_MS = 1_000;
  let cache: { state: DemoUpstreamState; at: number } | null = null;

  export function resetDemoUpstreamCache() {
    cache = null;
  }

  export async function readDemoUpstreamState(
    upstreamUrl: string,
    now = Date.now(),
    fetchImpl: typeof fetch = fetch,
  ): Promise<DemoUpstreamState> {
    if (cache && now - cache.at < CACHE_MS) return cache.state;
    let state: DemoUpstreamState = "down";
    try {
      const response = await fetchImpl(new URL("/api/demo-mode/status", upstreamUrl), {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      const body = (await response.json().catch(() => null)) as { data?: { state?: string } } | null;
      const reported = body?.data?.state;
      if (response.ok && (reported === "ready" || reported === "resetting")) state = reported;
    } catch {
      state = "down";
    }
    cache = { state, at: now };
    return state;
  }
  ```

- [ ] **Passo 6: Criar `app/api/demo-mode/status/route.ts`**

  ```ts
  import { fail, ok } from "@/lib/api";
  import { isDemoResetting } from "@/lib/demo-state";
  import { env } from "@/lib/env";

  export const dynamic = "force-dynamic";

  // Demo instance only: production asks this before forwarding (lib/demo-upstream.ts).
  export async function GET() {
    if (!env.DEMO_MODE) return fail("NOT_FOUND", "Not found", 404);
    try {
      return ok({ state: (await isDemoResetting()) ? "resetting" : "ready" });
    } catch {
      return fail("DEMO_STATE_UNAVAILABLE", "Demo state unavailable", 503);
    }
  }
  ```

- [ ] **Passo 7: Ligar o encaminhamento em `proxy.ts`**

  Substituir o ficheiro inteiro por:

  ```ts
  import { getToken } from "next-auth/jwt";
  import { NextResponse, type NextRequest } from "next/server";
  import { isMaintenanceActive } from "@/lib/backup/maintenance";
  import { getSessionsValidAfter } from "@/lib/backup/platform-flags";
  import { routeDemoRequest } from "@/lib/demo-routing";
  import { readDemoUpstreamState } from "@/lib/demo-upstream";
  import { env } from "@/lib/env";
  import { MODULE_REQUEST_PATH_HEADER } from "@/lib/role-modules";

  // Pages that stay reachable while a restore runs (the N0 follows progress there).
  const MAINTENANCE_ALLOWED_PATHS = new Set(["/app/settings/backup"]);

  // Maintenance keeps its original scope (the app and plant APIs), now that the matcher is wider.
  function isMaintenanceScope(pathname: string) {
    return pathname === "/app" || pathname.startsWith("/app/") || pathname.startsWith("/api/plants/");
  }

  // The session of the request, with the same restore cut-off as the jwt callback (lib/auth/options.ts):
  // the demo instance reads the demo database and would not know about a production restore.
  async function readLiveToken(request: NextRequest) {
    const token = await getToken({ req: request, secret: env.NEXTAUTH_SECRET });
    if (!token) return null;
    const issuedAt = token.authTime ?? token.iat;
    const validAfter = typeof issuedAt === "number" ? await getSessionsValidAfter() : null;
    if (validAfter !== null && typeof issuedAt === "number" && issuedAt * 1000 < validAfter) return null;
    return token;
  }

  // Forward the actual request path, replacing any client-supplied value.
  // Authorization remains in the server template and API guards.
  export async function proxy(request: NextRequest) {
    const pathname = request.nextUrl.pathname;
    if (isMaintenanceScope(pathname) && !MAINTENANCE_ALLOWED_PATHS.has(pathname) && await isMaintenanceActive()) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { ok: false, errorCode: "MAINTENANCE", message: "Manutenção em curso. Tente novamente dentro de alguns minutos." },
          { status: 503 },
        );
      }
      return NextResponse.redirect(new URL("/maintenance", request.url));
    }
    const headers = new Headers(request.headers);
    headers.set(MODULE_REQUEST_PATH_HEADER, pathname);

    // Production: requests of someone in demo mode go to the demo instance (spec §3.3).
    if (!env.DEMO_MODE) {
      const demoResponse = await routeDemoRequest(request, headers, {
        secret: env.NEXTAUTH_SECRET,
        upstreamUrl: env.DEMO_UPSTREAM_URL,
        readToken: readLiveToken,
        readState: () => readDemoUpstreamState(env.DEMO_UPSTREAM_URL),
      });
      if (demoResponse) return demoResponse;
    }

    return NextResponse.next({ request: { headers } });
  }

  export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
  ```

- [ ] **Passo 8: Limites do proxy em `next.config.ts`**

  Em `nextConfig`, a seguir a `serverExternalPackages: ["pdfkit"],`, acrescentar:

  ```ts
    experimental: {
      // Requests forwarded to the demo instance: attachments up to 50 MB (SMAT) and long calls.
      proxyClientMaxBodySize: "60mb",
      proxyTimeout: 120_000,
    },
  ```

- [ ] **Passo 9: Correr os testes**

  ```bash
  npx vitest run tests/unit/demo-state.test.ts tests/unit/demo-routing.test.ts tests/unit/demo-upstream.test.ts tests/unit/demo-status-route.test.ts tests/unit/demo-proxy.test.ts tests/unit/backup-maintenance-wiring.test.ts tests/unit/role-module-template.test.ts
  ```

  Esperado: PASS.

  Se o teste de reencaminhamento falhar porque o Next 16 usa outro nome no cabeçalho de *rewrite*:
  1. imprimir `[...response.headers.entries()]`;
  2. ajustar **só o nome do cabeçalho no teste**;
  3. não alterar o comportamento.

- [ ] **Passo 10: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/lib/demo-state.ts ma-hse/lib/demo-routing.ts ma-hse/lib/demo-upstream.ts ma-hse/app/api/demo-mode/status ma-hse/proxy.ts ma-hse/next.config.ts ma-hse/tests/unit/demo-state.test.ts ma-hse/tests/unit/demo-routing.test.ts ma-hse/tests/unit/demo-upstream.test.ts ma-hse/tests/unit/demo-status-route.test.ts ma-hse/tests/unit/demo-proxy.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 6: Instância demo — arranque, conta-sombra, regras próprias e backup desligado

**Ficheiros:**
- Criar: `scripts/demo-instance.mjs`, `lib/demo-shadow-user.ts`, `lib/demo-instance-routing.ts`, `lib/demo-mode-ui.ts`
- Alterar: `lib/auth/options.ts`, `proxy.ts`, `app/(secure)/app/settings/backup/page.tsx`
- Testes: `tests/unit/demo-shadow-user.test.ts`, `tests/unit/demo-auth-session.test.ts`, `tests/unit/demo-instance-routing.test.ts`, `tests/unit/demo-proxy-instance.test.ts`, `tests/unit/demo-mode-ui.test.ts`

**Interfaces:**
- **Consome:** `DemoPass`, `verifyDemoPass`, `isDemoPassForSession`, `DEMO_PASS_COOKIE` (Tarefa 3); `DEMO_UNAVAILABLE_PATH` (Tarefa 5); `isDemoResetting` (Tarefa 5).
- **Produz:**
  - `ensureDemoShadowUser(pass: DemoPass): Promise<"unchanged" | "synced">`;
  - `syncDemoShadowFromRequest(token: { sub?: string | null; authTime?: number | null }): Promise<void>`;
  - `routeDemoInstanceRequest(request: NextRequest, deps: { isResetting: () => Promise<boolean> }): Promise<NextResponse | null>`;
  - `type DemoModeUi` e `getDemoModeUi(locale: string): DemoModeUi`.

- [ ] **Passo 1: Escrever os testes que falham**

  `tests/unit/demo-shadow-user.test.ts`:

  ```ts
  import { OnboardingStatus, RoleCode } from "@prisma/client";
  import { beforeEach, describe, expect, it, vi } from "vitest";

  type Binding = { id: string; userId: string; plantId: string | null; roleId: string };
  const db = vi.hoisted(() => ({
    users: new Map<string, Record<string, unknown>>(),
    bindings: [] as Array<{ id: string; userId: string; plantId: string | null; roleId: string }>,
    nextId: 0,
  }));
  const cookieValue = vi.hoisted(() => ({ value: undefined as string | undefined }));

  vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookieValue.value ? { value: cookieValue.value } : undefined) }) }));
  vi.mock("@/lib/prisma", () => {
    const tx = {
      user: {
        updateMany: vi.fn(async ({ where, data }: { where: { email: string; NOT: { id: string } }; data: { email: null } }) => {
          for (const [id, user] of db.users) if (user.email === where.email && id !== where.NOT.id) user.email = data.email;
        }),
        upsert: vi.fn(async ({ where, update, create }: { where: { id: string }; update: object; create: { id: string } }) => {
          const current = db.users.get(where.id);
          db.users.set(where.id, current ? { ...current, ...update } : { ...create });
        }),
      },
      userPlantRole: {
        deleteMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
          db.bindings = db.bindings.filter((binding) => !where.id.in.includes(binding.id));
        }),
        createMany: vi.fn(async ({ data }: { data: Array<Omit<Binding, "id">> }) => {
          for (const row of data) db.bindings.push({ id: `b${db.nextId++}`, ...row });
        }),
      },
    };
    return {
      prisma: {
        plant: { findMany: vi.fn(async () => [{ id: "p-lis" }, { id: "p-opo" }]) },
        role: {
          findMany: vi.fn(async ({ where }: { where: { code: { in: string[] } } }) =>
            [{ id: "r-n1", code: "N1_CORPORATE" }, { id: "r-n3", code: "N3_SAFETY" }].filter((role) => where.code.in.includes(role.code))),
        },
        user: {
          findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
            const user = db.users.get(where.id);
            return user ? { ...user, plantRoles: db.bindings.filter((binding) => binding.userId === where.id) } : null;
          }),
        },
        $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
      },
    };
  });

  import { prisma } from "@/lib/prisma";
  import { signDemoPass, type DemoPass } from "@/lib/demo-pass";
  import { ensureDemoShadowUser, syncDemoShadowFromRequest } from "@/lib/demo-shadow-user";

  const pass: DemoPass = { v: 1, uid: "u1", authTime: 100, name: "Ana Real", email: "ana@example.com", language: "pt", roles: [{ role: RoleCode.N3_SAFETY, scope: "PLANTS" }] };

  beforeEach(() => {
    db.users.clear();
    db.bindings = [];
    cookieValue.value = undefined;
    vi.mocked(prisma.$transaction).mockClear();
  });

  describe("ensureDemoShadowUser", () => {
    it("creates the shadow account with the real id, no password, the tour dismissed and roles on both demo plants", async () => {
      expect(await ensureDemoShadowUser(pass)).toBe("synced");
      expect(db.users.get("u1")).toMatchObject({
        id: "u1", name: "Ana Real", email: "ana@example.com", language: "pt", passwordHash: null,
        onboardingStatus: OnboardingStatus.DISMISSED, onboardingVersion: 1,
      });
      expect(db.bindings.map((binding) => `${binding.plantId}:${binding.roleId}`).sort()).toEqual(["p-lis:r-n3", "p-opo:r-n3"]);
    });

    it("writes nothing when the account is already up to date", async () => {
      await ensureDemoShadowUser(pass);
      vi.mocked(prisma.$transaction).mockClear();
      expect(await ensureDemoShadowUser(pass)).toBe("unchanged");
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("replaces roles when the production profile changed", async () => {
      await ensureDemoShadowUser(pass);
      await ensureDemoShadowUser({ ...pass, roles: [{ role: RoleCode.N1_CORPORATE, scope: "GLOBAL" }] });
      expect(db.bindings.map((binding) => `${binding.plantId}:${binding.roleId}`)).toEqual(["null:r-n1"]);
    });

    it("frees the email when another demo account already uses it", async () => {
      db.users.set("other", { id: "other", email: "ana@example.com", name: "Old", language: "en", isActive: true });
      await ensureDemoShadowUser(pass);
      expect(db.users.get("other")?.email).toBeNull();
      expect(db.users.get("u1")?.email).toBe("ana@example.com");
    });
  });

  describe("syncDemoShadowFromRequest", () => {
    it("syncs only with a pass for the current login", async () => {
      cookieValue.value = signDemoPass(pass, process.env.NEXTAUTH_SECRET!);
      await syncDemoShadowFromRequest({ sub: "u1", authTime: 999 });
      expect(db.users.size).toBe(0);
      await syncDemoShadowFromRequest({ sub: "u1", authTime: 100 });
      expect(db.users.get("u1")).toBeTruthy();
    });

    it("does nothing without a cookie", async () => {
      await syncDemoShadowFromRequest({ sub: "u1", authTime: 100 });
      expect(db.users.size).toBe(0);
    });
  });
  ```

  `tests/unit/demo-auth-session.test.ts`:

  ```ts
  import { describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({ demo: { value: true }, sync: vi.fn(async () => undefined), transaction: vi.fn() }));
  vi.mock("@/lib/env", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/env")>();
    return { env: new Proxy(actual.env, { get: (target, key) => (key === "DEMO_MODE" ? mocks.demo.value : Reflect.get(target, key)) }) };
  });
  vi.mock("@/lib/demo-shadow-user", () => ({ syncDemoShadowFromRequest: mocks.sync }));
  vi.mock("@/lib/prisma", () => ({
    prisma: { $transaction: mocks.transaction, user: { findUnique: vi.fn() }, userPlantRole: { findMany: vi.fn() } },
  }));

  import { authOptions } from "@/lib/auth/options";

  describe("session callback in the demo instance", () => {
    it("syncs the shadow account before reading the roles", async () => {
      mocks.transaction.mockResolvedValue([{ name: "Ana", forcePasswordChange: false, language: "pt" }, []]);
      const token = { sub: "u1", authTime: 100 };
      await authOptions.callbacks!.session!({ session: { user: {}, expires: "2099-01-01" }, token } as never);
      expect(mocks.sync).toHaveBeenCalledWith(token);
    });

    it("does not sync in production", async () => {
      mocks.demo.value = false;
      mocks.sync.mockClear();
      mocks.transaction.mockResolvedValue([{ name: "Ana", forcePasswordChange: false, language: "pt" }, []]);
      await authOptions.callbacks!.session!({ session: { user: {}, expires: "2099-01-01" }, token: { sub: "u1" } } as never);
      expect(mocks.sync).not.toHaveBeenCalled();
    });
  });
  ```

  `tests/unit/demo-instance-routing.test.ts`:

  ```ts
  import { NextRequest } from "next/server";
  import { describe, expect, it, vi } from "vitest";
  import { routeDemoInstanceRequest } from "@/lib/demo-instance-routing";

  const req = (path: string) => new NextRequest(`http://localhost${path}`);

  describe("routeDemoInstanceRequest", () => {
    it("blocks every backup API in demo mode", async () => {
      const response = await routeDemoInstanceRequest(req("/api/admin/backup/exports"), { isResetting: vi.fn(async () => false) });
      expect(response?.status).toBe(404);
    });

    it("lets requests through when the demo is not resetting", async () => {
      expect(await routeDemoInstanceRequest(req("/app/demo-lis/dashboards"), { isResetting: vi.fn(async () => false) })).toBeNull();
    });

    it("shows the waiting page and blocks APIs during a reset, except status and reset", async () => {
      const resetting = { isResetting: vi.fn(async () => true) };
      expect((await routeDemoInstanceRequest(req("/app/demo-lis/dashboards"), resetting))?.headers.get("x-middleware-rewrite"))
        .toBe("http://localhost/demo-mode/indisponivel?motivo=reiniciar");
      expect((await routeDemoInstanceRequest(req("/api/plants/demo-lis/actions"), resetting))?.status).toBe(503);
      expect(await routeDemoInstanceRequest(req("/api/demo-mode/status"), resetting)).toBeNull();
      expect(await routeDemoInstanceRequest(req("/api/demo/reset"), resetting)).toBeNull();
      expect(await routeDemoInstanceRequest(req("/demo-mode/indisponivel"), resetting)).toBeNull();
    });
  });
  ```

  `tests/unit/demo-proxy-instance.test.ts` (cobre o ponto "processo demo não reencaminha" da secção 9 da especificação):

  ```ts
  import { NextRequest } from "next/server";
  import { RoleCode } from "@prisma/client";
  import { describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({ resetting: vi.fn(async () => false), state: vi.fn(), token: vi.fn() }));
  vi.mock("@/lib/env", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/env")>();
    return { env: new Proxy(actual.env, { get: (target, key) => (key === "DEMO_MODE" ? true : Reflect.get(target, key)) }) };
  });
  vi.mock("@/lib/demo-state", () => ({ isDemoResetting: mocks.resetting }));
  vi.mock("@/lib/demo-upstream", () => ({ readDemoUpstreamState: mocks.state }));
  vi.mock("next-auth/jwt", () => ({ getToken: mocks.token }));

  import { signDemoPass } from "@/lib/demo-pass";
  import { proxy } from "@/proxy";

  describe("proxy in the demo instance", () => {
    it("never forwards, even with a valid demo cookie", async () => {
      const pass = signDemoPass(
        { v: 1, uid: "u1", authTime: 100, name: "Ana", email: null, language: "pt", roles: [{ role: RoleCode.N1_CORPORATE, scope: "GLOBAL" }] },
        process.env.NEXTAUTH_SECRET!,
      );
      const response = await proxy(new NextRequest("http://localhost/app/demo-lis/dashboards", { headers: { cookie: `maxsafety_demo=${pass}` } }));
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(mocks.state).not.toHaveBeenCalled();
      expect(mocks.token).not.toHaveBeenCalled();
    });

    it("blocks the backup APIs", async () => {
      expect((await proxy(new NextRequest("http://localhost/api/admin/backup/exports"))).status).toBe(404);
    });
  });
  ```

  `tests/unit/demo-mode-ui.test.ts`:

  ```ts
  import { describe, expect, it } from "vitest";
  import { getDemoModeUi } from "@/lib/demo-mode-ui";

  const LOCALES = ["pt", "en", "it", "pl", "de", "ro", "fr"];

  describe("demo mode texts", () => {
    it("has every text in the 7 languages", () => {
      const keys = Object.keys(getDemoModeUi("pt"));
      for (const locale of LOCALES) {
        const ui = getDemoModeUi(locale);
        expect(Object.keys(ui)).toEqual(keys);
        for (const key of keys) expect(ui[key as keyof typeof ui].trim()).not.toBe("");
      }
    });

    it("falls back to English", () => {
      expect(getDemoModeUi("xx").exitDemo).toBe("Leave demo mode");
      expect(getDemoModeUi("pt").exitDemo).toBe("Sair do modo demo");
    });
  });
  ```

- [ ] **Passo 2: Correr os testes e ver que falham**

  ```bash
  npx vitest run tests/unit/demo-shadow-user.test.ts tests/unit/demo-auth-session.test.ts tests/unit/demo-instance-routing.test.ts tests/unit/demo-proxy-instance.test.ts tests/unit/demo-mode-ui.test.ts
  ```

  Esperado: FAIL.
  - Os módulos ainda não existem.
  - O callback `session` ainda não sincroniza.
  - O proxy ainda não bloqueia o backup na demo.

- [ ] **Passo 3: Criar `lib/demo-shadow-user.ts`**

  ```ts
  // Demo instance: each person in demo mode has a shadow account in ehs_demo with the id of
  // their real account, so sessions and permission checks work unchanged (spec §4).
  import { OnboardingStatus } from "@prisma/client";
  import { cookies } from "next/headers";
  import { DEMO_PLANTS } from "@/lib/demo-mode";
  import { DEMO_PASS_COOKIE, isDemoPassForSession, verifyDemoPass, type DemoPass } from "@/lib/demo-pass";
  import { env } from "@/lib/env";
  import { logger } from "@/lib/logger";
  import { CURRENT_ONBOARDING_VERSION } from "@/lib/onboarding";
  import { prisma } from "@/lib/prisma";

  type Binding = { plantId: string | null; roleId: string };
  const bindingKey = (binding: Binding) => `${binding.plantId ?? "*"}:${binding.roleId}`;

  /** Creates or updates the shadow account; writes only when something changed. */
  export async function ensureDemoShadowUser(pass: DemoPass): Promise<"unchanged" | "synced"> {
    const [plants, roles, current] = await Promise.all([
      prisma.plant.findMany({ where: { code: { in: DEMO_PLANTS.map((plant) => plant.code) } }, select: { id: true } }),
      prisma.role.findMany({ where: { code: { in: pass.roles.map((grant) => grant.role) } }, select: { id: true, code: true } }),
      prisma.user.findUnique({
        where: { id: pass.uid },
        select: { name: true, email: true, language: true, isActive: true, plantRoles: { select: { id: true, plantId: true, roleId: true } } },
      }),
    ]);

    const roleIdByCode = new Map(roles.map((role) => [role.code, role.id]));
    const desired: Binding[] = pass.roles.flatMap((grant) => {
      const roleId = roleIdByCode.get(grant.role);
      if (!roleId) return [];
      return grant.scope === "GLOBAL" ? [{ plantId: null, roleId }] : plants.map((plant) => ({ plantId: plant.id, roleId }));
    });
    const desiredKeys = new Set(desired.map(bindingKey));
    const currentBindings = current?.plantRoles ?? [];
    const currentKeys = new Set(currentBindings.map(bindingKey));

    const sameProfile = Boolean(
      current && current.isActive && current.name === pass.name && current.email === pass.email && current.language === pass.language,
    );
    const sameRoles = desiredKeys.size === currentKeys.size && [...desiredKeys].every((key) => currentKeys.has(key));
    if (sameProfile && sameRoles) return "unchanged";

    await prisma.$transaction(async (tx) => {
      if (pass.email) {
        await tx.user.updateMany({ where: { email: pass.email, NOT: { id: pass.uid } }, data: { email: null } });
      }
      await tx.user.upsert({
        where: { id: pass.uid },
        update: { name: pass.name, email: pass.email, language: pass.language, isActive: true },
        create: {
          id: pass.uid,
          name: pass.name,
          email: pass.email,
          language: pass.language,
          isActive: true,
          passwordHash: null,
          forcePasswordChange: false,
          onboardingStatus: OnboardingStatus.DISMISSED,
          onboardingVersion: CURRENT_ONBOARDING_VERSION,
        },
      });
      const stale = currentBindings.filter((binding) => !desiredKeys.has(bindingKey(binding))).map((binding) => binding.id);
      if (stale.length) await tx.userPlantRole.deleteMany({ where: { id: { in: stale } } });
      const missing = desired.filter((binding) => !currentKeys.has(bindingKey(binding)));
      if (missing.length) {
        await tx.userPlantRole.createMany({ data: missing.map((binding) => ({ userId: pass.uid, ...binding })), skipDuplicates: true });
      }
    });
    logger.info({ userId: pass.uid, roles: pass.roles.map((grant) => grant.role) }, "demo_shadow_user_synced");
    return "synced";
  }

  /** Called from the NextAuth session callback in the demo instance (lib/auth/options.ts). */
  export async function syncDemoShadowFromRequest(token: { sub?: string | null; authTime?: number | null }) {
    let value: string | undefined;
    try {
      value = (await cookies()).get(DEMO_PASS_COOKIE)?.value;
    } catch {
      return; // Outside a request (worker, scripts): nothing to sync.
    }
    const pass = verifyDemoPass(value, env.NEXTAUTH_SECRET);
    if (!isDemoPassForSession(pass, token)) return;
    try {
      await ensureDemoShadowUser(pass);
    } catch (error) {
      logger.error({ err: error, userId: pass.uid }, "demo_shadow_user_sync_failed");
    }
  }
  ```

- [ ] **Passo 4: Sincronizar no callback `session` de `lib/auth/options.ts`**

  1. Acrescentar a importação:

     ```ts
     import { syncDemoShadowFromRequest } from "@/lib/demo-shadow-user";
     ```

  2. Dentro de `async session({ session, token })`, logo a seguir a `if (session.user) {` e a `session.user.id = userId;`, antes do `const [dbUser, roles] = await prisma.$transaction([`, acrescentar:

     ```ts
          // Demo instance: (re)create the shadow account of whoever is in demo mode (spec §4).
          if (env.DEMO_MODE) await syncDemoShadowFromRequest(token);
     ```

- [ ] **Passo 5: Criar `lib/demo-instance-routing.ts`**

  ```ts
  // Demo instance side of proxy.ts: no backups, and a waiting page while the demo resets.
  import { NextResponse, type NextRequest } from "next/server";
  import { DEMO_UNAVAILABLE_PATH } from "@/lib/demo-routing";

  const PASS_DURING_RESET = ["/api/demo-mode/status", "/api/demo/reset", DEMO_UNAVAILABLE_PATH, "/_next/"];

  export async function routeDemoInstanceRequest(request: NextRequest, deps: { isResetting: () => Promise<boolean> }) {
    const pathname = request.nextUrl.pathname;
    // The backup bucket and pg tools belong to production: never reachable from the demo (spec §6).
    if (pathname === "/api/admin/backup" || pathname.startsWith("/api/admin/backup/")) {
      return NextResponse.json({ ok: false, errorCode: "NOT_FOUND", message: "Not available in demo mode" }, { status: 404 });
    }
    if (PASS_DURING_RESET.some((prefix) => pathname.startsWith(prefix))) return null;
    if (!(await deps.isResetting())) return null;
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { ok: false, errorCode: "DEMO_UNAVAILABLE", message: "The demo is being reset." },
        { status: 503 },
      );
    }
    const target = new URL(DEMO_UNAVAILABLE_PATH, request.url);
    target.searchParams.set("motivo", "reiniciar");
    return NextResponse.rewrite(target);
  }
  ```

- [ ] **Passo 6: Ligar as regras do `app-demo` em `proxy.ts`**

  1. Acrescentar as importações:

     ```ts
     import { routeDemoInstanceRequest } from "@/lib/demo-instance-routing";
     import { isDemoResetting } from "@/lib/demo-state";
     ```

  2. Trocar o bloco `if (!env.DEMO_MODE) { … }` por:

     ```ts
       if (env.DEMO_MODE) {
         // Demo instance: its own rules only; it never forwards anywhere.
         const instanceResponse = await routeDemoInstanceRequest(request, { isResetting: () => isDemoResetting().catch(() => false) });
         if (instanceResponse) return instanceResponse;
       } else {
         // Production: requests of someone in demo mode go to the demo instance (spec §3.3).
         const demoResponse = await routeDemoRequest(request, headers, {
           secret: env.NEXTAUTH_SECRET,
           upstreamUrl: env.DEMO_UPSTREAM_URL,
           readToken: readLiveToken,
           readState: () => readDemoUpstreamState(env.DEMO_UPSTREAM_URL),
         });
         if (demoResponse) return demoResponse;
       }
     ```

- [ ] **Passo 7: Criar `lib/demo-mode-ui.ts`**

  ```ts
  import { normalizeUiLocale, type UiLocale } from "@/lib/ui-locale";

  const pt = {
    bannerText: "MODO DEMO — dados fictícios. Nada do que fizer aqui afeta os dados reais.",
    exitDemo: "Sair do modo demo",
    leavingDemo: "A sair do modo demo...",
    toggleLabel: "Modo demo",
    activating: "A ativar o modo demo...",
    startPresentation: "Iniciar apresentação",
    startTraining: "Iniciar formação",
    resetConfirm: "Isto repõe os dados demo para todos os utilizadores que estão em modo demo. Continuar?",
    resetInProgress: "O reinício da demo já está a decorrer.",
    errorNoRole: "A sua conta não tem perfil atribuído.",
    errorSessionTooOld: "Termine sessão e volte a entrar para usar o modo demo.",
    errorGeneric: "Não foi possível mudar de modo. Tente novamente.",
    resettingTitle: "A demo está a ser reiniciada",
    resettingBody: "Os dados demo estão a voltar ao estado inicial. Esta página atualiza-se sozinha.",
    downTitle: "O modo demo não está disponível neste momento",
    downBody: "Tente novamente dentro de alguns minutos. O modo normal não é afetado.",
    backToNormal: "Voltar ao modo normal",
    backupUnavailable: "O backup e a reposição não estão disponíveis em modo demo.",
  };

  export type DemoModeUi = typeof pt;

  const en: DemoModeUi = {
    bannerText: "DEMO MODE — fictitious data. Nothing you do here affects real data.",
    exitDemo: "Leave demo mode",
    leavingDemo: "Leaving demo mode...",
    toggleLabel: "Demo mode",
    activating: "Turning on demo mode...",
    startPresentation: "Start presentation",
    startTraining: "Start training",
    resetConfirm: "This resets the demo data for every user who is in demo mode. Continue?",
    resetInProgress: "A demo reset is already in progress.",
    errorNoRole: "Your account has no role assigned.",
    errorSessionTooOld: "Sign out and sign in again to use demo mode.",
    errorGeneric: "Could not switch mode. Please try again.",
    resettingTitle: "The demo is being reset",
    resettingBody: "The demo data is returning to its initial state. This page refreshes by itself.",
    downTitle: "Demo mode is not available right now",
    downBody: "Please try again in a few minutes. Normal mode is not affected.",
    backToNormal: "Back to normal mode",
    backupUnavailable: "Backup and restore are not available in demo mode.",
  };

  const it: DemoModeUi = {
    bannerText: "MODALITÀ DEMO — dati fittizi. Nulla di ciò che fai qui influisce sui dati reali.",
    exitDemo: "Esci dalla modalità demo",
    leavingDemo: "Uscita dalla modalità demo...",
    toggleLabel: "Modalità demo",
    activating: "Attivazione della modalità demo...",
    startPresentation: "Avvia presentazione",
    startTraining: "Avvia formazione",
    resetConfirm: "Questa operazione ripristina i dati demo per tutti gli utenti in modalità demo. Continuare?",
    resetInProgress: "Il ripristino della demo è già in corso.",
    errorNoRole: "Al tuo account non è assegnato alcun profilo.",
    errorSessionTooOld: "Esci e accedi di nuovo per usare la modalità demo.",
    errorGeneric: "Impossibile cambiare modalità. Riprova.",
    resettingTitle: "La demo è in fase di ripristino",
    resettingBody: "I dati demo stanno tornando allo stato iniziale. Questa pagina si aggiorna da sola.",
    downTitle: "La modalità demo non è disponibile in questo momento",
    downBody: "Riprova tra qualche minuto. La modalità normale non è interessata.",
    backToNormal: "Torna alla modalità normale",
    backupUnavailable: "Backup e ripristino non sono disponibili in modalità demo.",
  };

  const pl: DemoModeUi = {
    bannerText: "TRYB DEMO — dane fikcyjne. Nic, co tu zrobisz, nie wpływa na prawdziwe dane.",
    exitDemo: "Wyjdź z trybu demo",
    leavingDemo: "Wychodzenie z trybu demo...",
    toggleLabel: "Tryb demo",
    activating: "Włączanie trybu demo...",
    startPresentation: "Rozpocznij prezentację",
    startTraining: "Rozpocznij szkolenie",
    resetConfirm: "Spowoduje to przywrócenie danych demo dla wszystkich użytkowników w trybie demo. Kontynuować?",
    resetInProgress: "Resetowanie demo już trwa.",
    errorNoRole: "Twoje konto nie ma przypisanej roli.",
    errorSessionTooOld: "Wyloguj się i zaloguj ponownie, aby korzystać z trybu demo.",
    errorGeneric: "Nie udało się zmienić trybu. Spróbuj ponownie.",
    resettingTitle: "Demo jest resetowane",
    resettingBody: "Dane demo wracają do stanu początkowego. Ta strona odświeży się sama.",
    downTitle: "Tryb demo jest teraz niedostępny",
    downBody: "Spróbuj ponownie za kilka minut. Tryb normalny działa bez zmian.",
    backToNormal: "Wróć do trybu normalnego",
    backupUnavailable: "Kopia zapasowa i przywracanie nie są dostępne w trybie demo.",
  };

  const de: DemoModeUi = {
    bannerText: "DEMO-MODUS — fiktive Daten. Nichts, was Sie hier tun, wirkt sich auf echte Daten aus.",
    exitDemo: "Demo-Modus verlassen",
    leavingDemo: "Demo-Modus wird verlassen…",
    toggleLabel: "Demo-Modus",
    activating: "Demo-Modus wird aktiviert…",
    startPresentation: "Präsentation starten",
    startTraining: "Schulung starten",
    resetConfirm: "Damit werden die Demodaten für alle Benutzer im Demo-Modus zurückgesetzt. Fortfahren?",
    resetInProgress: "Die Demo wird bereits zurückgesetzt.",
    errorNoRole: "Ihrem Konto ist keine Rolle zugewiesen.",
    errorSessionTooOld: "Melden Sie sich ab und wieder an, um den Demo-Modus zu nutzen.",
    errorGeneric: "Der Modus konnte nicht gewechselt werden. Bitte erneut versuchen.",
    resettingTitle: "Die Demo wird zurückgesetzt",
    resettingBody: "Die Demodaten kehren in den Ausgangszustand zurück. Diese Seite aktualisiert sich selbst.",
    downTitle: "Der Demo-Modus ist derzeit nicht verfügbar",
    downBody: "Bitte versuchen Sie es in einigen Minuten erneut. Der normale Modus ist nicht betroffen.",
    backToNormal: "Zurück zum normalen Modus",
    backupUnavailable: "Sicherung und Wiederherstellung sind im Demo-Modus nicht verfügbar.",
  };

  const ro: DemoModeUi = {
    bannerText: "MOD DEMO — date fictive. Nimic din ce faci aici nu afectează datele reale.",
    exitDemo: "Ieși din modul demo",
    leavingDemo: "Se iese din modul demo...",
    toggleLabel: "Mod demo",
    activating: "Se activează modul demo...",
    startPresentation: "Pornește prezentarea",
    startTraining: "Pornește instruirea",
    resetConfirm: "Aceasta resetează datele demo pentru toți utilizatorii aflați în modul demo. Continui?",
    resetInProgress: "Resetarea demo-ului este deja în curs.",
    errorNoRole: "Contul tău nu are niciun profil atribuit.",
    errorSessionTooOld: "Deconectează-te și conectează-te din nou pentru a folosi modul demo.",
    errorGeneric: "Modul nu a putut fi schimbat. Încearcă din nou.",
    resettingTitle: "Demo-ul se resetează",
    resettingBody: "Datele demo revin la starea inițială. Această pagină se actualizează singură.",
    downTitle: "Modul demo nu este disponibil în acest moment",
    downBody: "Încearcă din nou peste câteva minute. Modul normal nu este afectat.",
    backToNormal: "Înapoi la modul normal",
    backupUnavailable: "Backupul și restaurarea nu sunt disponibile în modul demo.",
  };

  const fr: DemoModeUi = {
    bannerText: "MODE DÉMO — données fictives. Rien de ce que vous faites ici n'affecte les données réelles.",
    exitDemo: "Quitter le mode démo",
    leavingDemo: "Sortie du mode démo…",
    toggleLabel: "Mode démo",
    activating: "Activation du mode démo…",
    startPresentation: "Lancer la présentation",
    startTraining: "Lancer la formation",
    resetConfirm: "Cela réinitialise les données de démo pour tous les utilisateurs en mode démo. Continuer ?",
    resetInProgress: "La réinitialisation de la démo est déjà en cours.",
    errorNoRole: "Aucun profil n'est attribué à votre compte.",
    errorSessionTooOld: "Déconnectez-vous puis reconnectez-vous pour utiliser le mode démo.",
    errorGeneric: "Impossible de changer de mode. Veuillez réessayer.",
    resettingTitle: "La démo est en cours de réinitialisation",
    resettingBody: "Les données de démo reviennent à leur état initial. Cette page s'actualise toute seule.",
    downTitle: "Le mode démo n'est pas disponible pour le moment",
    downBody: "Veuillez réessayer dans quelques minutes. Le mode normal n'est pas affecté.",
    backToNormal: "Revenir au mode normal",
    backupUnavailable: "La sauvegarde et la restauration ne sont pas disponibles en mode démo.",
  };

  const DICTIONARIES: Record<UiLocale, DemoModeUi> = { en, pt, it, pl, de, ro, fr };

  export function getDemoModeUi(locale: string): DemoModeUi {
    return DICTIONARIES[normalizeUiLocale(locale)];
  }
  ```

- [ ] **Passo 8: Desligar a página de backup em `app/(secure)/app/settings/backup/page.tsx`**

  1. Acrescentar a importação `import { getDemoModeUi } from "@/lib/demo-mode-ui";`.
  2. Logo a seguir à linha `if (!session.user.plantRoles.some(…)) redirect("/app/corporate");` e **antes** de qualquer chamada de backup, acrescentar:

     ```tsx
       // Demo instance: the backup bucket and pg tools belong to production (spec §6).
       if (env.DEMO_MODE) {
         const demoUi = getDemoModeUi(await getServerUiLocale({ userLanguage: session.user.language }));
         return (
           <main id={MAIN_CONTENT_ID} className="mx-auto w-full max-w-5xl px-6 py-6">
             <p className="rounded-2xl border border-amber-300 bg-amber-50 p-6 text-sm font-medium text-amber-900">{demoUi.backupUnavailable}</p>
           </main>
         );
       }
     ```

- [ ] **Passo 9: Criar `scripts/demo-instance.mjs`**

  ```js
  // Starts a demo process (compose services app-demo and worker-demo) with the demo
  // environment derived from the production one. See lib/demo-instance-env.mjs.
  import { spawn } from "node:child_process";
  import { deriveDemoEnv } from "../lib/demo-instance-env.mjs";

  const COMMANDS = {
    start: ["npm", ["run", "start", "--", "-p", "3000", "-H", "0.0.0.0"]],
    worker: ["npm", ["run", "worker"]],
  };

  const command = COMMANDS[process.argv[2]];
  if (!command) {
    console.error(`Uso: node scripts/demo-instance.mjs <${Object.keys(COMMANDS).join("|")}>`);
    process.exit(1);
  }

  const child = spawn(command[0], command[1], { stdio: "inherit", env: deriveDemoEnv(process.env) });
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
  child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
  child.on("error", (error) => {
    console.error(error);
    process.exit(1);
  });
  ```

- [ ] **Passo 10: Correr os testes**

  ```bash
  npx vitest run tests/unit/demo-shadow-user.test.ts tests/unit/demo-auth-session.test.ts tests/unit/demo-instance-routing.test.ts tests/unit/demo-proxy-instance.test.ts tests/unit/demo-mode-ui.test.ts tests/unit/demo-proxy.test.ts tests/unit/backup-maintenance-wiring.test.ts
  ```

  Esperado: PASS.

- [ ] **Passo 11: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/scripts/demo-instance.mjs ma-hse/lib/demo-shadow-user.ts ma-hse/lib/demo-instance-routing.ts ma-hse/lib/demo-mode-ui.ts ma-hse/lib/auth/options.ts ma-hse/proxy.ts "ma-hse/app/(secure)/app/settings/backup/page.tsx" ma-hse/tests/unit/demo-shadow-user.test.ts ma-hse/tests/unit/demo-auth-session.test.ts ma-hse/tests/unit/demo-instance-routing.test.ts ma-hse/tests/unit/demo-proxy-instance.test.ts ma-hse/tests/unit/demo-mode-ui.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 7: Reinício da demo

**Ficheiros:**
- Reescrever: `lib/demo-reset.ts`, `app/api/demo/reset/route.ts`
- Alterar: `scripts/demo-reset.ts`, `jobs/worker.ts`
- Criar: `jobs/demo-reset-schedule.ts`
- Testes: `tests/unit/demo-reset.test.ts` (novo), `tests/unit/demo-reset-route.test.ts` (reescrever), `tests/unit/demo-reset-schedule.test.ts` (novo)

**Interfaces:**
- **Consome:** `acquireDemoResetLock`, `markDemoResetting`, `finishDemoReset`, `DEMO_RESET_LOCK_KEY` e `DEMO_RESETTING_KEY` (Tarefa 5); `assertDemoInstanceSafe` (Tarefa 2); `DEMO_HOME_PATH` (Tarefa 4).
- **Produz:**
  - `class DemoResetInProgressError`;
  - `isPreservedDemoRedisKey(key: string): boolean`;
  - `beginDemoReset(requestedBy: string): Promise<void>`;
  - `completeDemoReset(requestedBy: string): Promise<{ durationMs: number }>`;
  - `runDemoReset(requestedBy: string): Promise<{ durationMs: number }>`;
  - `startDemoResetSchedule(connection): Promise<void>`;
  - `POST /api/demo/reset`:
    - sucesso: `202 { ok: true, data: { redirectTo } }`;
    - erros: `404` fora da demo, `401`, `409 DEMO_RESET_IN_PROGRESS`, `500 DEMO_RESET_FAILED`.

> Diferença em relação à especificação (secção 5, passo 4): em vez de `FLUSHDB`, apagam-se as chaves da base 1 uma a uma (`SCAN` + `DEL`). Ficam o lock, a marca e as chaves `bull:demo-reset:*`. O `FLUSHDB` apagaria o agendamento noturno e o próprio job que corre o reinício. O objetivo da especificação mantém-se: nunca tocar na base 0.

- [ ] **Passo 1: Escrever os testes que falham**

  `tests/unit/demo-reset.test.ts`:

  ```ts
  import { beforeEach, describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({
    lock: vi.fn(),
    mark: vi.fn(async () => undefined),
    finish: vi.fn(async () => undefined),
    seed: vi.fn(async () => undefined),
    currentDb: { value: "ehs_demo" },
    redisDb: { value: 1 },
    keys: [] as string[],
    deleted: [] as string[],
    executed: [] as string[],
    s3: vi.fn(async (command: { constructor: { name: string } }) =>
      command.constructor.name === "ListObjectsV2Command" ? { Contents: [{ Key: "a.pdf" }], IsTruncated: false } : {}),
  }));

  vi.mock("@/lib/env", () => ({
    env: {
      DEMO_MODE: true, NODE_ENV: "test", NEXTAUTH_SECRET: "test-secret-1234567890",
      DATABASE_URL: "postgresql://ehs:pw@postgres:5432/ehs_demo", REDIS_URL: "redis://redis:6379/1",
      S3_BUCKET: "ehs-demo-attachments", S3_BACKUP_BUCKET: "ehs-demo-backups", S3_ENDPOINT: "http://minio:9000",
      S3_REGION: "us-east-1", S3_FORCE_PATH_STYLE: true, S3_ACCESS_KEY: "a", S3_SECRET_KEY: "b", AGENT_MOCK_MODE: true,
    },
  }));
  vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));
  vi.mock("@/lib/demo-mode", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/demo-mode")>()), isDemoMode: () => true }));
  vi.mock("@/lib/demo-state", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/demo-state")>()),
    acquireDemoResetLock: mocks.lock, markDemoResetting: mocks.mark, finishDemoReset: mocks.finish,
  }));
  vi.mock("@/lib/backup/redis", () => ({
    getReadyBackupRedis: vi.fn(async () => ({
      options: { db: mocks.redisDb.value },
      scan: vi.fn(async () => ["0", mocks.keys]),
      del: vi.fn(async (...keys: string[]) => { mocks.deleted.push(...keys); }),
    })),
  }));
  vi.mock("@/lib/prisma", () => ({
    prisma: {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray) =>
        strings.join("").includes("current_database") ? [{ name: mocks.currentDb.value }] : [{ tablename: "Plant" }, { tablename: "User" }]),
      $executeRawUnsafe: vi.fn(async (sql: string) => { mocks.executed.push(sql); }),
    },
  }));
  // Constructors are mocked with classes (a vi.fn arrow function cannot be called with new).
  vi.mock("@aws-sdk/client-s3", () => ({
    S3Client: class S3Client { send = mocks.s3; destroy = vi.fn(); },
    ListObjectsV2Command: class ListObjectsV2Command { constructor(public input: unknown) {} },
    DeleteObjectsCommand: class DeleteObjectsCommand { constructor(public input: unknown) {} },
  }));
  vi.mock("@/prisma/demo-seed", () => ({ seedDemo: mocks.seed }));

  import { DemoResetInProgressError, isPreservedDemoRedisKey, runDemoReset } from "@/lib/demo-reset";

  beforeEach(() => {
    mocks.lock.mockReset().mockResolvedValue(true);
    mocks.finish.mockClear();
    mocks.seed.mockClear();
    mocks.currentDb.value = "ehs_demo";
    mocks.redisDb.value = 1;
    mocks.keys = ["bull:sewo-approved-notification:1", "bull:demo-reset:repeat", "maxsafety:demo:reset-lock", "rate:login:x"];
    mocks.deleted = [];
    mocks.executed = [];
  });

  describe("demo reset", () => {
    it("keeps the lock, the flag and the nightly schedule in Redis", () => {
      expect(isPreservedDemoRedisKey("maxsafety:demo:reset-lock")).toBe(true);
      expect(isPreservedDemoRedisKey("maxsafety:demo:resetting")).toBe(true);
      expect(isPreservedDemoRedisKey("bull:demo-reset:repeat:x")).toBe(true);
      expect(isPreservedDemoRedisKey("bull:sewo-approved-notification:1")).toBe(false);
    });

    it("refuses a second reset while one is running", async () => {
      mocks.lock.mockResolvedValue(false);
      await expect(runDemoReset("u1")).rejects.toBeInstanceOf(DemoResetInProgressError);
      expect(mocks.seed).not.toHaveBeenCalled();
    });

    it("empties the demo database, Redis keys and bucket, then reseeds and unlocks", async () => {
      await runDemoReset("u1");
      expect(mocks.executed[0]).toBe('TRUNCATE "public"."Plant", "public"."User" RESTART IDENTITY CASCADE');
      expect(mocks.deleted).toEqual(["bull:sewo-approved-notification:1", "rate:login:x"]);
      expect(mocks.s3).toHaveBeenCalledTimes(2);
      expect(mocks.seed).toHaveBeenCalledTimes(1);
      expect(mocks.finish).toHaveBeenCalledTimes(1);
    });

    it("refuses when connected to another database, and still unlocks", async () => {
      mocks.currentDb.value = "ehs";
      await expect(runDemoReset("u1")).rejects.toThrow(/ehs_demo/);
      expect(mocks.executed).toEqual([]);
      expect(mocks.seed).not.toHaveBeenCalled();
      expect(mocks.finish).toHaveBeenCalledTimes(1);
    });

    it("refuses when Redis is not the demo database", async () => {
      mocks.redisDb.value = 0;
      await expect(runDemoReset("u1")).rejects.toThrow(/Redis/);
      expect(mocks.deleted).toEqual([]);
    });
  });
  ```

  `tests/unit/demo-reset-route.test.ts` (substituir o conteúdo):

  ```ts
  import { beforeEach, describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({
    begin: vi.fn(), complete: vi.fn(async () => ({ durationMs: 1 })), session: vi.fn(), after: vi.fn(), demo: { value: true },
  }));
  vi.mock("@/lib/demo-reset", () => ({
    beginDemoReset: mocks.begin,
    completeDemoReset: mocks.complete,
    DemoResetInProgressError: class DemoResetInProgressError extends Error {},
  }));
  vi.mock("@/lib/demo-mode", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/demo-mode")>()),
    isDemoMode: () => mocks.demo.value,
  }));
  vi.mock("@/lib/auth/session", () => ({ getServerAuthSession: mocks.session }));
  vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: mocks.after }));

  import { DemoResetInProgressError } from "@/lib/demo-reset";
  import { POST } from "@/app/api/demo/reset/route";

  beforeEach(() => {
    mocks.demo.value = true;
    mocks.begin.mockReset().mockResolvedValue(undefined);
    mocks.session.mockReset().mockResolvedValue({ user: { id: "u1" } });
    mocks.after.mockReset();
  });

  describe("POST /api/demo/reset", () => {
    it("does not exist outside the demo instance", async () => {
      mocks.demo.value = false;
      expect((await POST()).status).toBe(404);
    });

    it("requires a session", async () => {
      mocks.session.mockResolvedValue(null);
      expect((await POST()).status).toBe(401);
    });

    it("lets any demo user start a reset, which finishes in the background", async () => {
      const response = await POST();
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ ok: true, data: { redirectTo: "/app/demo-lis/dashboards" } });
      expect(mocks.begin).toHaveBeenCalledWith("u1");
      expect(mocks.after).toHaveBeenCalledTimes(1);
      await mocks.after.mock.calls[0][0]();
      expect(mocks.complete).toHaveBeenCalledWith("u1");
    });

    it("answers 409 while another reset runs", async () => {
      mocks.begin.mockRejectedValue(new DemoResetInProgressError("busy"));
      const response = await POST();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ errorCode: "DEMO_RESET_IN_PROGRESS" });
    });

    it("reports a failed start without leaking details", async () => {
      mocks.begin.mockRejectedValue(new Error("connection refused at 10.0.0.5:6379"));
      const response = await POST();
      expect(response.status).toBe(500);
      expect(JSON.stringify(await response.json())).not.toContain("10.0.0.5");
    });
  });
  ```

  `tests/unit/demo-reset-schedule.test.ts`:

  ```ts
  import { describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({ upsert: vi.fn(async () => undefined), processor: null as null | (() => Promise<void>), run: vi.fn() }));
  vi.mock("bullmq", () => ({
    Queue: class Queue { upsertJobScheduler = mocks.upsert; },
    Worker: class Worker {
      on = vi.fn();
      constructor(_name: string, processor: () => Promise<void>) {
        mocks.processor = processor;
      }
    },
  }));
  vi.mock("@/lib/demo-reset", () => ({
    runDemoReset: mocks.run,
    DemoResetInProgressError: class DemoResetInProgressError extends Error {},
  }));
  vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

  import { DemoResetInProgressError } from "@/lib/demo-reset";
  import { startDemoResetSchedule } from "@/jobs/demo-reset-schedule";

  describe("nightly demo reset", () => {
    it("schedules the reset at 03:00 Lisbon time and runs it as the scheduler", async () => {
      await startDemoResetSchedule({} as never);
      expect(mocks.upsert).toHaveBeenCalledWith(
        "demo-reset-nightly",
        { pattern: "0 3 * * *", tz: "Europe/Lisbon" },
        { name: "demo-reset", data: {} },
      );
      mocks.run.mockResolvedValue({ durationMs: 1 });
      await mocks.processor!();
      expect(mocks.run).toHaveBeenCalledWith("scheduler");
    });

    it("skips quietly when a reset is already running", async () => {
      await startDemoResetSchedule({} as never);
      mocks.run.mockRejectedValue(new DemoResetInProgressError("busy"));
      await expect(mocks.processor!()).resolves.toBeUndefined();
    });
  });
  ```

- [ ] **Passo 2: Correr os testes e ver que falham**

  ```bash
  npx vitest run tests/unit/demo-reset.test.ts tests/unit/demo-reset-route.test.ts tests/unit/demo-reset-schedule.test.ts
  ```

  Esperado: FAIL. As funções novas e o agendamento não existem.

- [ ] **Passo 3: Reescrever `lib/demo-reset.ts`**

  ```ts
  // Demo reset: empties the ehs_demo database, the demo Redis keys (db 1) and the demo bucket,
  // then reloads the demo data. Every step re-checks it is wired to demo resources first.
  import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
  import { getReadyBackupRedis } from "@/lib/backup/redis";
  import { DEMO_DATABASE_NAME, DEMO_REDIS_DB, DEMO_S3_BUCKET } from "@/lib/demo-instance-env.mjs";
  import { assertDemoInstanceSafe, isDemoMode } from "@/lib/demo-mode";
  import {
    DEMO_RESET_LOCK_KEY,
    DEMO_RESETTING_KEY,
    acquireDemoResetLock,
    finishDemoReset,
    markDemoResetting,
  } from "@/lib/demo-state";
  import { env } from "@/lib/env";
  import { logger } from "@/lib/logger";
  import { prisma } from "@/lib/prisma";

  export class DemoResetInProgressError extends Error {
    constructor(message = "A demo reset is already running.") {
      super(message);
      this.name = "DemoResetInProgressError";
    }
  }

  function assertDemoProcess() {
    if (!isDemoMode()) throw new Error("Demo reset requires DEMO_MODE=true.");
    assertDemoInstanceSafe(env);
  }

  async function truncateDemoDatabase() {
    assertDemoProcess();
    const [current] = await prisma.$queryRaw<Array<{ name: string }>>`select current_database() as name`;
    if (current?.name !== DEMO_DATABASE_NAME) {
      throw new Error(`Demo reset refused: connected to "${current?.name}", not ${DEMO_DATABASE_NAME}.`);
    }
    const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
      select tablename from pg_tables where schemaname = 'public' and tablename <> '_prisma_migrations'`;
    if (!tables.length) return;
    const list = tables.map((table) => `"public"."${table.tablename.replaceAll('"', '""')}"`).join(", ");
    await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
  }

  /** Kept across a reset: the lock, the flag and the nightly reset queue (BullMQ prefix "bull"). */
  export function isPreservedDemoRedisKey(key: string) {
    return key === DEMO_RESET_LOCK_KEY || key === DEMO_RESETTING_KEY || key.startsWith("bull:demo-reset:");
  }

  async function clearDemoRedis() {
    assertDemoProcess();
    const redis = await getReadyBackupRedis();
    if (redis.options.db !== DEMO_REDIS_DB) {
      throw new Error(`Demo reset refused: Redis is on database ${redis.options.db}, not ${DEMO_REDIS_DB}.`);
    }
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "COUNT", 500);
      cursor = next;
      const doomed = keys.filter((key) => !isPreservedDemoRedisKey(key));
      if (doomed.length) await redis.del(...doomed);
    } while (cursor !== "0");
  }

  async function clearDemoBucket() {
    assertDemoProcess();
    if (env.S3_BUCKET !== DEMO_S3_BUCKET) throw new Error(`Demo reset refused: the bucket is not ${DEMO_S3_BUCKET}.`);
    const s3 = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
    });
    try {
      let continuationToken: string | undefined;
      do {
        const page = await s3.send(new ListObjectsV2Command({ Bucket: env.S3_BUCKET, ContinuationToken: continuationToken, MaxKeys: 1000 }));
        const objects = (page.Contents ?? []).flatMap((object) => (object.Key ? [{ Key: object.Key }] : []));
        if (objects.length) {
          await s3.send(new DeleteObjectsCommand({ Bucket: env.S3_BUCKET, Delete: { Objects: objects, Quiet: true } }));
        }
        continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (continuationToken);
    } finally {
      s3.destroy();
    }
  }

  /** Takes the lock and marks the demo as resetting (pages show the waiting page from now on). */
  export async function beginDemoReset(requestedBy: string) {
    assertDemoProcess();
    if (!(await acquireDemoResetLock(requestedBy))) throw new DemoResetInProgressError();
    await markDemoResetting();
    logger.info({ requestedBy }, "demo_reset_started");
  }

  /** The reset itself; always releases the lock and the flag. */
  export async function completeDemoReset(requestedBy: string) {
    const started = Date.now();
    try {
      await truncateDemoDatabase();
      await clearDemoRedis();
      await clearDemoBucket();
      const { seedDemo } = await import("../prisma/demo-seed");
      await seedDemo();
      const durationMs = Date.now() - started;
      logger.info({ requestedBy, durationMs }, "demo_reset_done");
      return { durationMs };
    } catch (error) {
      logger.error({ err: error, requestedBy }, "demo_reset_failed");
      throw error;
    } finally {
      await finishDemoReset().catch((error: unknown) => logger.error({ err: error }, "demo_reset_unlock_failed"));
    }
  }

  export async function runDemoReset(requestedBy: string) {
    await beginDemoReset(requestedBy);
    return completeDemoReset(requestedBy);
  }
  ```

- [ ] **Passo 4: Reescrever `app/api/demo/reset/route.ts`**

  ```ts
  import { after } from "next/server";
  import { fail, ok } from "@/lib/api";
  import { getServerAuthSession } from "@/lib/auth/session";
  import { DEMO_HOME_PATH, isDemoMode } from "@/lib/demo-mode";
  import { beginDemoReset, completeDemoReset, DemoResetInProgressError } from "@/lib/demo-reset";
  import { logger } from "@/lib/logger";

  // Demo instance only: any user in demo mode may reset the shared demo (spec §2).
  // Answers at once; the reset (~45 s) finishes in the background while pages show the waiting page.
  export async function POST() {
    if (!isDemoMode()) return fail("NOT_FOUND", "Not found", 404);

    const session = await getServerAuthSession();
    if (!session?.user?.id) return fail("UNAUTHORIZED", "Login required", 401);
    const requestedBy = session.user.id;

    try {
      await beginDemoReset(requestedBy);
    } catch (error) {
      if (error instanceof DemoResetInProgressError) {
        return fail("DEMO_RESET_IN_PROGRESS", "A demo reset is already running.", 409);
      }
      logger.error({ err: error }, "demo_reset_start_failed");
      return fail("DEMO_RESET_FAILED", "Could not reset the demo.", 500);
    }

    after(() => completeDemoReset(requestedBy).then(() => undefined, () => undefined));
    return ok({ redirectTo: DEMO_HOME_PATH }, { status: 202 });
  }
  ```

- [ ] **Passo 5: Atualizar `scripts/demo-reset.ts`**

  ```ts
  // npm run dev:demo -- reset: resets the development demo (ehs_demo of the development Postgres).
  import { runDemoReset } from "../lib/demo-reset";

  try {
    const { durationMs } = await runDemoReset("cli");
    console.log(`[demo] Demo reiniciada em ${Math.round(durationMs / 1000)} s.`);
    process.exit(0);
  } catch (error) {
    console.error(`[demo] Falha ao reiniciar a demo: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
  ```

- [ ] **Passo 6: Criar `jobs/demo-reset-schedule.ts`**

  ```ts
  // worker-demo only: resets the shared demo every night (spec §5).
  import { Queue, Worker, type ConnectionOptions } from "bullmq";
  import { DemoResetInProgressError, runDemoReset } from "@/lib/demo-reset";
  import { logger } from "@/lib/logger";

  export const DEMO_RESET_QUEUE = "demo-reset";
  export const DEMO_RESET_SCHEDULER_ID = "demo-reset-nightly";
  export const DEMO_RESET_CRON = "0 3 * * *";
  export const DEMO_RESET_TZ = "Europe/Lisbon";

  export async function startDemoResetSchedule(connection: ConnectionOptions) {
    const queue = new Queue(DEMO_RESET_QUEUE, { connection });
    await queue.upsertJobScheduler(
      DEMO_RESET_SCHEDULER_ID,
      { pattern: DEMO_RESET_CRON, tz: DEMO_RESET_TZ },
      { name: "demo-reset", data: {} },
    );
    const worker = new Worker(
      DEMO_RESET_QUEUE,
      async () => {
        try {
          await runDemoReset("scheduler");
        } catch (error) {
          if (error instanceof DemoResetInProgressError) return;
          throw error;
        }
      },
      { connection, concurrency: 1, lockDuration: 10 * 60_000 },
    );
    worker.on("failed", (job, error) => logger.error({ queueName: DEMO_RESET_QUEUE, jobId: job?.id, err: error }, "job failed"));
    logger.info("demo reset scheduled");
  }
  ```

- [ ] **Passo 7: Ligar em `jobs/worker.ts`**

  1. Acrescentar as importações:

     ```ts
     import { env } from "@/lib/env";
     import { startDemoResetSchedule } from "@/jobs/demo-reset-schedule";
     ```

  2. Trocar o bloco do `systemBackupWorker` (desde o comentário `// Backup/restore: one at a time…` até ao `systemBackupWorker.on("failed", …);` inclusive) por:

     ```ts
     if (env.DEMO_MODE) {
       // worker-demo: no backups (the backup bucket belongs to production), nightly demo reset instead.
       void startDemoResetSchedule(connection).catch((error) => logger.error({ err: error }, "demo reset schedule failed"));
     } else {
       // Backup/restore: one at a time, long-running, never retried automatically.
       const systemBackupWorker = new Worker<SystemBackupJobData, SystemBackupJobResult>(
         QUEUE_NAMES.SYSTEM_BACKUP,
         async (job) => {
           const scoped = logger.child({ jobId: job.id, queueName: QUEUE_NAMES.SYSTEM_BACKUP, kind: job.data.kind });
           scoped.info("processing backup job");
           const result = await handleSystemBackup(job);
           scoped.info("backup job done");
           return result;
         },
         { connection, concurrency: 1, lockDuration: 5 * 60_000, maxStalledCount: 0 },
       );
       systemBackupWorker.on("failed", (job, error) => {
         logger.error({ queueName: QUEUE_NAMES.SYSTEM_BACKUP, jobId: job?.id, err: error }, "job failed");
       });
     }
     ```

- [ ] **Passo 8: Correr os testes**

  ```bash
  npx vitest run tests/unit/demo-reset.test.ts tests/unit/demo-reset-route.test.ts tests/unit/demo-reset-schedule.test.ts
  npx tsc --noEmit -p .
  ```

  Esperado: PASS. O `tsc` fica dentro da linha de base.

- [ ] **Passo 9: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/lib/demo-reset.ts ma-hse/app/api/demo/reset/route.ts ma-hse/scripts/demo-reset.ts ma-hse/jobs/demo-reset-schedule.ts ma-hse/jobs/worker.ts ma-hse/tests/unit/demo-reset.test.ts ma-hse/tests/unit/demo-reset-route.test.ts ma-hse/tests/unit/demo-reset-schedule.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 8: Base demo — criação e dados

**Ficheiros:**
- Criar: `prisma/demo-data/seed-target.ts`, `scripts/demo-provision.ts`
- Alterar: `prisma/demo-seed.ts`, `package.json`, `docker-compose.yml` (buckets demo de desenvolvimento)
- Teste: `tests/unit/demo-seed-target.test.ts`

**Interfaces:**
- **Produz:**
  - `assertDemoSeedTarget(input: { demoMode: boolean; databaseUrl: string | undefined; currentDatabase: string | undefined }): void`;
  - `npm run db:demo:provision`;
  - `npx tsx prisma/demo-seed.ts --if-empty`.

- [ ] **Passo 1: Escrever o teste que falha**

  `tests/unit/demo-seed-target.test.ts`:

  ```ts
  import { describe, expect, it } from "vitest";
  import { assertDemoSeedTarget } from "@/prisma/demo-data/seed-target";

  const ok = { demoMode: true, databaseUrl: "postgresql://ehs:pw@postgres:5432/ehs_demo", currentDatabase: "ehs_demo" };

  describe("assertDemoSeedTarget", () => {
    it("accepts the demo database", () => {
      expect(() => assertDemoSeedTarget(ok)).not.toThrow();
    });

    it("refuses without demo mode", () => {
      expect(() => assertDemoSeedTarget({ ...ok, demoMode: false })).toThrow(/DEMO_MODE/);
    });

    it("refuses another database in the URL or in the live connection", () => {
      expect(() => assertDemoSeedTarget({ ...ok, databaseUrl: "postgresql://ehs:pw@postgres:5432/ehs" })).toThrow(/ehs_demo/);
      expect(() => assertDemoSeedTarget({ ...ok, databaseUrl: undefined })).toThrow(/ehs_demo/);
      expect(() => assertDemoSeedTarget({ ...ok, currentDatabase: "ehs" })).toThrow(/ehs_demo/);
    });
  });
  ```

- [ ] **Passo 2: Correr o teste e ver que falha**

  ```bash
  npx vitest run tests/unit/demo-seed-target.test.ts
  ```

  Esperado: FAIL. O módulo não existe.

- [ ] **Passo 3: Criar `prisma/demo-data/seed-target.ts`**

  ```ts
  import { DEMO_DATABASE_NAME, databaseNameOf } from "../../lib/demo-instance-env.mjs";

  /** The demo seed only ever writes to ehs_demo: checked on the URL and on the live connection. */
  export function assertDemoSeedTarget(input: { demoMode: boolean; databaseUrl: string | undefined; currentDatabase: string | undefined }) {
    if (!input.demoMode) throw new Error("demo-seed only runs with DEMO_MODE=true (demo instance or npm run dev:demo).");
    let configured = "";
    try {
      configured = databaseNameOf(input.databaseUrl ?? "");
    } catch {
      configured = "";
    }
    if (configured !== DEMO_DATABASE_NAME) {
      throw new Error(`demo-seed only writes to ${DEMO_DATABASE_NAME} (DATABASE_URL points at "${configured}").`);
    }
    if (input.currentDatabase !== DEMO_DATABASE_NAME) {
      throw new Error(`demo-seed only writes to ${DEMO_DATABASE_NAME} (connected to "${input.currentDatabase}").`);
    }
  }
  ```

- [ ] **Passo 4: Usar a guarda e o `--if-empty` em `prisma/demo-seed.ts`**

  1. **Comentário do topo:** substituir por

     ```ts
     // Demo data (spec docs/superpowers/specs/2026-12-17-modo-demo-producao-design.md §5). Only writes
     // to the ehs_demo database, from a demo process. Everything here is fictitious.
     // Idempotent: ids are derived from stable keys, so a re-run updates in place.
     ```

  2. **Importações:**
     - acrescentar `import { assertDemoSeedTarget } from "./demo-data/seed-target";`;
     - remover a importação `../lib/demo-instance-env.mjs` acrescentada na Tarefa 2.
  3. **Guarda:** em `seedDemo`, trocar o início da função (a verificação de `isDemoMode()` e o bloco `targetDatabase` da Tarefa 2) por:

     ```ts
       const [current] = await prisma.$queryRaw<Array<{ name: string }>>`select current_database() as name`;
       assertDemoSeedTarget({ demoMode: isDemoMode(), databaseUrl: process.env.DATABASE_URL, currentDatabase: current?.name });
     ```

  4. **Função nova:** acrescentar antes do bloco `if (process.argv[1]?…)`:

     ```ts
     export async function demoDataExists() {
       return (await prisma.plant.count({ where: { code: { in: DEMO_PLANTS.map((plant) => plant.code) } } })) > 0;
     }
     ```

  5. **Arranque pela linha de comandos:** no bloco `if (process.argv[1]?.replace(/\\/g, "/").endsWith("prisma/demo-seed.ts")) {`, trocar `seedDemo()` por:

     ```ts
       (process.argv.includes("--if-empty")
         ? demoDataExists().then((exists) => (exists ? console.log("[demo] Os dados demo já existem.") : seedDemo()))
         : seedDemo())
     ```

- [ ] **Passo 5: Criar `scripts/demo-provision.ts`**

  ```ts
  // Creates or updates the demo database (ehs_demo) next to the production one: create when
  // missing, migrate, seed when empty. Run by the compose "migrate" task on every deploy
  // (npm run db:demo:provision) and by npm run dev:demo. See docs/modo-demo.md.
  import { spawnSync } from "node:child_process";
  import { PrismaClient } from "@prisma/client";
  import { DEMO_DATABASE_NAME, databaseNameOf, deriveDemoEnv } from "../lib/demo-instance-env.mjs";

  const isWin = process.platform === "win32";

  function run(command: string, args: string[], env: Record<string, string>) {
    return spawnSync(command, args, { stdio: "inherit", env, shell: isWin }).status === 0;
  }

  async function withAdminClient<T>(adminUrl: string, fn: (client: PrismaClient) => Promise<T>) {
    const client = new PrismaClient({ datasources: { db: { url: adminUrl } } });
    try {
      return await fn(client);
    } finally {
      await client.$disconnect();
    }
  }

  async function demoDatabaseExists(adminUrl: string) {
    return withAdminClient(adminUrl, async (client) => {
      const rows = await client.$queryRaw<Array<{ found: number }>>`select 1 as found from pg_database where datname = ${DEMO_DATABASE_NAME}`;
      return rows.length > 0;
    });
  }

  // The database name is a constant, never read from the environment.
  async function createDemoDatabase(adminUrl: string) {
    await withAdminClient(adminUrl, (client) => client.$executeRawUnsafe(`CREATE DATABASE "${DEMO_DATABASE_NAME}"`));
  }

  async function dropDemoDatabase(adminUrl: string) {
    await withAdminClient(adminUrl, (client) => client.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${DEMO_DATABASE_NAME}" WITH (FORCE)`));
  }

  async function main() {
    const adminUrl = process.env.DATABASE_URL;
    if (!adminUrl) throw new Error("DATABASE_URL is required.");
    if (databaseNameOf(adminUrl) === DEMO_DATABASE_NAME) throw new Error("Run this with the production DATABASE_URL, not the demo one.");
    const demoEnv = deriveDemoEnv(process.env);

    if (!(await demoDatabaseExists(adminUrl))) {
      console.log(`[demo] A criar a base ${DEMO_DATABASE_NAME}...`);
      await createDemoDatabase(adminUrl);
    }

    console.log(`[demo] A aplicar migrações na base ${DEMO_DATABASE_NAME}...`);
    if (!run("npx", ["prisma", "migrate", "deploy"], demoEnv)) {
      console.warn("[demo] As migrações falharam: a base demo vai ser recriada (os dados demo são descartáveis).");
      await dropDemoDatabase(adminUrl);
      await createDemoDatabase(adminUrl);
      if (!run("npx", ["prisma", "migrate", "deploy"], demoEnv)) throw new Error("As migrações da base demo falharam duas vezes.");
    }

    console.log("[demo] A carregar os dados demo, se a base estiver vazia...");
    if (!run("npx", ["tsx", "prisma/demo-seed.ts", "--if-empty"], demoEnv)) throw new Error("O carregamento dos dados demo falhou.");
    console.log("[demo] Base demo pronta.");
  }

  main().then(
    () => process.exit(0),
    (error) => {
      console.error(`[demo] ${error instanceof Error ? error.message : error}`);
      process.exit(1);
    },
  );
  ```

- [ ] **Passo 6: Script em `package.json`**

  Em `scripts`, a seguir a `"db:catalogs:english": …`, acrescentar:

  ```json
      "db:demo:provision": "tsx scripts/demo-provision.ts",
  ```

- [ ] **Passo 7: Buckets demo no MinIO de desenvolvimento**

  Em `docker-compose.yml`, no `entrypoint` do `minio-init`, acrescentar estas linhas antes de `exit 0`:

  ```yaml
      (mc mb -p local/ehs-demo-attachments || true) &&
      mc anonymous set none local/ehs-demo-attachments &&
      (mc mb -p local/ehs-demo-backups || true) &&
      mc anonymous set none local/ehs-demo-backups &&
  ```

  Depois correr outra vez o contentor de inicialização (cria os buckets em falta e termina):

  ```bash
  docker compose up minio-init
  ```

  Esperado: o contentor termina com código 0, e os logs mostram os buckets `ehs-demo-attachments` e `ehs-demo-backups`.

- [ ] **Passo 8: Correr o teste e experimentar contra o Postgres de desenvolvimento**

  ```bash
  npx vitest run tests/unit/demo-seed-target.test.ts
  npm run db:demo:provision
  npm run db:demo:provision
  ```

  Esperado:
  - o teste passa;
  - a primeira execução cria a base `ehs_demo`, migra-a e carrega os dados (cerca de 1 minuto);
  - a segunda execução só migra ("No pending migrations") e mostra "Os dados demo já existem.".

  Confirmar que a base de desenvolvimento `ehs` não ganhou as fábricas demo:

  ```bash
  docker exec ehs-postgres psql -U ehs -d ehs -tAc "select count(*) from \"Plant\" where code like 'demo-%'"
  docker exec ehs-postgres psql -U ehs -d ehs_demo -tAc "select count(*) from \"Plant\" where code like 'demo-%'"
  ```

  Esperado: `0` na base `ehs` e `2` na base `ehs_demo`.

- [ ] **Passo 9: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/prisma/demo-data/seed-target.ts ma-hse/prisma/demo-seed.ts ma-hse/scripts/demo-provision.ts ma-hse/package.json ma-hse/docker-compose.yml ma-hse/tests/unit/demo-seed-target.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 9: Interface — interruptor, faixa, menu, título, página "indisponível" e guiões

**Ficheiros:**
- Criar: `lib/demo-mode-client.ts`, `components/layout/demo-mode-toggle.tsx`, `components/layout/demo-unavailable-actions.tsx`, `app/demo-mode/indisponivel/page.tsx`
- Reescrever: `components/layout/demo-banner.tsx`
- Alterar: `lib/demo-mode.ts`, `lib/page-metadata.ts`, `app/layout.tsx`, `app/(secure)/app/layout.tsx`, `app/(auth)/login/page.tsx`, `components/layout/user-menu.tsx`, `lib/user-menu-ui.ts`
- Apagar: `components/layout/demo-accounts.tsx` e `tests/unit/demo-ui.test.ts`. Dependem do `isClientDemoMode`, que sai nesta tarefa.
- Testes: `tests/unit/demo-components.test.ts`, `tests/unit/demo-scripts-by-role.test.ts`

**Interfaces:**
- **Consome:** `getDemoModeUi`/`DemoModeUi` (Tarefa 6); `DEMO_SCRIPT_COOKIE` e `DEMO_HOME_PATH` (Tarefa 4); `POST /api/demo-mode/activate|deactivate` (Tarefa 4); `POST /api/demo/reset` (Tarefa 7).
- **Produz:**
  - `getDemoTrainingScript(roles: readonly string[]): DemoScriptId | null`;
  - `resolveDemoScript(value: string | null | undefined, roles: readonly string[]): DemoScriptId | null`;
  - `rootMetadata(demoMode: boolean): Metadata`;
  - `switchDemoMode(active: boolean): Promise<DemoSwitchResult>`;
  - `demoSwitchErrorMessage(errorCode, ui)`;
  - componentes `DemoBanner({ locale })`, `DemoModeToggle({ active, locale })` e `DemoUnavailableActions({ locale, refreshAfterMs })`;
  - novas props de `UserMenu`: `demoMode?: boolean` e `demoTrainingScript?: DemoScriptId | null`.

- [ ] **Passo 1: Escrever os testes que falham**

  `tests/unit/demo-scripts-by-role.test.ts`:

  ```ts
  import { describe, expect, it } from "vitest";
  import { getDemoTrainingScript, resolveDemoScript } from "@/lib/demo-mode";
  import { rootMetadata } from "@/lib/page-metadata";

  describe("demo scripts by role", () => {
    it("offers the training of the highest scripted role", () => {
      expect(getDemoTrainingScript(["N3_SAFETY", "N0_ADMIN"])).toBe("demo-training-n0");
      expect(getDemoTrainingScript(["N1_CORPORATE"])).toBe("demo-training-n1");
      expect(getDemoTrainingScript(["N3_SAFETY"])).toBe("demo-training-n3");
      expect(getDemoTrainingScript(["N4_SUPERVISOR"])).toBeNull();
    });

    it("accepts the presentation for everyone and only the user's own training", () => {
      expect(resolveDemoScript("demo-presentation", ["N5_OPERATOR"])).toBe("demo-presentation");
      expect(resolveDemoScript("demo-training-n3", ["N3_SAFETY"])).toBe("demo-training-n3");
      expect(resolveDemoScript("demo-training-n0", ["N3_SAFETY"])).toBeNull();
      expect(resolveDemoScript(undefined, ["N3_SAFETY"])).toBeNull();
      expect(resolveDemoScript("anything", ["N0_ADMIN"])).toBeNull();
    });
  });

  describe("rootMetadata", () => {
    it("prefixes every title with DEMO in demo mode", () => {
      expect(rootMetadata(true).title).toEqual({ default: "DEMO · MAx Safety", template: "DEMO · %s · MAx Safety" });
      expect(rootMetadata(false).title).toEqual({ default: "MAx Safety", template: "%s · MAx Safety" });
    });
  });
  ```

  `tests/unit/demo-components.test.ts`:

  ```ts
  // @vitest-environment jsdom
  import { createElement } from "react";
  import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
  import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

  const mocks = vi.hoisted(() => ({ restart: vi.fn(async () => undefined), signOut: vi.fn(async () => undefined) }));
  vi.mock("@/components/onboarding/onboarding-provider", () => ({
    useOnboarding: () => ({ restartOnboarding: mocks.restart, restarting: false, restartLabel: "Restart guided tour", restartingLabel: "Restarting..." }),
  }));
  vi.mock("next-auth/react", () => ({ signOut: mocks.signOut }));

  import { DemoBanner } from "@/components/layout/demo-banner";
  import { DemoModeToggle } from "@/components/layout/demo-mode-toggle";
  import { UserMenu } from "@/components/layout/user-menu";

  const assign = vi.fn();
  const reload = vi.fn();
  const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  beforeEach(() => {
    assign.mockReset();
    reload.mockReset();
    // Same approach as tests/unit/backup-manager.test.ts.
    vi.stubGlobal("location", { assign, reload });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe("DemoBanner", () => {
    it("says the data is fictitious and leaves demo mode", async () => {
      vi.stubGlobal("fetch", reply(200, { ok: true, data: { redirectTo: "/app" } }));
      render(createElement(DemoBanner, { locale: "pt" }));
      expect(screen.getByText(/MODO DEMO — dados fictícios/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Sair do modo demo" }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("/app"));
      expect(fetch).toHaveBeenCalledWith("/api/demo-mode/deactivate", { method: "POST" });
    });
  });

  describe("DemoModeToggle", () => {
    it("turns demo mode on and goes to Demo Lisbon", async () => {
      vi.stubGlobal("fetch", reply(200, { ok: true, data: { redirectTo: "/app/demo-lis/dashboards" } }));
      render(createElement(DemoModeToggle, { active: false, locale: "en" }));
      const toggle = screen.getByRole("switch");
      expect(toggle.getAttribute("aria-checked")).toBe("false");
      fireEvent.click(toggle);
      await waitFor(() => expect(assign).toHaveBeenCalledWith("/app/demo-lis/dashboards"));
      expect(fetch).toHaveBeenCalledWith("/api/demo-mode/activate", { method: "POST" });
    });

    it("explains a refusal", async () => {
      vi.stubGlobal("fetch", reply(403, { ok: false, errorCode: "DEMO_NO_ROLE" }));
      render(createElement(DemoModeToggle, { active: false, locale: "pt" }));
      fireEvent.click(screen.getByRole("switch"));
      expect(await screen.findByText("A sua conta não tem perfil atribuído.")).toBeTruthy();
      expect(assign).not.toHaveBeenCalled();
    });
  });

  describe("UserMenu", () => {
    it("shows only the switch outside demo mode", () => {
      render(createElement(UserMenu, { userName: "Ana", locale: "pt", demoMode: false, demoTrainingScript: null }));
      fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
      expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
      expect(screen.queryByText("Iniciar apresentação")).toBeNull();
      expect(screen.queryByText("Reiniciar demo")).toBeNull();
    });

    it("offers presentation, training and reset in demo mode", () => {
      render(createElement(UserMenu, { userName: "Ana", locale: "pt", demoMode: true, demoTrainingScript: "demo-training-n3" }));
      fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
      expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
      expect(screen.getByText("Iniciar apresentação")).toBeTruthy();
      expect(screen.getByText("Iniciar formação")).toBeTruthy();
      expect(screen.getByText("Reiniciar demo")).toBeTruthy();
    });

    it("hides the training for roles without a script", () => {
      render(createElement(UserMenu, { userName: "Ana", locale: "pt", demoMode: true, demoTrainingScript: null }));
      fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
      expect(screen.queryByText("Iniciar formação")).toBeNull();
    });

    it("starts the presentation: remembers the script, restarts the tour and reloads", async () => {
      render(createElement(UserMenu, { userName: "Ana", locale: "pt", demoMode: true, demoTrainingScript: null }));
      fireEvent.click(screen.getByRole("button", { name: /Ana/ }));
      fireEvent.click(screen.getByText("Iniciar apresentação"));
      await waitFor(() => expect(reload).toHaveBeenCalled());
      expect(document.cookie).toContain("maxsafety_demo_script=demo-presentation");
      expect(mocks.restart).toHaveBeenCalled();
    });
  });
  ```

- [ ] **Passo 2: Correr os testes e ver que falham**

  ```bash
  npx vitest run tests/unit/demo-scripts-by-role.test.ts tests/unit/demo-components.test.ts
  ```

  Esperado: FAIL. As funções e os componentes novos não existem.

- [ ] **Passo 3: Escolha do guião em `lib/demo-mode.ts`**

  Acrescentar no fim do ficheiro:

  ```ts
  /** The training script for the highest scripted role (N0 > N1 > N3); none for N2, N4, N5, N6. */
  export function getDemoTrainingScript(roles: readonly string[]): DemoScriptId | null {
    if (roles.includes("N0_ADMIN")) return "demo-training-n0";
    if (roles.includes("N1_CORPORATE")) return "demo-training-n1";
    if (roles.includes("N3_SAFETY")) return "demo-training-n3";
    return null;
  }

  /** The script picked in the menu (DEMO_SCRIPT_COOKIE): the presentation, or the user's own training. */
  export function resolveDemoScript(value: string | null | undefined, roles: readonly string[]): DemoScriptId | null {
    if (value === "demo-presentation") return value;
    const training = getDemoTrainingScript(roles);
    return training && value === training ? training : null;
  }
  ```

- [ ] **Passo 4: Prefixo do título**

  Em `lib/page-metadata.ts`, acrescentar no fim:

  ```ts
  /** Root titles; in the demo instance every tab title starts with "DEMO · " (spec §2). */
  export function rootMetadata(demoMode: boolean): Metadata {
    const prefix = demoMode ? "DEMO · " : "";
    return {
      title: { default: `${prefix}MAx Safety`, template: `${prefix}%s · MAx Safety` },
      description: "EHS multi-plant management MVP",
    };
  }
  ```

  Em `app/layout.tsx`:
  1. Acrescentar as importações:

     ```ts
     import { env } from "@/lib/env";
     import { rootMetadata } from "@/lib/page-metadata";
     ```

  2. Trocar o bloco `export const metadata: Metadata = { … };` por:

     ```ts
     export function generateMetadata(): Metadata {
       return rootMetadata(env.DEMO_MODE);
     }
     ```

  3. **Faixa em todas as páginas da instância demo** (spec §2), incluindo as páginas públicas `/r/*` e `/scie/*` vistas em modo demo:
     - acrescentar as importações:

       ```ts
       import { DemoBanner } from "@/components/layout/demo-banner";
       import { getServerUiLocale } from "@/lib/server-ui-language";
       ```

     - em `RootLayout`, a seguir a `const theme = …;`, acrescentar:

       ```ts
         const demoLocale = env.DEMO_MODE ? await getServerUiLocale() : null;
       ```

     - dentro de `<Providers …>`, trocar `{children}` por:

       ```tsx
                 {demoLocale ? <DemoBanner locale={demoLocale} /> : null}
                 {children}
       ```

- [ ] **Passo 5: Criar `lib/demo-mode-client.ts`**

  ```ts
  import type { DemoModeUi } from "@/lib/demo-mode-ui";

  export type DemoSwitchResult = { ok: true; redirectTo: string } | { ok: false; errorCode: string };

  /** Turns demo mode on or off (both endpoints are always served by production). */
  export async function switchDemoMode(active: boolean): Promise<DemoSwitchResult> {
    try {
      const response = await fetch(`/api/demo-mode/${active ? "activate" : "deactivate"}`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; data?: { redirectTo?: string }; errorCode?: string } | null;
      if (response.ok && body?.ok && body.data?.redirectTo) return { ok: true, redirectTo: body.data.redirectTo };
      return { ok: false, errorCode: body?.errorCode ?? "DEMO_SWITCH_FAILED" };
    } catch {
      return { ok: false, errorCode: "DEMO_SWITCH_FAILED" };
    }
  }

  export function demoSwitchErrorMessage(errorCode: string, ui: DemoModeUi) {
    if (errorCode === "DEMO_NO_ROLE") return ui.errorNoRole;
    if (errorCode === "DEMO_SESSION_TOO_OLD") return ui.errorSessionTooOld;
    return ui.errorGeneric;
  }
  ```

- [ ] **Passo 6: Reescrever `components/layout/demo-banner.tsx`**

  ```tsx
  "use client";

  import { useState } from "react";
  import { switchDemoMode } from "@/lib/demo-mode-client";
  import { getDemoModeUi } from "@/lib/demo-mode-ui";

  /** Always-visible strip while the user is in demo mode. Rendered by the demo instance only. */
  export function DemoBanner({ locale }: { locale: string }) {
    const ui = getDemoModeUi(locale);
    const [leaving, setLeaving] = useState(false);
    const [error, setError] = useState("");

    async function onExit() {
      setLeaving(true);
      setError("");
      const result = await switchDemoMode(false);
      if (result.ok) {
        window.location.assign(result.redirectTo);
        return;
      }
      setLeaving(false);
      setError(ui.errorGeneric);
    }

    return (
      <div
        role="status"
        data-no-translate
        className="sticky top-0 z-[120] flex flex-wrap items-center justify-center gap-3 bg-amber-400 px-4 py-1.5 text-center text-sm font-bold text-slate-900"
      >
        <span>{ui.bannerText}</span>
        <button
          type="button"
          onClick={() => void onExit()}
          disabled={leaving}
          className="rounded-full border border-slate-900/30 bg-white/80 px-3 py-0.5 text-xs font-semibold uppercase tracking-wide transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {leaving ? ui.leavingDemo : ui.exitDemo}
        </button>
        {error ? <span className="text-xs font-medium text-red-800">{error}</span> : null}
      </div>
    );
  }
  ```

- [ ] **Passo 7: Criar `components/layout/demo-mode-toggle.tsx`**

  ```tsx
  "use client";

  import { FlaskConical } from "lucide-react";
  import { useState } from "react";
  import { demoSwitchErrorMessage, switchDemoMode } from "@/lib/demo-mode-client";
  import { getDemoModeUi } from "@/lib/demo-mode-ui";

  /** "Demo mode" switch in the user menu, for every role (spec §2). */
  export function DemoModeToggle({ active, locale }: { active: boolean; locale: string }) {
    const ui = getDemoModeUi(locale);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function onToggle() {
      setBusy(true);
      setError("");
      const result = await switchDemoMode(!active);
      if (result.ok) {
        window.location.assign(result.redirectTo);
        return;
      }
      setBusy(false);
      setError(demoSwitchErrorMessage(result.errorCode, ui));
    }

    return (
      <div>
        <button
          type="button"
          role="switch"
          aria-checked={active}
          onClick={() => void onToggle()}
          disabled={busy}
          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4" />
            <span data-no-translate>{busy ? (active ? ui.leavingDemo : ui.activating) : ui.toggleLabel}</span>
          </span>
          <span aria-hidden className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition ${active ? "bg-amber-500" : "bg-slate-300"}`}>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${active ? "left-[18px]" : "left-0.5"}`} />
          </span>
        </button>
        {error ? <p role="alert" className="px-3 pb-1 text-xs text-red-600">{error}</p> : null}
      </div>
    );
  }
  ```

- [ ] **Passo 8: Alterar `components/layout/user-menu.tsx`**

  1. **Importações:**
     - trocar `import { ChevronDown, DatabaseZap, LogOut, RotateCcw, Settings } from "lucide-react";` por `import { ChevronDown, DatabaseZap, GraduationCap, LogOut, Presentation, RotateCcw, Settings } from "lucide-react";`;
     - trocar `import { isClientDemoMode } from "@/components/layout/demo-banner";` por:

       ```ts
       import { DemoModeToggle } from "@/components/layout/demo-mode-toggle";
       import { DEMO_SCRIPT_COOKIE, type DemoScriptId } from "@/lib/demo-mode";
       import { getDemoModeUi } from "@/lib/demo-mode-ui";
       ```

  2. **Props:**

     ```ts
     type UserMenuProps = {
       userName: string;
       locale?: string;
       /** True in the demo instance (spec §2). */
       demoMode?: boolean;
       /** Training script the user's role has, or null (N2, N4, N5, N6). */
       demoTrainingScript?: DemoScriptId | null;
     };

     export function UserMenu({ userName, locale = "pt", demoMode = false, demoTrainingScript = null }: UserMenuProps) {
       const ui = getUserMenuUi(locale);
       const demoUi = getDemoModeUi(locale);
     ```

  3. **Logout:** em `onLogout`, logo a seguir a `setError("");`, acrescentar:

     ```ts
         if (demoMode) await fetch("/api/demo-mode/deactivate", { method: "POST" }).catch(() => undefined);
     ```

  4. **Reinício:** substituir `onResetDemo` por:

     ```ts
       async function onResetDemo() {
         if (!window.confirm(demoUi.resetConfirm)) return;
         setResettingDemo(true);
         setError("");
         try {
           const response = await fetch("/api/demo/reset", { method: "POST" });
           const body = (await response.json().catch(() => null)) as { data?: { redirectTo?: string } } | null;
           if (response.status === 409) throw new Error(demoUi.resetInProgress);
           if (!response.ok || !body?.data?.redirectTo) throw new Error(ui.resetDemoError);
           window.location.assign(body.data.redirectTo);
         } catch (resetError) {
           setResettingDemo(false);
           setError(resetError instanceof Error ? resetError.message : ui.resetDemoError);
         }
       }
     ```

  5. **Visita guiada:** substituir `onRestartOnboarding` e acrescentar `onStartDemoScript`:

     ```ts
       async function onRestartOnboarding() {
         setError("");
         try {
           if (demoMode) {
             // Back to the role tour: forget the demo script picked in the menu.
             document.cookie = `${DEMO_SCRIPT_COOKIE}=; path=/; max-age=0`;
             await restartOnboarding();
             window.location.reload();
             return;
           }
           await restartOnboarding();
           setOpen(false);
         } catch (restartError) {
           setError(restartError instanceof Error ? restartError.message : ui.restartTourError);
         }
       }

       async function onStartDemoScript(script: DemoScriptId) {
         setError("");
         try {
           document.cookie = `${DEMO_SCRIPT_COOKIE}=${script}; path=/; samesite=lax`;
           await restartOnboarding();
           window.location.reload();
         } catch (startError) {
           setError(startError instanceof Error ? startError.message : ui.restartTourError);
         }
       }
     ```

  6. **Itens do menu:**
     - substituir o bloco `{isClientDemoMode() ? ( …botão Reiniciar demo… ) : null}` por:

       ```tsx
                   {demoMode ? (
                     <>
                       <button
                         type="button"
                         onClick={() => void onStartDemoScript("demo-presentation")}
                         className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
                       >
                         <Presentation className="h-4 w-4" />
                         <span data-no-translate>{demoUi.startPresentation}</span>
                       </button>
                       {demoTrainingScript ? (
                         <button
                           type="button"
                           onClick={() => void onStartDemoScript(demoTrainingScript)}
                           className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
                         >
                           <GraduationCap className="h-4 w-4" />
                           <span data-no-translate>{demoUi.startTraining}</span>
                         </button>
                       ) : null}
                     </>
                   ) : null}
                   <DemoModeToggle active={demoMode} locale={locale} />
                   {demoMode ? (
                     <button
                       type="button"
                       onClick={() => void onResetDemo()}
                       disabled={resettingDemo}
                       className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-amber-800 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60"
                     >
                       <DatabaseZap className="h-4 w-4" />
                       <span data-no-translate>{resettingDemo ? ui.resettingDemo : ui.resetDemo}</span>
                     </button>
                   ) : null}
       ```

     - mudar a largura do menu de `w-56` para `w-64`, para caber o interruptor.

  Em `lib/user-menu-ui.ts`, apagar a chave `resetDemoConfirm` dos 7 dicionários. Passa a usar-se `demoUi.resetConfirm`.

- [ ] **Passo 9: Criar `components/layout/demo-unavailable-actions.tsx`**

  ```tsx
  "use client";

  import { useEffect, useState } from "react";
  import { switchDemoMode } from "@/lib/demo-mode-client";
  import { getDemoModeUi } from "@/lib/demo-mode-ui";

  /** "Back to normal mode" and the automatic refresh of the unavailable page. */
  export function DemoUnavailableActions({ locale, refreshAfterMs }: { locale: string; refreshAfterMs: number }) {
    const ui = getDemoModeUi(locale);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
      const timer = window.setTimeout(() => window.location.reload(), refreshAfterMs);
      return () => window.clearTimeout(timer);
    }, [refreshAfterMs]);

    async function onBack() {
      setBusy(true);
      const result = await switchDemoMode(false);
      window.location.assign(result.ok ? result.redirectTo : "/app");
    }

    return (
      <button
        type="button"
        onClick={() => void onBack()}
        disabled={busy}
        className="mt-6 inline-flex items-center justify-center rounded-xl bg-[var(--brand-700)] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {ui.backToNormal}
      </button>
    );
  }
  ```

- [ ] **Passo 10: Criar `app/demo-mode/indisponivel/page.tsx`**

  ```tsx
  import { DemoUnavailableActions } from "@/components/layout/demo-unavailable-actions";
  import { getDemoModeUi } from "@/lib/demo-mode-ui";
  import { getServerUiLocale } from "@/lib/server-ui-language";

  export const dynamic = "force-dynamic";

  // Shown instead of a demo page while the demo resets ("reiniciar") or is down ("em-baixo").
  export default async function DemoUnavailablePage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
    const { motivo } = await searchParams;
    const resetting = motivo === "reiniciar";
    const locale = await getServerUiLocale();
    const ui = getDemoModeUi(locale);
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="w-full max-w-lg rounded-2xl border border-amber-300 bg-white p-8 text-center shadow-sm">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-700">{ui.toggleLabel}</p>
          <h1 className="mt-3 text-2xl font-bold text-slate-900">{resetting ? ui.resettingTitle : ui.downTitle}</h1>
          <p className="mt-3 text-sm text-slate-600">{resetting ? ui.resettingBody : ui.downBody}</p>
          <DemoUnavailableActions locale={locale} refreshAfterMs={resetting ? 5_000 : 15_000} />
        </div>
      </main>
    );
  }
  ```

- [ ] **Passo 11: Ligar tudo em `app/(secure)/app/layout.tsx`**

  1. **Importações:** trocar `import { getDemoScriptForEmail } from "@/lib/demo-mode";` por:

     ```ts
     import { DEMO_SCRIPT_COOKIE, getDemoTrainingScript, resolveDemoScript } from "@/lib/demo-mode";
     ```

  2. **Guiões:** a seguir a `const unreadProfileAlertCount = …;`, acrescentar:

     ```ts
       const sessionRoles = session.user.plantRoles.map((entry) => entry.role);
       const demoTrainingScript = env.DEMO_MODE ? getDemoTrainingScript(sessionRoles) : null;
       const demoScript = env.DEMO_MODE ? resolveDemoScript(cookieStore.get(DEMO_SCRIPT_COOKIE)?.value, sessionRoles) : null;
     ```

  3. **Faixa:** apagar o elemento `<DemoBanner />` e a importação `import { DemoBanner } from "@/components/layout/demo-banner";`. A faixa passou para o layout raiz (Passo 4).

  4. **Menu:** trocar `<UserMenu userName={session.user.name ?? "User"} locale={uiLocale} />` por:

     ```tsx
                 <UserMenu
                   userName={session.user.name ?? "User"}
                   locale={uiLocale}
                   demoMode={env.DEMO_MODE}
                   demoTrainingScript={demoTrainingScript}
                 />
     ```

  5. **Onboarding:** trocar `demoScript: env.DEMO_MODE ? getDemoScriptForEmail(session.user.email) : null,` por `demoScript,`.

- [ ] **Passo 12: Retirar a faixa e as contas demo da página de login**

  O login corre sempre na produção, por isso a página deixa de ter faixa e lista de contas demo.

  Em `app/(auth)/login/page.tsx`:
  1. Apagar estas três importações:

     ```ts
     import { DemoAccounts } from "@/components/layout/demo-accounts";
     import { DemoBanner } from "@/components/layout/demo-banner";
     import { DEMO_PASSWORD } from "@/lib/demo-mode";
     ```

  2. Apagar o elemento `<DemoBanner />`, que está logo a seguir a `<main …>`.
  3. Apagar o bloco inteiro do `<DemoAccounts … />`, desde `<DemoAccounts` até ao `/>` que o fecha (inclui o `setPassword(DEMO_PASSWORD)`).

  Depois apagar o componente e o teste antigos:

  ```bash
  git -C c:/PROJETOS/HSE rm ma-hse/components/layout/demo-accounts.tsx ma-hse/tests/unit/demo-ui.test.ts
  ```

- [ ] **Passo 13: Correr os testes**

  ```bash
  npx vitest run tests/unit/demo-scripts-by-role.test.ts tests/unit/demo-components.test.ts tests/unit/demo-mode-ui.test.ts tests/unit/page-titles.test.ts tests/unit/onboarding-demo-tour.test.ts tests/unit/onboarding-config.test.ts
  npx tsc --noEmit -p .
  grep -rn "isClientDemoMode\|NEXT_PUBLIC_DEMO_MODE\|demo-accounts" app components lib tests
  ```

  Esperado:
  - os testes passam;
  - o `tsc` fica dentro da linha de base;
  - o `grep` não encontra nada.

- [ ] **Passo 14: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/lib/demo-mode.ts ma-hse/lib/page-metadata.ts ma-hse/lib/demo-mode-client.ts ma-hse/lib/user-menu-ui.ts ma-hse/app/layout.tsx "ma-hse/app/(secure)/app/layout.tsx" "ma-hse/app/(auth)/login/page.tsx" ma-hse/app/demo-mode ma-hse/components/layout/demo-banner.tsx ma-hse/components/layout/demo-mode-toggle.tsx ma-hse/components/layout/demo-unavailable-actions.tsx ma-hse/components/layout/user-menu.tsx ma-hse/tests/unit/demo-scripts-by-role.test.ts ma-hse/tests/unit/demo-components.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 10: Retirar a demo local, `npm run dev:demo` e documentação

**Ficheiros:**
- Apagar:
  - `scripts/demo.mjs`, `scripts/demo-run.mjs`, `scripts/demo-env.mjs`, `scripts/demo-is-empty.ts`;
  - `docker-compose.demo.yml`, `.env.demo`.
  - (`components/layout/demo-accounts.tsx` e `tests/unit/demo-ui.test.ts` já saíram na Tarefa 9.)
- Criar: `scripts/dev-demo.mjs`
- Alterar:
  - `lib/demo-mode.ts`, `prisma/demo-seed.ts`;
  - `lib/i18n/pick-locale.ts`, `lib/i18n/request.ts`;
  - `scripts/backup-roundtrip-check.ts`, `package.json`, `next.config.ts`;
  - `docs/modo-demo.md`, `AGENTS.md`;
  - os testes `tests/unit/demo-mode.test.ts`, `tests/unit/pick-locale.test.ts`, `tests/unit/demo-data-generators.test.ts`.

- [ ] **Passo 1: Atualizar primeiro os testes**

  1. **`tests/unit/demo-mode.test.ts`:**
     - apagar o bloco `describe("demo accounts", …)`;
     - na importação, ficar só com `import { assertDemoInstanceSafe } from "@/lib/demo-mode";`.
  2. **`tests/unit/pick-locale.test.ts`:** substituir os dois testes de demo (`"defaults to English in demo mode…"` e `"lets an explicit locale cookie win in demo mode"`) por:

     ```ts
       it("has no demo-only rule: the demo follows the normal locale order", () => {
         expect(pickLocale({ acceptLanguage: "pt-PT,pt;q=0.9" })).toBe("pt");
         expect(pickLocale({ cookieLocale: "pt", acceptLanguage: "en" })).toBe("pt");
       });
     ```

  3. **`tests/unit/demo-data-generators.test.ts`:**
     - mudar a importação para `import { DEMO_PLANTS } from "@/lib/demo-mode";`;
     - apagar a linha `...DEMO_ACCOUNTS.map((account) => account.name),`.

- [ ] **Passo 2: Correr os testes alterados**

  ```bash
  npx vitest run tests/unit/pick-locale.test.ts tests/unit/demo-mode.test.ts tests/unit/demo-data-generators.test.ts
  ```

  Esperado: PASS. Estes testes descrevem o comportamento que fica, por isso passam antes e depois dos passos seguintes. Servem de rede de segurança para as remoções.

- [ ] **Passo 3: Remover as contas demo de login**

  1. **`lib/demo-mode.ts`:** apagar:
     - `DEMO_PASSWORD`;
     - `DEMO_ACCOUNTS` (constante e tipo `satisfies`);
     - `getDemoScriptForEmail`.
  2. **`prisma/demo-seed.ts`:**
     - remover `DEMO_ACCOUNTS` e `DEMO_PASSWORD` da importação de `../lib/demo-mode`;
     - acrescentar `import { randomUUID } from "node:crypto";`;
     - substituir o início de `seedDemoUsers` (até ao fim do primeiro `for`) por:

       ```ts
       async function seedDemoUsers(plants: Plant[]) {
         // Background actors only: people use the demo with their own account (shadow accounts, spec §4).
         // Nobody signs in as these, so their password is random and never shown.
         const passwordHash = await hash(randomUUID(), 12);
       ```

     - no ciclo dos atores, apagar as linhas do `existingN3`, para que todos os atores sejam criados:

       ```ts
             const existingN3 = actor.key === "n3" ? n3ByPlant.get(plant.code) : undefined;
             if (existingN3) {
               actors.n3 = existingN3;
               continue;
             }
       ```

  3. Apagar os ficheiros:

     ```bash
     git -C c:/PROJETOS/HSE rm ma-hse/scripts/demo.mjs ma-hse/scripts/demo-run.mjs ma-hse/scripts/demo-env.mjs ma-hse/scripts/demo-is-empty.ts ma-hse/docker-compose.demo.yml ma-hse/.env.demo
     ```

- [ ] **Passo 4: Idioma — a demo segue a regra normal**

  1. **`lib/i18n/pick-locale.ts`:**
     - em `PickLocaleInput`, apagar o campo `demoMode` e o seu comentário;
     - na função, apagar `demoMode` dos parâmetros e a linha `if (demoMode) return "en";`;
     - trocar o comentário da função por `/** Resolution order: explicit ehs_locale cookie > Accept-Language > default locale. */`.
  2. **`lib/i18n/request.ts`:** apagar a importação de `isDemoMode` e a linha `demoMode: isDemoMode(),`.

- [ ] **Passo 5: Criar `scripts/dev-demo.mjs`**

  ```js
  // npm run dev:demo [-- reset|backup-check]: the demo instance for development (port 3100).
  // Needs the development containers (docker compose up -d) and runs next to npm run dev /
  // dev:all, which forward demo-mode requests to http://127.0.0.1:3100 (DEMO_UPSTREAM_URL).
  import fs from "node:fs";
  import path from "node:path";
  import { spawn, spawnSync } from "node:child_process";
  import { parse } from "dotenv";
  import { deriveDemoEnv } from "../lib/demo-instance-env.mjs";

  const isWin = process.platform === "win32";
  const PORT = 3100;

  const file = path.join(process.cwd(), ".env");
  const productionEnv = { ...(fs.existsSync(file) ? parse(fs.readFileSync(file)) : {}), ...process.env };
  if (productionEnv.APP_ENV === "production") {
    console.error("[demo] npm run dev:demo é só para desenvolvimento.");
    process.exit(1);
  }
  const demoEnv = { ...deriveDemoEnv(productionEnv), NEXT_DIST_DIR: ".next-demo" };

  function runOnce(command, args, env) {
    const result = spawnSync(command, args, { stdio: "inherit", env, shell: isWin });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }

  const task = process.argv[2] ?? "start";
  if (task === "reset") {
    runOnce("npx", ["tsx", "scripts/demo-reset.ts"], demoEnv);
  } else if (task === "backup-check") {
    runOnce("npx", ["tsx", "scripts/backup-roundtrip-check.ts"], {
      ...demoEnv,
      BACKUP_PG_DOCKER_CONTAINER: productionEnv.BACKUP_PG_DOCKER_CONTAINER || "ehs-postgres",
    });
  } else if (task === "start") {
    runOnce("npx", ["tsx", "scripts/demo-provision.ts"], productionEnv);
    console.log(`[demo] Instância demo em http://127.0.0.1:${PORT} (use-a pelo interruptor "Modo demo" em http://localhost:3000).`);
    const children = [
      spawn("npx", ["next", "dev", "--port", String(PORT)], { stdio: "inherit", env: demoEnv, shell: isWin }),
      spawn("npx", ["tsx", "jobs/worker.ts"], { stdio: "inherit", env: demoEnv, shell: isWin }),
    ];
    const stop = () => {
      for (const child of children) {
        // On Windows the child is a shell: kill its whole tree (only the processes this script started).
        if (isWin && child.pid) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore" });
        else child.kill();
      }
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  } else {
    console.error("Uso: npm run dev:demo [-- reset|backup-check]");
    process.exit(1);
  }
  ```

- [ ] **Passo 6: Scripts e configuração**

  1. **`package.json`:**
     - apagar os scripts `demo`, `demo:seed` e `demo:reset`;
     - a seguir a `"dev:all": …`, acrescentar `"dev:demo": "node scripts/dev-demo.mjs",`.
  2. **`next.config.ts`:** trocar o comentário do `distDir` por `// npm run dev:demo builds into .next-demo so it can run next to npm run dev / dev:all.`.
  3. **`.gitignore`:** apagar estas duas linhas, porque o `.env.demo` deixa de existir:

     ```
     # Local demo env (npm run demo): fictitious, local-only values, no secrets.
     !.env.demo
     ```
  4. **`scripts/backup-roundtrip-check.ts`:**
     - trocar as duas primeiras linhas de comentário por:

       ```ts
       // Backup → change → restore round trip against the development demo database (ehs_demo) only.
       // Run: npm run dev:demo -- backup-check (development containers must be up: docker compose up -d)
       ```

     - em `main()`, trocar a primeira linha por estas duas:

       ```ts
         if (!isDemoMode()) throw new Error("Corra com: npm run dev:demo -- backup-check");
         if (env.APP_ENV === "production") throw new Error("O teste de backup só corre em desenvolvimento.");
       ```

- [ ] **Passo 7: Reescrever `docs/modo-demo.md`**

  ````markdown
  # Modo demo

  Qualquer utilizador pode ligar o **modo demo** no menu do utilizador (interruptor "Modo demo"). Em modo demo trabalha sobre dados fictícios — as fábricas **Demo Lisbon** e **Demo Porto**, com 12 meses de histórico — com a sua própria conta e o mesmo nível de perfil. Uma faixa âmbar no topo de todas as páginas e o prefixo "DEMO · " no título do separador lembram que está em modo demo. Nada do que se faz em modo demo toca nos dados reais.

  Desenho completo: `docs/superpowers/specs/2026-12-17-modo-demo-producao-design.md`.

  ## Utilização

  - **Ligar:** menu do utilizador → **Modo demo**. A página abre no dashboard da Demo Lisbon.
  - **Sair:** botão **Sair do modo demo** na faixa, ou o interruptor no menu. Terminar sessão também sai; um novo login começa sempre em modo normal.
  - **Perfis:** N0 e N1 ficam iguais (globais); N2 a N6 aplicam-se às duas fábricas demo. Uma conta sem perfil não pode ligar o modo demo.
  - **Apresentação e formação:** em modo demo, o menu tem **Iniciar apresentação** (todos) e **Iniciar formação** (N0, N1 e N3). Carregue em **Começar** na janela de boas-vindas.
  - **Dados partilhados:** toda a gente em modo demo vê os mesmos dados demo.
  - **Reiniciar:** menu → **Reiniciar demo** (qualquer utilizador em modo demo), e automaticamente todos os dias às 03:00 (Lisboa). Demora cerca de 45 s; durante esse tempo aparece a página "A demo está a ser reiniciada".
  - **Desligado em modo demo:** envio de email (fica no log como `demo_email_suppressed`), IA real (o assistente responde em modo simulado; tradução e extração de PDF desligadas), regeneração de QR, backup e reposição.

  ## Como funciona

  | Peça | Função |
  |---|---|
  | `app-demo`, `worker-demo` (`docker-compose.prod.yml`) | A mesma imagem da produção, arrancada por `scripts/demo-instance.mjs` com o ambiente demo: base `ehs_demo`, Redis base 1, buckets `ehs-demo-attachments`/`ehs-demo-backups`, sem chaves de email nem de IA. Se faltar alguma destas condições, o processo não arranca (`assertDemoInstanceSafe`). |
  | `proxy.ts` (produção) | Pedidos com o cookie assinado `maxsafety_demo`, válido para a sessão atual, são reencaminhados para `DEMO_UPSTREAM_URL` (`http://app-demo:3000`). Login, autenticação, `/api/demo-mode/*`, `/api/health/*` e manutenção ficam sempre na produção. |
  | Conta-sombra | Na base demo, cada pessoa tem uma conta com o id da conta real, criada no primeiro pedido e depois de cada reinício (`lib/demo-shadow-user.ts`). Não tem password. |
  | `migrate` (deploy) | `npm run db:demo:provision`: cria a base `ehs_demo` se faltar, aplica as migrações (recria a base se falharem) e carrega os dados demo se estiver vazia. Uma falha só deixa um aviso: o deploy da produção continua. |

  ## Desenvolvimento

  ```bash
  docker compose up -d postgres redis minio minio-init
  npm run dev          # ou npm run dev:all, na porta 3000
  npm run dev:demo     # instância demo na porta 3100 (cria/migra/carrega ehs_demo na primeira vez)
  ```

  Abra http://localhost:3000, entre, e ligue o **Modo demo** no menu.

  - `npm run dev:demo -- reset` reinicia a demo de desenvolvimento.
  - `npm run dev:demo -- backup-check` corre o teste de ida-e-volta do backup contra `ehs_demo`.

  ## Resolução de problemas

  | Problema | Solução |
  |---|---|
  | "O modo demo não está disponível neste momento" | O `app-demo` não responde: ver `docker compose -f docker-compose.prod.yml logs app-demo`. Em desenvolvimento, arrancar `npm run dev:demo`. |
  | O `app-demo` não arranca: `DEMO_MODE: …` no log | Uma das condições de isolamento falhou; o erro diz qual. Não contornar. |
  | "Termine sessão e volte a entrar para usar o modo demo" | A sessão é anterior a esta funcionalidade. Terminar sessão e entrar de novo. |
  | A base demo ficou estranha | Menu → **Reiniciar demo**, ou esperar pelo reinício das 03:00. |
  ````

- [ ] **Passo 8: Atualizar `AGENTS.md`**

  1. Na linha do `Locale via cookie`, apagar ` (with \`DEMO_MODE\`: cookie > "en"; see \`lib/i18n/pick-locale.ts\`)`.
  2. Substituir a linha que começa por `` - `DEMO_MODE=true` (only via `.env.demo`) `` por:

     ```markdown
     - Demo mode (docs/modo-demo.md): `DEMO_MODE=true` marks the demo instance (`app-demo`/`worker-demo`, started by `scripts/demo-instance.mjs`, or `npm run dev:demo`). `assertDemoInstanceSafe` refuses to start unless it uses `ehs_demo`, a Redis db other than 0, the demo buckets, no email/AI keys and the mock assistant. Production `proxy.ts` forwards requests carrying a valid `maxsafety_demo` cookie (signed, bound to the session's `authTime`) to `DEMO_UPSTREAM_URL`; the demo instance keeps a shadow account per user (same id as the real account, `lib/demo-shadow-user.ts`). Backup/restore is disabled in demo; emails are suppressed.
     ```

- [ ] **Passo 9: Correr a suite e verificar**

  ```bash
  npx vitest run
  npx tsc --noEmit -p .
  npx eslint lib/demo-mode.ts lib/i18n prisma/demo-seed.ts scripts/dev-demo.mjs scripts/backup-roundtrip-check.ts
  grep -rn "DEMO_ACCOUNTS\|DEMO_PASSWORD\|getDemoScriptForEmail\|NEXT_PUBLIC_DEMO_MODE\|isClientDemoMode\|demo-env.mjs\|demo-run.mjs\|docker-compose.demo" --include=*.ts --include=*.tsx --include=*.mjs --include=*.json --include=*.md . | grep -v node_modules | grep -v "docs/superpowers/"
  ```

  Esperado:
  - o Vitest só falha nos testes que já falhavam na linha de base;
  - o `tsc` fica dentro da linha de base;
  - o ESLint não dá erros;
  - o `grep` não encontra nada.

- [ ] **Passo 10: Experimentar em desenvolvimento**

  Terminal A: `npm run dev`. Terminal B: `npm run dev:demo`.

  Em http://localhost:3000, entrar com uma conta N0 de desenvolvimento e confirmar:
  1. menu → **Modo demo** → a página abre em `/app/demo-lis/dashboards`, com a faixa âmbar e o título "DEMO · …";
  2. a pirâmide tem dados;
  3. o terminal B mostra os pedidos;
  4. menu → **Iniciar apresentação** → aparece a janela de boas-vindas → **Começar** → o guião arranca;
  5. **Sair do modo demo** → volta a `/app` com os dados de desenvolvimento normais.

  Se algum ponto falhar, corrigir antes do commit.

- [ ] **Passo 11: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add -A ma-hse/lib/demo-mode.ts ma-hse/prisma/demo-seed.ts ma-hse/lib/i18n ma-hse/scripts ma-hse/package.json ma-hse/next.config.ts ma-hse/.gitignore ma-hse/docs/modo-demo.md ma-hse/AGENTS.md ma-hse/tests/unit/demo-mode.test.ts ma-hse/tests/unit/pick-locale.test.ts ma-hse/tests/unit/demo-data-generators.test.ts
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 11: Docker Compose

**Ficheiros:** alterar `docker-compose.prod.yml`. O `docker-compose.yml` de desenvolvimento já foi alterado na Tarefa 8.

- [ ] **Passo 1: `docker-compose.prod.yml`, buckets da demo**

  No `entrypoint` do `minio-init`, a seguir à linha `mc anonymous set none local/\"$${S3_BACKUP_BUCKET:-ehs-backups}\"`, acrescentar ` &&` ao fim dessa linha e estas linhas:

  ```yaml
      (mc mb -p local/ehs-demo-attachments || true) &&
      mc anonymous set none local/ehs-demo-attachments &&
      (mc mb -p local/ehs-demo-backups || true) &&
      mc anonymous set none local/ehs-demo-backups
  ```

- [ ] **Passo 2: `docker-compose.prod.yml`, encaminhamento e dependências**

  No serviço `app`:
  - em `environment`, acrescentar:

    ```yaml
          DEMO_UPSTREAM_URL: http://app-demo:3000
    ```

  - em `depends_on`, acrescentar:

    ```yaml
          # Started with the app on every deploy (up -d app worker); if it fails, production still starts.
          app-demo:
            condition: service_started
            required: false
    ```

  No serviço `worker`, em `depends_on`, acrescentar:

  ```yaml
        worker-demo:
          condition: service_started
          required: false
  ```

- [ ] **Passo 3: `docker-compose.prod.yml`, serviços demo**

  A seguir ao serviço `worker`, acrescentar:

  ```yaml
    # Demo mode (docs/modo-demo.md): same image as production, started with the demo environment
    # (ehs_demo, Redis db 1, demo buckets, no email or AI keys) by scripts/demo-instance.mjs.
    # DEMO_MODE here is a second layer: started without the wrapper, the process refuses to start.
    app-demo:
      image: ma-hse-app
      pull_policy: never
      restart: unless-stopped
      env_file:
        - ${APP_ENV_FILE:-.env.production}
      environment:
        DEMO_MODE: "true"
        S3_ACCESS_KEY: ${MINIO_ROOT_USER:?set MINIO_ROOT_USER in .env.production}
        S3_SECRET_KEY: ${MINIO_ROOT_PASSWORD:?set MINIO_ROOT_PASSWORD in .env.production}
      depends_on:
        postgres:
          condition: service_healthy
        redis:
          condition: service_healthy
        minio-init:
          condition: service_completed_successfully
      command: ["node", "scripts/demo-instance.mjs", "start"]
      healthcheck:
        test:
          [
            "CMD-SHELL",
            "node -e \"fetch('http://127.0.0.1:3000/api/health/live').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\"",
          ]
        interval: 30s
        timeout: 10s
        retries: 5

    worker-demo:
      image: ma-hse-worker
      pull_policy: never
      restart: unless-stopped
      env_file:
        - ${APP_ENV_FILE:-.env.production}
      environment:
        DEMO_MODE: "true"
        S3_ACCESS_KEY: ${MINIO_ROOT_USER:?set MINIO_ROOT_USER in .env.production}
        S3_SECRET_KEY: ${MINIO_ROOT_PASSWORD:?set MINIO_ROOT_PASSWORD in .env.production}
      depends_on:
        postgres:
          condition: service_healthy
        redis:
          condition: service_healthy
        minio-init:
          condition: service_completed_successfully
      command: ["node", "scripts/demo-instance.mjs", "worker"]
  ```

- [ ] **Passo 4: `docker-compose.prod.yml`, base demo no `migrate`**

  No `command` do serviço `migrate`, trocar o `"` final por:

  ```
   && (npm run db:demo:provision || echo 'AVISO: a base demo nao ficou pronta; ver o erro acima. A producao continua.')"
  ```

  A linha completa fica:

  ```yaml
      command: ["sh", "-lc", "npm run db:repair:pgvector-migration && npm run db:migrate:deploy && npm run db:repair:encoding -- --apply && (npm run db:catalogs:english -- --apply || echo 'AVISO: catalogos base em ingles falharam; ver o erro acima.') && (npm run db:demo:provision || echo 'AVISO: a base demo nao ficou pronta; ver o erro acima. A producao continua.')"]
  ```

- [ ] **Passo 5: Validar os ficheiros**

  ```bash
  docker compose -f docker-compose.prod.yml --env-file .env.production.example config --quiet && echo PROD_OK
  docker compose -f docker-compose.yml config --quiet && echo DEV_OK
  docker compose -f docker-compose.prod.yml --env-file .env.production.example config | grep -A3 "app-demo:" | head -20
  ```

  Esperado:
  - aparecem `PROD_OK` e `DEV_OK`;
  - o `depends_on` do `app` mostra o `app-demo` com `required: false`.

  Se o `config` recusar `required`, a versão local do Compose é anterior à 2.20. Anotar a versão e continuar; a Tarefa 13 confirma a do servidor.

- [ ] **Passo 6: Commit**

  ```bash
  git -C c:/PROJETOS/HSE add ma-hse/docker-compose.prod.yml
  git -C c:/PROJETOS/HSE commit -m "v.4.2.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
  ```

---

### Tarefa 12: Verificação completa com a imagem de produção (Docker Desktop)

**Ficheiros:** `.env.compose-test`, criado e apagado nesta tarefa. Nunca vai para o git: o `.gitignore` e o `.dockerignore` já excluem `.env.*`; confirmar com `git status`.

- [ ] **Passo 1: Criar a env de teste**

  1. Criar `.env.compose-test` **de raiz**, só com valores de teste. **Nunca copiar `.env.production.example`:** tem credenciais reais (SMTP e outras), e uma cópia poderia pôr a app de teste a enviar emails reais.
  2. Preencher com valores de teste (nada real):
     - `APP_PORT=3004`;
     - `APP_URL`, `NEXT_PUBLIC_APP_URL` e `NEXTAUTH_URL` iguais a `http://localhost:3004`;
     - `NEXTAUTH_SECRET` e `TOKEN_PEPPER` com 32 caracteres aleatórios;
     - `POSTGRES_PASSWORD=teste123`;
     - `DATABASE_URL=postgresql://ehs:teste123@postgres:5432/ehs?schema=public`;
     - `REDIS_URL=redis://redis:6379`;
     - `MINIO_ROOT_USER=minioteste` e `MINIO_ROOT_PASSWORD=minioteste123`;
     - `S3_ENDPOINT=http://minio:9000`;
     - `SMTP_GATEWAY_API_KEY`, `SMTP_GATEWAY_BASE_URL`, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` e `SMTP_FROM` vazios;
     - `N0_ADMIN_EMAIL=admin@teste.local` e `SEED_DEFAULT_PASSWORD=Teste2026!`;
     - qualquer outra variável que o `lib/env.ts` exija em produção, com um valor fictício.
  3. Se a imagem `minio/minio` (ou `minio/mc`) não puder ser descarregada, usar um ficheiro override local, fora do git, com uma imagem substituta (por exemplo `bitnamilegacy/minio`, que traz o `mc`).

- [ ] **Passo 2: Construir e arrancar, como o script de deploy**

  ```bash
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml build
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml --profile tasks run --rm migrate
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml up -d app worker
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml ps
  ```

  Esperado:
  - o `migrate` termina com "Base demo pronta.";
  - o `ps` mostra `app`, `worker`, `app-demo` e `worker-demo` a correr, **embora só `app worker` tenha sido pedido**.

- [ ] **Passo 3: Criar o N0 de teste e uma fábrica real com um N3**

  ```bash
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml exec app npm run admin:ensure-n0
  ```

  Em http://localhost:3004, entrar com `admin@teste.local` / `Teste2026!`. Na administração:
  - criar uma fábrica "Teste";
  - criar um utilizador N3 nessa fábrica.

- [ ] **Passo 4: Contagens da base real antes**

  ```bash
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml exec postgres psql -U ehs -d ehs -tAc "select (select count(*) from \"Plant\"), (select count(*) from \"User\"), (select count(*) from \"Communication\"), (select count(*) from \"Action\")"
  ```

  Anotar o resultado.

- [ ] **Passo 5: Percurso completo, com o utilizador ao browser**

  Pedir ao utilizador que faça estes passos e confirmar cada um:
  1. **Ativar (N0):** menu → **Modo demo**. Abre a Demo Lisbon, com a faixa e o título "DEMO · ".
  2. **Dados:** a pirâmide e os KPI têm dados.
  3. **Criar com anexo:** criar uma comunicação com uma fotografia.
  4. **Assistente:** abrir o assistente. A resposta é a simulada.
  5. **Guião:** menu → **Iniciar apresentação** → **Começar**. O guião avança.
  6. **Backup bloqueado:** abrir `/app/settings/backup`. Aparece "O backup e a reposição não estão disponíveis em modo demo."
  7. **Reiniciar:** menu → **Reiniciar demo** → confirmar. Aparece a página de espera e, ao fim de 1 a 2 minutos, volta à Demo Lisbon sem novo login. A comunicação criada no ponto 3 desapareceu.
  8. **Sair:** **Sair do modo demo**. Volta à fábrica "Teste", sem faixa.
  9. **N3:** terminar sessão, entrar com o N3 e ligar o modo demo. Vê a Demo Lisbon e a Demo Porto. No menu aparece **Iniciar formação**.
  10. **Login:** terminar sessão e entrar de novo. Está em modo normal.
  11. **Demo em baixo:** `docker compose -p mahse-test … stop app-demo`, depois ligar o modo demo. Aparece "O modo demo não está disponível neste momento"; **Voltar ao modo normal** funciona. Voltar a arrancar com `… start app-demo`.

- [ ] **Passo 6: Confirmar o isolamento**

  Repetir a consulta do Passo 4. Esperado: **os mesmos números**.

  Confirmar também que não saiu nenhum email:

  ```bash
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml logs app-demo worker-demo | grep -c demo_email_suppressed
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml logs app-demo | grep -i "DEMO_MODE:" || echo "sem erros de guarda"
  ```

  Confirmar ainda que a contagem de chaves da Redis db 0 e os buckets de produção não mudaram, e que os logs da instância demo trazem `demo: true`.

- [ ] **Passo 6b: Verificações acrescentadas pela revisão final (2026-12-18)**

  1. **Sessões só na produção:** com o modo demo ligado, `POST /api/auth/%63allback/credentials` através do `app` não devolve cookie de sessão. De dentro da rede (`exec app`, depois `curl` para `app-demo:3000/api/auth/callback/credentials`) também não.
  2. **Sair da demo:** pela faixa, pelo interruptor e pela página "indisponível", chega-se à página inicial do nível (N0 → `/app/settings`, N1 → `/app/corporate`, restantes → `/app/{fábrica}/dashboards`), nunca a um 404.
  3. **Pedidos pelo reencaminhamento, em modo demo:** mudar o idioma no perfil (ponto 7 da Tarefa 1); iniciar e reiniciar a formação; uma server action; um anexo com mais de 10 MB; um anexo SMAT perto de 50 MB.
  4. **Novo deploy:** fazer um segundo `build`, `run --rm migrate` e `up -d app worker`. Confirmar que:
     - o `app-demo` e o `worker-demo` são recriados com o novo ID de imagem (`docker inspect`);
     - as páginas demo não dão ChunkLoadError;
     - o `migrate` mostra "Os dados demo já existem.".
  5. **Falhas isoladas:**
     - com o `app-demo` parado ou avariado, o `app` arranca saudável;
     - uma falha forçada do provisionamento demo deixa o `migrate` terminar com 0;
     - uma falha nos buckets demo do `minio-init` não impede o `app` de arrancar.
  6. **Custo do reinício:** medir a duração e o pico de memória (`docker stats`) do reinício pelo botão (no `app-demo`) e do job noturno (no `worker-demo`, disparado uma vez). A duração tem de ficar bem abaixo de 300 s. Ajustar o `mem_limit: 1g` provisório dos dois contentores ao pico medido, com margem.
  7. **Segundo utilizador:** no mesmo browser, um segundo utilizador começa em modo normal.
  8. **Imagem:** tudo isto corre na imagem `node:22` do Dockerfile.
  9. **Desenvolvimento:** na mesma sessão, fazer o percurso de ponta a ponta em desenvolvimento que ficou adiado na Tarefa 10 (Passo 10): `npm run dev:demo`, com `APP_ENV=development` no `.env`.

- [ ] **Passo 7: Limpar (só os recursos de teste criados nesta tarefa)**

  ```bash
  docker compose -p mahse-test --env-file .env.compose-test -f docker-compose.prod.yml down -v
  ```

  Apagar `.env.compose-test`. Confirmar com `git -C c:/PROJETOS/HSE status` que não há nada de teste por guardar.

  Não há commit nesta tarefa. Se algo falhou, corrigir na tarefa respetiva, com um commit novo, e repetir esta tarefa.

---

### Tarefa 13: Entrada em produção

**Ficheiros:** nenhum.

- [ ] **Passo 1: Verificações no servidor (só leitura, com autorização do utilizador)**

  Pedir autorização ao utilizador para correr dois comandos só de leitura no servidor.

  O destino SSH (`utilizador@servidor`) é o mesmo dos deploys anteriores. Não fica escrito no repositório: definir `DESTINO_SSH` só na sessão (por exemplo, `export DESTINO_SSH=…`). Depois:

  ```bash
  ssh "$DESTINO_SSH" 'docker compose version; free -m | head -2'
  ```

  Esperado:
  - Docker Compose 2.20 ou superior;
  - pelo menos 1 GB em "available".

  Se o Compose for anterior à 2.20, **parar** e dizer ao utilizador que o Compose recusa o `docker-compose.prod.yml` inteiro (não conhece `required`). São precisas as duas partes:
  - retirar do `docker-compose.prod.yml` as entradas `app-demo` (no `depends_on` do `app`) e `worker-demo` (no `depends_on` do `worker`), as que têm `required: false`, num commit antes do deploy;
  - o administrador acrescentar `app-demo worker-demo` à linha `up -d` de `/usr/local/sbin/deploy-ma-hse`.

- [ ] **Passo 2: Entregar ao utilizador**

  Resumir os commits da funcionalidade (`git log --oneline main..correcoesluis`).

  O utilizador faz:
  - o push;
  - o PR e o merge;
  - o deploy, dentro do `tmux`: `tmux attach -t deploy`, depois `sudo /usr/local/sbin/deploy-ma-hse`.

  O primeiro deploy demora mais cerca de 1 minuto, porque o `migrate` cria e carrega a base demo.

- [ ] **Passo 3: Acompanhar e verificar (só leitura)**

  Com autorização, acompanhar o deploy como nos deploys anteriores: processos e passo atual por SSH, só de leitura. No fim, confirmar:

  ```bash
  curl -sS --ssl-no-revoke https://maxsafety.maportugal.com/api/health/ready
  ssh "$DESTINO_SSH" 'ps -eo lstart,args | grep -E "demo-instance.mjs (start|worker)" | grep -v grep'
  ```

  Esperado:
  - HTTP 200, com database, redis e storage `ok`;
  - os dois processos demo a correr, iniciados com o deploy.

  Pedir ao utilizador que, com a sua conta:
  - ligue o modo demo e veja a faixa e a Demo Lisbon;
  - saia do modo demo.

---

## Registo da Tarefa 1

- Data: 2026-12-18.
- Modo: a prova correu com uma compilação de produção (`next build`) e dois `next start`, nas portas 3000 e 3100. Com dois `next dev`, o segundo processo ficou sem memória.
- Pontos: 1 a 6 e 8 passaram; o 7 falhou com 403 em `assertSameOrigin`. O `Set-Cookie` em si funciona através do reencaminhamento.
- Cabeçalhos observados: o `host` passa a ser o do destino; o Next substitui o `x-forwarded-host` pelo `Host` de entrada.
- Decisão do utilizador: corrigir `assertSameOrigin` (Tarefa 1b, feita: aceita também a origem configurada da aplicação, sem confiar em `x-forwarded-host`). O ponto 7 volta a ser verificado na Tarefa 12.
