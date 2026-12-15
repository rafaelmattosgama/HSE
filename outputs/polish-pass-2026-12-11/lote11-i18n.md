# Lote 11: i18n (14/12/2026, sem commit)

Feito: os textos fixos da P2-16 passaram para dicionários e acabaram os ternários `locale === "pt"` nos componentes do lote.
Ficou de fora: a decisão do lote 7 (fornecedor de tradução A/C/E). Não toquei no tradutor DOM nem na tradução por LLM.

## Regras seguidas

**Dicionários novos:** têm as 7 línguas (en, pt, it, pl, de, ro, fr) escritas no código.

**Dicionários de módulo que já existiam em EN+PT** (ações, comunicações, S-EWO):
- as chaves novas levam só EN+PT;
- as outras línguas continuam a vir da tradução automática do módulo (cache por string, por isso só as strings novas são traduzidas);
- converter estes dicionários para 7 línguas depende do lote 7.

**Fica por traduzir de propósito:**
- marca ("MAx Safety", "Integrated Safety Platform", "MAX ·");
- textos só da demo (banner e contas, em inglês);
- página de manutenção, bilingue PT/EN de propósito (a BD pode estar em baixo durante um restauro);
- unidades ("Ton/km", "TKM");
- placeholders de exemplo.

**Terminologia:**
- planta: de "Werk", pl "zakład", it "stabilimento", ro "fabrică", fr "usine";
- comunicações: de "Meldungen", pl "Zgłoszenia";
- ações: de "Maßnahmen";
- pt-PT: "palavra-passe".

## 11a: conta

- Novo `lib/account-ui.ts`: login, palavra-passe, mudança obrigatória, definições pessoais e logout.
- Ligado a:
  - `login/page.tsx`;
  - `change-password-form`, `change-password/page.tsx`;
  - `logout-button`;
  - `user-settings-panel`.

## 11b: shell e alertas

**Novos dicionários:**
- `lib/floating-alerts-ui.ts`: bandeja de alertas, alertas S-EWO, comunicações e ações, modal de repetibilidade. O `title="Alerts"` fixo saiu do layout da planta.
- `lib/page-status-ui.ts`: `loading` e `error` do dashboard. O `loading.tsx` passou a componente de servidor, com o `aria-label` traduzido.

**Chaves novas no shell** (`lib/ui-language.ts`, 7 línguas):
- alternador de tema (passa a receber `labels` do layout);
- "requer planta" em ações e comunicações;
- "Voltar ao início";
- "Nova planta".

**Páginas:**
- "Base de Conhecimento" do corporativo vem de `ui.modules`;
- o perfil usa a língua do utilizador;
- "Nova planta" tem título de separador traduzido.

## 11c: base de conhecimento, agente, tradução automática

- **`incident-knowledge-workspace`:** +33 chaves (avisos, erros, progresso da importação, plurais) nas 8 entradas do `COPY`. Saíram todos os ternários PT/EN e as mensagens fixas em inglês.
- **`lib/agent/i18n.ts`:** +12 chaves do chat (opções, prioridades, aviso de modo mock, sugestão de filtros, estado vazio) nas 7 línguas. Saiu o `getChatCopy` do componente.
- **`machine-translation-panel`:** título e nota nas 7 línguas.

## 11d: inputs mensais, auditoria do agente, relatórios de grupo e restantes

**Novos dicionários:**
- `lib/monthly-inputs-ui.ts` (~70 chaves). Os meses vêm do `Intl` na língua ativa ("Mär", "Dez", …).
- `lib/agent-audit-ui.ts`: página de auditoria do agente, incluindo os resultados (Riuscito/Bloccato/Errore…) e as datas na língua ativa.
- `lib/corporate-reports-ui.ts`: página e formulário de relatórios de grupo, tipos de relatório e erros.
- `lib/record-code-ui.ts`: "sem código" partilhado por ações, comunicações e S-EWO.

**Chaves novas noutros dicionários:**
- Ações/comunicações: "Planta" e "A exportação fica disponível depois de selecionar uma única planta" (EN + overlay PT). Na fila de validação: "Planta".
- S-EWO: cabeçalho "Code" da tabela.
- Formulário público (`lib/public-report.ts`, 7 línguas): textos das fotos (anexar, ajuda, remover, tipo inválido, demasiado grande, demasiadas, total excedido, falha no envio).
- Dashboard (7 línguas): legenda do Pareto e "% acumulada".
- Medicina do trabalho: "Masculino/Feminino" (o resto do `COPY` continua EN+PT, ver abaixo).

