# Lote 9: desempenho (14/12/2026, sem commit)

Itens do relatório: P2-9, P2-10, P2-11, P2-13 (S) e P2-8 (M) implementados. A P2-12 (M) ficou por decidir aqui e foi implementada depois, com o lote 10 (ver `lote10-consistencia.md`).

## P2-9: traduções em paralelo nas páginas de ações

- `actions/page.tsx`: as 6 leituras independentes correm num só `Promise.all`:
  - os dicionários de comunicações e de ações;
  - os títulos traduzidos;
  - os dois `localizeMasterDataRows`;
  - o `whereText` traduzido.
- `actions/[id]/page.tsx`: o dicionário de ações, as 3 traduções da ação e a tradução das atualizações correm em paralelo.
- Quando a cache de tradução não tem as chaves, a página espera pela chamada mais lenta, e não pela soma de todas.

## P2-10: consultas do painel de segurança em paralelo

`dashboards/page.tsx`:
- Os parâmetros de módulos carregam junto com os departamentos.
- A cobertura de competências, a cobertura SCIE, o histórico de KPI e a transação principal correm num só `Promise.all`. A transação é um `PrismaPromise`, por isso a ordem das consultas dentro dela não muda.
- As localizações de postos e a configuração de dias sem acidentes também correm em paralelo.
- O teste `dashboard-department-page.test.ts` falhava na baseline (8/8) porque o mock do Prisma não tinha os modelos do histórico de KPI. O mock foi completado e os 8 testes passam. Servem agora de verificação desta página: contagens e séries por departamento.

## P2-11: sessão e planta lidas uma vez por pedido

- `lib/auth/session.ts`: novo `getRequestSession = cache(getServerAuthSession)`.
  - Usado nos dois layouts, no template da planta e em 20 páginas (23 ficheiros).
  - Antes, cada navegação para uma página de planta lia a sessão 4 vezes. Cada leitura faz uma transação de 2 consultas, o que dava 8 consultas. Agora é 1 leitura.
  - Route handlers e server actions continuam com `getServerAuthSession`, que lê sempre de novo. Assim, uma ação que altere o utilizador não vê uma sessão antiga.
- `lib/plant-by-code.ts`: novo `getPlantByCode` (com `cache`) e `getPlantByCodeOrThrow`.
  - Usados em 11 páginas de planta.
  - O layout da planta lê a planta pela mesma função e o parâmetro de módulos da planta em paralelo, pelo código da planta. Antes era um `include`.
  - Não tocados: as páginas SCIE (`fire-equipment/**`) e as duas páginas que pedem a planta com outra forma (`monthly-inputs`, `environment-dashboard`).
- Fora de uma renderização React (testes, route handlers), o `cache` não memoriza, e o comportamento é o de antes.

## P2-13: mascote

- `max-mascot.tsx`: `sizes` por variante (launcher 88px, header 40px, avatar 22px) e sem `preload`.
- O srcset passa a oferecer 32w/48w/64w/96w… em vez de só 1080w/2048w. O avatar pede ~48 px em ecrãs 2×.
- Não foi criado um PNG pequeno: a otimização de imagens do Next está ativa (com `sharp`). O PNG original só é lido no servidor, uma vez por largura, e fica em cache.
- Teste novo: `tests/unit/max-mascot.test.ts` (3).

## P2-8: tradutor de DOM incremental

**Problema maior do que o descrito no relatório:**
- O tradutor reescrevia sempre os atributos traduzidos (`setAttribute`), mesmo com o mesmo valor.
- Cada escrita é uma mutação. O `MutationObserver` agendava então outra varredura completa da página (TreeWalker sobre todo o `body` e `querySelectorAll("*")`).
- Resultado: em qualquer página com um placeholder, title ou aria-label traduzível, a página era varrida inteira a cada ~150 ms, enquanto estivesse aberta.
- No teste: 56 chamadas a `setAttribute` em 2 s com a página parada.

**Agora:**
- Só escreve o que difere.
- A primeira passagem cobre a página. Depois só são varridos os nós adicionados ou editados, e uma mudança de atributo só reverifica esse elemento.
- As mudanças em 150 ms partilham uma passagem. Uma página que não pára de mudar continua a ter uma passagem a cada 150 ms (sem adiamento indefinido).
- Mudanças que chegam enquanto um pedido de tradução está em curso ficam guardadas e têm a sua passagem a seguir. Antes perdiam-se, e só eram traduzidas por causa do ciclo acima.
- As regras de privacidade da correção B ficam iguais.

