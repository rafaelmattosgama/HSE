# Passagem de polimento: ma-hse (2026-12-11)

Relatório só de leitura: nada foi alterado no código do `ma-hse`. Cada ponto tem a evidência e uma correção proposta. Nada é implementado sem aprovação.

## Âmbito e método

- **Alvo:** toda a interface do `ma-hse` no commit `58d9980` (`main`). A working tree tem alterações por commitar (correções do QR code e das mensagens de erro do agente), que não afetam o que aqui se mede.
- **App testada:** a demo isolada em `http://localhost:3100` (`npm run demo`, base `ehs_demo`, dados fictícios), com as contas demo documentadas em `docs/modo-demo.md`:
  - `demo.safety` (N3, Demo Lisbon): 15 páginas;
  - `demo.corporate` (N1): 5 páginas;
  - `demo.admin` (N0): 2 páginas;
  - login público, também no tema "black".
  - A base de desenvolvimento (3000) não foi usada para nada além de um teste do script ao `/login`.
- **Tamanhos de ecrã:** desktop 1440×900 e mobile 390×844 (toque, DPR 2). Idioma: inglês (o da demo). Tema: normal em tudo, mais o "black" no login.
- **Fontes:**
  1. Verificações do projeto: `tsc --noEmit`, `eslint .`, `vitest run`.
  2. Passagem no browser (skill `polish-pass`, `capture.mjs` com Playwright): capturas de ecrã em página inteira, consola, pedidos falhados, overflow, controlos sem nome ou sem label, alvos de toque e contraste. Os sinais foram confirmados nas capturas ou no código; os falsos positivos ficaram de fora.
  3. Auditoria de código pelo playbook `audit` do skill **Impeccable** (acessibilidade, desempenho, tema, responsivo, integridade). O motor do Impeccable não correu (ver "Não verificado"), por isso a auditoria foi feita por leitura de código, em duas partes. Os anexos completos estão nesta pasta:
     - [audit-a11y-responsive.md](audit-a11y-responsive.md)
     - [audit-theming-perf-integrity.md](audit-theming-perf-integrity.md)
- **Evidência do browser:** `browser/n3`, `browser/n1`, `browser/n0` e `browser/public`, cada uma com `summary.md`, `results.json` e os PNG.
- **Regras do projeto respeitadas:** os ficheiros de SCIE (equipamento de incêndio) aparecem como **[SCIE: só reportar]** e ficam fora dos lotes de correção.

## Resumo

A app está **estável e funcional**:
- todas as páginas testadas abrem sem erros e sem pedidos falhados;
- não há scroll horizontal em telemóvel;
- as falhas de testes e de tipos não aumentaram.

Os problemas concentram-se em **poucas causas globais com efeito em toda a app**:
- três regras de cor em `globals.css` que se aplicam ao tema errado;
- um reset de foco sem camada;
- a falta de componentes-base para diálogos e campos;
- listas que carregam todo o histórico;
- a ausência de navegação móvel.

A maior parte das correções de maior impacto é pequena (CSS global), e as maiores (paginação, menu móvel, `Dialog` e `Field` partilhados) são bem delimitadas.

**Pontuação da auditoria Impeccable:**

| # | Dimensão | Nota | Achado principal |
|---|---|---|---|
| 1 | Acessibilidade | 1/4 | Foco invisível nos campos e no botão base, ~113 controlos sem label, modais sem semântica de diálogo |
| 2 | Desempenho | 2/4 | Listas sem paginação, tradutor de DOM em runtime, traduções e queries em série |
| 3 | Tema | 2/4 | Regras do tema black aplicadas também ao tema normal (badges de estado) e buracos no tema black |
| 4 | Responsivo | 2/4 | Sem menu móvel, alvos de toque pequenos, alertas flutuantes a tapar o ecrã |
| 5 | Integridade da implementação | 2/4 | Sem `Dialog`/`Field`/`StatusBadge` partilhados, mais de 10 mapas de estado→cor, 5 mecanismos de i18n |
| | **Total** | **9/20** | Banda "Poor" na escala do Impeccable |

A nota de 9/20 vem sobretudo das falhas sistémicas de acessibilidade e tema, não da qualidade visual, que no tema normal é coerente.

**Contagem por severidade:** P0: 0 · P1: 14 · P2: 16 · P3: 8. O P1-12 (formulário QR público) passa a P0 se se confirmar em runtime que não dá para escolher o trabalhador por teclado.

**Fazer primeiro:**
1. **P1-1:** corrigir o seletor das três regras de cor. São 3 linhas de CSS e corrigem os badges de estado em toda a app.
2. **P1-3 e P1-4:** foco visível nos campos e no botão base. São 2 ficheiros.
3. **P1-2:** login legível no tema black.
4. **P1-5:** paginação de Actions e Communications.
5. **P2-8:** confirmar que fornecedor de tradução recebe os textos da página, por causa da privacidade.

