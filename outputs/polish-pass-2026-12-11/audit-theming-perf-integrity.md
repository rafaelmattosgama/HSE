# Auditoria: tema, performance e integridade da implementação (ma-hse)

Data: 2026-12-11. Âmbito: leitura de código apenas. Não se correu a app, os testes nem o build. Não se alterou nenhum ficheiro em `c:\HSE\ma-hse`.
Método: leitura de `app/globals.css`, `components/ui`, `components/layout`, `components/feature`, das páginas em `app/(secure)/app/**` e `app/(auth)/login`, e de `lib/ui-language.ts` e `lib/master-data-ui.ts`, mais contagens com grep e com dois scripts de leitura (classificação das classes de paleta Tailwind face aos remapeamentos de `globals.css`, e strings literais em JSX). Os contrastes foram calculados com a fórmula WCAG sobre os hex finais do CSS. Para as cores da paleta Tailwind v4 (OKLCH) usaram-se hex aproximados; a margem de erro é de cerca de ±0,1.

## Pontuações

| Dimensão | Nota | Justificação (1 linha) |
|---|---|---|
| 1. Tema | **2/4** | Há tokens semânticos e o tema black funciona na maior parte dos ecrãs, mas através de uma camada de 42 blocos `!important` que remapeia classes da paleta; essa camada estraga os chips de estado e as mensagens de erro no tema **normal**, deixa por mapear 373 usos e não cobre o login nem os estados `hover:`. |
| 2. Performance (código) | **2/4** | As bibliotecas pesadas (exceljs, pdfkit, pdfjs, sharp, SDKs de IA) só correm no servidor e não há biblioteca de gráficos. Por outro lado: um tradutor de DOM em runtime varre a página inteira em cada commit; há traduções por LLM sequenciais no render; as listas não têm paginação; a sessão é lida 3× por navegação sem `cache()`; um dicionário de 254 KB vai para o cliente. |
| 3. Integridade / deriva do design system | **2/4** | O `Button`/`AppHero`/`AppKpiCard` é bastante usado (198 usos de `<Button>`). Em contrapartida: `Card` nunca é usado, `Badge` é usado num só ficheiro, há 16 modais ad hoc, mais de 10 mapas de estado→cor, duas pirâmides com paletas diferentes, 5 mecanismos de i18n e cerca de 185 strings fixas em EN, pt-PT e pt-BR. |

**Contagem por severidade (24 achados):** P0: 0 · P1: 4 · P2: 15 · P3: 5

IDs: **T** = tema, **D** = desempenho, **I** = integridade. A severidade (P0–P3) é dada pelo cabeçalho da secção onde cada achado está.

---

## Números de referência

### Tema: contagens
- **Classes arbitrárias com hex** (`text-[#…]`, `bg-[#…]`, incluindo gradientes): **34** no total, das quais **30 em `app/(auth)/login/page.tsx`**. Restantes: `safety-days-dashboard.tsx`, `plant-monthly-inputs-form.tsx`, `group-safety-days-board.tsx`, `environment-dashboard-board.tsx` (1 cada).
- **Literais hex em TSX** (props SVG, `style`, constantes): login 23, `environment-dashboard-board.tsx` 21, `body-zone-picker.tsx` 19, `communication-pyramid.tsx` 7, `qr-token-manager.tsx` 6 (janela de impressão, aceitável), `onboarding-tour.tsx` 1.
- **Valores arbitrários `[var(--…)]`:** 83 em 30 ficheiros, porque o `@theme` só expõe `background`/`foreground` (ver T5).
- **Classes de paleta Tailwind** (bg/text/border/ring/…): 3 074 usos ao todo. 2 505 são remapeados nos dois temas por `globals.css`, 196 só no black e **373 não são remapeados (219 deles "só claro")**. "Só claro" significa um fundo ou borda de tom ≤200, ou um texto de tom ≥700, sem remapeamento.

| Área | Ficheiros | Remap. ambos | Remap. só black | **Sem remap.** | **…só claro** |
|---|---|---|---|---|---|
| components/feature | 87 | 2 187 | 173 | **318** | **189** |
| components/layout | 8 | 35 | 3 | 19 | 13 |
| app/(secure)/app/[plant] | 12 | 168 | 6 | 12 | 4 |
| components/onboarding | 3 | 25 | 1 | 11 | 6 |
| components/ui | 5 | 24 | 0 | 5 | 2 |
| app/(secure)/app/corporate | 5 | 25 | 4 | 3 | 3 |
| app/(secure)/app/settings | 2 | 17 | 0 | 2 | 2 |
| app/(auth) | 1 | 8 | 1 | 2 | 0 (mas 30 hex arbitrários) |

