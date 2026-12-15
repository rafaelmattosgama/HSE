# Auditoria — Acessibilidade e Design Responsivo (ma-hse)

Data: 2026-12-11 · Âmbito: só leitura do código (nada foi corrido nem alterado) · Base: `c:\HSE\ma-hse` (Next 16.2 / Tailwind 4.1.18 / lucide-react 0.525)

## Pontuações

| Dimensão | Nota (0-4) | Justificação |
|---|---|---|
| Acessibilidade | **1 — falhas graves** | A base semântica é boa (só há `<button>`/`<Link>` clicáveis, todas as imagens têm alt, `lang` dinâmico, `aria-current`), mas a app inteira tem problemas sistémicos de nível A/AA: foco quase invisível nos campos e nos botões primários, ~113 controlos sem label, 10 modais sem semântica de diálogo e mensagens de estado que não são anunciadas. |
| Responsivo | **2 — parcial** | As grelhas são fluidas, as 23 tabelas têm scroll horizontal e o chat está bem dimensionado. Mas não há navegação móvel (a sidebar empurra ~850 px de links para cima do conteúdo), os alertas flutuantes e os elementos sticky não têm limites para ecrãs pequenos, e não há layout em cartões para as tabelas operacionais. |

## Contagem por severidade

P0: 0 · P1: 9 · P2: 13 · P3: 3 (total: 25)

Notas de método: todas as contagens vêm de grep/scripts sobre `components/` e `app/` (*.tsx). Os casos marcados "estimado" ou "não verificado em runtime" foram deduzidos do código sem correr a app. Os ficheiros de equipamento de incêndio vão marcados **[SCIE - só reportar]**.

---

## P1 — Dificuldade grave / falha WCAG AA