## Verificações de base

| Verificação | Resultado | Novo desde a última baseline |
|---|---|---|
| `tsc --noEmit` | 103 erros | Não. São os mesmos 103 de `tsc-base.log` (2026-12-09), quase todos em testes (tipos de mocks, `jsdom`). |
| `eslint` (código-fonte) | 860 ficheiros: 1 erro, 5 avisos | Não. O erro é `react-hooks/set-state-in-effect` em `components/feature/fire-equipment-tag-scan-button.tsx` **[SCIE: só reportar]**; os avisos são `no-unused-vars`. |
| `eslint .` (como está configurado) | 4997 erros, 35 252 avisos | É ruído: 973 ficheiros gerados em `.next-demo/`. Ver P2-1. |
| `vitest run` | 1649 testes: 1626 passam, 23 falham | Não. As mesmas 23 falhas de antes, em 10 ficheiros: `action-service` (3), `agent-mock-agent` (2), `create-communication-quick` (1), `dashboard-department-page` (8), `group-safety-dashboard` (1), `plant-training-routes` (1), `plant-training-service` (3), `plant-training` (2), `recipient-list-access` (1), `sewo-report-recipients-route` (1). |
| Browser: estado HTTP | 22 rotas × 2 tamanhos: todas 200 | — |
| Browser: erros JS e pedidos | 0 erros de página. Avisos React em 6 páginas (ver P2-2 e P2-3). 1 pedido 404 na Knowledge Base (ver "Não verificado"). | — |

## Achados

### P1: dificuldade grave ou falha WCAG AA

#### [P1-1] Os badges de estado "pendente/em curso" e "aberto" falham o contraste no tema normal (sistémico)
- **Onde:** `app/globals.css:547-553`. As regras `html[data-theme] .text-red-700 { color: color-mix(... white 14%) !important }` e `html[data-theme] .text-amber-700 { color: #d7a92e !important }` têm o seletor `html[data-theme]`, que apanha os **dois** temas e não só o "black". Atingem as classes de estado da convenção do projeto (`bg-amber-100 text-amber-700` e `bg-red-100 text-red-700`).
- **Evidência:** medido no browser, tema normal:
  - "On Going"/"Ongoing" #d7a92e sobre amber-100: **1,96:1** (24 ocorrências em Communications e Actions);
  - "ACTIVE INDICATORS" sobre amber-50: **2,11:1** (Monthly inputs);
  - "To Do" sobre red-100: **4,27:1** (104 ocorrências em Communications e Fire equipment).
  - O anexo junta a regra irmã `.text-rose-700 → #fb7185` (`globals.css:555-557`), que deixa "Aberta" nas Ações a **2,24:1** sobre `bg-rose-100`. Ao todo são 43 usos em 25 ficheiros, a maior parte vinda de `lib/helpers.ts:89,103,106`.
  - O mínimo para texto pequeno é 4,5:1.
  - Fontes: `browser/n3/results.json`, `app-demo-lis-communications-desktop.png`.
- **Impacto:** o estado de comunicações e ações é a informação principal destas listas e fica difícil de ler, sobretudo em ecrãs de fábrica e para quem vê mal.
- **Correção proposta:** passar as três regras (`text-red-700`, `text-amber-700`, `text-rose-700`) para `html[data-theme="black"]`, e confirmar que no tema black os badges continuam legíveis (com o token `--danger` para o vermelho). **S**, risco baixo (só CSS).
- **Fonte:** browser + leitura de código. Confirmado de forma independente pelo anexo de tema (T1).

#### [P1-2] Tema "black": o ecrã de login fica praticamente ilegível
- **Onde:** `app/(auth)/login/page.tsx` (textos com classes de azul-escuro fixas) e a lista de remapeamento do tema em `app/globals.css:527-683`.
- **Evidência:** em `browser/public/login-desktop.png` (cookie `ma-hse-theme=black`):
  - "Welcome to", o título, "Sign in to continue", "Email" e "Password" ficam azul-escuro sobre quase-preto: **1,3:1**;
  - os links das contas demo ficam a **1,83:1**.
- **Impacto:** quem escolheu o tema escuro fica com o cookie e encontra um login sem títulos nem labels legíveis.
- **Correção proposta:** a mais simples é forçar o tema claro nas rotas `(auth)`. A alternativa é tokenizar o cartão (`--surface`, `--text-strong`, `--text-muted`) em vez dos 30 hex fixos de `login/page.tsx:192-285`. O cookie de tema dura 1 ano e sobrevive ao logout (`lib/theme.ts:4`). **S**.
- **Fonte:** browser + anexo de tema (T3). O anexo de acessibilidade (P2-4) descreve o mesmo problema noutras páginas.