Ficheiros piores (sem remapeamento "só claro" / total sem remapeamento): `master-data-manager.tsx` 16/16, `plant-monthly-inputs-form.tsx` 16/23, `incident-knowledge-workspace.tsx` 15/27, `create-sewo-quick.tsx` 12/15, `internal-agent-chat.tsx` 10/17, `n0-master-data-manager.tsx` 10/10, `group-safety-dashboard.tsx` 8/12, `components/layout/user-menu.tsx` 8/9, `environment-dashboard-board.tsx` 7/27, `safety-days-dashboard.tsx` 7/16.
Classes mais frequentes sem remapeamento: `hover:bg-slate-50` (27), `hover:text-slate-900` (18), `text-rose-600` (16), `hover:text-red-900` (16), `text-amber-800` (15), `border-red-200` (13), `text-amber-950` (9).

### Performance: os 10 maiores `.tsx` (linhas / bytes)
| # | Ficheiro | Linhas | Bytes | Cliente? |
|---|---|---|---|---|
| 1 | components/feature/create-sewo-quick.tsx | 1 862 | 90 109 | sim |
| 2 | app/(secure)/app/[plant]/dashboards/page.tsx | 1 397 | 61 340 | não (servidor) |
| 3 | components/feature/environment-dashboard-board.tsx | 1 354 | 56 104 | sim |
| 4 | components/feature/plant-monthly-inputs-form.tsx | 1 095 | 52 241 | sim |
| 5 | components/feature/n0-master-data-manager.tsx | 999 | — | sim |
| 6 | components/feature/dashboard-visualization-studio.tsx | 782 | — | sim |
| 7 | components/feature/corporate-plant-manager.tsx | 737 | — | sim |
| 8 | components/feature/master-data-manager.tsx | 712 | — | sim |
| 9 | components/feature/incident-knowledge-workspace.tsx | 649 | 70 712 (uma linha com 3 166 caracteres) | sim |
| 10 | components/feature/communication-detail-editor.tsx | 599 | — | sim |

Nota: `occupational-health-manager.tsx` tem apenas 40 linhas mas 20,9 KB, com uma linha de **10 303 caracteres** (código "minificado" à mão). 102 dos 156 `.tsx` são `"use client"`. A única página `"use client"` é `app/(auth)/login/page.tsx`.

---

## Achados

### P1

#### T1. Override global estraga os chips de estado e as mensagens de erro no tema **normal** (por defeito) [sistémico, 43 usos em 25 ficheiros]
- **Onde:** `app/globals.css:547-557` (`html[data-theme] .text-red-700`, `.text-amber-700 → #d7a92e`, `.text-rose-700 → #fb7185`). O seletor `html[data-theme]` coincide também com o tema normal, porque `app/layout.tsx:37` define sempre `data-theme="normal"|"black"` (`lib/theme.ts:11`). Consumidores principais: `lib/helpers.ts:89,103,106` (chips "Em curso"/"Aberta" das tabelas de Ações e Comunicações e dos planos corporativos), `components/feature/competence-matrix-manager.tsx:54` (EXPIRING), `components/feature/fire-equipment-list.tsx:30` e `fire-equipment-profile.tsx:46` (**SCIE: só reportar**), e mensagens de erro/aviso como `action-follow-up.tsx:246` (`role="alert"`), `actions-table.tsx:353`, `communication-detail-editor.tsx:378`, `user-manager.tsx:353`, `repeatability-alert-modal.tsx:137`, `competence-urgent-alert.tsx:178`, `safety-days-dashboard.tsx:106`.
- **Evidência:** as outras regras de cor usam `[data-theme="black"]`; estas três usam `[data-theme]`. Contrastes no tema normal: âmbar sobre `bg-amber-100` **1,96:1** (o Tailwind original dava 4,51:1); rosa sobre `bg-rose-100` **2,24:1** (original 5,24:1); rosa sobre branco 2,69:1; `text-red-700` sobre `bg-red-100` passa a 4,27:1, o que reprova em `text-xs`.
- **Impacto:** falha WCAG AA 1.4.3 no estado mais visto da app ("Aberta/Em curso") e nas mensagens de erro, para todos os utilizadores no tema por defeito.
- **Correção proposta (S):** mudar as três regras para `html[data-theme="black"]`. Depois, rever o `text-red-700` no black com o token `--danger`.

