# Lote 7: investigação de P2-8 (tradução) e P2-2 (hidratação)

Data: 2026-12-11. Investigação sem alterações ao código. Feita na demo local (porta 3100), com o browser controlado por Playwright e leitura de código. Não tenho acesso à produção. Nas medições, os pedidos ao tradutor foram respondidos pelo próprio script, por isso nenhum texto saiu da máquina; a demo tem, de qualquer forma, `TRANSLATION_PROVIDER=disabled`.

## Resumo

| Tema | Conclusão | Severidade proposta |
|---|---|---|
| P2-8: fornecedor de tradução | Em produção o fornecedor é sempre externo: OpenAI por defeito, ou Anthropic. Recebe o texto visível de cada página aberta por qualquer utilizador, incluindo nomes, descrições de incidentes e notas, em todas as línguas. | **Sobe para P1** (dados pessoais enviados a um subcontratante externo; possivelmente dados de saúde) |
| P2-2: hidratação | **Reproduzido** um erro de hidratação por fuso horário (`/app/settings/backup`). O mesmo padrão existe em vários componentes e, em produção (contentor em UTC e `en-US`), vai disparar para quase todos os utilizadores. O aviso original de atributos não voltou a aparecer. | P2 |

## P2-8: que fornecedor recebe o quê

### Qual é o fornecedor em produção

- `lib/env.ts:72`: `TRANSLATION_PROVIDER` aceita `openai` (valor por defeito), `anthropic` ou `disabled`.
- `docs/deploy-master-data-translations-production.md:53`: o procedimento de produção exige `openai` ou `anthropic`.
- Memória do projeto (19/08/2026): o backfill de traduções em produção falhou por falta de quota da OpenAI. Nessa altura, portanto, o fornecedor era a OpenAI.
- **Não consigo confirmar o valor atual.** No servidor, este comando mostra só o fornecedor e os modelos, sem chaves:

  ```bash
  docker compose -f docker-compose.prod.yml exec -T app printenv TRANSLATION_PROVIDER OPENAI_TRANSLATION_MODEL ANTHROPIC_TRANSLATION_MODEL
  ```

  Se `TRANSLATION_PROVIDER` não aparecer, vale `openai`.

### Por onde sai o texto

1. **Tradutor no browser** (`components/layout/ui-language-runtime.tsx`, montado em `app/(secure)/app/layout.tsx:92` para todas as páginas autenticadas e **todas as línguas, incluindo pt e en**).
   - Percorre o DOM inteiro a cada alteração e envia para `/api/ui/translations` todos os textos entre 2 e 240 caracteres com letras: nós de texto, `placeholder`, `title` e `aria-label`.
   - A rota envia-os a `translateForViewer` (`lib/services/viewer-translation-service.ts:48`), que os entrega ao fornecedor.
   - Não há atalho quando o texto já está na língua de destino, por isso um utilizador português a ler texto português também o envia.
   - Ficam de fora apenas:
     - sub-árvores com `data-no-translate` (15 ficheiros, quase todos de interface: menu do utilizador, banner da demo, tour, chat do agente);
     - textos com mais de 240 caracteres;
     - textos com `@`, URLs e códigos curtos em maiúsculas.
2. **Tradução no servidor** de conteúdo de utilizador: títulos de ações (`actions/page.tsx:149`), local do S-EWO, SMAT, validação, e o painel de tradução automática do detalhe da comunicação (`lib/services/machine-translation.ts`, este por desenho).
3. **Cache:** fica só na memória do processo, sem limite (`globalThis.__viewerTranslationCache`). Perde-se a cada deploy ou reinício, e os mesmos textos voltam a ser enviados. Com conteúdo de utilizadores, cresce sem limite até ao reinício seguinte.

### Evidência (demo, utilizador N3, 1440 px)

- **Textos únicos enviados por página:**
  - Dashboards: 337
  - Comunicações: 238
  - S-EWO: 227
  - Admin: 231
  - Ações: 139
  - Detalhe de uma comunicação: 666
  - Settings N0: 217