#### [P1-3] Foco quase invisível em todos os campos de formulário (sistémico)
- **Onde:** `app/globals.css:384-396`. O `input, textarea, select { outline: none }` e o `:focus { box-shadow: ... primary 22% }` estão **fora de `@layer`**. No Tailwind v4, CSS sem camada ganha às utilidades, por isso nenhum `focus:ring-*` / `focus:outline-*` dos componentes consegue repor o foco.
- **Evidência:** CSS confirmado. O anexo mede ≈1,6:1 para o anel, em 306 de 381 campos (52 ficheiros).
- **Impacto:** quem navega por teclado não vê onde está (WCAG 2.4.7).
- **Correção proposta:** mover o reset para `@layer base` e dar um anel de foco visível com `:focus-visible` (2px, cor `--primary` a 100%). **S**, a confirmar visualmente em 2 ou 3 formulários.
- **Fonte:** auditoria de código (anexo A11y P1-1), verificado.

#### [P1-4] O botão base tem anel de foco invisível nas variantes principais (sistémico)
- **Onde:** `components/ui/button.tsx:6`. Usa `focus-visible:ring-2` sem cor; no Tailwind v4 a cor por omissão é `currentColor`, o que dá branco nas variantes `default` e `destructive`.
- **Evidência:** código confirmado. O anexo conta ~90 de 198 `<Button>`, em 61 ficheiros.
- **Correção proposta:** `focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2`. **S**.
- **Fonte:** auditoria de código (anexo A11y P1-2), verificado.

#### [P1-5] Actions e Communications carregam e mostram todos os registos, sem paginação
- **Onde:** `app/(secure)/app/[plant]/actions/page.tsx:63` e `app/(secure)/app/[plant]/communications/page.tsx:88`. Ambas usam `prisma.*.findMany` **sem `take`**. A página de Actions também carrega todas as comunicações, S-EWO e SMAT da planta para as listas do formulário (`:110-132`).
- **Evidência:** com 12 meses de dados demo, Actions tem **60 000 px** de altura em desktop e Communications **41 000 px** (≈358 linhas). Ver as capturas e as alturas em `browser/n3`.
- **Impacto:** cada abertura descarrega e renderiza o histórico inteiro da planta. Com anos de dados, o tempo de resposta e a memória crescem sem limite, e a lista fica difícil de percorrer.
- **Correção proposta:** paginação no servidor (`take`/`skip` ou cursor, por exemplo 50 por página), com os filtros a irem à query. As listas do formulário passam a pesquisa assíncrona ou ficam limitadas aos registos recentes. **M a L**, risco médio: mexe em filtros, exportações e testes.
- **Fonte:** browser + leitura de código.

#### [P1-6] Não há navegação móvel: a lateral empilha-se antes do conteúdo
- **Onde:** `app/(secure)/app/[plant]/layout.tsx:251-259` (a `<aside>` aparece sempre) e `components/layout/plant-nav.tsx`.
- **Evidência:** `browser/n3/app-demo-lis-dashboards-mobile.png`. Em 390 px, os 15 itens de menu e o seletor de planta vêm antes do título da página.
- **Impacto:** em telemóvel, cada página obriga a percorrer o menu inteiro antes do conteúdo, e não há forma rápida de mudar de módulo.
- **Correção proposta:** abaixo de `md`, mostrar um botão de menu (gaveta ou `<details>`) com o seletor de planta, e o conteúdo primeiro. Juntar `<main>` e um skip link (P1-10). **M**.
- **Fonte:** browser + auditoria de código (anexo A11y P1-9).

#### [P1-7] ~113 controlos de formulário sem label (sistémico)
- **Onde:** sobretudo os selects de filtro e de formulário que usam a 1.ª opção como pseudo-label:
  - `create-action-quick.tsx:139-236`;
  - `create-communication-quick.tsx:259-283`;
  - os filtros de utilizadores e dados mestre (Admin e Settings);
  - SMAT;
  - Fire equipment **[SCIE: só reportar]**.
- **Evidência:** no browser, controlos sem label por página: Communications 13, Admin 15, Settings (N0) 15, Actions 8, SMAT 8, Corporate › nova planta 8. O anexo conta 113 em 26 ficheiros.
- **Impacto:** um leitor de ecrã anuncia "caixa de combinação" sem dizer para que serve (WCAG 1.3.1 e 4.1.2).
- **Correção proposta:** `aria-label` (com o texto já traduzido) nos filtros e `<label htmlFor>` nos formulários. **M**: muitos ficheiros, mas todas as alterações são mecânicas.
- **Fonte:** browser + auditoria de código (anexo A11y P1-4).