#### T2. Tema black: texto branco sobre preenchimentos azul-claro em botões primários e bolhas de chat [sistémico, 15 instâncias]
- **Onde:** `globals.css:641-643` (`.bg-teal-700 → --brand-700`) e `globals.css:649-651` (`.bg-slate-900 → --brand-800`); no black estes tokens valem `#7fa3ff`/`#9ab6ff` (`globals.css:337-338`). Instâncias: `dashboards/page.tsx:1287` e `environment-dashboard/page.tsx:278` (botão "Aplicar"), `corporate/error.tsx:10`, `[plant]/dashboards/error.tsx:12`, `group-safety-dashboard.tsx:34,59`, `settings-scope-navigation.tsx:17`, `create-sewo-quick.tsx:361`, `internal-agent-chat.tsx:373` (mensagens do próprio utilizador), `theme-toggle.tsx:39`, e os CTAs `bg-[var(--brand-700)] text-white` em `action-floating-alert.tsx:122`, `competence-urgent-alert.tsx:146`, `safety-communication-floating-alert.tsx:126`, `sewo-approval-floating-alert.tsx:126` e `fire-equipment-urgent-alert.tsx:145` (**SCIE: só reportar**).
- **Evidência:** `#f8fbff` sobre `#9ab6ff` dá **1,93:1**; sobre `#7fa3ff` dá **2,36:1**; o hover (`--brand-800`) fica ainda mais claro. A variante `default` do `Button` (`components/ui/button.tsx:10`) já resolve isto com `--primary`/`--primary-foreground` (`#020407` no black).
- **Impacto:** falha AA nos botões de ação principais dos dashboards e dos alertas flutuantes; no black as mensagens do chat do agente ficam ilegíveis.
- **Correção proposta (M):** substituir por `<Button>` ou por `bg-[var(--primary)] text-[var(--primary-foreground)]`; tirar `bg-slate-900` do remapeamento, ou remapeá-lo para um token escuro.

#### T3. Login ilegível no tema black
- **Onde:** `app/(auth)/login/page.tsx:192` (`bg-white`), `193-218` (`text-[#15245d]`), `210/225` (inputs `text-[#15245d]`), `241`, `272`, `284-285` (`text-[#0a4dff]`). Remapeamento em `globals.css:408-410`. O tema vem do cookie no root layout (`app/layout.tsx:34-37`), que também se aplica a `/login`; o cookie dura 1 ano (`lib/theme.ts:4`) e sobrevive ao logout.
- **Evidência:** no black o cartão passa a `--surface #09111d` mas o texto continua hex fixo. Rótulos e texto escrito ficam a **1,30:1** e os links/botão SSO a 3,17:1. (Contraste calculado a partir do CSS; não visto no browser.)
- **Impacto:** quem usa o tema black e termina sessão vê um formulário de login praticamente invisível. É o caminho crítico de entrada.
- **Correção proposta (S):** forçar a página para o tema claro (envolvê-la num contentor com tokens fixos, ou não aplicar `data-theme` às rotas `(auth)`), ou tokenizar o cartão (`--surface`/`--text-strong`).

#### T4. Tema black: classes de texto escuro sem remapeamento sobre fundos remapeados para escuro [sistémico, ~32 usos]
- **Onde:** `text-amber-950`, `text-amber-800`, `text-blue-900`, `text-blue-800`. Exemplos: `internal-agent-chat.tsx:360` (aviso de modo mock, `role="status"`), `group-safety-dashboard.tsx:254` (aviso de horas em falta, `role="status"`), `app/(secure)/app/settings/page.tsx:156,160` e `corporate/page.tsx:65` (link "Base de Conhecimento" em `.app-toolbar`), `incident-knowledge-workspace.tsx:532,565,586`, `safety-days-dashboard.tsx:107-109`, `user-menu.tsx:129`, `sewo-leave-section.tsx:92`, `create-sewo-quick.tsx:1192`, `backup-manager.tsx:400,441`, `plant-monthly-inputs-form.tsx:705,977`, `fire-equipment-profile.tsx:153` (**SCIE: só reportar**).
- **Evidência:** `bg-amber-50` passa a quase preto (`globals.css:677-679`) mas `text-amber-950` mantém-se a `#461901`, o que dá **≈1,15:1**. `text-blue-900` sobre `--surface` dá 1,83:1 e `text-amber-800` dá 2,67:1.
- **Impacto:** avisos operacionais (horas em falta, modo mock, registo histórico) desaparecem no tema black. Falha AA.
- **Correção proposta (M):** tokens `--warning-strong`/`--info-strong` (ou estender o remapeamento a `-800/-900/-950`) e substituir nos ~15 ficheiros.

### P2

#### T5. O tema assenta numa camada de overrides `!important` de classes da paleta, não em utilitários semânticos [sistémico]
- **Onde:** `globals.css:408-683` (42 blocos `!important`, ~63 seletores); `@theme inline` só com `background`/`foreground` (`globals.css:358-363`).
- **Evidência:** 2 505 usos dependem do remapeamento. O âmbito é inconsistente (`[data-theme]` vs `[data-theme="black"]`, origem do T1). Há hex fixos dentro dos overrides (`#d7a92e`, `#fb7185`, `#f8d58a`, `#f8fbff`). Não existem `bg-surface`/`text-muted`, por isso aparecem 83 `[var(--…)]` arbitrários. São precisos `!text-white` e `!text-[var(...)]` para contornar overrides (`button.tsx:10`, `group-safety-dashboard.tsx:59`).
- **Impacto:** cada classe nova da paleta é um potencial bug no black (ver T2, T4, T6); a especificidade está em guerra com o `cn()`/`tailwind-merge`.
- **Correção proposta (L):** declarar `--color-surface`, `--color-text-muted`, `--color-success` etc. em `@theme` e migrar de forma progressiva (com codemod); manter o remapeamento como rede de segurança e apagá-lo no fim.