**Testes:** `tests/unit/ui-language-runtime.test.ts` ganhou 3 testes:
- fica quieto depois de traduzir;
- só varre o que mudou;
- não perde mudanças durante um pedido.

Os dois primeiros falham no código antigo.

## Verificação

**Checks automáticos**
- tsc: 103 erros, os mesmos da baseline, todos em testes.
- ESLint limpo em todos os ficheiros alterados.
- Vitest completo: 19 falhas.
  - 15 são da baseline: eram 23, menos as 8 do `dashboard-department-page` que agora passam.
  - As outras 4 são timeouts de 5 s sob carga (`actions-table`, `incident-knowledge-pdf-service`, `public-report-route`, `safety-dashboard-kpi-groups`). Isoladas passam (21/21).

**Browser (demo, N3 demo-lis, N1, N0)**
- 200, sem error boundary e sem erros de consola em:
  - dashboards, ações, detalhe de ação, comunicações, detalhe de comunicação, S-EWO, SMAT;
  - competências (vista geral e matriz), perfil do trabalhador, saúde ocupacional, validação, admin, inputs mensais, ambiente;
  - perfil e alertas;
  - corporativo, validação N1 e dashboard da planta visto por N1;
  - settings e backup N0.
- O menu da planta tem os mesmos 14 links em todas as páginas da planta. Os parâmetros de módulos continuam a ser lidos.
- Números do painel de segurança iguais aos da captura do lote 8: lesões 3, SIF/PSIF 0/0, 28 ações em atraso (144 abertas), 66 dias sem acidentes (recorde 201, desde 2026-10-09), 358 comunicações.
- Mascote: `sizes="88px"`, `loading="lazy"`, sem `<link rel=preload>`, e o browser pediu `w=96`.
- Tradutor (com tradução falsa local):
  - traduziu a página de ações;
  - depois, em 3 s parado: **0 mutações e 0 pedidos**.
- Visto à parte: na base de conhecimento corporativa, o PDF de um documento dá 404 (`/api/plants/demo-lis/incident-knowledge/<id>/file`). A rota não foi tocada; parece ser um documento da demo sem o ficheiro no armazenamento.
- A demo foi parada uma vez pelo vigilante de memória (menos de 6 GB livres). Reiniciei com a cache `.next-demo` limpa e terminei as páginas em falta. No fim: demo parada, contentores demo parados, `.next-demo` apagada. Os contentores `ma-hse-app-1` e `ma-hse-worker-1` não foram tocados.

## P2-12: análise (implementada depois, ver `lote10-consistencia.md`)

**Medição:** `lib/ui-language.ts` ocupa ~225 KB minificado (~54 KB gzip).

**Problema encontrado:** retirá-lo dos dashboards, como propunha o relatório, **não reduz nada**, porque o dicionário inteiro já está no bundle partilhado de todas as páginas seguras:
- `components/onboarding/onboarding-i18n.ts` importa `getUiDictionary`, só para os títulos dos módulos no tour;
- esse módulo é usado pelo `OnboardingProvider`, que está no layout seguro;
- `normalizeUiLocale` faz `locale in UI_DICTIONARY`. Qualquer módulo que importe só esta função (`safety-dashboard-layout.ts`, `communication-labels.ts`) arrasta o dicionário.

**Para o tirar do cliente seria preciso:**
1. `normalizeUiLocale` num módulo pequeno, com a lista de línguas.
2. Onboarding: os títulos dos módulos vindos do servidor (props do layout) ou de um módulo pequeno só com os títulos.
3. Dashboards:
   - tirar o `getUiDictionary("en")` por defeito em `corporate-plant-manager`, `dashboard-visualization-studio`, `environment-dashboard-board` e `repeatability-alert-editor` (os chamadores já passam `labels`);
   - `safety-communication-pyramid` e `group-safety-dashboard` passam a receber as labels por props;
   - o `corporate/error.tsx` passa a usar `GROUP_SAFETY_LABELS` (~4 KB gzip);
   - `DASHBOARD_LANGUAGES` num módulo próprio.
4. Testes de onboarding, pirâmide, group safety e estúdio.

Tamanho real: M/L, e toca no tour de onboarding. Ganho: ~54 KB gzip e ~225 KB de JS a analisar em cada página segura.