- **Exemplos de dados de pessoas e de conteúdo introduzido, todos enviados:**
  - nomes de trabalhadores ("Ana Demo Silva", "Carla Exemplo Rocha");
  - nomes de utilizadores como responsáveis de ações ("Supervisor Demo Lisbon");
  - títulos de ações;
  - a descrição do incidente e as notas de validação, que estão dentro de `<textarea>` ("Oil spilled on the walkway next to press 2", "Reviewed by safety");
  - timestamps ISO, que são lixo inofensivo.
- **Saúde ocupacional:** a demo não tem trabalhadores registados. Pelo código (`occupational-health-manager.tsx`), a página mostra sem proteção o nome, o número, a nacionalidade, a função, a observação livre e o estado dos exames. São dados de saúde, uma categoria especial no RGPD (art. 9.º).
- **Os campos de formulário não são corrompidos.** Verifiquei-o com uma tradução simulada: o valor das `<textarea>` controladas pelo React não muda, e os `select` gravam ids. Mudam apenas o texto visível das opções e os `aria-label`.

### Decisão necessária (tua ou de quem trata da proteção de dados)

Enviar nomes, descrições de incidentes e, possivelmente, dados de saúde para a OpenAI ou a Anthropic está coberto pelo contrato de subcontratação (DPA) e pelos termos de retenção do fornecedor? Os trabalhadores e os utilizadores estão informados?

### Correções propostas

| # | Correção | Tamanho | Efeito |
|---|---|---|---|
| A | **Só configuração:** `TRANSLATION_PROVIDER=disabled` em produção. | S | Nada sai. A interface continua traduzida pelos dicionários fixos. Deixam de se traduzir os conteúdos dos utilizadores e as traduções automáticas novas de Plant Master Data. |
| B | **Restringir o tradutor do browser a texto de interface:** ignorar `textarea`, `option`, `input` e timestamps; marcar com `data-no-translate` as zonas com dados de utilizador (células das tabelas, formulários de detalhe, saúde ocupacional, competências, filas de validação, listas de utilizadores e de trabalhadores); limitar a cache do servidor (LRU). | M | O fornecedor deixa de receber dados pessoais pelo tradutor do browser. A tradução no servidor dos títulos e descrições mantém-se e é uma decisão de produto. |
| C | **A prazo:** passar os textos de interface que ainda estão fixos no código para os dicionários e retirar o tradutor do browser. O conteúdo dos utilizadores passa a ser traduzido só a pedido (o painel de tradução automática já existe). | L | Resolve também o custo de CPU de cada mutação (a parte de desempenho do P2-8). |

Recomendação: **A** já, se a resposta à decisão for "não" ou "não sei". Depois **B**. **C** quando houver tempo.

## P2-2: avisos de hidratação

### O que foi reproduzido

Com o browser num fuso diferente do servidor (teste com `Asia/Tokyo`), `/app/settings/backup` dá: *"Hydration failed because the server rendered text didn't match the client. As a result this tree will be regenerated on the client."*

A causa está em `components/feature/backup-manager.tsx:102`: `new Date(iso).toLocaleString(ui.dateLocale)` sem `timeZone`, num componente cliente renderizado no servidor.

### Porque é que vai acontecer em produção

- **Contentor:** `Dockerfile` usa `node:22-alpine` com `LANG=C.UTF-8` e sem `TZ`, por isso o servidor formata em **`en-US` e UTC**.
- **Utilizadores:** o browser está em `pt-PT` e no fuso de Lisboa (UTC+1 no verão). Nas fábricas de Itália, Polónia, Roménia, França e Alemanha, em UTC+1/+2 todo o ano.
- **Componentes cliente afetados** (renderizados no servidor):
  - **sem língua nem fuso:** `toLocaleString()` em `action-follow-up.tsx:173`, `competence-worker-profile.tsx:19,23`, `create-sewo-quick.tsx:1014`; números formatados sem língua (diferem a partir de 1000) em `communication-pyramid.tsx:35`, `corporate-plant-manager.tsx:122,159,167`, `safety-dashboard-kpi-groups.tsx:134,150,162`, `dashboard-visualization-studio.tsx:94`;
  - **com língua, mas sem fuso:** `backup-manager.tsx:102`, `occupational-health-manager.tsx:32`, `profile-alerts-panel.tsx:18`.
- **Porque não aparece na demo:** o servidor da demo corre neste PC (Node em `pt-PT`, Europe/Lisbon), igual a um browser português. A demo também não tem acompanhamentos de ações nem requisitos com data, por isso várias destas datas nem aparecem.