#### T6. O remapeamento ignora variantes (`hover:`, `disabled:`, …): no black o hover fica com fundo quase branco e texto claro [sistémico, 41 usos em 20 ficheiros]
- **Onde:** `hover:bg-slate-50` ×27, `hover:bg-white` ×3, `hover:bg-red-50` ×3, `hover:bg-amber-100` (`components/layout/plant-nav.tsx:39`, item de navegação "spotlight"), `disabled:bg-slate-50` ×2, etc. Exemplos: `user-menu.tsx:110,119,139`, `actions-table.tsx:259,268,321`, `communications-table.tsx:388,397`, `app/(secure)/app/[plant]/smat/page.tsx:228,231`.
- **Evidência:** só estão remapeadas as variantes `hover:bg-slate-100` e `hover:*teal*` (`globals.css:653-671`). O texto base tem override `!important` (`.text-slate-700 → --text-default #d7e1f0`), o que vence o `hover:text-slate-900`. Resultado: **1,26:1** em hover.
- **Impacto:** no black, o texto de menus, botões de exportação e itens de navegação desaparece ao passar o rato. Há contorno (tirar o rato), daí P2.
- **Correção proposta (S/M):** com T5 resolvido desaparece; até lá, acrescentar overrides para as variantes usadas ou trocar por `hover:bg-[var(--surface-subtle)]`.

#### T7. Tema black sem `color-scheme: dark`; superfícies "clareadas" com branco
- **Onde:** o bloco `html[data-theme="black"]` (`globals.css:305-356`) não declara `color-scheme`. Há 55 inputs `type="date|datetime-local|month|time"`. A `.app-kpi-card__icon` usa `color-mix(... white 87%)` nos dois temas (`globals.css:931`), e há 32 `color-mix(... white N%)` no ficheiro (por exemplo `.app-field` com sombra interior branca, `globals.css:768`).
- **Evidência:** ícones nativos (calendário), barras de scroll e popups de `<select>` ficam em esquema claro. O ícone do KPI fica num quadrado quase branco com ícone claro (1,75:1).
- **Impacto:** o seletor de data fica pouco visível e há manchas brancas no modo "poupança".
- **Correção proposta (S):** `html[data-theme="black"]{color-scheme:dark}`; usar `var(--surface)` em vez de `white` nos `color-mix` dos componentes.

#### T8. Indicadores de foco fracos e token indefinido
- **Onde:** `globals.css:384-396` (`outline:none` global com anel de 2px a 22% de `--primary`), `globals.css:775-778` (`.app-field:focus`), `components/ui/help-popover.tsx:118` e `[plant]/dashboards/error.tsx:12` (`ring-[var(--brand-500)]`, token **inexistente** em `globals.css`).
- **Evidência:** o anel global dá ≈1,6:1 sobre branco e a borda de foco do `.app-field` ≈2,6:1, ambos abaixo dos 3:1 da regra 1.4.11. Com `--brand-500` indefinido, o anel provavelmente cai para `currentColor` (não verificado no browser).
- **Impacto:** quem navega por teclado tem dificuldade em ver o foco.
- **Correção proposta (S):** token `--focus-ring` com ≥3:1 nos dois temas; definir `--brand-500` ou substituí-lo.

#### D1. Tradutor de DOM em runtime varre a página inteira em cada mutação
- **Onde:** `components/layout/ui-language-runtime.tsx:72-95` (TreeWalker de todo o `body`), `97-116` (`querySelectorAll("*")` mais `closest()` por elemento), `122-135` (POST `/api/ui/translations` em lotes de 100), `137-149` (reescreve `nodeValue` de nós geridos pelo React), `155-169` (MutationObserver sobre `childList/subtree/characterData`). Montado para todas as páginas em `app/(secure)/app/layout.tsx:89`.
- **Evidência:** cada commit do React (incluindo cada tecla num filtro de tabela) agenda uma varredura completa após 150 ms. O texto aparece primeiro no idioma de origem e só depois é traduzido (flash). `/api/ui/translations` chama `translateForViewer`, que usa um fornecedor LLM (`lib/services/translation-provider.ts:212`) com cache só em memória.
- **Impacto:** custo O(n) de DOM proporcional ao tamanho das tabelas (que não são paginadas, ver D5), latência e cintilação. Envia também ao fornecedor texto visível que inclui dados introduzidos por utilizadores (fora deste âmbito; reencaminhar para a auditoria de segurança).
- **Correção proposta (M/L):** processar só `MutationRecord.addedNodes` e `requestIdleCallback`, limitar a raízes `[data-translate]`; a prazo, retirar a dependência migrando as strings para dicionários (ver I4).