#### [P1-8] Modais e overlays sem semântica de diálogo nem gestão de foco (sistémico)
- **Onde:** 10 de 15 overlays `fixed inset-0` não têm `role="dialog"`/`aria-modal`, e só o `welcome-modal` prende o foco e fecha com Esc. Exemplo: `repeatability-alert-modal.tsx:95`. Quatro abrem sozinhos (`[plant]/layout.tsx:275-299`).
- **Correção proposta:** um componente `Dialog` partilhado (ou o `<dialog>` nativo) com foco inicial, trap, Esc e devolução do foco, e migrar os 10. **M**.
- **Fonte:** auditoria de código (anexo A11y P1-3).

#### [P1-9] Mensagens de estado e de erro não são anunciadas e os erros não estão ligados aos campos (sistémico)
- **Onde:** `create-communication-quick.tsx:434`, `create-sewo-quick.tsx:1856`, `create-action-quick.tsx:240`, `create-smat-audit.tsx:507`, entre outros.
- **Correção proposta:** `role="status"` / `role="alert"` nas mensagens, e `aria-invalid` + `aria-describedby` nos campos com erro. **S a M**.
- **Fonte:** auditoria de código (anexo A11y P1-6).

#### [P1-10] As páginas seguras não têm `<main>` nem skip link
- **Onde:** `app/(secure)/app/[plant]/layout.tsx:251-272` e `app/(secure)/app/layout.tsx:86-123`; 20 de 27 páginas não têm `<main>`.
- **Correção proposta:** `<main id="conteudo">` no layout e um link "Saltar para o conteúdo". **S**.
- **Fonte:** auditoria de código (anexo A11y P1-7).

#### [P1-11] Chat do agente (MAX): o foco perde-se ao abrir e fechar, e as respostas não são anunciadas
- **Onde:** `components/feature/internal-agent-chat.tsx:201, 328-373`.
- **Correção proposta:** focar o campo ao abrir, devolver o foco ao botão ao fechar, e `aria-live="polite"` na lista de mensagens. **S**.
- **Fonte:** auditoria de código (anexo A11y P1-8).

#### [P1-12] Formulário QR público: labels soltos e combobox inacessível por teclado (não verificado em runtime)
- **Onde:** `app/(public)/r/[plantCode]/report/route.ts:279-366, 473-562`.
- **Evidência:** os labels não têm `for` e a seleção do trabalhador perde o foco no blur. O trabalhador é obrigatório para um ato inseguro.
- **Impacto:** se se confirmar que não dá para escolher o trabalhador só com teclado ou com leitor de ecrã, esse utilizador não consegue submeter o reporte, e passa a **P0**.
- **Correção proposta:** labels com `for`, o padrão ARIA de combobox (`aria-expanded`, `aria-activedescendant`, setas e Enter), e as mensagens em `role="alert"`. **M**.
- **Fonte:** auditoria de código (anexo A11y P1-5). Não testei no browser porque não há token QR da demo disponível em texto.

#### [P1-13] Tema black: texto branco sobre azul-claro nos botões principais e nas bolhas do chat (sistémico)
- **Onde:** `globals.css:641-643` (`.bg-teal-700 → --brand-700`) e `:649-651` (`.bg-slate-900 → --brand-800`). No black estes tokens valem `#7fa3ff`/`#9ab6ff`.
- **Instâncias:** 15, entre elas o botão "Aplicar" do período (`dashboards/page.tsx:1287`, `environment-dashboard/page.tsx:278`), os ecrãs de erro, `group-safety-dashboard.tsx:34,59` e as mensagens do chat do agente.
- **Evidência:** `#f8fbff` sobre `#9ab6ff` dá **1,93:1**, e o hover fica ainda mais claro. A variante `default` do `Button` já faz isto bem com `--primary`/`--primary-foreground`.
- **Correção proposta:** usar `<Button>` ou `bg-[var(--primary)] text-[var(--primary-foreground)]` nestas 15 instâncias. **M**.
- **Fonte:** anexo de tema (T2). Não foi capturado no browser.

#### [P1-14] Tema black: avisos operacionais desaparecem (texto escuro sem remapeamento)
- **Onde:** `text-amber-950/800` e `text-blue-900/800` sobre fundos que no black passam a escuros, ~32 usos. Exemplos:
  - aviso de modo mock do chat: `internal-agent-chat.tsx:360`;
  - aviso de horas em falta: `group-safety-dashboard.tsx:254`;
  - link da Knowledge Base: `settings/page.tsx:156,160` e `corporate/page.tsx:65`;
  - `incident-knowledge-workspace.tsx:532-586`.
- **Evidência:** `text-amber-950` sobre `bg-amber-50` remapeado dá **≈1,15:1**; `text-blue-900` sobre `--surface` dá 1,83:1.
- **Correção proposta:** tokens `--warning-strong` e `--info-strong`, ou estender o remapeamento a `-800/-900/-950`. **M**.
- **Fonte:** anexo de tema (T4).