### P1-1 · O reset global de foco anula o foco de todos os campos de formulário (sistémico)
- **Onde:** `app/globals.css:384-396` (`input, textarea, select { outline: none }` + `input:focus { box-shadow: 0 0 0 2px color-mix(var(--primary) 22%, transparent) }`) e `app/globals.css:398-401` (placeholder).
- **Evidência:** estas regras estão **fora de `@layer`**. Com Tailwind v4, os utilitários vivem em `@layer utilities`, e o CSS sem camada ganha sempre, seja qual for a especificidade. Consequências:
  - o anel de foco efetivo é de 2 px a 22% de alfa (≈ #c7cfdd sobre branco, **≈1,6:1**, abaixo dos 3:1);
  - as classes por componente `focus:ring-*`, `focus-visible:ring-*` e `outline-*` nos campos ficam **sem efeito**. Exemplos: `plant-switcher.tsx:75` (`focus:ring-teal-100`), `internal-agent-chat.tsx:389` (`focus-visible:ring-[var(--primary)]`) e `.app-field:focus` (`globals.css:775-778`, cujo box-shadow também é anulado; só muda a cor da borda, ≈2,6:1);
  - checkboxes e radios também perdem o outline.
- **Contagem:** 306 de 381 campos de texto/select/textarea em 52 ficheiros dependem só deste foco; mais 29 checkbox/radio em 18 ficheiros.
- **Impacto:** quem usa teclado não vê onde está o foco nos formulários (comunicações, ações, S-EWO, admin). Falha 2.4.7 (AA) e 1.4.11.
- **Correção proposta (S):** passar estas regras para `@layer base`, trocar `outline:none` por `:focus-visible { outline: 2px solid var(--brand-700); outline-offset: 2px }` (no tema black, `--brand-700` já é #7fa3ff) e subir a cor do placeholder para ≥4,5:1 (ex.: `var(--text-muted)` a 100%).

### P1-2 · O primitivo `Button` tem anel de foco invisível nas variantes default e destructive (sistémico)
- **Onde:** `components/ui/button.tsx:6` e `:10`, `:12`.
- **Evidência:** `focus-visible:outline-none focus-visible:ring-2` sem cor de anel. Em Tailwind v4 a cor por omissão é `currentColor` (confirmado em `node_modules/tailwindcss/dist`). A variante default usa `!text-[var(--primary-foreground)]`, ou seja #f8fafc, o que dá um anel quase branco sobre fundo branco (**≈1,04:1**). A destructive (`text-white`) tem o mesmo problema. No tema black o anel fica #020407 sobre preto. Além disso, `outline-none` deixa o botão sem indicador nenhum em modo de alto contraste (forced-colors), onde o box-shadow não é desenhado.
- **Contagem:** 198 `<Button>` em 61 ficheiros; ~90 são default/destructive (198 − 74 secondary − 34 ghost; valor aproximado porque algumas variantes são dinâmicas).
- **Impacto:** os botões de ação principais (Guardar, Criar, Confirmar) não mostram foco. Falha 2.4.7.
- **Correção proposta (S):** trocar por `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-700)]`. Uma linha corrige os 61 ficheiros.

### P1-3 · Modais e overlays sem semântica de diálogo nem gestão de foco (sistémico)
- **Onde:** há 15 overlays `fixed inset-0`. **10 não têm `role="dialog"`**: `add-competence-worker-modal.tsx:113`, `competence-urgent-alert.tsx:119`, `occupational-health-manager.tsx:39` (modal de trabalhador), `repeatability-alert-modal.tsx:95`, `safety-communication-floating-alert.tsx:99`, `user-manager.tsx:467` (popup de sucesso/erro) e, **[SCIE - só reportar]**, `add-fire-equipment-modal.tsx:147`, `fire-checklist-execution-form.tsx:160`, `fire-equipment-tag-enrolment.tsx:55` e `fire-equipment-urgent-alert.tsx:118`. Os 5 que têm `role="dialog"` (`competence-cell-detail-panel.tsx:186`, `sewo-validation-history.tsx:174`, `sewo-validation-queue.tsx:224`, `sewo-workspace.tsx:375`, `welcome-modal.tsx:76`) não tratam Esc nem foco, **exceto o `welcome-modal`**.
- **Evidência:** não há biblioteca de focus-trap nem `inert` no projeto. **4 destes modais abrem sozinhos** quando a página da planta carrega (repetibilidade, comunicação de segurança, competências urgentes e incêndio urgente, este último SCIE; ver `[plant]/layout.tsx:275-299`). Ficam no fim do DOM, por isso quem usa teclado tem de percorrer a página inteira por trás do overlay para chegar aos botões. `aria-modal="true"` sem mover o foco deixa o foco fora do diálogo.
- **Impacto:** quem usa leitor de ecrã não sabe que abriu um modal, e quem usa teclado fica com o foco "atrás" do overlay. Falha 2.4.3, 4.1.2 e 1.3.1.
- **Correção proposta (M):** criar um primitivo `components/ui/dialog.tsx` com `<dialog>.showModal()` nativo, que já é usado e funciona em `plant-training-manager.tsx:85,108` e `safety-communication-pyramid.tsx:73,135`, ou extrair o padrão do `welcome-modal.tsx:35-68` (trap, Esc, devolução de foco). Depois migrar os 14 overlays. Os 4 SCIE só com autorização.

### P1-4 · ~113 controlos de formulário sem label programático (sistémico)
- **Onde (principais):** `create-communication-quick.tsx:259-283` e seguintes (15), `communication-detail-editor.tsx:345-569` (13), `create-action-quick.tsx:139-236` (11), `corporate-plant-form.tsx:186-243` (11), `master-data-manager.tsx:494-677` (8), `user-manager.tsx:323-410` (8), `create-smat-audit.tsx:383-559` (7), `n0-master-data-manager.tsx:785-944` (7), mais 18 ficheiros com 1-4 cada. **[SCIE - só reportar]:** `fire-checklist-execution-form.tsx:275-295` (3), `fire-equipment-list.tsx:312-329` (3), `fire-equipment-tag-scan-button.tsx:240` (1).
- **Evidência:** dos 427 controlos, 113 em 26 ficheiros não têm `<label>` envolvente, `htmlFor`/`id`, `aria-label` ou `aria-labelledby`. Por tipo: **47 `<select>` usam só a primeira `<option>` como pseudo-label** (ex.: `create-communication-quick.tsx:276` `<option value="">{text.department}</option>`), **4 `type="date"` não têm nome nenhum** (ex.: `create-action-quick.tsx:231` prazo) e ~52 inputs/textareas usam só placeholder, cujo contraste é ≈3,1:1 (P1-1).
- **Falsos positivos excluídos:** `competence-cell-detail-panel.tsx` (helper `FormField`, :574) e `occupational-health-manager.tsx` (helper `field`), que embrulham em `<label>`. Também `close-action-quick.tsx`, que é código morto sem importadores.
- **Impacto:** o leitor de ecrã anuncia "caixa de combinação, Turno A" sem dizer o que é o campo. Para quem vê, o "label" desaparece quando se escolhe um valor. Falha 1.3.1, 3.3.2 e 4.1.2 (A).
- **Correção proposta (M):** reutilizar o padrão `FormField` (label visível + controlo) num `components/ui/form-field.tsx` partilhado. Nos filtros compactos, usar no mínimo `aria-label`.

### P1-5 · Formulário público QR (`/r/[plantCode]/report`): labels soltos, combobox inacessível e mensagens mudas
- **Onde:** `app/(public)/r/[plantCode]/report/route.ts:279-358` (labels), `:268` (CSS do combo), `:329-345` (combos), `:473-562` (`setupSearchableSelect`), `:366` (`#msg`).
- **Evidência:**
  - 13 `<label>` **sem `for`**. Só o das fotos (`:360`) está ligado, e só 2 controlos têm `id` (`type`, `eventDatetime`).
  - O combobox "trabalhador envolvido" e o "natureza da lesão" não têm `role="combobox"`/`listbox`, `aria-expanded` nem setas. Ao fazer Tab do input para a 1.ª opção, o `blur` (`:559-560`) fecha a lista e apaga os botões em 120 ms, e **o foco perde-se**. A única via por teclado é escrever o rótulo exato ("123 - Nome"). O trabalhador é obrigatório para `UNSAFE_ACT` (`:645-648`).
  - `.combo-option:focus { outline: none }`, com fundo #ecfdf5 sobre branco (≈1,07:1).
  - `<p id="msg">` não é live region, por isso o sucesso e os erros de envio não são anunciados.
- **Impacto:** é a única porta de entrada sem login (QR no chão de fábrica, quase sempre em telemóvel). Quem usa leitor de ecrã ou só teclado **pode ficar impedido** de submeter um ato inseguro (possível P0 para utilizadores de leitor de ecrã; não verificado em runtime).
- **Correção proposta (M):** `for`/`id` em todos os pares, `role="status" aria-live="polite"` em `#msg`, padrão ARIA combobox (setas, Enter, Esc, `aria-activedescendant`) e fechar a lista só quando o foco sai do conjunto input+lista.

### P1-6 · Mensagens de estado e de erro não são anunciadas; erros não ligados aos campos (sistémico)
- **Onde (principais):** `create-communication-quick.tsx:434`, `create-sewo-quick.tsx:1856`, `create-action-quick.tsx:240`, `create-smat-audit.tsx:507`, `communication-detail-editor.tsx:380,577`, `master-data-manager.tsx:709`, `change-password-form.tsx:107`, `user-settings-panel.tsx:180,264`, `app/(auth)/login/page.tsx:278-282`.
- **Evidência:** 50 de 67 renderizações `{message|error ? <p…>}` não têm `role="status"`/`"alert"`/`aria-live`, e 40 ficheiros com estado de mensagem não têm live region nenhuma. **`aria-invalid`: 0 ocorrências** no código. `aria-describedby` aparece só 5 vezes, nenhuma para erros de campo. Em `create-action-quick.tsx:240`, a diferença entre erro e sucesso está só na cor (vermelho/verde).
- **Impacto:** quem usa leitor de ecrã submete o formulário e não sabe se gravou. Falha 4.1.3 (AA) e 3.3.1.
- **Correção proposta (S-M):** um componente `<FormMessage tone>` com `role="status"` (sucesso) / `role="alert"` (erro). Nos erros de campo, usar `aria-invalid` + `aria-describedby`.

### P1-7 · O shell das plantas não tem `<main>` nem skip link
- **Onde:** `app/(secure)/app/[plant]/layout.tsx:251-272` (o conteúdo está num `<section>` sem nome) e `app/(secure)/app/layout.tsx:86-123`.
- **Evidência:** **20 de 27 páginas seguras não têm `<main>`**: todas as rotas `[plant]/*`, `/app/validation` e `/app/corporate/knowledge-base`. Não existe skip link em nenhuma rota (grep `skip`/`sr-only` em `app/`: 0 na UI). O `<nav>` da sidebar (`plant-nav.tsx:24`) não tem `aria-label`.
- **Impacto:** em cada página, quem usa teclado passa por ~15-20 paragens (topbar, seletor de planta, 13-14 links) antes do conteúdo. Quem usa leitor de ecrã não tem o landmark principal. Afeta 2.4.1 (A). Os h1 existem e atenuam para leitores de ecrã, não para teclado.
- **Correção proposta (S):** trocar `<section className="min-w-0 space-y-5">` por `<main id="conteudo">` e pôr um link "Saltar para o conteúdo" (`sr-only focus:not-sr-only`) no início do `app-shell`.

### P1-8 · Chat do agente (MAX): foco perdido ao abrir/fechar e respostas não anunciadas
- **Onde:** `components/feature/internal-agent-chat.tsx:201` (`setIsOpen(true)`), `:328-350` (o launcher desmonta), `:356` (fechar), `:359-373` (lista de mensagens).
- **Evidência:** abrir desmonta o botão launcher sem mover o foco para o painel/textarea, e fechar desmonta o painel sem devolver o foco: nos dois casos o foco vai para `<body>`. A lista de mensagens não tem `role="log"`/`aria-live`, e o indicador "a processar" (`:381`) não é `role="status"`. Não há Esc para fechar.
- **Impacto:** a resposta do agente (e os pedidos de confirmação de escrita) não chega a quem usa leitor de ecrã, e quem usa teclado perde a posição. Falha 2.4.3 e 4.1.3.
- **Correção proposta (S):** focar a textarea ao abrir e devolver o foco ao launcher ao fechar, `role="log" aria-live="polite"` no contentor das mensagens, `role="status"` no "a processar" e Esc para fechar.

### P1-9 · Não há navegação móvel: a sidebar empilha ~850 px de links antes do conteúdo
- **Onde:** `app/(secure)/app/[plant]/layout.tsx:251-259` (`grid-cols-1 … md:grid-cols-[240px_minmax(0,1fr)]`, a `<aside>` aparece sempre) e `components/layout/plant-nav.tsx:24-74`.
- **Evidência:** abaixo de `md` não há hamburger, `<details>` nem drawer. Para N1-N3 o `PlantSwitcher` (~120 px) mais até 14 links de ~42 px + 8 px de gap dá **≈850 px** (estimado) antes do 1.º conteúdo, em todas as páginas e somando ao topbar, que no telemóvel quebra para 2 linhas.
- **Impacto:** em telemóvel (supervisores e segurança no terreno) cada navegação obriga a fazer scroll de um ecrã inteiro. Dificuldade grave.
- **Correção proposta (M):** em `<md`, colapsar a `<aside>` num disclosure ("Menu · Planta X") ou num drawer, que pode reutilizar o primitivo de diálogo do P1-3. Manter a sidebar sticky a partir de `md`.

---

## P2 — Menor, com contorno

### P2-1 · Botões-toggle sem estado exposto (`aria-pressed`)
- **Onde:** `corporate-plant-manager.tsx:631,679` (`app-chip--active`), `dashboard-visualization-studio.tsx:640,675`, `language-selector.tsx:38-47`, mais `plant-monthly-inputs-form.tsx` (4), `create-sewo-quick.tsx` (2), `incident-knowledge-workspace.tsx` (1) e **[SCIE - só reportar]** `fire-checklist-execution-form.tsx` (1).
- **Evidência:** ~15 botões em 8 ficheiros indicam "selecionado" só pela cor. No projeto inteiro há apenas 7 `aria-pressed` (6 ficheiros, ex.: `body-zone-picker.tsx:343`).
- **Impacto:** o leitor de ecrã não indica que o filtro ou tipo de gráfico está ativo (4.1.2).
- **Correção proposta (S):** `aria-pressed={active}`. Nos nomes de idioma, juntar `lang={code}`.

### P2-2 · `UserMenu` declara `aria-haspopup="menu"` sem implementar menu
- **Onde:** `components/layout/user-menu.tsx:90-147`.
- **Evidência:** os itens não têm `role="menu"`/`menuitem` nem setas, e o foco não entra no menu. Esc fecha. Sair com Tab deixa o menu aberto (só fecha com `mousedown` fora, `:26-30`). O erro `:145` não é live region.
- **Impacto:** quem usa leitor de ecrã ouve "menu" e espera navegar com setas, o que não funciona.
- **Correção proposta (S):** usar o padrão disclosure (tirar `aria-haspopup="menu"`, manter `aria-expanded` + `aria-controls`) e fechar no `focusout`.

### P2-3 · Combobox interno (`SearchableEmployeeSelect`): opção ativa invisível e não anunciada
- **Onde:** `components/ui/searchable-employee-select.tsx:93-140`, usado em `create-communication-quick`, `communication-detail-editor` e `create-sewo-quick`.
- **Evidência:** tem setas, Enter e Esc (bom), mas falta `aria-activedescendant` e as opções não têm `id`. O destaque da opção ativa é `bg-slate-50`, que o tema converte em #f8fafc sobre branco (≈1,04:1).
- **Impacto:** ao navegar com setas, nem quem vê nem quem usa leitor de ecrã sabe qual é a opção ativa nos 3 formulários principais.
- **Correção proposta (S):** `id` por opção + `aria-activedescendant`, e destaque com `bg-[var(--brand-100)]` mais contorno.

### P2-4 · Tema "black": a lista de remapeamento deixa texto escuro sobre fundo escuro
- **Onde:** `app/globals.css:527-683` (remapeamento por classe); casos como `app/(secure)/app/settings/page.tsx:156,160` (`app-toolbar text-blue-900`, ≈1,6:1), `internal-agent-chat.tsx:360` e o aviso de confirmação (`text-amber-950`), `user-menu.tsx:129` e `user-manager.tsx:386` (`text-amber-800`, ≈2,4:1) e `demo-banner.tsx:14` (`bg-amber-400` não remapeado + `text-slate-900` convertido em #f8fbff, ≈1,6:1; só no modo demo).
- **Evidência:** ~45 ocorrências de cores não remapeadas (`text-amber-800/950`, `text-blue-700/800/900`, `text-rose-600`, `text-red-600`, `text-indigo-700`) em ~25 ficheiros.
- **Impacto:** falha 1.4.3 só para quem escolhe o "modo poupança". Classificado P2 por ser um tema opcional.
- **Correção proposta (M-L):** a médio prazo, tokens semânticos (`text-[var(--warning)]`, `text-[var(--info)]`) em vez de uma lista de exceções por classe. Remendo rápido: acrescentar estas 10 classes ao remapeamento.

### P2-5 · Todas as páginas têm o mesmo `<title>`
- **Onde:** `app/layout.tsx:21-24` (`"MAx Safety"`); só `app/maintenance/page.tsx` tem metadata própria.
- **Evidência:** nenhum `generateMetadata`/`metadata` nas 27 páginas seguras.
- **Impacto:** separadores e histórico indistinguíveis; o leitor de ecrã anuncia sempre o mesmo título. Tecnicamente é uma falha 2.4.2 (A), classificada P2 pelo impacto moderado.
- **Correção proposta (S-M):** `generateMetadata` com "Módulo · Planta · MAx Safety", usando o dicionário de UI.

### P2-6 · Login: idioma, anúncio de erro, autocomplete e controlo morto
- **Onde:** `app/(auth)/login/page.tsx:13-18`, `:173-286` (texto), `:206-228` (inputs), `:240-244`, `:278-282`.
- **Evidência:**
  - Todo o texto está em inglês fixo, mas `<html lang>` vem do locale (`app/layout.tsx:37`, `pt` por omissão) e o login não inclui o `UiLanguageRuntime`, o que dá lang="pt" com conteúdo em inglês (3.1.1, A).
  - O erro não é live region.
  - Faltam `autoComplete="email"` e `"current-password"` (1.3.5, AA). Em todo o projeto só `backup-manager` e `user-settings-panel` usam autocomplete.
  - O botão "Forgot your password?" não tem `onClick`.
- **Impacto:** primeira impressão para quem usa leitor de ecrã (pronúncia errada, erro silencioso) e controlo enganador.
- **Correção proposta (S):** usar `next-intl` ou forçar `lang="en"` no contentor, `role="alert"` no erro, `autoComplete`, e esconder ou implementar o "Forgot".

### P2-7 · `HelpPopover`: o conteúdo de hover não é "hoverable"
- **Onde:** `components/ui/help-popover.tsx:89-96` (`onMouseLeave` fecha) e `:122-137` (portal em `document.body`).
- **Evidência:** o popover fica fora do contentor, por isso ao mover o rato do botão para o texto o `mouseleave` fecha-o (1.4.13, AA; o clique fixa-o, que é o contorno). Usa ainda `--brand-500`, que não existe (`:118`; só funciona porque o anel cai em `currentColor`).
- **Impacto:** quem usa ampliação ou tem tremor não consegue ler a ajuda em hover.
- **Correção proposta (S):** atrasar o fecho e incluir o `popoverRef` no teste de saída; trocar o token por `--brand-400`.

### P2-8 · Gráficos SVG sem nome acessível
- **Onde:** `dashboard-visualization-studio.tsx:419` (donut) e `:493` (Pareto), `environment-dashboard-board.tsx:415` e `:656`.
- **Evidência:** 4 dos 9 gráficos não têm `role="img"`/`aria-label`. Os outros estão bem (ex.: `dashboard-visualization-studio.tsx:285,350`, `plant-safety-rankings.tsx:63`).
- **Impacto:** o leitor de ecrã lê `<text>` soltos ou nada (1.1.1).
- **Correção proposta (S):** `role="img"` + `aria-label` com o resumo, ou uma tabela `sr-only`.

### P2-9 · Alertas flutuantes e launcher cobrem o ecrã em telemóvel
- **Onde:** `action-floating-alert.tsx:100` (`fixed right-4 top-24 … w-[calc(100%-2rem)]`, até 3 cartões, `:59`), `sewo-approval-floating-alert.tsx:100` (`fixed left-1/2 top-20`, até 3 cartões, `:84`) e `globals.css:71-88` (launcher fixo em baixo à direita, 64×96 px no telemóvel).
- **Evidência:** os alertas não têm `max-h` nem `overflow-y-auto`. Os dois stacks (z-96 e z-95) ocupam a largura toda no telemóvel e **sobrepõem-se** num N1 (não verificado em runtime). O launcher pode tapar a coluna sticky de ações das tabelas (`actions-table.tsx:319`) e a barra de gravar sticky (`plant-monthly-inputs-form.tsx:1079`).
- **Impacto:** o conteúdo e o "Marcar todos como lidos" podem ficar fora de alcance (o contorno é fechar um a um). Há risco de 2.4.11 (foco tapado).
- **Correção proposta (S-M):** uma única bandeja de notificações com `max-h-[calc(100dvh-8rem)] overflow-y-auto` e, em `<sm`, reduzir para 1 cartão + contador. Reservar `padding-bottom` para o launcher.

### P2-10 · Elementos sticky sem breakpoint
- **Onde:** `corporate-plant-manager.tsx:544` (`sticky top-6 max-h-[calc(100vh-7rem)]` aplicado também quando a grelha é de 1 coluna, `<xl`; o prefixo `xl:` foi tirado de propósito segundo o AGENTS.md) e `app/(secure)/app/settings/page.tsx:150` (cabeçalho `sticky top-3 z-20 p-6` com h1, links e seletor).
- **Evidência:** abaixo de `xl` a lista de plantas fica presa no topo enquanto o resto passa por cima, com espreitas entre os gaps. Nas definições N0, o cabeçalho sticky ocupa ~1/3 do ecrã no telemóvel e pode tapar o foco (2.4.11). Estimado; não verificado em runtime.
- **Impacto:** área útil reduzida e sobreposições em tablet/telemóvel.
- **Correção proposta (S):** `xl:sticky xl:top-6 xl:max-h-[…]` e `lg:sticky` no cabeçalho das definições.

### P2-11 · Tabelas operacionais só com scroll horizontal em telemóvel
- **Onde:** `communications-table.tsx:408` (`min-w-[1050px]`), `actions-table.tsx:276` (`min-w-[1040px]`), `occupational-health-manager.tsx:39` (`min-w-[1100px]`), `user-manager.tsx:420` (`min-w-[860px]`) e **[SCIE - só reportar]** `fire-equipment-list.tsx:354` (`min-w-[1040px]`).
- **Evidência:** as 23 tabelas têm wrapper com scroll (bom), mas no código inteiro há **1** layout alternativo para móvel (`group-safety-dashboard.tsx:246`, `sm:hidden`) e 0 `hidden md:table`.
- **Impacto:** num ecrã de 360 px veem-se ~2 colunas de 10. Ver as próprias comunicações e ações é penoso para operadores e supervisores.
- **Correção proposta (M-L):** lista de cartões em `<md` para comunicações e ações (e para incêndio, se autorizado).

### P2-12 · CSS do formulário QR público: overflow e zoom iOS
- **Onde:** `app/(public)/r/[plantCode]/report/route.ts:248-271`.
- **Evidência:** não há `box-sizing: border-box`, e `input, textarea { width:100%; padding:10px; border:1px }` dá 100% + 22 px, ou seja os campos **saem ~6 px do cartão** (o `select` é border-box por UA). Não há `font-size` nos campos (fica a ~13,3 px por omissão), por isso o iOS faz zoom ao focar. Na app interna, `.app-field` tem 15 px (`globals.css:766`) e a maioria dos campos `text-sm` 14 px.
- **Impacto:** aspeto partido e saltos de zoom no formulário mais usado em telemóvel.
- **Correção proposta (S):** `*,*::before,*::after{box-sizing:border-box}` e `font-size:16px` nos campos em `max-width:640px`.

### P2-13 · Alvos de toque pequenos para uso em fábrica
- **Onde:**
  - `globals.css:960-966` (`.app-icon-button` 36 px), `:935-944` (`.app-toolbar` min 36 px), `:780-789` (`.app-chip` min 36 px), `button.tsx:17` (`sm` = h-9, 36 px);
  - botões de fechar `p-1` + ícone h-4 = **24 px** em `action-floating-alert.tsx:143`, `competence-urgent-alert.tsx:164`, `safety-communication-floating-alert.tsx:144`, `sewo-approval-floating-alert.tsx:133`, `demo-script-index.tsx:116` e **[SCIE - só reportar]** `fire-equipment-urgent-alert.tsx:163`;
  - 12 botões de mês com `h-2` (8 px) em `plant-monthly-inputs-form.tsx:716-728`.
- **Evidência:** a maioria cumpre o mínimo de 24×24 do 2.5.8 (AA). Os botões de mês valem pela exceção de controlo equivalente (`:991`), mas tudo fica abaixo dos 44 px recomendados para luvas e telemóvel.
- **Impacto:** toques falhados e fecho acidental de alertas.
- **Correção proposta (S):** `min-h-11 min-w-11` nos ícones de fechar e `.app-icon-button`/`.app-toolbar` a 44 px em `pointer: coarse`.

---

## P3 — Polimento

### P3-1 · `prefers-reduced-motion` só cobre o mascote
- **Onde:** `globals.css:285-303` (cobre o launcher e o mascote, bem). Ficam de fora: `onboarding-tour.tsx:121-122` (`animate: true, smoothScroll: true` no driver.js), `incident-knowledge-workspace.tsx:550` (`scrollIntoView({behavior:"smooth"})`), 7 `animate-pulse` (`dashboards/loading.tsx:4-8`, `corporate/loading.tsx:8-9`), 1 `animate-spin` e os transforms de hover (`.app-icon-button` :981, `.app-nav-link` :1008).
- **Evidência:** 0 utilizações de `motion-reduce:`/`motion-safe:`. O volume de animação é baixo.
- **Impacto:** pequeno desconforto para quem é sensível a movimento.
- **Correção proposta (S):** ler `matchMedia('(prefers-reduced-motion: reduce)')` no tour e no scroll, e juntar `motion-reduce:animate-none` aos skeletons. Os skeletons também não têm `aria-busy` nem texto `sr-only`.

### P3-2 · Contraste e tamanho de texto no limite (tema normal)
- **Onde:** eyebrow do `AppHero` (`app-surface.tsx:39` + `globals.css:743-749,721-727`): #64748b sobre o gradiente radial do canto superior esquerdo ≈4,3-4,4:1 (**estimado**; 10 heróis). Badges `bg-slate-100 text-slate-500` (`add-competence-worker-modal.tsx:168`, `professional-risks-manager.tsx:310`, `plant-monthly-inputs-form.tsx:643`): com o remapeamento, #64748b sobre #eef2ff ≈4,25:1. Texto de 10-11 px: 26× `text-[11px]` e 6× `text-[10px]` (ex.: `corporate-plant-manager.tsx:584-590`). O login usa tamanhos em px fixos.
- **Impacto:** legibilidade marginal, sobretudo com ampliação ou em ecrãs de fábrica.
- **Correção proposta (S):** `--text-muted` → #5b6b82 (≈5,3:1) e mínimo de 12 px.

### P3-3 · Modais de alerta cortados em telemóvel na horizontal
- **Onde:** `competence-urgent-alert.tsx:119-132`, `repeatability-alert-modal.tsx:95-108`, `safety-communication-floating-alert.tsx:99-112` (e **[SCIE - só reportar]** `fire-equipment-urgent-alert.tsx:118`).
- **Evidência:** o overlay usa `items-center` sem `overflow-y-auto` exterior. O corpo tem `max-h-[60vh]` e soma cabeçalho e rodapé, o que passa os ~360 px de altura em paisagem e corta o topo/rodapé (estimado).
- **Impacto:** os botões de reconhecer o alerta podem ficar inacessíveis em paisagem.
- **Correção proposta (S):** `overflow-y-auto` no overlay + `max-h-[100dvh]` no painel. Fica resolvido de vez com o primitivo do P1-3.

---

## O que está bem

- **`lang` dinâmico:** `app/layout.tsx:37` (`lang={locale}`) e `ui-language-runtime.tsx:52` (sincroniza com o locale da UI). O formulário QR público tem `lang` do locale com texto coerente (`report/route.ts:242`).
- **Sem div/span clicáveis:** os 318 `onClick` estão em `button`/`Button`/`Link`/`a`. A única exceção é um `<path>` SVG com `role="button"`, `tabIndex`, teclas e `aria-pressed` (`body-zone-picker.tsx:340-360`), bem feito.
- **Imagens:** as 6 `img`/`Image` têm `alt`, e o mascote é decorativo (`alt=""`). Os ícones lucide 0.525 são `aria-hidden` por omissão (`node_modules/lucide-react/dist/esm/Icon.js:32`), o que exclui falsos positivos em ícones decorativos. Só há 2 botões só-ícone sem nome (`occupational-health-manager.tsx:39`, fechar modal e fechar exame).
- **Tabelas:** 23/23 dentro de `overflow-x-auto`/`.app-table-shell` (`globals.css:810-816`). `communications-table.tsx:411-415` tem `aria-sort` correto (`ascending`/`descending`). A matriz de competências usa `role="region" tabIndex={0} aria-label` (`competence-matrix-manager.tsx:357`), e as células têm `aria-label` com estado + nome.
- **Navegação:** `aria-current="page"` em `plant-nav.tsx:33,59`, `settings-scope-navigation.tsx:16` e `training-area-navigation.tsx`, com `<nav aria-label>` nos dois últimos.
- **Diálogos de referência:** `welcome-modal.tsx:35-68` (trap, Esc, devolução de foco) e o `<dialog>` nativo em `plant-training-manager.tsx` e `safety-communication-pyramid.tsx` servem de modelo para o P1-3.
- **Chat em telemóvel:** `globals.css:94-99` usa `min()`, `dvh` e `safe-area-inset`; as ações rápidas têm `min-h-11`; a textarea tem label `sr-only`.
- **Pirâmide de segurança:** cores centralizadas (`globals.css:49-56`), contraste calculado OK nos dois temas, lista com `aria-label` por camada.
- **Zoom:** não há `maximum-scale`/`user-scalable=no`. Uso responsivo extenso (sm 92, md 174, lg 87, xl 57 prefixos; 11 container queries) e `min-w-0` nas grelhas de conteúdo.
- **Falso positivo descartado — `text-slate-400`:** as 13 ocorrências são remapeadas para `--text-muted` (#64748b, 4,76:1 em branco) por `globals.css:538-541`, nos dois temas, porque o `<html>` tem sempre `data-theme`.

## Não verificado

- **Comportamento em runtime** (a app não foi corrida): overflow real a 320/375 px, visibilidade efetiva do foco, sobreposição dos dois stacks de alertas e comportamento do combobox público com NVDA/VoiceOver (P1-5 pode subir a P0).
- **Contraste sobre gradientes** (eyebrow do `AppHero`, KPI cards) só estimado por cálculo.
- **`UiLanguageRuntime`** (`ui-language-runtime.tsx:63-175`): traduz texto e `aria-label`/`title`/`placeholder` por MutationObserver depois do render. Não confirmei o impacto em leitores de ecrã (texto lido no idioma original antes da tradução, live regions repetidas). Atenua as strings fixas em pt/en (ex.: `plant-switcher.tsx:53-89`, `theme-toggle.tsx:31`).
- **Acessibilidade do driver.js** (tour), por ser de terceiros, e os scripts de demo.
- **Página pública SCIE** `app/scie/[tagCode]/page.tsx` e os componentes de incêndio: listados, mas não auditados a fundo [SCIE - só reportar].
- **Ordem de headings** dentro dos componentes grandes (ex.: `create-sewo-quick.tsx`, 1862 linhas): não percorrida toda.
- **Fora de âmbito (segurança):** `app/(public)/r/[plantCode]/kiosk/route.ts:28` interpola `plantName` (e `token` em `:34`) no HTML sem `escapeHtml`. Ainda: `lang="en"` fixo (`:12`) e texto interno ("N6 access without email…", `:29`) visível ao público. Passar à revisão de segurança.