#### D2. Traduções por LLM sequenciais no caminho de render
- **Onde:** `app/(secure)/app/[plant]/actions/page.tsx:144-146` (`getLocalizedCommunicationUi`, depois `getLocalizedActionsUi`, depois `translateForViewer`, em série antes de um `Promise.all`), `actions/[id]/page.tsx:69,72,77`, `dashboards/page.tsx:301,645`. `lib/services/actions-ui-localization.ts:223-232` traduz **toda** a cópia da UI de Ações para it/pl/de/ro/fr via fornecedor.
- **Evidência:** são 3 chamadas independentes encadeadas; a cache é só por processo (`viewer-translation-service.ts:28-66`), por isso arranca a frio em cada deploy.
- **Impacto:** a primeira visita de um utilizador IT/DE/PL/RO/FR após um deploy espera várias chamadas LLM seguidas antes de ver a página.
- **Correção proposta:** `Promise.all` já (S); persistir as traduções da UI em BD ou gerá-las em build (M).

#### D3. Cascata no dashboard de segurança (página de entrada de N2–N6)
- **Onde:** `app/(secure)/app/[plant]/dashboards/page.tsx:325` (`CompetenceService.getPlantAuthorizationCoverage`), `332` (`FireEquipmentService.getPlantComplianceCoverage`), `349` (`SafetyKpiHistoryService.getPlantYear`), `385` (transação principal), `645` (`localizeMasterDataRows`), `655` (`getPlantSafetyDaysConfig`).
- **Evidência:** 4 destas chamadas (325, 332, 349, 655) não dependem umas das outras nem da transação.
- **Impacto:** o TTFB da página mais visitada soma pelo menos 6 round-trips em série.
- **Correção proposta (S):** agrupar num `Promise.all` depois de `plantRow`/`period`.

#### D4. Sessão e planta lidas várias vezes por navegação, sem `React.cache`
- **Onde:** o callback `session` faz uma transação com 2 queries (`lib/auth/options.ts:148-160`). `getServerSession` é chamado em 22 páginas/layouts de `app/(secure)` (layout seguro, layout `[plant]` e a página). `prisma.plant.findUnique({ where: { code } })` repete-se no layout e em 13 páginas. Não há nenhum `cache(` em `lib/`.
- **Evidência:** uma navegação `/app/{plant}/…` faz pelo menos 3× (user + roles) e pelo menos 2× a busca da planta.
- **Impacto:** carga e latência evitáveis na BD em todas as páginas.
- **Correção proposta (S):** `export const getSession = cache(() => getServerSession(authOptions))` e um `getPlantByCode = cache(...)`.

#### D5. Listas sem limite e sem paginação; carregadores de ligação recebem tudo
- **Onde:** `actions/page.tsx:62-140` (todas as ações, todas as comunicações ligáveis, todas as S-EWO e auditorias SMAT da planta), `196-206` (enviadas como opções ao cliente), `communications/page.tsx:88`. `actions-table.tsx:291` renderiza todas as linhas. O único componente com paginação é `agent-audit-log-viewer.tsx`.
- **Evidência:** nenhum `take:`/`skip:` nestas consultas; não há virtualização. A filtragem tem `useMemo` mas as linhas não estão memoizadas e não há React Compiler.
- **Impacto:** payload RSC, hidratação e cada tecla nos filtros crescem com o histórico da planta, agravados pelo D1.
- **Correção proposta (M/L):** paginação no servidor ou "carregar mais"; combobox assíncrona para os seletores de ligação.

#### D6. Dicionário de UI com as 7 línguas (254 KB de fonte) importado em componentes cliente
- **Onde:** import de valor de `lib/ui-language.ts` (4 576 linhas, um único objeto `UI_DICTIONARY`) em `group-safety-dashboard.tsx:10`, `environment-dashboard-board.tsx:26`, `safety-communication-pyramid.tsx:8`, `corporate-plant-manager.tsx:12`, `dashboard-visualization-studio.tsx:10`, `repeatability-alert-editor.tsx:6`, `app/(secure)/app/corporate/error.tsx:4`, e ainda `DASHBOARD_LANGUAGES` em `language-selector.tsx:5` e `user-settings-panel.tsx:7`. Também `getStaticN0MasterDataUi("en")` como default de props em 10 componentes cliente (`master-data-manager.tsx:51`, etc.), que arrasta o dicionário PT de `lib/master-data-ui.ts` e faz `mergeDeep` em cada render.
- **Evidência:** `getUiDictionary` lê `UI_DICTIONARY[locale]` dinamicamente, o que impede o tree-shaking por língua.
- **Impacto:** bundle cliente inflacionado com textos de 6 línguas que o utilizador não usa.
- **Correção proposta (S/M):** o servidor já calcula `ui`; passar ao cliente só a fatia necessária por props e mover `DASHBOARD_LANGUAGES` para um módulo pequeno.