**Agente:** as ações rápidas passaram a ter as 7 línguas (`QUICK_ACTION_LABELS_BY_LOCALE`).

## Testes

**Novos:**
- `account-ui.test.ts` (6);
- `shell-status-ui.test.ts`;
- `i18n-batch11-dictionaries.test.ts` (7): paridade dos dicionários novos, "sem código", ações rápidas, textos das fotos, meses, formulário mensal em alemão, formulário de relatórios em francês.

**Ajustados:**
- testes do chat do agente (+ alemão) e da tradução automática (+ polaco);
- `floating-alerts-open` e `repeatability-alert-modal`;
- `corporate-report-access`, `form-field-errors`;
- `communication-detail-editor` e `communications-table`: mock de `next-intl`, porque os componentes passaram a usar `useLocale()`.

**Corrigido de lotes anteriores:** `sidebar-disclosure.test.ts` e `status-tone.test.ts` tinham 6 erros de ESLint (`react/no-children-prop`).
- No lote 10 só tinha corrido o ESLint nos ficheiros de código, não nos testes novos.
- Agora passam o `children` por um helper tipado com `ComponentProps`. Pô-lo como 3.º argumento do `createElement` partia os tipos.

## Verificação

**Checks automáticos**
- tsc: 103 erros, iguais à baseline, todos em testes.
- `eslint .` (o script `lint`): 1 erro e 5 avisos. Todos já existem no HEAD:
  - SCIE `fire-equipment-tag-scan-button.tsx:107` (setState em efeito);
  - `Button` sem uso em `actions-table`;
  - `drawTextBoxRow` sem uso em `sewo-export`;
  - `_status` sem uso em `mock-agent`;
  - 2 variáveis sem uso em `plant-training-service`.
- Vitest completo: 17 falhas e 1738 passam (267 ficheiros).
  - 15 são as da baseline.
  - As outras 2 são timeouts de 5 s sob carga (`incident-knowledge-pdf-service`, `onboarding-demo-tour`). Isolados passam (3 ficheiros, 13 testes).
  - Os outros 5 timeouts de uma corrida anterior também passam isolados (7 ficheiros, 37 testes).
- Guarda do bundle cliente (P2-12): passa com as importações novas.
- Scanner de textos fixos: só sobra o que fica de propósito (marca, seta `&larr;`, unidades, demo, manutenção, placeholders de exemplo).

**Browser (demo :3100), com o tradutor DOM a devolver o texto original**
- As contas demo têm `en` guardado, e isso ganha ao cookie. Em cada sessão a língua foi mudada por `/api/locale` e reposta em `en` no fim (3 × 200).
- **Login (de):** E-Mail, Passwort, Passwort vergessen?, Anmelden, Mit SSO anmelden.
- **N3 em alemão:**
  - Dashboard: alternador de tema "Energiesparmodus aktivieren".
  - Chat do agente: "MAX · Interner Agent", ações rápidas, sugestão de filtros, "Optionen anzeigen/ausblenden", "Nachricht senden".
  - Inputs mensais: cabeçalho, KPIs, botões, meses Jan…Dez.
  - Base de conhecimento: textos de leitura e pesquisa.
  - Perfil: "Zurück zur Startseite", definições e palavra-passe.
