# Lote 10: consistência, mais a P2-12 (14/12/2026, sem commit)

Feito: a P2-12 (que tinha ficado pendente no lote 9) e o lote 10 (P2-15 e o código morto do anexo I6).
Ficou de fora: o formulário de período duplicado (anexo I5). É código copiado, não código morto; fica como opção.

## P2-12: dicionário da UI fora do JS do cliente

**Novos módulos pequenos, que o cliente pode importar:**
- `lib/ui-locale.ts`: lista de línguas (`DASHBOARD_LANGUAGES`) e `normalizeUiLocale`. Agora usa um `Set` em vez de `locale in UI_DICTIONARY`; o `in` aceitava chaves do protótipo como `"toString"`.
- `lib/ui-module-names.ts`: só os nomes dos módulos nas 7 línguas. É o que o tour de onboarding usa.
- `lib/dashboard-labels.ts`: `pickLabels` e as listas de chaves da pirâmide e do painel corporativo.

**Componentes:** recebem as labels por props, escolhidas no servidor com `pickLabels`.
- `safety-communication-pyramid` passa a receber `text`.
- `group-safety-dashboard`, filtros e navegação por área passam a receber `labels`.
- O `corporate/error.tsx` usa `getGroupSafetyLabels`.
- Saiu o `getUiDictionary("en")` por defeito de `corporate-plant-manager`, `dashboard-visualization-studio`, `environment-dashboard-board` e `repeatability-alert-editor`.

**Efeito secundário corrigido:** tirar o valor por defeito no estúdio fez aparecer um `setState` dentro de efeito que já existia; o compilador do React ignorava-o. Agora usa o mesmo adiamento (`setTimeout`) que o `CorporatePlantManager`.

**Teste de guarda:** `tests/unit/client-bundle-ui-dictionary.test.ts`.
- Percorre as importações a partir das rotas da app, a seguir as fronteiras `"use client"`.
- Falha se algum caminho do cliente chegar a `lib/ui-language.ts`.
- Confirmado que falha quando se volta a pôr a importação em `error.tsx`.

## Lote 10

### Estado→cor numa só fonte (P2-15)

**Novos:**
- `lib/status-tone.ts`: 5 tons (neutral, info, success, warning, danger), as classes de cada um e o mapa de estados.
  - Fechado = success, em curso = warning, aberto = danger.
  - Em validação = neutral.
  - Decisão aprovada = success, rejeitada = danger.
- `components/ui/status-badge.tsx` (`<StatusBadge tone>`).
- `components/feature/sif-psif-badge.tsx` e `getSifPsifResultLabel` em `lib/sewo-sif-psif.ts`. O PDF de exportação também passou a usar a função.

**Migrados:**
- tabelas de ações e de comunicações;
- histórico de validação S-EWO;
- fila de validação, formulário rápido e alerta flutuante (SIF/PSIF);
- matriz, painel de célula e perfil de competências;
- alertas do perfil;
- secção de baixa e lista S-EWO.

**Mudanças visíveis:**
- Ação aberta passa de rosa a vermelho, igual às comunicações.
- No painel de competências, a ação ligada aberta passa de azul a vermelho.
- Na fila de validação, o badge SIF/PSIF perdeu a sombra colorida.

**Removidos:** `getCommunicationStatusClasses` e `getActionStatusClasses` (`lib/helpers.ts`).

**AGENTS.md:** a convenção dos chips de estado aponta agora para `StatusBadge` e `lib/status-tone.ts`.

### Uma só pirâmide

O `CorporatePlantManager` tinha uma segunda pirâmide (`communication-pyramid.tsx`, com cores hex fixas). O único chamador escondia-a sempre (`hidePyramid`). Saíram:
- o componente;
- as props `totalCommunicationPyramid`, `pyramidDescription` e `hidePyramid`.

### Código morto (anexo I6)

**Apagados:**
- `close-action-quick.tsx`, `corporate-action-plans.tsx`, `group-safety-days-board.tsx` (e o seu teste), `plant-language-settings.tsx`, `unsafe-act-type-manager.tsx`, `communication-pyramid.tsx`;
- `components/ui/card.tsx` e `components/ui/badge.tsx`.

Estão todos no git: recupera-se com `git checkout -- <ficheiro>`.

**CSS removido (verificado sem uso):** `.app-filter-bar`, `.app-sidebar`, `.app-nav-link` (e `:hover` e `--spotlight`), e os overrides de `.bg-teal-800` e `.hover\:bg-teal-800`.

**AGENTS.md:** saiu a referência a `.app-nav-link`.

## Verificação

**Checks automáticos**
- tsc: 103 erros, a mesma distribuição da baseline, todos em testes.
- ESLint limpo. Há 2 avisos que já existem no HEAD (`Button` sem uso em `actions-table`, `drawTextBoxRow` sem uso em `sewo-export`).
- Vitest completo: 15 falhas e 1718 passam (263 ficheiros).
  - As 15 falhas são as mesmas da baseline do lote 9; nenhuma é nova.
  - Os 4 timeouts sob carga do lote 9 não voltaram.