#### D7. Mascote servida em ~1080/2048 px para 22–88 px, com preload em todas as páginas
- **Onde:** `components/feature/max-mascot.tsx:20-27` (`width={1024} height={1536}`, sem `sizes`, `preload` no lançador). É usada por mensagem no chat (`internal-agent-chat.tsx:373`). Fonte: `public/mascot/max-mascot.png` com 1,75 MB.
- **Evidência:** sem `sizes`, o `next/image` gera o srcset 1x/2x a partir de 1024 px. Em `public/mascot` há cerca de 9,8 MB de sprites sem referências (só `max-mascot.png` é usado), mais SVGs do template Next (`next.svg`, `vercel.svg`, …).
- **Impacto:** transferência desnecessária em cada página da planta onde o agente está ativo.
- **Correção proposta (S):** `width={88} height={132}` (ou `sizes`) e apagar os assets órfãos.

#### I1. Não há primitiva Modal: 16 overlays ad hoc com acessibilidade inconsistente
- **Onde:** `fixed inset-0` em `add-competence-worker-modal.tsx:113`, `add-fire-equipment-modal.tsx:147` (**SCIE**), `competence-cell-detail-panel.tsx:186`, `competence-urgent-alert.tsx:119`, `fire-checklist-execution-form.tsx:160` (**SCIE**), `fire-equipment-tag-enrolment.tsx:55` (**SCIE**), `fire-equipment-urgent-alert.tsx:118` (**SCIE**), `occupational-health-manager.tsx:39`, `plant-training-manager.tsx:108`, `repeatability-alert-modal.tsx:95`, `safety-communication-floating-alert.tsx:99`, `sewo-validation-history.tsx:172`, `sewo-validation-queue.tsx:222`, `sewo-workspace.tsx:373`, `user-manager.tsx:467`, `onboarding/welcome-modal.tsx:73`.
- **Evidência:** 10 dos 16 não têm `role="dialog"`/`aria-modal`; só `welcome-modal` trata `Escape`; só 2 gerem o foco. Há z-index diferentes (`z-50`, `z-[90]`) e fundos diferentes (`bg-slate-900/40`, `bg-slate-950/40`).
- **Impacto:** comportamento diferente de modal para modal, leitores de ecrã não anunciam o diálogo e o foco escapa. Pode subir a P1 na auditoria de acessibilidade.
- **Correção proposta (M):** `components/ui/dialog.tsx` (sobre `<dialog>` nativo ou com focus trap, Esc e `aria-labelledby`) e migrar os 16 (fora dos ficheiros SCIE até haver autorização).

#### I2. Lógica de estado/tom duplicada e divergente [sistémico: mais de 10 mapas, 70 combinações inline em 32 ficheiros]
- **Onde:** `lib/helpers.ts:77-107`: "aberto" é **vermelho** nas comunicações (`to_do`, linha 92) e **rosa** nas ações (linha 106). SIF/PSIF aparece 3× com estilos diferentes: `sewo-approval-floating-alert.tsx:45-46` (`bg-amber-300`), `sewo-validation-queue.tsx:57-58` (`bg-amber-300` com sombra), `create-sewo-quick.tsx:336-337` (`bg-amber-400`); o rótulo "No PSIF" é fixo em `sewo-approval-floating-alert.tsx:40`, enquanto os outros usam `ui.noPsifResult`. Há ainda mapas paralelos em `competence-matrix-manager.tsx:53-60`, `fire-equipment-list.tsx:29-32` e `fire-equipment-profile.tsx:45-47` (**SCIE**), `sewo-validation-history.tsx:33-34`, `profile-alerts-panel.tsx:199` e `safety-kpi-history-importer.tsx:52`. O `Badge` (`components/ui/badge.tsx`) é usado em **1** ficheiro; há 18 `<span rounded-full text-xs font-semibold>` ad hoc.
- **Impacto:** o mesmo estado aparece com cores diferentes entre módulos, e corrigir o contraste (T1) obriga a mexer em dezenas de sítios.
- **Correção proposta (M):** `lib/status-tone.ts` (estado→tom semântico) e `<StatusBadge tone=…>` sobre tokens `--success/--warning/--danger`.

#### I3. Duas pirâmides de comunicações com paletas diferentes para as mesmas categorias
- **Onde:** `components/feature/communication-pyramid.tsx:16-24` (hex fixos, por exemplo fatal `#f04a3c`, com fallback de rótulos EN "Fatal"/"Serious Injury"), usada em `corporate-plant-manager.tsx:705`. Do outro lado, `safety-communication-pyramid.tsx:20+` usa os tokens `--safety-pyramid-*` (fatal `#c00000`, `globals.css:49-56`, com o comentário "Keep category colors centralized"), no dashboard da planta e no de grupo.
- **Impacto:** a vista corporativa e a da planta mostram a mesma categoria com cores diferentes; a versão com hex não se adapta ao black.
- **Correção proposta (S/M):** trocar a pirâmide da vista corporativa por `SafetyCommunicationPyramid` e apagar `communication-pyramid.tsx`.

