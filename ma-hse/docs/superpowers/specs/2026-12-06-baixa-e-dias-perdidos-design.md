# Baixa e dias perdidos no S-EWO — design

Data: 2026-12-06 · Estado: aprovado em conversa, a rever pelo dono

## 1. Problema

Um acidente registado sem dias perdidos fica com `classification = null`. Por isso:

- não aparece em nenhum nível da pirâmide (`lib/dashboard-pyramid.ts:15`);
- não soma nada ao índice de gravidade;
- conta, no entanto, em "Acidentes com lesão" e no índice de frequência.

O S-EWO, que é onde o acidente é analisado, não tem campos de baixa. A comunicação tem um campo de dias perdidos escrito à mão e um único campo de data de retorno, sem distinguir a data expectável da data efetiva.

## 2. Decisões do dono

| # | Decisão |
|---|---------|
| D1 | As datas de retorno preenchem-se **só no S-EWO**. A comunicação mostra-as apenas para leitura. |
| D2 | Enquanto não houver data efetiva de retorno, os dias perdidos são os **dias decorridos até hoje**. A data expectável é informativa. |
| D3 | Contam-se **dias de calendário, excluindo o dia do acidente**: do dia seguinte ao acidente até à véspera do regresso. |
| D4 | Um acidente **sem baixa** conta como **primeiros socorros** na pirâmide, em "Acidentes com lesão", no índice de frequência e na taxa de primeiros socorros. |
| D5 | Abordagem técnica A: os valores são guardados na base de dados e **recalculados todos os dias** por um job do worker. Também são recalculados sempre que se grava o S-EWO. |

## 3. Modelo de dados

Na `Communication`:

- Novo campo `expectedReturnDate DateTime?`: data expectável de retorno.
- `returnDate` (já existe) passa a significar a **data efetiva de retorno**.
- `hasLeave`, `lostDays` e `classification` passam a ser sempre **derivados**. Nunca são escritos diretamente por formulários.
- `initialLostDays` deixa de ser escrito. Fica na base de dados para histórico.

Migração Prisma só aditiva: `ALTER TABLE ... ADD COLUMN "expectedReturnDate" TIMESTAMP(3)`.

## 4. Regra de cálculo (fonte única)

Função pura em `lib/services/workflow.ts`, que substitui `calculateLeaveFields`:

```
calculateLeaveFields({ eventDatetime, expectedReturnDate, returnDate, isFatal, timezone, today })
```

Os dias contam-se como datas de calendário no fuso horário da fábrica (`Plant.timezone`). Seja `E` o dia do acidente.

| Situação | `hasLeave` | `lostDays` | `classification` |
|---|---|---|---|
| `isFatal` | — | valor atual mantido | `FATAL` |
| Tem `returnDate` (R) | `lostDays ≥ 1` | `max(0, R − E − 1)` | ver abaixo |
| Só `expectedReturnDate` (baixa em curso) | `true` | `max(0, hoje − E)` | ver abaixo |
| Sem datas | `false` | `0` | `null` |

Classificação, quando não é fatal:

- **Sem baixa** (`hasLeave = false`): `null`.
- **Menos de 30 dias** (e com baixa): `MINOR`. Uma baixa em curso com 0 dias também é `MINOR`.
- **30 dias ou mais**: `SERIOUS`. Mantém-se o limiar atual.

Exemplos:

- Acidente a 1, regresso a 5: 3 dias, `MINOR`.
- Acidente a 1, regresso a 2: 0 dias, sem baixa, conta como primeiros socorros.
- Acidente a 1, ainda de baixa a 31: 30 dias, `SERIOUS`.

Validações:

- `returnDate` não pode ser anterior ao dia do acidente.
- `expectedReturnDate` não pode ser anterior ao dia do acidente.
- Um acidente fatal não pode ter datas de retorno. Esta regra já existe em `dtos.ts`.

## 5. Categoria efetiva do evento (fonte única para indicadores)

Nova função em `lib/dashboard-pyramid.ts`:

```
getEffectiveInjuryCategory(row: { type, classification }): "ACCIDENT" | "FIRST_AID" | null
```

- `ACCIDENT` com `classification` igual a `MINOR`, `SERIOUS` ou `FATAL` devolve `"ACCIDENT"`.
- `ACCIDENT` com `classification = null` devolve `"FIRST_AID"` (D4).
- `FIRST_AID` devolve `"FIRST_AID"`.
- Qualquer outro tipo devolve `null`.

`getDashboardPyramidLevel` passa a mapear `ACCIDENT` com `classification = null` para `firstAid`.

Os sítios abaixo passam a usar estas funções em vez de `type === "ACCIDENT"` ou `"FIRST_AID"`:

- `app/(secure)/app/[plant]/dashboards/page.tsx`:
  - contagem da pirâmide (l. 76–82);
  - `injuryCount`, `firstAidCount` e os homólogos (l. 737–738, 759–760);
  - snapshot mensal (l. 988);
  - benchmark (l. 1137).