- Testes novos ou alterados passam:
  - `status-tone` (6);
  - guarda do bundle;
  - `onboarding-config`: títulos do tour iguais aos do menu nas 7 línguas;
  - pirâmide, group safety, layout da pirâmide;
  - guarda de acessibilidade dos formulários.

**Browser (demo, N3 demo-lis, N1, N0), P2-12**
- No JS do cliente das 3 sessões (24 a 29 scripts, ~5 MB):
  - frases que só existem no dicionário: **ausentes**;
  - frase de controlo de `ui-module-names`: presente.
- Corporativo:
  - navegação por área com `aria-label` "Group KPIs";
  - filtros Year/Month/From/To, Apply/Clear dates/Current year;
  - pirâmide com as 7 faixas e o botão de ajuda;
  - área de ambiente com filtros.
- Dashboard N3:
  - pirâmide com as faixas e a ajuda; a pirâmide antiga já não aparece;
  - números iguais aos do lote 8: lesões 3, SIF/PSIF 0/0, 28 em atraso (144 abertas), 66 dias, recorde 201.
- Perfil: o seletor tem as 7 línguas.

**Browser, lote 10: todas as páginas dão 200 e não há error boundary**
- Comunicações: To Do vermelho, On Going âmbar, Closed verde, In validation cinzento.
- Ações:
  - Closed verde e Ongoing âmbar;
  - não havia nenhuma ação aberta na primeira página (ordem por prazo);
  - o vermelho de "aberta" está coberto pelo teste `status-tone` e é o mesmo tom de To Do.
- Competências:
  - legenda, filtros e células com os tons partilhados;
  - perfil do trabalhador com `StatusBadge`.
- Alertas: Unread azul, Read verde.
- Validação N1:
  - badge SIF/PSIF "Pending" no estilo único;
  - histórico "Validated" verde.
- Sem erros de consola, exceto os 2 do corporativo descritos abaixo.

**Demo:** parada no fim, contentores da demo parados e `.next-demo` apagada. Os contentores `ma-hse-app-1` e `ma-hse-worker-1` não foram tocados.

## Erros de consola no corporativo (já existiam)

### Hidratação falha nas vistas Operational e Risk: corrigido a 14/12

**Onde:** `components/feature/group-safety-dashboard.tsx:198`.

**Causa:**
- O `<title>` dos pontos do gráfico mensal tem vários filhos (`{entry.label} · {mês}: {valor}`).
- Dentro de um SVG, o React no servidor só escreve o `<title>` se tiver um único filho (`pushTitleImpl` em `react-dom-server`). Com vários, sai vazio, e o cliente escreve o texto.
- A linha é igual no HEAD.

**Correção aplicada (1 linha):** um template literal, como já fazem os outros gráficos (`dashboard-visualization-studio`, `environment-dashboard-board`, `plant-safety-rankings`):

```tsx
<title>{`${entry.label} · ${monthLabel(months[index].key)}: ${formatValue(value, locale, text)}`}</title>
```

**Teste:** `tests/unit/group-safety-dashboard-ssr.test.ts` renderiza o painel no servidor (vistas Operational e Risk) e exige texto em todos os `<title>` dos pontos. Falhava antes da correção e passa depois.

**Verificação:**
- tsc: 103 erros, iguais à baseline.
- ESLint limpo.
- Testes do group safety: 33 passam; a única falha é a da baseline ("uses the whole live month…").
- Browser (demo, N1):
  - Operational: 60 `<title>` e Risk: 24 `<title>`, nenhum vazio;
  - nenhum erro de hidratação nas 3 vistas.

### Aviso de `key` na vista Operational (continua, não corrigido)

**Texto:** "Each child in a list should have a unique key prop… GroupSafetyDashboard… passed a child from CorporatePage".

**O que se sabe:**
- O único elemento que a página passa ao painel é o `management` (alertas de repetibilidade). Só é mostrado na vista Operational, e o aviso só aparece aí.
- O elemento e o sítio onde é mostrado estão iguais no HEAD.
- Continua depois da correção do `<title>`, por isso não vem da falha de hidratação.
- É um aviso só de desenvolvimento (não aparece em produção) e não foi investigado a fundo.

## Só reportado (não alterado)

**SCIE (regra de não tocar):**
- Mapas de estado paralelos em `fire-equipment-list.tsx` (`FIRE_COMPLIANCE_STATE_META`) e `fire-equipment-profile.tsx`.
- Datas em `fire-equipment-profile.tsx:41,372`.
- Contraste em `fire-equipment-urgent-alert.tsx:145`.

**Para o lote 11 (i18n):** o alerta flutuante S-EWO tem textos fixos em EN/PT, e as labels "No PSIF" e "Pending" estão lá escritas à mão.

**Chips não migrados (outra semântica):**
- estado de extração da base de conhecimento (todo âmbar);
- estados do importador de histórico de KPI (distingue laranja de âmbar);
- chips de contagem e etiquetas.

**Dicionário:** as chaves `plantPyramidDescription` e `corporatePyramidDescription` deixaram de ser usadas e ficaram no ficheiro.

**De lotes anteriores:**
- PDF da base de conhecimento com 404 na demo;
- `help-popover.tsx:118` usa `--brand-500`;
- `root-cause-top-five-card.tsx:28` e `safety-days-dashboard.tsx:74-120` formatam números sem locale.