### O aviso original (atributos, intermitente)

O aviso visto na passagem de 11/12 apontava para `CreateActionQuick` (Ações) e `N0MasterDataManager` (Settings N0), com atributos diferentes.

**Não voltou a aparecer** em cerca de 165 carregamentos de página, em cinco variantes:
- igual à captura original;
- outro fuso horário;
- browser em `pt-PT`;
- tradução simulada;
- guia interativo ativo.

A explicação mais provável é um script externo ao React a mexer em atributos antes de a página acabar de hidratar: o driver.js do guia acrescenta `class` e `aria-*`, e o tradutor do browser altera `placeholder`, `title` e `aria-label`. **Não está confirmado.** A captura original truncou a mensagem antes do diff.

### Correções propostas

| # | Correção | Tamanho |
|---|---|---|
| D | **Formatador partilhado** `formatDateTime(valor, { locale, timeZone })` e `formatNumber(valor, locale)`, com língua e fuso sempre explícitos. As páginas de planta passam o fuso da planta (`Plant.timezone` já existe); as páginas globais usam UTC com a indicação "UTC", como já faz `group-safety-dashboard.tsx`. Aplicar aos componentes acima, com testes em fusos e línguas diferentes. | S–M |
| E | **Melhorar a captura do skill `polish-pass`:** guardar os argumentos das mensagens de hidratação (o diff), para que um aviso intermitente seja diagnosticável à primeira. Fora do repositório. | S |

## O que não verifiquei

- O valor real de `TRANSLATION_PROVIDER` em produção e os termos de retenção do fornecedor.
- Datas e números em páginas de produção reais. O caso da língua está provado pelo mecanismo e pelo código, mas a demo não tem os dados para o mostrar.
- Clientes iOS e Android reais.

## Evidência