#### I4. i18n fragmentada: 5 mecanismos e cerca de 185 strings fixas em 3 variantes de língua
- **Onde:** os mecanismos são (1) next-intl `messages/*.json` (cerca de 20 chaves, usado só em `components/auth/login-build-info.tsx:13`); (2) `lib/ui-language.ts`; (3) 12 dicionários `lib/*-ui.ts`; (4) tradução LLM no servidor para 5 línguas (D2); (5) tradutor de DOM (D1). Strings fixas (heurística, sem contar componentes órfãos): `change-password-form.tsx:65-95` (pt-BR: "senha", "usuario"), `user-settings-panel.tsx:130-225` (pt-PT: "palavra-passe"), `agent-audit-log-viewer.tsx:134-160` (PT e EN no mesmo formulário), `plant-monthly-inputs-form.tsx:403-551` (EN), `corporate/reports/page.tsx:107-140` (EN), login inteiro em EN, `sewo-approval-floating-alert.tsx:112-135`, `safety-communication-floating-alert.tsx:107-146` e `plant-switcher.tsx:64-89` (PT sem acentos), `theme-toggle.tsx:30-31` ("poupanca"), `incident-knowledge-workspace.tsx` com 14× `locale === "pt" ? … : …` (as outras 5 línguas recebem inglês), `internal-agent-chat.tsx` com 9× `isPt ? …`.
- **Impacto:** terminologia inconsistente entre ecrãs, dependência de tradução automática e cintilação.
- **Correção proposta (L, progressiva):** escolher um mecanismo (dicionário tipado por módulo, carregado no servidor); começar pelos ecrãs de entrada (login, troca de palavra-passe, alertas flutuantes) e acabar com os ternários `locale === "pt"`.

### P3

#### D8. Componentes cliente gigantes e nenhum code-splitting
- **Onde:** 0 usos de `next/dynamic`. `InternalAgentChat` (394 linhas, fechado por defeito) é montado em todas as páginas da planta (`app/(secure)/app/[plant]/layout.tsx:300-301`). `CreateSewoQuick` (1 862 linhas / 90 KB) entra por import estático (`sewo-workspace.tsx:7`). `driver.js/dist/driver.css` é global, incluindo no login (`app/layout.tsx:7`). Há ficheiros escritos em linhas monstruosas (`occupational-health-manager.tsx`: 40 linhas, uma com 10 303 caracteres; `incident-knowledge-workspace.tsx`: 3 166 caracteres).
- **Impacto:** JS inicial maior que o necessário; código difícil de rever e de manter.
- **Correção proposta (S/M):** `dynamic(() => import(...))` para o chat e para o formulário S-EWO; formatar com Prettier e partir os ficheiros por secção.

#### D9. Escrita em BD no GET da página S-EWO
- **Onde:** `app/(secure)/app/[plant]/sewo/page.tsx:71`, que chama `ensureDefaultShifts` (`lib/services/shift-service.ts:4-13`: transação interativa com 4 `upsert`, forçando `name` e `isActive: true`); repete-se no relatório público (`app/(public)/r/[plantCode]/report/route.ts`) e em `admin/master-data/route.ts:241`.
- **Impacto:** uma escrita por cada visualização; também reativaria turnos desativados por SQL (hoje não há UI que os edite).
- **Correção proposta (S):** fazer o seed uma vez (na criação da planta ou num job) e, no render, usar `createMany({ skipDuplicates })` sem `update`.

#### I5. Blocos copiados e botões ad hoc
- **Onde:** formulário de período duplicado em `dashboards/page.tsx:1239-1298` e `environment-dashboard/page.tsx:231-289` (só 4 linhas diferem, incluindo o botão `bg-slate-900` do T2). Botões de exportação com classes idênticas (8 ocorrências em 4 ficheiros: `actions-table.tsx:259,268`, `communications-table.tsx:388,397`, `smat/page.tsx:228,231`, …) em vez de `<Button variant="secondary">`. Cerca de 17 botões preenchidos ad hoc. Duas páginas `error.tsx` com estilos diferentes.
- **Correção proposta (S/M):** `<DashboardPeriodFilter>` partilhado; usar `Button`/`buttonVariants` nos links.