### P2: menor, com contorno

#### [P2-1] `eslint .` analisa o build da demo
- **Onde:** `eslint.config.mjs`: o `globalIgnores` tem `.next/**` mas não `.next-demo/**`.
- **Evidência:** 973 ficheiros gerados, 4996 erros e 35 252 avisos de ruído. O código-fonte tem 1 erro.
- **Correção proposta:** juntar `.next-demo/**` ao `globalIgnores`. **S**.
- **Fonte:** verificações.

#### [P2-2] Aviso intermitente de hidratação em várias páginas
- **Onde:** visto na consola em Actions, Admin e Fire equipment (desktop), em Communications, Actions e Admin (mobile), e em Settings (N0). A árvore aponta para dentro de `CreateActionQuick` na página de Actions.
- **Evidência:** `browser/n3/results.json` e `browser/n0/results.json`. Não reproduziu ao recarregar as páginas isoladamente, nem em contextos novos.
- **Impacto:** o React não corrige os atributos que diferem, e algum estado inicial pode ficar errado no cliente.
- **Correção proposta:** reproduzir com as DevTools abertas para ver o atributo em causa. Os suspeitos habituais são valores calculados no render a partir de `localStorage`/`window` ou da hora atual. **S** de investigação; a correção depende da causa.
- **Fonte:** browser.

#### [P2-3] Aviso React: campo de pesquisa com `value={null}`
- **Onde:** Knowledge Base (corporate): `components/feature/incident-knowledge-search-panel.tsx:94` (`value={values.q}`) ou `incident-knowledge-workspace.tsx:557`.
- **Evidência:** "`value` prop on input should not be null", em desktop e mobile.
- **Correção proposta:** `value={values.q ?? ""}`. **S**.
- **Fonte:** browser.

#### [P2-4] Texto em português fixo na interface traduzida, e nome da planta cortado
- **Onde:** `components/layout/plant-switcher.tsx:64`, onde "Planta selecionada" está escrito diretamente. O mesmo seletor corta o nome da planta ("DEMO-LIS - Demo Li").
- **Evidência:** `browser/n3/app-demo-lis-dashboards-desktop.png`, com a interface em inglês.
- **Correção proposta:** passar o texto pelo dicionário de UI (7 línguas) e mostrar o nome inteiro em 2 linhas ou num `title`. **S**.
- **Fonte:** browser + código.

#### [P2-5] Alvos de toque pequenos nas tabelas de gestão
- **Onde:**
  - os botões de texto "Edit" (21×16 px) e "Deactivate" (57×16 px), lado a lado, nas tabelas de utilizadores e de dados mestre (Admin: 112; Settings N0: 206);
  - os pontos de 22×8 px em Monthly inputs (24);
  - os cabeçalhos ordenáveis com 16 px de altura em Communications;
  - os códigos de equipamento em Fire equipment **[SCIE: só reportar]**.
- **Evidência:** `browser/n3` e `browser/n0`, viewport mobile.
- **Impacto:** em tablet ou telemóvel na fábrica, carregar em "Edit" pode acertar em "Deactivate" (WCAG 2.5.8).
- **Correção proposta:** área mínima de 24×24 (ideal 44) com `min-h-6 px-2` ou `p-2` e mais espaço entre ações. **S a M**.
- **Fonte:** browser + anexo A11y P2-13.

#### [P2-6] Kiosk: o nome da planta é inserido no HTML sem escape
- **Onde:** `app/(public)/r/[plantCode]/kiosk/route.ts:28` (`${plantName}`).
- **Evidência:** código confirmado. O token é verificado contra o hash antes de renderizar, por isso não há XSS refletido pelo URL. Fica o risco de XSS armazenado se um N0/N1 gravar HTML no nome da planta.
- **Correção proposta:** escapar `plantName`, `plantCode` e `token` com uma função `escapeHtml` partilhada. Hoje há 3 cópias: `lib/auth/verification-email.ts:3`, `lib/services/safety-communication-alert-service.ts:430` e `lib/services/sewo-service.ts:1038`. **S**.
- **Fonte:** auditoria de código, verificado.

#### [P2-7] Outros pontos de acessibilidade e responsivo (detalhe no anexo A11y)
- Todas as páginas têm o mesmo `<title>` "MAx Safety" (`app/layout.tsx:21-24`).
- Login: falta anunciar o erro, falta `autocomplete`, e "Forgot your password?" não faz nada (`app/(auth)/login/page.tsx:206-282`).
- Toggles sem `aria-pressed`. O `UserMenu` declara `aria-haspopup="menu"` sem implementar um menu. A opção ativa do `SearchableEmployeeSelect` não é anunciada.
- Os gráficos SVG não têm nome acessível. O conteúdo do `HelpPopover` fecha quando o rato sai do ícone.
- Em telemóvel, os alertas flutuantes e o launcher do chat cobrem o ecrã. Há elementos sticky sem breakpoint. As tabelas operacionais só têm scroll horizontal (`min-w-[1040-1100px]`). No formulário QR, falta evitar o zoom automático do iOS.