- `lib/group-safety-dashboard.ts`: acidentes e primeiros socorros (l. 131–132) e pirâmide (l. 161–165).
- `lib/safety-kpi-history/service.ts`: linhas LIVE (l. 163–170).
- `lib/services/sewo-export.ts`: `getPyramidLevel` (l. 651–667).
- `lib/services/corporate-safety-report.ts` e `lib/services/report-service.ts`: todos os sítios que contam acidentes ou primeiros socorros.
- "Dias sem acidentes" (dashboard da fábrica e `group-safety-dashboard-service.ts:47`): só um acidente com baixa reinicia o contador. É a consequência direta de D4.

O que não muda:

- Os meses com histórico oficial de KPIs (`SafetyKpiHistory`, origem HISTORICAL ou valores canónicos) continuam a usar os valores importados.
- O SIF/PSIF não muda: continua a basear-se no potencial de gravidade.
- Todos os dias perdidos de um acidente contam no período do acidente, mesmo que a baixa atravesse meses ou anos.

## 6. S-EWO (interface e API)

- O formulário do S-EWO (`components/feature/create-sewo-quick.tsx`) ganha a secção **"Baixa"**. Só aparece quando o S-EWO está ligado a uma comunicação do tipo `ACCIDENT`. Contém:
  - "Data expectável de retorno" (data);
  - "Data efetiva de retorno" (data);
  - dias perdidos e classificação calculados, só de leitura, com o texto "baixa em curso" quando aplicável.
- Ao gravar, o serviço do S-EWO:
  1. escreve as datas na comunicação ligada;
  2. recalcula `hasLeave`, `lostDays` e `classification` com a função da secção 4;
  3. regista uma entrada de auditoria com os campos alterados, como nos restantes updates.
- **Edição depois da aprovação.** O regresso acontece normalmente semanas depois da análise. Por isso:
  - existe um endpoint próprio, `PATCH /api/sewo/[id]/leave`, que aceita só as duas datas;
  - pode ser usado com o S-EWO em qualquer estado não apagado (incluindo `APPROVED` e `CLOSED`);
  - fica disponível para as mesmas roles que podem editar o S-EWO;
  - não reabre a aprovação.
- Comunicação (`communication-detail-editor.tsx` e `create-communication-quick.tsx`):
  - os campos "dias perdidos" e "data de retorno" deixam de ser editáveis;
  - o detalhe mostra só para leitura as datas, os dias perdidos e a classificação;
  - o detalhe tem uma ligação ao S-EWO;
  - a API da comunicação deixa de aceitar `initialLostDays`, `returnDate` e `hasLeave`, que passam a ser ignorados.
- O PDF do S-EWO (`sewo-export.ts`) mostra as duas datas e os dias perdidos.
- Os textos novos ficam em PT e EN, seguindo o padrão i18n existente.

## 7. Recálculo diário

- Novo job `leave-recalculation` no worker (`jobs/`). É agendado em `jobs/scheduler.ts` por fábrica, às `0 2 * * *`, no fuso da fábrica, seguindo o padrão do `incident-knowledge-sewo-backfill`.
- Abrange as comunicações `ACCIDENT` que tenham `expectedReturnDate` preenchida e `returnDate = null`.
- Para cada uma recalcula `lostDays` e `classification` e só grava se o valor mudou.
- É idempotente. Uma falha numa comunicação fica registada em log e não impede as outras.
- Entre execuções, o valor de uma baixa em curso pode estar no máximo 1 dia atrasado. Este atraso é aceite.

## 8. Dados existentes

Script `scripts/leave-backfill.ts` (com `--dry-run` por defeito e `--apply` para gravar):

- Comunicações `ACCIDENT` com `returnDate` preenchida: recalcula com a regra D3. O valor pode baixar 1 dia em relação à contagem atual.
- Comunicações `ACCIDENT` sem datas mas com `lostDays` escrito à mão: mantém o valor e a classificação.
- Lista as comunicações `ACCIDENT` com `classification = null`. Com D4, estas passam a contar como primeiros socorros, por isso o dono deve revê-las e preencher as datas no S-EWO quando houve baixa.

## 9. Testes

- **`calculateLeaveFields`:**
  - todos os casos da tabela da secção 4;
  - limites 29/30;
  - regresso no dia seguinte (0 dias);
  - fuso horário (acidente às 23h30 em Lisboa);
  - baixa em curso que passa os 30 dias.
- **`getEffectiveInjuryCategory` e `getDashboardPyramidLevel`:** `ACCIDENT` com e sem classificação.
- **Indicadores:** testes existentes atualizados e um caso novo de acidente sem baixa contado como primeiros socorros, para o dashboard, o dashboard de grupo, o histórico de KPIs e o `getPyramidLevel` do PDF.
- **Serviço S-EWO:** gravar as datas atualiza a comunicação ligada. O PATCH da baixa funciona com o S-EWO `APPROVED` e é recusado num S-EWO sem comunicação de acidente.
- **Job:** só toca em baixas em curso, só grava quando há alteração e um erro isolado não aborta o job.
- **Script de backfill:** o dry-run não escreve.

## 10. Fora de âmbito

- Repartir os dias perdidos por mês ou ano quando a baixa atravessa períodos.
- Alterar o limiar de 30 dias.
- Contar dias úteis.
- Notificar o fim previsto de uma baixa.