#### I6. Código e CSS mortos
- **Onde:** componentes órfãos: `close-action-quick.tsx` (55 linhas), `corporate-action-plans.tsx` (205), `group-safety-days-board.tsx` (187, referido só por `tests/unit/group-safety-days-board.test.ts`), `plant-language-settings.tsx` (91), `unsafe-act-type-manager.tsx` (189) e **`components/ui/card.tsx` (a primitiva `Card` tem 0 imports)**. Classes globais sem uso: `.app-filter-bar` (`globals.css:751-757`), `.app-sidebar` (`984-989`), `.app-nav-link` e `.app-nav-link--spotlight` (`991-1016`). O AGENTS.md documenta `.app-nav-link` como convenção, mas a navegação usa classes ad hoc (`plant-nav.tsx:34-40`). Overrides sem alvo: `.bg-teal-800` e `.hover\:bg-teal-800` (`globals.css:645-647`, `669-671`).
- **Correção proposta (S):** apagar, ou reutilizar `.app-nav-link` no `PlantNav`; atualizar o AGENTS.md.

#### I7. Escalas tipográficas e de raios sem norma
- **Onde/evidência:** `h2` vai de `text-sm` a `text-3xl`, com pesos semibold/bold/black. Há 74 tamanhos arbitrários (`text-[11px]` ×26, `text-[10px]` ×6, …). Os raios usam 6 escalas (`rounded-md` 324, `-xl` 169, `-lg` 148, `-2xl` 100, …) mais `rounded-[10px]` no `Button`, `0.75rem` no `.app-toolbar` e `0.875rem` no `.app-card`/tabela. `AppSectionHeader` usa `font-black` e `AppHero` usa `font-bold`.
- **Impacto:** a hierarquia visual varia de módulo para módulo; o texto de 10–11 px prejudica a leitura.
- **Correção proposta (M):** definir a escala em `@theme` (`--text-*`, `--radius-*`) e usar `AppSectionHeader`/`AppHero` nos títulos.

---

## O que está bem
- **Base de tokens sólida:** tokens semânticos (`--surface*`, `--text-*`, `--brand-*`, `--success/info/warning/danger/violet` com variantes `-soft`, `--chart-series-1..6`, `--safety-pyramid-*`) com override completo no black (`globals.css:3-57`, `305-356`). As classes `.app-card/.app-table/.app-field/.app-kpi-card/...` usam tokens e `color-mix`. `AppKpiCard` tem tons semânticos.
- **Quase nenhum hex arbitrário** fora do login (4 em 156 ficheiros). Os gráficos usam `--chart-series-*` (`dashboard-visualization-studio.tsx:52-55`).
- **Bibliotecas pesadas só no servidor** (exceljs, pdfkit em `serverExternalPackages`, pdfjs e sharp com `import()` dinâmico, SDKs de IA); não há biblioteca de gráficos (SVG/CSS próprios); `lucide-react` com imports nomeados.
- **A página mais pesada (`dashboards/page.tsx`) é Server Component**; só o login é página cliente.
- Muitas páginas agrupam consultas em `prisma.$transaction([...])`/`Promise.all`.
- As tabelas principais memoizam filtragem e ordenação (`communications-table.tsx` 9× `useMemo`, `actions-table.tsx` 6×).
- `next/font` para as fontes. Os anexos usam `<img>` de forma justificada (URLs autenticadas pela app, com `eslint-disable` comentado). `prefers-reduced-motion` é respeitado na mascote (`globals.css:285-303`).
- A primitiva `Button` (cva) é bem adotada: 198 usos em 61 ficheiros, com as variantes `secondary`/`ghost`/`destructive` em uso.

## Não verificado / notas
- **Contrastes:** calculados a partir do CSS e de hex aproximados da paleta Tailwind v4; não foram vistos no browser. Em particular, o T3 (login black) e o fallback `currentColor` do anel com `--brand-500` (T8) precisam de confirmação visual.
- **Tamanho real dos bundles:** não houve build. O impacto do D6 está inferido da estrutura do módulo; não confirmei se o import isolado de `DASHBOARD_LANGUAGES` é tree-shaken.
- **Custo medido do D1** (ms por varredura) e se o fornecedor de tradução está ativo em produção (se estiver desativado, as varreduras e os POSTs mantêm-se mas devolvem o original).
- **Falsos positivos excluídos:** "classes hex" em `qr-token-manager.tsx` (HTML de impressão, deve ser preto sobre branco); `style={{}}` em gráficos (23, quase todos larguras e alturas dinâmicas, legítimos); painel escuro do `environment-dashboard-board.tsx:1311` (fundo `bg-slate-950` intencional, as cores de destaque sobre escuro são legíveis); strings em `corporate-action-plans.tsx`/`close-action-quick.tsx` (componentes órfãos, retiradas da contagem do I4); "awaits sequenciais" dependentes (sessão → planta → dados) não contam como cascata.
- **SCIE:** os achados em `fire-equipment-*`, `add-fire-equipment-modal.tsx`, `fire-checklist-execution-form.tsx` e `create-fire-equipment-action.tsx` estão marcados **SCIE: só reportar**.
- **Fora de âmbito, a reencaminhar:** o tradutor de DOM (D1) envia ao fornecedor LLM texto visível que inclui dados pessoais e descrições de incidentes; avaliar na auditoria de segurança e privacidade.