#### [P2-8] Tradutor de DOM em runtime percorre a página inteira em cada mutação
- **Onde:** `components/layout/ui-language-runtime.tsx:72-149`. Faz um TreeWalker sobre todo o `body`, um `querySelectorAll("*")` com `closest()` por elemento, e POSTs a `/api/ui/translations` em lotes de 100.
- **Impacto:**
  - **Desempenho:** custo de CPU proporcional ao tamanho da página em cada alteração, o que pesa sobretudo em Actions e Communications com P1-5.
  - **Privacidade:** o tradutor envia todos os textos visíveis, exceto as subárvores com `data-no-translate` (só 14 ficheiros as usam), para `/api/ui/translations`, que segue para `translateForViewer` e `getTranslationProvider().translateBatch` (`lib/services/viewer-translation-service.ts:48`). Nomes, descrições de incidentes e outros dados introduzidos pelos utilizadores podem assim ir para o fornecedor de tradução configurado. **É preciso confirmar que fornecedor está ativo em produção.** Se for externo, isto é uma questão de proteção de dados, e a severidade sobe.
- **Correção proposta:** marcar com `data-no-translate` todos os dados de utilizador (tabelas, detalhes, formulários), limitar o tradutor às subárvores que mudaram (`MutationObserver` com `addedNodes`) com debounce, e a prazo traduzir só os textos da UI no servidor. **M**.
- **Fonte:** anexo de tema (D1), verificado no código.

#### [P2-9] Traduções por LLM em série no caminho de render
- **Onde:** `app/(secure)/app/[plant]/actions/page.tsx:144-146` (`getLocalizedCommunicationUi`, depois `getLocalizedActionsUi`, depois `translateForViewer`, em série antes do `Promise.all`), e o mesmo em `actions/[id]/page.tsx:69-77`.
- **Impacto:** quando a cache de tradução não tem a chave, a página espera pelas chamadas uma a uma.
- **Correção proposta:** pô-las em paralelo com `Promise.all` e pré-aquecer a cache. **S**.
- **Fonte:** anexo de tema (D2).

#### [P2-10] Queries em cascata no dashboard de segurança, a página de entrada de N2 a N6
- **Onde:** `app/(secure)/app/[plant]/dashboards/page.tsx:325, 332, 349 e seguintes`: coberturas de competências e de SCIE, e o histórico de KPI, chamados em série.
- **Correção proposta:** agrupar as queries independentes num `Promise.all`. **S**.
- **Fonte:** anexo de tema (D3).

#### [P2-11] Sessão e planta lidas várias vezes por navegação
- **Onde:** o callback `session` faz uma transação com 2 queries (`lib/auth/options.ts:148-160`), e o `getServerSession` é chamado no layout seguro, no layout da planta e na página (22 ficheiros), sem `React.cache`.
- **Correção proposta:** envolver a sessão e a planta num `cache()` por pedido. **S**.
- **Fonte:** anexo de tema (D4).

#### [P2-12] O dicionário de UI das 7 línguas (254 KB de fonte) vai para o bundle do cliente
- **Onde:** `lib/ui-language.ts` (4 576 linhas) é importado como valor em componentes cliente: `group-safety-dashboard.tsx:10`, `environment-dashboard-board.tsx:26`, `safety-communication-pyramid.tsx:8` e outros.
- **Correção proposta:** resolver os textos no servidor e passar ao cliente só a língua ativa. **M**.
- **Fonte:** anexo de tema (D6).

#### [P2-13] Mascote enviada em ~1080/2048 px para ser mostrada a 22–88 px, com preload em todas as páginas
- **Onde:** `components/feature/max-mascot.tsx:20-27` (sem `sizes`, `preload` no launcher), usada por cada mensagem do chat.
- **Correção proposta:** `sizes` correto, sem `preload`, e uma versão pequena do PNG. **S**.
- **Fonte:** anexo de tema (D7).

#### [P2-14] A arquitetura do tema black são 42 blocos `!important` sobre classes da paleta
- **Onde:** `globals.css:408-683`; o `@theme inline` só expõe `background`/`foreground` (`:358-363`).
- **Evidência:**
  - 373 usos de classes de paleta não têm remapeamento.
  - As variantes `hover:`/`disabled:` não são remapeadas (41 usos em 20 ficheiros): no black, o hover fica com fundo quase branco e texto claro.
  - Falta `color-scheme: dark`, por isso os 55 inputs de data ficam com os controlos nativos claros.
