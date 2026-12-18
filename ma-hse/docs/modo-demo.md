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
| `proxy.ts` (produção) | Pedidos com o cookie assinado `maxsafety_demo`, válido para a sessão atual, são reencaminhados para `DEMO_UPSTREAM_URL` (`http://app-demo:3000`). Ficam sempre na produção: `/login`, o início de sessão (`/api/auth/signin/*` e `/api/auth/callback/*`), `/api/demo-mode/*`, `/demo-mode/*`, `/api/health/*` e `/maintenance`. As regras comparam o caminho já descodificado (`%63allback` conta como `callback`). O resto do next-auth (`/api/auth/session`, `csrf`, `signout`) segue para a demo, para o cliente ver os perfis demo. |
| `proxy.ts` (`app-demo`) | Não reencaminha nada. Responde 404 a `/api/auth/signin/*`, `/api/auth/callback/*` e `/api/admin/backup/*`, mesmo com o caminho codificado. Durante um reinício só deixa passar o estado, o próprio reinício, `/api/health/*` e a página de espera. |
| Conta-sombra | Na base demo, cada pessoa tem uma conta com o id da conta real, criada no primeiro pedido e depois de cada reinício (`lib/demo-shadow-user.ts`). Não tem password: se alguém lhe definir uma na demo, é apagada na sincronização seguinte. O `app-demo` nunca inicia sessões (o callback `signIn` do next-auth recusa sempre com `DEMO_MODE`), porque partilha o `NEXTAUTH_SECRET` com a produção. |
| `migrate` (deploy) | `npm run db:demo:provision`: cria a base `ehs_demo` se faltar, aplica as migrações (recria a base se falharem) e carrega os dados demo se estiver vazia. Uma falha, ou mais de 15 minutos (`timeout 900`), só deixa um aviso: o deploy da produção continua. |
| `minio-init` | Cria também os buckets demo. Uma falha nesses passos só deixa um aviso: o `app` espera que o `minio-init` termine com sucesso, e isso depende só dos buckets da produção. |
| Memória | `app-demo` e `worker-demo` têm `mem_limit: 1g`, porque o seed do reinício corre dentro deles. Valor provisório, a calibrar com `docker stats` durante um reinício. |

### Manutenção (reposição de backup)

Durante uma reposição na produção, a manutenção bloqueia `/app/*` e `/api/plants/*` para toda a gente, incluindo quem está em modo demo. Os outros pedidos de quem está em modo demo (por exemplo `/api/auth/session` ou as páginas públicas) continuam a chegar ao `app-demo`. Isto é intencional: a demo tem base, Redis e buckets próprios, que a reposição não toca. No fim da reposição as sessões antigas caem e o cookie demo deixa de ser válido.

### Comandos dentro dos contentores demo

O ambiente demo (base `ehs_demo`, Redis 1, buckets demo) só existe no processo que o `scripts/demo-instance.mjs` arranca. Um `docker compose exec app-demo …` ou `exec worker-demo …` corre com o ambiente **da produção** (o do `env_file`): por exemplo, `docker compose exec app-demo npx prisma migrate deploy` migraria a base `ehs`, não a `ehs_demo`. Para a base demo usar sempre os caminhos próprios, que derivam o ambiente demo do da produção: o script de criação (`docker compose --env-file .env.production -f docker-compose.prod.yml --profile tasks run --rm migrate npm run db:demo:provision`) ou o botão **Reiniciar demo**. Os serviços `app-demo` e `worker-demo` só devem correr o `scripts/demo-instance.mjs` (`start` e `worker`).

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
| A base demo ficou estranha | Menu → **Reiniciar demo**, ou esperar pelo reinício das 03:00. Uma demo com dados em falta (por exemplo, depois de um reinício que falhou) repara-se assim, e não com um deploy: o deploy só carrega os dados se a base estiver vazia. |
