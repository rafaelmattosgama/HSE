# Lote 8: tema black (14/12/2026, sem commit)

Cobre P1-13, P1-14, o `color-scheme` e as variantes `hover:`/`disabled:` (P2-14, parte S). A migração para tokens semânticos (P2-14, L) continua por decidir.

## O que mudou

**P1-13: texto branco sobre preenchimentos que ficam azul-claro no black**

- Os botões e links com `bg-slate-900`, `bg-teal-700` ou `bg-[var(--brand-700)]` e `text-white` passam a usar `bg-[var(--primary)]` com `text-[var(--primary-foreground)]`, o par que a variante `default` do `Button` já usa:
  - botão "Aplicar" do painel de segurança e do painel de ambiente;
  - botões dos ecrãs de erro (corporativo e painel);
  - separadores Segurança/Ambiente do corporativo e Geral/Planta das settings N0;
  - "Aplicar" do corporativo;
  - botões dos alertas flutuantes (ações, competências, comunicações, aprovação S-EWO);
  - escolha Sim/Não do S-EWO;
  - mensagens do próprio utilizador no chat do agente;
  - botão do tema.
- Nos **links** a cor tem de ser `!text-[var(--primary-foreground)]`. O `globals.css` tem `a { color: inherit; }` fora de qualquer camada, e isso vence qualquer utilitário do Tailwind v4. Sem o `!`, o texto dos separadores ficava a 1,24:1 no tema normal (detetado na verificação no browser e corrigido).
- No ecrã de erro do painel, o anel de foco usava `--brand-500`, um token que não existe; passou a `--primary`.

**P1-14: avisos de texto escuro sobre fundos que ficam escuros**

- No black, `text-amber-800` e `text-amber-950` passam a `--warning`, e `text-blue-800` e `text-blue-900` passam a `--info`.
- Exceção: `text-amber-950` sobre `bg-amber-300`/`bg-amber-400`. Esses fundos continuam amarelo-vivo no black e o texto mantém-se escuro.
- `bg-blue-50` passa a `--info-soft` no black. Antes, o documento ativo na Base de Conhecimento ficava com texto claro sobre fundo claro.
- A ilha clara do login (`.theme-light`) repõe `--info` e `--warning`. Os links das contas demo dão 5,19:1 no black.

**Variantes e controlos nativos**

- `color-scheme: dark` no black: calendários, barras de scroll e listas de `<select>` em esquema escuro.
- Remapeamentos para as variantes em uso:
  - `hover:bg-slate-50`, `disabled:bg-slate-50`, `disabled:bg-slate-100`, `hover:bg-white`, `hover:bg-teal-100`;
  - `hover:text-slate-700/800/900/950`, `hover:text-teal-700/900`, `disabled:text-slate-400/600`;
  - só no black: `hover:bg-red-50`, `hover:bg-amber-50/100`, `hover:bg-sky-50`.
- Efeito também no tema normal: `hover:text-slate-900` e semelhantes nunca se aplicavam, porque o texto base tem `!important`. Agora o hover escurece o texto, como estava escrito.
- Ícone dos cartões KPI: a mistura passa a ser com `var(--surface)` em vez de branco. No normal fica igual; no black deixa de ser um quadrado quase branco (8,8:1).

## Verificação

- Vitest:
  - `theme-focus-styles` com 4 guardas novas: `color-scheme`, remapeamentos amber/blue com a exceção, variantes, e nenhum preenchimento de marca com `text-white` nem link com o `text-[var(--primary-foreground)]` sem `!`;
  - suite completa com as mesmas falhas da baseline, mais um timeout intermitente sob carga (`incident-knowledge-pdf-service`, passa isolado).
- tsc: 103 erros, os mesmos da baseline. ESLint limpo.
- Browser (demo, black e normal, contas N0, N1 e N3):

  | Elemento | Black | Normal |
  |---|---|---|
  | Botões primários (Aplicar, Criar…) | 8,39:1 | 13,77:1 |
  | Separadores ativos (settings, corporativo) | 8,39:1 | 13,77:1 |
  | Link "Base de Conhecimento" | 9,36:1 | 17,85:1 |
  | Ícone KPI | 8,8:1 | 4,88:1 (sem alteração) |
  | Hover na navegação | 13,24:1 | 9,9:1 |
  | Ícone ativo do botão do tema | 8,39:1 | 13,77:1 |

  Antes, no black: 1,93:1 a 2,36:1 nos botões primários e 1,26:1 em hover.

## Fica de fora

- **SCIE (só reportar):** `fire-equipment-urgent-alert.tsx:145` mantém `bg-[var(--brand-700)] text-white`. No black dá cerca de 2,4:1. A correção é a mesma dos outros alertas: `!text-[var(--primary-foreground)]` (é um `Link`).
- `help-popover.tsx:118` usa o token inexistente `--brand-500` no anel de foco (T8).
- Causa de raiz: a regra `a { color: inherit; }` fora de camada. Movê-la para `@layer base` deixava os utilitários de cor funcionar nos links, mas muda a cor de todos os links da app que hoje ignoram a classe `text-*`. Fica para a migração para tokens semânticos.
- Os remapeamentos `.app-toolbar` com `white 8–24%` mantêm-se.