- **Correção proposta:** expor tokens semânticos no `@theme` (`surface`, `text-strong`, `warning`, `danger`…) e migrar por áreas, retirando os remapeamentos à medida. Juntar `color-scheme: dark` desde já (S). A migração é **L**.
- **Fonte:** anexo de tema (T5–T7).

#### [P2-15] Lógica de estado→cor duplicada e divergente
- **Onde:** mais de 10 mapas e 70 combinações inline em 32 ficheiros. "Aberto" é vermelho nas comunicações e rosa nas ações (`lib/helpers.ts:92` vs `:106`). SIF/PSIF tem 3 estilos. Há duas pirâmides de comunicações com paletas diferentes para as mesmas categorias (`communication-pyramid.tsx:16-24` com hex fixos e `safety-communication-pyramid.tsx`). O componente `Badge` está num só ficheiro e o `Card` não é usado.
- **Correção proposta:** um único `StatusBadge` com o mapa de estados partilhado e uma só pirâmide. **M**.
- **Fonte:** anexo de tema (I2, I3).

#### [P2-16] i18n fragmentada: 5 mecanismos e cerca de 185 strings fixas
- **Onde:**
  - next-intl `messages/*.json` (~20 chaves);
  - `lib/ui-language.ts`;
  - 12 dicionários `lib/*-ui.ts`;
  - tradução LLM no servidor;
  - o tradutor de DOM (P2-8).
- **Evidência:** há cerca de 185 strings fixas em PT, EN ou mistas, e "Planta selecionada" (P2-4) é um exemplo visível.
- **Correção proposta:** escolher o mecanismo-alvo e migrar as strings fixas por módulo. **L**.
- **Fonte:** anexo de tema (I4) + browser.

### P3: polimento

- **Os KPI "Not applicable" usam o tamanho dos números grandes.** No dashboard, "Frequency rate" e "Gravity rate" mostram o texto "Not applicable" no tamanho de um valor, que ocupa 2 linhas em desktop e domina o cartão em mobile. Proposta: estado "sem dados" em texto pequeno e esbatido (`browser/n3/app-demo-lis-dashboards-*.png`). **S**.
- **Admin é uma página única muito longa.** Tem 9 200 px em mobile, com definições, módulos, SLA, QR, importação, alertas, dados mestre, formação, competências e utilizadores todos seguidos. Proposta: um índice no topo ou separadores por secção. **M**.
- **"Group KPI's"** no menu deve ser "Group KPIs". **S**.
- `prefers-reduced-motion` só cobre o mascote e o launcher, e o tour (driver.js) anima sempre. Há contraste no limite no eyebrow do `AppHero` (≈4,3:1). Os modais de alerta ficam cortados em telemóvel na horizontal. Detalhe no anexo A11y.

- **Não há code-splitting** (0 usos de `next/dynamic`). O `InternalAgentChat` é montado em todas as páginas de planta e o `CreateSewoQuick` tem 1 862 linhas (90 KB). Anexo D8.
- **O GET da página S-EWO escreve na base de dados:** `ensureDefaultShifts` faz 4 `upsert` a cada abertura (`sewo/page.tsx:71`, `lib/services/shift-service.ts:4-13`). Isto devia estar no seed ou numa migração. Anexo D9.
- **Blocos copiados e código morto:**
  - o formulário de período está duplicado entre `dashboards/page.tsx:1239-1298` e `environment-dashboard/page.tsx:231-289`;
  - há componentes órfãos: `close-action-quick.tsx`, `corporate-action-plans.tsx`, `group-safety-days-board.tsx`;
  - há classes CSS sem uso.
  - Anexo I5 e I6.
- **Escalas sem norma:** os `h2` vão de `text-sm` a `text-3xl`, há 74 tamanhos de letra arbitrários e 6 escalas de raio. Anexo I7.

## Padrões sistémicos

1. **Remapeamentos de cor globais com `!important`.** O tema black é feito por remapeamento de classes Tailwind em `globals.css` e não por tokens. Isto deixa buracos no tema escuro (P1-2) e afeta o tema claro quando o seletor está largo demais (P1-1). Cada nova classe exige uma regra nova.
2. **CSS base sem camada a competir com o Tailwind v4.** O reset de foco (P1-3) ganha a todas as utilidades. Vale a pena rever todo o CSS sem camada.
3. **Componentes-base que faltam.** Não há `Dialog`, `Field` (label + erro + descrição) nem `IconButton` partilhados, e cada formulário ou modal resolve à sua maneira. Daí vêm P1-7, P1-8, P1-9 e P2-5.
4. **Listas sem limite.** As páginas carregam tudo e filtram no cliente (P1-5).