- **N1 em francês:** "Rapports groupe", formulário, tipos, colunas, estado vazio; link "Base de connaissances" no corporativo.
- **N0 em italiano:** link e página "Log di audit dell'agente" (filtros, resultados, colunas, paginação); "Nuovo stabilimento" no h1 e no separador.
- Todas as páginas dão 200, sem error boundary e sem erros de consola.
- Capturas em `C:\Users\l.santos\AppData\Local\Temp\claude\ac0567a4c67c60c7\4bd10280-b1e9-4507-b5d7-776c7be018d6\scratchpad\lote11-out\`.

**Demo:** parada no fim, contentores da demo parados, `.next-demo` apagada. `ma-hse-app-1`, `ma-hse-worker-1` e o dev :3000 não foram tocados.

## 11e: lacunas do PT no dicionário partilhado (14/12, pedido "avança")

**Feito:** 78 chaves PT novas na secção `dashboard` de `lib/ui-language.ts`, pela ordem do EN:
- grupos de KPI do dashboard da planta: resultados de segurança, indicadores proativos, SIF/PSIF, ações e cumprimento, exposição e âmbito, competências e autorizações, Segurança Contra Incêndio;
- estados dos KPI ("Dentro do objetivo", "Atenção", "Crítico", "Informativo");
- unidades e as definições das ajudas;
- quadros entre plantas do corporativo (cobertura de autorizações e SCIE).

**Ficam iguais ao inglês de propósito (16):** S-EWO, SMAT, Admin, Menu, Inputs, Fatal, Total, Global, Circular, Pareto, SIF, PSIF, e ABC/ABF/NFC + QR (secção `fireEquipment`, não mexida).

**SCIE:** as chaves de SCIE traduzidas são da secção `dashboard`. Só as usa `safety-dashboard-kpi-groups.tsx`, que não é ficheiro SCIE.

**Terminologia:** a que o PT já usa ("Índice de frequência/gravidade", "Quase acidente", "Condição perigosa", "Ato inseguro", "Situação atual", "Válida/Expirada", "Segurança Contra Incêndio"). Números como `1 000 000`, como em `group-safety-ui`.

**Guarda:** novo teste em `i18n-batch11-dictionaries.test.ts` ("Portuguese UI dictionary has no key left to the English fallback"). Falha se uma chave existir só em `en`, exceto os 15 termos da lista. Confirmado que falha ao retirar uma chave e passa com o ficheiro reposto.

**Verificação:**
- tsc 103 (baseline); ESLint limpo nos 2 ficheiros.
- Vitest completo: 16 falhas, 1740 passam.
  - 15 são da baseline.
  - `actions-table` "shows 50 actions per page" deu timeout de 5 s sob carga e passa isolado (2/2).
- Browser (demo, PT, N3 e N1, língua das contas reposta em `en`):
  - com o `<details>` "Detalhes" aberto, todos os grupos de KPI estão em PT e não sobra nenhum dos textos ingleses procurados, a 1440 e a 390 px;
  - os cartões acomodam os títulos mais longos;
  - sem erros de consola;
  - capturas `pt-dashboard-*.png` em `lote11-out`.

## 11f: locales fixos passam a seguir a língua da UI (14/12, pedido "sim")

**Novo em `lib/format.ts`:**
- `formatShortMonth(year, month, locale)`: mês curto sem o ponto da abreviatura, primeira letra maiúscula.
- `formatShortMonthYear(year, month, locale)`: "Dez 2026", "Mär 2026", "Déc 2026".
- Em inglês dá o mesmo que antes ("Dec 2026"). O `getMonthShortLabels` dos inputs mensais passou a usar o mesmo helper (resultado igual).

**Meses:**
- `buildMonthBuckets(from, to, locale = "en-US")`: o dashboard de segurança passa o `uiLocale`.
  - Gráfico de ações abertas: "Set 2026 … Dez 2026 (parcial)".
  - Títulos dos pontos: "Fev 2026: 7".
- `buildEnvironmentDashboardPlant({ …, locale })`, opcional, inglês por defeito. A página de ambiente da planta e o ramo ambiente do corporativo passam a língua.
  - A página de ambiente passou de `getServerUiDictionary` para `getServerUiLocale` + `getUiDictionary`, como o dashboard de segurança.

**Números do board de ambiente** (`environment-dashboard-board.tsx`, componente cliente):
- `formatNumber`/`formatMetric` recebem a língua; os 15 componentes que formatam usam `useLocale()` (o mesmo provider no servidor e no cliente).
- Exemplo: em PT, "12.345,6 MWh" em vez de "12,345.6 MWh".
- Variação: "+12,3%" / "0,0%" na língua ativa. Sem valor de comparação passa de "n/a" (inglês) para "—".
- A unidade das descargas era "events" fixo e passa a `labels.kpiUnitEvents` ("eventos").

**Alerta urgente de competências:** a data passa a sair na língua da UI. O fuso continua `Europe/Lisbon`, como o resto do alerta.
- Não mexi no alerta SCIE gémeo (`fire-equipment-urgent-alert.tsx:12`, mesmo `pt-PT` fixo): regra de não tocar.

**Fica como estava:**
- `sewo/page.tsx` (todos os chamadores já passam a língua);
- PDF de comunicações (pt-PT) e relatório corporativo (en-US), que têm língua própria.

**Nota:** o formato numérico segue o código de língua da app ("pt"), como o resto dos dashboards: "12.345,6". O pt-PT estrito separaria os milhares com espaço ("12 345,6").

**Testes:** 2 novos em `i18n-batch11-dictionaries.test.ts`.
- Meses em en/pt/de/fr, `buildMonthBuckets` com e sem língua, mês parcial, `buildEnvironmentDashboardPlant`.
- Board de ambiente em PT: "12.345,6" e "eventos", sem "12,345.6" nem "events".
- Confirmado que este último falha com `en-US` e passa com a correção.

**Verificação:**
- tsc 103 (baseline); ESLint limpo nos 10 ficheiros.
- Vitest completo: 15 falhas (exatamente a baseline), 1743 passam.
- Browser (demo, contas repostas em `en`):
  - dashboard de segurança em PT com os meses em PT; em EN igual ao que era ("Dec 2026 (partial)");
  - ambiente da planta e do corporativo em PT, com chips "0,0%" e "—";
  - 0 erros de consola, portanto sem falhas de hidratação.
- A demo não tem inputs mensais de ambiente, por isso os números grandes e os meses do ambiente só estão cobertos pelo teste unitário.

## Achado: locales fixos (situação antes da 11f)

**Onde se vê:** no dashboard PT, o gráfico "Ações abertas acumuladas" mostra "May 2026", "Aug 2026", "Dec 2026 (parcial)".

**Formatadores com locale fixo:**

| Ficheiro | O quê | Efeito |
|---|---|---|
| `lib/dashboard-visualization.ts:96` | `buildMonthBuckets`, meses em `en-US` | rótulos de mês do dashboard de segurança |
| `lib/environment-dashboard.ts:127` | `monthLabel`, meses em `en-US` | rótulos de mês do dashboard de ambiente |
| `components/feature/environment-dashboard-board.tsx:143` | números em `en-US` | separadores decimais ingleses em todas as línguas |
| `components/feature/competence-urgent-alert.tsx:17` | datas em `pt-PT` | formato de data PT em todas as línguas |
| `app/(secure)/app/[plant]/sewo/page.tsx:19` | `monthLabel` com `en-US` por defeito | a verificar se algum chamador omite o locale |

**PDF:** `communication-report-export` (pt-PT) e `corporate-safety-report` (en-US). São relatórios com língua própria; a decidir.

**Proposta (S):** passar o locale da UI a `buildMonthBuckets` e ao `monthLabel` do ambiente (parâmetro opcional, `en-US` por defeito), e o locale ao formatador de números do ambiente. O alerta de competências é muito próximo do alerta SCIE: alterar só o de competências.

## Achado novo: o dicionário partilhado está incompleto (anterior ao lote)

**O quê:** em `lib/ui-language.ts`, as chaves que faltam numa língua caem para o inglês (`mergeWithFallback`).

**Strings iguais ao inglês, de 874:**

| Língua | Iguais ao inglês | Onde |
|---|---|---|
| it, pl, de, ro, fr | 273 a 296 | sobretudo `dashboard` (~196) e `groupSafety` (68) |
| pt | 92 (antes da 11e) | 83 eram lacunas reais (grupos de KPI, cobertura de competências e SCIE entre plantas). **Resolvido na 11e**: sobram só os 16 termos iguais nas duas línguas. |

**Visível na demo:** no dashboard em alemão aparecem "Days without accidents", "Not applicable", "vs same period last year", "Help", "Show department Pareto: …".

**Hoje:** em produção, o tradutor DOM por LLM cobre estes textos em runtime.

**Proposta, a decidir com o lote 7:**
- se a escolha for dicionários estáticos, completar estas chaves (≈80 PT + ≈270 por língua);
- o PT, a língua principal, já foi completado na 11e.

## Só reportado (não alterado)

**Dependem do lote 7:**
- `occupational-health-manager`: o `COPY` só tem EN+PT (~53 chaves) e não tem fallback LLM;
- dicionários de módulo EN+PT (ações, comunicações, S-EWO): as chaves novas noutras línguas vêm da tradução automática.

**Outros textos fixos:**
- Agente mock: ternários `copy.locale === "pt"` (só no modo mock/demo).
- PDF de exportação de comunicações: só pt/en.
- Formulário público: os textos pl/ro/fr que já existiam não têm diacríticos.
- Overlay PT das ações: textos sem acentos.
- Base de conhecimento: o fallback "Request failed." de `readData` ficou em inglês.

**Formatação e comportamento:**
- Relatórios de grupo: estados e datas aparecem em bruto (ISO).
- Login: "Esqueceu-se da palavra-passe?" não tem ação.
- O ícone do alerta de ações depende do título PT da notificação.

**Notas:**
- As mensagens do `next-intl` só têm a informação de build.
- Romeno: tom informal nos dicionários novos, formal no copy do agente (para bater com esse módulo).
- O título do separador da auditoria do agente é "Admin · PLANTA", como as outras páginas do módulo Admin.