Scripts e resultados na pasta temporária da sessão:
`C:\Users\l.santos\AppData\Local\Temp\claude\ac0567a4c67c60c7\4bd10280-b1e9-4507-b5d7-776c7be018d6\scratchpad\`
- `lote7-browser.mjs` e `lote7-out\lote7-{base,tz,locale,translated,tour}.json`: textos enviados por página e erros de hidratação por variante;
- `lote7-details.mjs`, `lote7-textarea.mjs`: detalhe de ação e de comunicação, e o teste da `<textarea>`.

## Correção B (implementada a 12/12, sem commit; falta a verificação no browser)

O tradutor do browser passa a recolher só texto de interface.

- **Regras gerais** (`components/layout/ui-language-runtime.tsx`): ignora tudo o que está dentro de `tbody`, `dd`, `textarea`, `option`, `svg` e `time`, além de `[data-no-translate]` e código. Ignora também timestamps ISO. Os atributos do próprio elemento continuam a ser traduzidos (o `placeholder` de uma `textarea`, o `aria-label` de um gráfico).
- **Bug corrigido:** o filtro antigo de SVG comparava `tagName` com `"SVG"`, mas nos elementos SVG o `tagName` vem em minúsculas, por isso os textos dos gráficos eram sempre enviados.
- **`data-no-translate`** nas zonas fora das tabelas com nomes ou texto de utilizadores:
  - rankings e legendas dos gráficos do painel;
  - filas de validação (comunicações e S-EWO);
  - detalhe da ação (descrição, corresponsáveis, anexos, histórico de acompanhamento);
  - detalhe da comunicação (anexos, títulos das ações ligadas);
  - alertas flutuantes de ações, comunicações e competências;
  - listas de trabalhadores (admin da planta e Settings N0);
  - perfil do trabalhador e painel da célula de competências;
  - resultados da base de conhecimento.
- **Cache do servidor** (`lib/services/viewer-translation-service.ts`): limite de 20 000 entradas; sai primeiro a menos usada.
- **Fica por fazer, porque são ficheiros do SCIE:** `fire-equipment-urgent-alert.tsx` mostra o título e o texto do alerta sem `data-no-translate`. O perfil do equipamento já fica coberto pela regra do `dd`.
- **O que se perde:** texto de interface escrito diretamente no código (não vem dos dicionários) dentro destas zonas deixa de ser traduzido automaticamente. O mesmo acontece aos nomes de departamentos nos rankings e às opções dos `select`. É a correção C que resolve isto.
- **Testes:** `tests/unit/ui-language-runtime.test.ts` e `tests/unit/viewer-translation-service.test.ts`.
- **Verificação no browser (14/12, demo, utilizador N3 e N0):** já não saem nomes de trabalhadores ou de utilizadores, descrições nem notas. Continuam a sair nomes de planta, códigos de registo, dados mestre e texto de interface.

  | Página | Textos enviados antes | Depois |
  |---|---|---|
  | Detalhe de uma comunicação | 666 | 50 |
  | Comunicações | 238 | 63 |
  | Ações | 139 | 48 |
  | Painel de segurança | 337 | 224 |
  | Admin da planta | 231 | 144 |
  | Settings N0 | 217 | 190 |

## Correção D (implementada a 14/12, sem commit)

**O que mudou**

- Novo `lib/format.ts`: `formatDate`, `formatDateTime` e `formatNumber`. Recebem sempre a língua e o fuso; não dependem do runtime.
  - As páginas de planta passam o fuso da planta (`Plant.timezone`).
  - As páginas sem planta usam UTC e mostram "UTC" ao lado (backup N0, alertas do perfil).
  - As datas sem hora (nascimento, admissão, exame, validade) formatam-se em UTC, que é como estão guardadas.
- Aplicado aos componentes da lista acima:
  - acompanhamento de ações, perfil do trabalhador nas competências, saúde ocupacional, S-EWO (data de revisão), backup e alertas do perfil;
  - números da pirâmide de comunicações, do gestor corporativo, dos gráficos do estúdio de dashboards e do backlog nos KPI.
- Testes novos: `tests/unit/format.test.ts` (5). Com o processo em UTC, Tóquio ou Nova Iorque, o resultado é o mesmo.

**Verificação**

- Vitest: 23 falhas, as mesmas da baseline. Numa das corridas houve falhas extra por timeout sob carga; passam isoladas.
- tsc: 103 erros, os mesmos da baseline, todos em testes. Nota: o `next-env.d.ts` gerado pela demo aponta para `.next-demo` e, com essa pasta truncada, o tsc só mostra erros de sintaxe. A contagem foi feita com uma configuração temporária que exclui `.next-demo`.
- ESLint limpo nos ficheiros alterados.
- Browser (demo, browser em `Asia/Tokyo`): **0 erros de hidratação** em 8 páginas:
  - `/app/settings/backup`, onde o erro tinha sido reproduzido;
  - perfil, painel de segurança, S-EWO, saúde ocupacional, lista e detalhe de ações, corporativo.

**Componentes cliente com o mesmo problema, fora da lista original (corrigidos a 14/12, sem commit)**

| Componente | O que tem | Para corrigir |
|---|---|---|
| `competence-cell-detail-panel.tsx:75,255,264,307,335` | `toLocaleString()` / `toLocaleDateString()` sem língua nem fuso | Passar língua e fuso a partir da matriz e do perfil do trabalhador |
| `lib/competence-cell-text.ts:16` | `toLocaleDateString(undefined, …)` no texto das células da matriz | Receber a língua (e UTC) como parâmetro |
| `sewo-validation-queue.tsx:35,48` | `toLocaleString(undefined, …)` / `toLocaleDateString()` | Passar língua e fuso; a página `/app/validation` (sem planta) usa UTC |
| `sewo-validation-history.tsx:19` | Com língua, sem fuso | Passar o fuso |
| `group-safety-days-board.tsx:110,115,147,151` | Números com `toLocaleString()` | Passar a língua |

Componentes de servidor só com problema de língua (sem risco de hidratação): `root-cause-top-five-card.tsx:28`, `safety-days-dashboard.tsx:74-120` e `app/(secure)/app/validation/page.tsx:41`.

**Como ficaram os 5 pontos**

- Matriz de competências e painel de detalhe:
  - `formatCompetenceCellText` e `computeCompetenceActionPrefill` recebem a língua; as datas de validade formatam-se em UTC com `formatMonthYear` (novo em `lib/format.ts`);
  - o painel recebe `locale` e `timeZone`: a data/hora da ocorrência usa o fuso da planta, e as datas sem hora usam UTC.
- Fila e histórico de validação S-EWO: recebem `timeZone`.
  - Na página da planta é o fuso da planta.
  - Em "todas as plantas" e em `/app/validation` é UTC, e a hora aparece com "UTC" ao lado.
  - A contagem da página `/app/validation` usa agora `formatNumber` (a linha 41 da nota acima).
- `group-safety-days-board.tsx`: números com a língua (`locale`, por defeito `en`).
  - **Nota:** este componente não é usado em nenhuma página; só o teste o importa. Fica como candidato para o lote 10 (código morto).
- Teste novo: `tests/unit/competence-cell-text.test.ts`. Com o processo em Nova Iorque e a língua `pl` espera "05.2026"; o código antigo dava "04/2026".
- Verificação: testes dos componentes tocados todos verdes, tsc 103 (baseline), ESLint limpo.

Continuam por corrigir, só com problema de língua: `root-cause-top-five-card.tsx:28` e `safety-days-dashboard.tsx:74-120` (componentes de servidor).
SCIE, só reportado: `fire-equipment-profile.tsx:41` (`new Date(value).toLocaleString()`) e `:372` (`toLocaleDateString()`), sem língua nem fuso.

## Correção C, fases C1 e C2 (implementadas a 14/12, sem commit)

A C ficou dividida em quatro fases. C1 e C2 não mudam comportamento: a interface passa a vir de dicionários fixos em vez de tradução automática. C3 e C4 mudam o que é traduzido e esperam uma decisão (ver abaixo).

| Fase | O quê | Estado |
|---|---|---|
| C1 | Completar `lib/ui-language.ts` em it/pl/de/ro/fr | Feita |
| C2 | Dicionários fixos it/pl/de/ro/fr (e PT onde faltava) para os módulos que usavam `translateStructured` e para os dicionários pequenos | Feita |
| C3 | Retirar `UiLanguageRuntime` e `/api/ui/translations` (tradutor do browser) | À espera de decisão |
| C4 | Conteúdo dos utilizadores e Master Data: traduzir só a pedido (painel existente) | À espera de decisão |

### C1

- `lib/ui-language.ts`: 970 linhas acrescentadas, nenhuma apagada. As chaves em falta nas secções shell, dashboard e competências de it/pl/de/ro/fr estão agora traduzidas. A secção `fireEquipment` (SCIE) não foi tocada.
- `lib/group-safety-ui.ts`: it/pl/de/ro/fr deixaram de ser `{ ...en, … }` e passaram a blocos completos tipados (`GroupSafetyLabels`), por isso o tsc obriga a ter todas as chaves.

### C2

- **Ficheiros novos, só de servidor:** `lib/services/actions-ui-translations.ts`, `communication-ui-translations.ts`, `sewo-ui-translations.ts` e `master-data-ui-translations.ts`. Contêm objetos completos tipados por língua.
- **Os getters deixam de chamar o fornecedor para a interface:** `actions-ui-localization.ts`, `communication-ui-localization.ts`, `sewo-ui-localization.ts` e `master-data-ui-localization.ts`.
  - Exceção: os grupos de causas raiz da S-EWO continuam com tradução automática. As análises guardam o texto mostrado (`rootCauseDetails[].label`), `create-sewo-quick.tsx` compara por esse texto e os painéis agrupam por ele. Mudar os textos dividiria os dados existentes.
- **Dicionários pequenos com as 7 línguas** (`Record<UiLocale, …>`): alertas, backup, importação de KPI, SMAT, menu do utilizador, sugestões de ações, formação e o `COPY` da saúde ocupacional.

### Erros que já existiam, corrigidos pelo caminho

- `lib/sewo-ui.ts`: a base EN de `cannotCloseWithOpenActions` estava em português.
- `actions-ui-localization.ts`: faltava a tradução PT de `detail.description`.
- `app/(secure)/app/corporate/plants/new/page.tsx`: o formulário de nova planta não recebia `labels` e aparecia em inglês em todas as línguas.
- `lib/master-data-ui.ts`: dois textos PT diziam "no Plant Master Data"; passaram a "no Master Data da Planta".
- `group-safety-dashboard.tsx:249`: a contagem de plantas usava `ui.plants.toLowerCase()`, o que dava "2 werke" em alemão. Usa agora `ui.kpiUnitPlants` (acrescentado a `GROUP_SAFETY_DASHBOARD_LABEL_KEYS`): "2 Werke", "2 zakładów", "2 plants".
- Também foram corrigidas várias traduções (por exemplo plurais polacos, "Mortal" em romeno, "5 x Dlaczego").

### Teste novo

`tests/unit/ui-dictionary-coverage.test.ts` (22 testes) verifica:

- que nenhum texto de `ui-language` em pt/it/pl/de/ro/fr fica igual ao inglês, salvo uma lista de exceções por chave (`fireEquipment` excluído);
- que os placeholders (`{count}`, …) coincidem em todas as línguas;
- que os 11 dicionários de módulo devolvem texto fixo em todas as línguas.

Confirmei que o teste apanha regressões (retirar `kpiOnTrack` em it, pôr o menu do utilizador it em inglês) e repus os ficheiros.

### Verificação

- **tsc:** 103 erros, todos em testes (a baseline).
- **ESLint:** `eslint .` dá 1 erro (SCIE, já existia) e 5 avisos (baseline).
- **Vitest completo:** 17 falhados de 1780. São as 15 falhas da baseline mais 2 timeouts de 5 s (`actions-table`, `public-report-route`) durante a corrida com a demo ligada; corridos isolados, os dois passam em menos de 1 s.
- **Browser (demo :3100, tradutor do browser desligado para ver só os dicionários)** em de/pl/ro/fr/it/pt:
  - percorri painel, ações (lista e detalhe), comunicações (lista e detalhe), S-EWO, SMAT, validação, saúde ocupacional, formação, administração, alertas e menu do utilizador; também o grupo N1, o backup e as definições N0 e o mobile em alemão;
  - tudo devolveu 200 sem erros na consola;
  - o único inglês que restou é Master Data ("Compressed air leak"), como esperado.
- **Uma falha passageira:** S-EWO em it deu 500 numa primeira corrida. Era Prisma P2028 em `ensureDefaultShifts` (`lib/services/shift-service.ts:5`), chamado em cada GET de `sewo/page.tsx:74`. Já existia e não tem relação com a C; nas duas repetições deu 200.

### O que continua a ir para o fornecedor (`translateForViewer`)

- Conteúdo dos utilizadores:
  - ações: títulos, descrições, atualizações, `whereText`;
  - comunicações: títulos das ações;
  - S-EWO: `howText` e `eventClassification`, e o PDF da S-EWO;
  - SMAT: observações;
  - validação: descrições.
- Master Data e catálogo: `communication-catalog-localization`, `localizeMasterDataRows` (áreas e postos) e os nomes de riscos profissionais.
- Grupos de causas raiz da S-EWO (ver a exceção acima).
- O tradutor do browser (`/api/ui/translations`).
- O painel de tradução a pedido, que é para manter.

### Decisão necessária para C3 e C4

1. **Conteúdo dos utilizadores e Master Data:** continuam a ser traduzidos automaticamente no servidor, ou passam a aparecer na língua original com o botão de tradução a pedido?
2. **Tradutor do browser:** retirar `UiLanguageRuntime` e `/api/ui/translations`? Depois da C1/C2 a interface já não precisa dele. O que ainda traduz é sobretudo conteúdo dos utilizadores, que é exatamente o que o P2-8 quer deixar de enviar.

**Decisão (14/12):**

1. O conteúdo dos utilizadores continua a ser traduzido no servidor.
2. A Master Data e o catálogo mantêm a tradução automática.

Por isso a C4 não leva alterações ao código. Falta decidir a C3 (tradutor do browser).

### Achados, não corrigidos

- **Causas raiz guardadas pelo texto:** proposta de corrigir comparando e agrupando pelo prefixo numérico ("1.1"), com migração dos dados existentes. Só depois disso podem passar a dicionário fixo.
- **Terminologia diferente** entre `communication-labels.ts` e `ui-language` em fr/it/pl/ro (por exemplo fr "Situation dangereuse"/"Quasi-accident" contra "Condition dangereuse"/"Presqu'accident").
- **`COUNTRY_OPTIONS_PT`:** a lista de nacionalidades da saúde ocupacional só existe em português.
- **`lib/helpers.ts`:** `formatCommunicationType` mistura etiquetas EN e PT.
- **Base EN de comunicações:** `IMPROVEMENT_ENVIRONMENT: "Ambiente"` (as etiquetas fixas sobrepõem-no, por isso não se vê).
- **A chave `plants`** da lista de etiquetas do grupo pode ter ficado sem uso.
- **`ensureDefaultShifts`:** abre uma transação em cada GET da página S-EWO.
- **SCIE, só reportado:** a secção `fireEquipment` de `ui-language.ts` tem textos iguais ao inglês (it 5, pl 4, de 4, ro 6, fr 11).

### Medição para a C3 (14/12, demo :3100)

**Método:** percorri 25 páginas (N3, N1 e N0) em en, de e fr com o tradutor do browser ativo. Intercetei `/api/ui/translations` e respondi com o próprio texto, por isso o fornecedor não foi chamado. Um texto enviado em de/fr igual ao que é enviado em en é algo que só o tradutor do browser pode mudar. Script: `scratchpad/lote7c3-measure.mjs`; resultado: `scratchpad/c3-measure/lote7c3-measure.json`.

**Resultado:**

- Em de, o tradutor enviou 994 textos únicos; 775 (78 %) já vinham traduzidos dos dicionários. Em fr foram 1000, dos quais 771 já traduzidos. Esses envios são inúteis: o fornecedor recebe-os uma vez por língua e por arranque do servidor (cache LRU em memória).
- Dos 219 textos de de que ficaram iguais ao inglês:
  - **Palavras iguais nas duas línguas, códigos, nomes de plantas, unidades e nomes de línguas.** Nada se perde (por exemplo Status, Detail, "Jan 2026", `sewo_DEMOLIS…`, "Demo Lisbon", MWh).
  - **Master Data que o servidor não localiza:**
    - definições N0: cerca de 110 itens (riscos profissionais, tipos de ato e de condição insegura, categorias);
    - painel corporativo: cerca de 20 (tipos de condição insegura, causas);
    - administração da planta: áreas e departamentos;
    - competências: nomes das competências;
    - validação: áreas.
    
    Hoje só o tradutor do browser os traduz. Retirá-lo contraria a decisão 2.
  - **Texto de interface ainda fixo em inglês no código (cerca de 20):**
    - `lib/services/monthly-input-layout.ts:6,186`: as secções dos inputs mensais (Core Inputs, Standard hours, Scope 1–3, Inbounds, Outbounds, Materials, Worked hours, Workers, Hours);
    - `lib/plant-training.ts:4-7`: as categorias de formação (Legal Requirement, Improving Safety, Safety Culture, Other);
    - `lib/services/sewo-validation-service.ts:238` e `sewo-service.ts:234,254`: o estado "Submitted";
    - `components/ui/app-surface.tsx:23`: "Info" por defeito.
  - **SCIE (só reportado):** os tipos de equipamento aparecem em português para todas as línguas, incluindo en: Extintor, Carretel, Detetor de fumo, Botão de alarme, Bloco de luz de emergência.
- **Não medido:** os formulários de criação (o botão "+" não foi encontrado pelo seletor) e os diálogos.
- **Erros vistos, sem relação com a C:**
  - a página SCIE de equipamentos tem um erro de hidratação em en e de (já existia, só reportado);
  - a KB corporativa faz um pedido que devolve 404 em en, de e fr (não investigado).

**Decisão C3 (14/12):** o tradutor do browser fica como está. A correção C termina nas fases C1 e C2. Ficam por fazer, como achados, os textos de interface fixos em inglês e a SCIE (listados acima).

## Decisão A (14/12): fornecedor de tradução em produção = Anthropic

- **O código não precisa de alterações:**
  - `TRANSLATION_PROVIDER=anthropic` já existe;
  - todas as traduções passam por `getTranslationProvider()`: tradutor do browser, conteúdo dos utilizadores, Master Data, deteção de língua e painel a pedido;
  - o fornecedor usa saídas estruturadas, fallback no servidor (`server-side-fallback-2026-07-01`, `fallbacks: "default"`) e trata recusas e respostas truncadas;
  - testes: 24 de 24 verdes (fornecedor Anthropic, tradução para o utilizador, Master Data, tradução a pedido).
- **A fazer no servidor, por quem gere a produção:**
  1. Em `.env.production`, `TRANSLATION_PROVIDER=anthropic` e `ANTHROPIC_API_KEY` preenchida. `ANTHROPIC_TRANSLATION_MODEL` é opcional; vazio usa `ANTHROPIC_MODEL` (por defeito `claude-sonnet-5-5`).
  2. A `app` e o `worker` precisam de saída HTTPS para `api.anthropic.com`. Sem acesso, as traduções falham sem erro visível e mostra-se o texto original.
  3. Novo deploy, para os contentores lerem as variáveis (`env_file` em `docker-compose.prod.yml`).
- **Privacidade:** a decisão aceita que o conteúdo dos utilizadores traduzido no servidor (títulos, descrições, observações) e o texto que o tradutor do browser recolhe (limitado pela correção B) sejam enviados à Anthropic.
- **Documentação e template corrigidos a 14/12 (pedido do utilizador, sem commit):**
  - **`.env.production.example`:** tinha as chaves erradas desde a v.3.0.2.
    - `TRASNLATION_PROVIDER=ANTHROPIC` passou a `TRANSLATION_PROVIDER=anthropic`. A app ignorava o nome errado e ficava na OpenAI; corrigido só o nome, o valor em maiúsculas impediria o arranque, porque `lib/env.ts:140` valida no arranque.
    - `ANTROPHIC_MODEL` passou a `ANTHROPIC_MODEL`.
    - Retirado um `ANTHROPIC_TRANSLATION_MODEL` repetido (mesmo valor). O template já indicava `claude-haiku-5-5` para as traduções; com o Haiku 5.5, `fallbacks: "default"` não dá erro, só não há modelo alternativo.
    - `AGENT_PROVIDER` repetido: o utilizador confirmou `anthropic` (14/12). Retirada a primeira linha; fica a que está junto de `AGENT_ENABLED` e `AGENT_MOCK_MODE`. `AGENT_PROVIDER` também foi acrescentada à lista do `DEPLOY.md`.
  - **`DEPLOY.md`:**
    - `TRANSLATION_PROVIDER` e `ANTHROPIC_TRANSLATION_MODEL` acrescentadas à lista de variáveis;
    - aviso sobre o valor em minúsculas e sobre as chaves erradas nos `.env.production` copiados do template antigo.
  - **`docs/deploy-master-data-translations-production.md`:**
    - **Secção 2:** as variáveis obrigatórias dependem do fornecedor, e o valor tem de estar em minúsculas (`-cnotin`). Testado com ficheiros falsos: maiúsculas → erro; anthropic → pede `ANTHROPIC_API_KEY`; openai → pede as duas da OpenAI.
    - **Secção 5:** novo teste da Anthropic com o SDK, que mostra só o estado e o tipo de erro. Testado aqui com uma chave falsa (`401 AuthenticationError`) e uma porta fechada (`connection`).
    - **Secção 7:** a verificação dos logs passou a valer para os dois fornecedores.
- **Para o servidor:** se o `.env.production` foi copiado do template, tem as mesmas chaves erradas. Nesse caso a produção está a usar a OpenAI, e isso explica as traduções falhadas por falta de quota.

## Correção E (14/12, fora do repositório)

- **`~/.claude/skills/polish-pass/scripts/capture.mjs`:**
  - as mensagens de hidratação (consola e erros da página) passam a ser guardadas inteiras, até 20 000 caracteres, incluindo os argumentos `%s` do React;
  - os query strings dos links são removidos;
  - ficam em `results.json` (`hydration`) e no fim do `summary.md`.
- **`SKILL.md`:** atualizada com uma linha.
- **Testado:**
  - página sintética: o diff ficou inteiro e o token do link foi removido;
  - página real da demo: a mensagem do React tem 2079 caracteres e o diff está no fim; o corte antigo nos 300 caracteres perdia-o sempre.
- **Achado SCIE (só reportado):** a hidratação falhada em `/app/[plant]/fire-equipment` vem de `lib/fire-compliance-cell-text.ts:10`, `new Date(value).toLocaleDateString()` sem língua nem fuso. O servidor deu "Overdue since 23/10/2026" e o browser "10/23/2026". A correção seria a mesma da D (`formatDate` de `lib/format.ts` com a língua e o fuso da planta).