5. **Tradução em camadas.** Cinco mecanismos de i18n e um tradutor de DOM no cliente acrescentam custo de desempenho (P2-8, P2-12) e deixam strings por traduzir (P2-16).
6. **Estado→cor sem fonte única.** Mais de 10 mapas divergentes (P2-15) fazem com que corrigir um badge não corrija os outros.

## O que está bem

- Todas as 22 rotas testadas respondem 200 nos dois tamanhos, sem erros de página nem pedidos falhados (fora o 404 da demo).
- Nenhuma página tem scroll horizontal em 390 px: as 23 tabelas estão dentro de contentores com scroll próprio.
- A semântica de base é boa: as ações são `<button>`/`<Link>` (não há `div` clicáveis), todas as imagens têm `alt`, e o `lang` do `<html>` segue o idioma ativo.
- O código-fonte está limpo no eslint (1 erro, em SCIE), e as falhas de testes e de tipos não aumentaram.
- O tema normal tem uma identidade visual coerente (cartões, hero, KPI, pirâmide de comunicações) e a hierarquia do dashboard lê-se bem.

- As bibliotecas pesadas (exceljs, pdfkit, pdfjs, sharp, SDKs de IA) só correm no servidor, e não há biblioteca de gráficos no cliente.
- Os componentes-base que existem são bem usados: 198 `<Button>`, e o `AppHero` e o `AppKpiCard` aparecem em todos os módulos.
- `text-slate-400` foi deliberadamente remapeado para #64748b (4,76:1) em `globals.css:538-541`. É uma boa decisão de contraste e evitou um falso positivo.

## Não verificado

- **O motor do Impeccable não correu.** O classificador de segurança da sessão bloqueou o download e a execução do binário (`scripts/impeccable`, v0.1.42, verificado por sha256). Por isso não houve detetor automático (`impeccable detect`), capturas `impeccable shot` nem `measure align`. A auditoria foi feita por leitura de código, como o próprio skill prevê.
- **Teclado, leitor de ecrã e movimento** não foram testados em runtime, só por leitura de código.
- **Formulário QR e kiosk públicos** não foram testados no browser, porque não há token da demo em texto (P1-12).
- **Os tempos de carregamento não são indicativos.** A demo corre em modo dev, com compilação na primeira visita (SMAT demorou 77 s na primeira abertura). Medir desempenho real exige `next build && next start`.
- **O 404 de `/api/plants/demo-lis/incident-knowledge/<id>/file`** (Knowledge Base, mobile) parece ser um anexo do seed da demo sem objeto no MinIO. Não confirmei se também pode acontecer com dados reais.
- **O tema black** só foi capturado no login. As restantes páginas foram avaliadas por código (anexo A11y P2-4).
- **Páginas de detalhe** (`/actions/[id]`, `/communications/[id]`, competências por trabalhador, equipamento SCIE) e os papéis N2, N4, N5 e N6 não foram capturados.
- **A sobreposição do tour da demo** ("Training complete") aparece nas capturas das contas demo. É estado da conta e não um defeito.

## Ordem de trabalho proposta

Cada lote pode ser aprovado isoladamente. Entre parênteses fica o tamanho.

1. **CSS global e foco (S, risco baixo, maior impacto por linha):** P1-1 (badges), P1-3 (foco nos campos), P1-4 (anel do botão), P1-2 (login black), P2-1 (eslint).
2. **Higiene rápida (S):** P2-3, P2-4, P2-6 (`escapeHtml` partilhado), P1-10 (`<main>` + skip link), P1-11, os títulos por página e "Group KPI's".
3. **Formulários acessíveis (M):** P1-7 e P1-9, de preferência com um componente `Field` partilhado; incluir P1-12 (QR público).
4. **Diálogos (M):** componente `Dialog` partilhado e migração dos 10 overlays (P1-8).
5. **Mobile (M):** menu móvel (P1-6), alvos de toque (P2-5) e alertas flutuantes.
6. **Paginação de Actions e Communications (M a L):** P1-5, com testes de filtros e exportação.
7. **Investigação (sem código):** confirmar que fornecedor de tradução está ativo em produção e que dados recebe (P2-8, privacidade), e reproduzir o aviso de hidratação (P2-2).

8. **Tema black (M):** P1-13 e P1-14, `color-scheme: dark` e as variantes `hover:`/`disabled:` (P2-14, parte S). A migração completa para tokens semânticos (P2-14, L) é uma decisão de arquitetura à parte.
9. **Desempenho rápido (S):** P2-9, P2-10, P2-11 e P2-13. Depois, P2-8 e P2-12 (M).
10. **Consistência (M):** `StatusBadge` e mapa de estados únicos, uma só pirâmide (P2-15), e limpeza de código morto (P3).
11. **i18n (L):** escolher o mecanismo-alvo e migrar as strings fixas (P2-16).

Os itens marcados **[SCIE: só reportar]** ficam fora de todos os lotes e só avançam com pedido explícito.
