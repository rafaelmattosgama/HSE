# Baixa e dias perdidos no S-EWO — plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans. Os passos usam checkboxes (`- [ ]`).

**Objetivo:** registar no S-EWO a data expectável e a data efetiva de retorno de um acidente. A partir delas, o sistema calcula os dias perdidos e a classificação, que alimentam a pirâmide, o índice de gravidade e os restantes indicadores.

**Arquitetura:**
- As datas ficam na `Communication` (campo novo `expectedReturnDate` mais o `returnDate` existente).
- `hasLeave`, `lostDays` e `classification` são derivados por uma única função pura, `calculateLeaveFields`.
- Um helper único, `getEffectiveInjuryCategory`, decide se um acidente conta como acidente (com baixa) ou como primeiros socorros (sem baixa).
- Um job diário do worker recalcula as baixas em curso.

**Stack:** Next.js 16 App Router, Prisma 6.19 / PostgreSQL 16, Zod 4, BullMQ 5, date-fns-tz 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-baixa-e-dias-perdidos-design.md`

## Restrições globais

- Nunca correr `git commit`, `git add`, `git stash`, `git checkout`, `git reset` nem nada que altere o estado do git. O dono faz os commits.
- Não alterar ficheiros de equipamentos de incêndio (`*fire-*`).
- Não ler nem imprimir o conteúdo de ficheiros `.env*`.
- Os dias contam-se como **dias de calendário, excluindo o dia do acidente**:
  - dias perdidos = (dia do retorno efetivo) − (dia do acidente) − 1, com mínimo 0;
  - numa baixa em curso: dias perdidos = hoje − dia do acidente.
- O dia do acidente e o "hoje" são datas de calendário no fuso da fábrica (`Plant.timezone`). `returnDate` e `expectedReturnDate` são datas sem hora, guardadas à meia-noite UTC, e lê-se a sua parte UTC.
- Classificação:
  - `FATAL` se `isFatal`;
  - `null` se não houver baixa;
  - `MINOR` se dias < 30;
  - `SERIOUS` se dias ≥ 30.
  - Uma baixa em curso com 0 dias é `MINOR`.
- Um `ACCIDENT` com `classification = null` conta como **primeiros socorros** em todos os indicadores (pirâmide, "Acidentes com lesão", índice de frequência, taxa de primeiros socorros, "Dias sem acidentes").
- O SIF/PSIF não muda. Os meses com histórico oficial de KPIs (`SafetyKpiHistory`) mantêm os valores importados.
- Textos visíveis em pt-PT, exatamente como neste plano. EN também exato. Nas outras línguas (it, pl, de, ro, fr) fazer tradução fiel.
- Envelope das APIs: `{ ok: true, data }` / `{ ok: false, errorCode, message }`. Usar `fail`/`ok` de `@/lib/api`.
- Validação de tipos. A tsconfig por defeito não serve, porque inclui tipos gerados corrompidos em `.next-demo`. Correr a partir de `C:/HSE/ma-hse`:
  ```
  npx tsc --noEmit -p "C:/Users/LA27E~1.SAN/AppData/Local/Temp/claude/ac0567a4c67c60c7/4bd10280-b1e9-4507-b5d7-776c7be018d6/scratchpad/tsconfig.check.json" 2>&1 | grep "error TS" | grep -v "^tests/"
  ```
  Não pode imprimir nada.
- Testes que já falhavam antes deste trabalho estão listados em `C:/HSE/.superpowers/sdd/2026-12-07-baixa-e-dias-perdidos/baseline.md`. Não são da tua responsabilidade.

---

### Tarefa 1: Regra de cálculo, schema e serviço de comunicações

**Ficheiros:**
- Modificar: `prisma/schema.prisma` (modelo `Communication`, junto a `returnDate`)
- Criar: `prisma/migrations/20261207100000_add_communication_expected_return_date/migration.sql`
- Modificar: `lib/services/workflow.ts` (substituir `calculateLeaveFields`)
- Modificar: `lib/services/communication-service.ts` (chamadas nas linhas ~415 e ~1031 e os `data` de create/update)
- Modificar: `lib/validation/dtos.ts` (schema da comunicação: retirar `initialLostDays`, `hasLeave`, `returnDate` e o refine "Fatal injuries cannot have a return date", ~l.51–53 e ~l.151–157)
- Modificar: `lib/agent/tools/communications.ts` (retirar `initialLostDays`, `hasLeave`, `returnDate` do JSON schema, ~l.74–76)
- Testes: `tests/unit/workflow.test.ts`; atualizar `tests/unit/communication-service.test.ts` se partir

**Interfaces produzidas:**

```ts
// lib/services/workflow.ts
export const SERIOUS_LEAVE_MIN_DAYS = 30;
export type LeaveFields = {
  hasLeave: boolean;
  leaveOngoing: boolean;
  lostDays: number | null;
  classification: LeaveClassification | null;
};
export function calculateLeaveFields(input: {
  eventDatetime: Date;
  expectedReturnDate?: Date | null;
  returnDate?: Date | null;
  isFatal?: boolean | null;
  legacyLostDays?: number | null;   // Communication.initialLostDays de registos antigos; só usado sem datas
  previousLostDays?: number | null; // mantido quando isFatal
  timeZone: string;                 // Plant.timezone
  now?: Date;                       // por defeito new Date()
}): LeaveFields;
export function plantDayIndex(date: Date, timeZone: string): number; // dias desde a época, no fuso
export function dateOnlyDayIndex(date: Date): number;                 // dias desde a época, parte UTC
```

- [ ] **Passo 1: testes (RED).** Substituir os dois testes antigos de `calculateLeaveFields` em `tests/unit/workflow.test.ts` por:

```ts
import { LeaveClassification } from "@prisma/client";

const TZ = "Europe/Lisbon";
const event = new Date("2026-01-01T10:00:00.000Z");
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("calculateLeaveFields", () => {
  it("counts calendar days excluding the accident day (return on day 5 → 3 days)", () => {
    expect(calculateLeaveFields({ eventDatetime: event, returnDate: day("2026-01-05"), timeZone: TZ }))
      .toEqual({ hasLeave: true, leaveOngoing: false, lostDays: 3, classification: LeaveClassification.MINOR });
  });
  it("return on the next day is no leave", () => {
    expect(calculateLeaveFields({ eventDatetime: event, returnDate: day("2026-01-02"), timeZone: TZ }))
      .toEqual({ hasLeave: false, leaveOngoing: false, lostDays: 0, classification: null });
  });
  it("29 days is MINOR, 30 days is SERIOUS", () => {
    expect(calculateLeaveFields({ eventDatetime: event, returnDate: day("2026-01-31"), timeZone: TZ }).classification)
      .toBe(LeaveClassification.MINOR); // 29
    expect(calculateLeaveFields({ eventDatetime: event, returnDate: day("2026-02-01"), timeZone: TZ }))
      .toMatchObject({ lostDays: 30, classification: LeaveClassification.SERIOUS });
  });
  it("ongoing leave counts days until today and becomes SERIOUS after 30 days", () => {
    const ongoing = { eventDatetime: event, expectedReturnDate: day("2026-01-20"), timeZone: TZ };
    expect(calculateLeaveFields({ ...ongoing, now: new Date("2026-01-05T12:00:00.000Z") }))
      .toEqual({ hasLeave: true, leaveOngoing: true, lostDays: 4, classification: LeaveClassification.MINOR });
    expect(calculateLeaveFields({ ...ongoing, now: new Date("2026-01-31T12:00:00.000Z") }))
      .toMatchObject({ lostDays: 30, classification: LeaveClassification.SERIOUS });
  });
  it("ongoing leave on the accident day is MINOR with 0 days", () => {
    expect(calculateLeaveFields({ eventDatetime: event, expectedReturnDate: day("2026-01-10"), timeZone: TZ, now: new Date("2026-01-01T20:00:00.000Z") }))
      .toEqual({ hasLeave: true, leaveOngoing: true, lostDays: 0, classification: LeaveClassification.MINOR });
  });
  it("actual return wins over expected return", () => {
    expect(calculateLeaveFields({ eventDatetime: event, expectedReturnDate: day("2026-03-01"), returnDate: day("2026-01-05"), timeZone: TZ }).lostDays).toBe(3);
  });
  it("no dates means no leave", () => {
    expect(calculateLeaveFields({ eventDatetime: event, timeZone: TZ }))
      .toEqual({ hasLeave: false, leaveOngoing: false, lostDays: 0, classification: null });
  });
  it("keeps legacy manual lost days when there are no dates", () => {
    expect(calculateLeaveFields({ eventDatetime: event, legacyLostDays: 45, timeZone: TZ }))
      .toEqual({ hasLeave: true, leaveOngoing: false, lostDays: 45, classification: LeaveClassification.SERIOUS });
    expect(calculateLeaveFields({ eventDatetime: event, legacyLostDays: 0, timeZone: TZ }).classification).toBeNull();
  });
  it("fatal keeps previous lost days and is FATAL", () => {
    expect(calculateLeaveFields({ eventDatetime: event, isFatal: true, previousLostDays: 7, timeZone: TZ }))
      .toEqual({ hasLeave: false, leaveOngoing: false, lostDays: 7, classification: LeaveClassification.FATAL });
  });
  it("uses the plant timezone for the accident day (23:30 Lisbon summer = next UTC day boundary)", () => {
    // 2026-07-01T22:30Z is 2026-07-01 23:30 in Lisbon (UTC+1): accident day is 1 July
    expect(calculateLeaveFields({ eventDatetime: new Date("2026-07-01T22:30:00.000Z"), returnDate: day("2026-07-05"), timeZone: TZ }).lostDays).toBe(3);
    // 2026-07-01T23:30Z is 2 July 00:30 in Lisbon: accident day is 2 July
    expect(calculateLeaveFields({ eventDatetime: new Date("2026-07-01T23:30:00.000Z"), returnDate: day("2026-07-05"), timeZone: TZ }).lostDays).toBe(2);
  });
});
```

Correr `npx vitest run tests/unit/workflow.test.ts`. Esperado: FAIL.

- [ ] **Passo 2: implementação em `lib/services/workflow.ts`.** Substituir a função antiga e acrescentar o import `import { formatInTimeZone } from "date-fns-tz";`. O import de `daysBetween` só se remove se deixar de ser usado.

```ts
export const SERIOUS_LEAVE_MIN_DAYS = 30;
const DAY_MS = 86_400_000;

export type LeaveFields = {
  hasLeave: boolean;
  leaveOngoing: boolean;
  lostDays: number | null;
  classification: LeaveClassification | null;
};

export function plantDayIndex(date: Date, timeZone: string) {
  const [year, month, dayOfMonth] = formatInTimeZone(date, timeZone, "yyyy-MM-dd").split("-").map(Number);
  return Date.UTC(year, month - 1, dayOfMonth) / DAY_MS;
}

export function dateOnlyDayIndex(date: Date) {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / DAY_MS;
}

function classifyLostDays(lostDays: number) {
  return lostDays < SERIOUS_LEAVE_MIN_DAYS ? LeaveClassification.MINOR : LeaveClassification.SERIOUS;
}

const NO_LEAVE: LeaveFields = { hasLeave: false, leaveOngoing: false, lostDays: 0, classification: null };

function closedLeave(lostDays: number): LeaveFields {
  return lostDays >= 1
    ? { hasLeave: true, leaveOngoing: false, lostDays, classification: classifyLostDays(lostDays) }
    : NO_LEAVE;
}

export function calculateLeaveFields(input: {
  eventDatetime: Date;
  expectedReturnDate?: Date | null;
  returnDate?: Date | null;
  isFatal?: boolean | null;
  legacyLostDays?: number | null;
  previousLostDays?: number | null;
  timeZone: string;
  now?: Date;
}): LeaveFields {
  if (input.isFatal) {
    return { hasLeave: false, leaveOngoing: false, lostDays: input.previousLostDays ?? null, classification: LeaveClassification.FATAL };
  }
  const eventDay = plantDayIndex(input.eventDatetime, input.timeZone);
  if (input.returnDate) {
    return closedLeave(Math.max(0, dateOnlyDayIndex(input.returnDate) - eventDay - 1));
  }
  if (input.expectedReturnDate) {
    const lostDays = Math.max(0, plantDayIndex(input.now ?? new Date(), input.timeZone) - eventDay);
    return { hasLeave: true, leaveOngoing: true, lostDays, classification: classifyLostDays(lostDays) };
  }
  if (typeof input.legacyLostDays === "number") {
    return closedLeave(Math.max(0, input.legacyLostDays));
  }
  return NO_LEAVE;
}
```

- [ ] **Passo 3: schema e migração.**
  - Em `prisma/schema.prisma`, no modelo `Communication`, logo antes de `returnDate`, acrescentar `expectedReturnDate DateTime?`, alinhado como os campos vizinhos.
  - `migration.sql`:

    ```sql
    -- AlterTable
    ALTER TABLE "Communication" ADD COLUMN "expectedReturnDate" TIMESTAMP(3);
    ```

  - Correr `npx prisma generate`. Se der `EPERM`, há um `next dev` ou worker a correr: parar e reportar BLOCKED, sem matar processos.
  - Correr `npx prisma migrate deploy` (base local de desenvolvimento).

- [ ] **Passo 4: serviço de comunicações.**
  - **`create` (~l.415):** a fábrica já é lida para `plant.code`; acrescentar `timezone` à query. Chamar
    `calculateLeaveFields({ eventDatetime: input.payload.eventDatetime, isFatal: input.payload.isFatal, timeZone: plant.timezone })`.
    No `data`, retirar `initialLostDays` e `returnDate` e escrever `hasLeave: leave.hasLeave`, `lostDays: leave.lostDays`, `classification: leave.classification`.
  - **`update` (~l.1031):** ler o fuso da fábrica de `before.plantId` (ou acrescentar `plant: { select: { timezone: true } }` à leitura de `before`). Calcular a partir das **datas já guardadas**:

    ```ts
    const leave = calculateLeaveFields({
      eventDatetime: input.payload.eventDatetime,
      expectedReturnDate: isAccident ? before.expectedReturnDate : null,
      returnDate: isAccident ? before.returnDate : null,
      isFatal: needsClinicalFields ? input.payload.isFatal : false,
      legacyLostDays: isAccident ? before.initialLostDays : null,
      previousLostDays: before.lostDays,
      timeZone,
    });
    ```

    - No `data`, retirar `initialLostDays` (deixa de ser escrito).
    - `hasLeave: isAccident ? leave.hasLeave : false`.
    - Se não for acidente: `returnDate: null` e `expectedReturnDate: null`. Se for acidente, não tocar nas datas.
    - Manter `lostDays`/`classification` com a lógica `needsClinicalFields` existente.
  - Remover os campos do DTO e do schema do agente indicados em **Ficheiros**. Procurar com `grep -rn "initialLostDays\|hasLeave" lib app components` outros usos que deixem de compilar. As UIs que ainda enviam estes campos continuam a funcionar, porque o Zod descarta chaves desconhecidas; a UI é tratada na Tarefa 5.

- [ ] **Passo 5: validar.** Correr:
  - `npx vitest run tests/unit/workflow.test.ts tests/unit/communication-service.test.ts tests/unit/communication-detail-editor.test.ts`;
  - a validação de tipos;
  - `npx eslint` aos ficheiros tocados.

  Os testes de comunicação que afirmavam o comportamento antigo (por exemplo `initialLostDays` escrito) atualizam-se para o novo comportamento. Registar no relatório quais foram.

---

### Tarefa 2: Categoria efetiva e indicadores

**Ficheiros:**
- Modificar: `lib/dashboard-pyramid.ts`
- Modificar: `app/(secure)/app/[plant]/dashboards/page.tsx`:
  - pirâmide, l.76–82;
  - query "dias sem acidentes", ~l.597–610;
  - `injuryCount`/`firstAidCount`, l.737–738;
  - homólogos, l.759–760;
  - snapshot, ~l.985–990;
  - benchmark, ~l.1137.
- Modificar: `lib/group-safety-dashboard.ts` (l.131–135, 161–165, 185–203)
- Modificar: `lib/services/group-safety-dashboard-service.ts` (l.35 select; l.47 where)
- Modificar: `lib/safety-kpi-history/service.ts` (l.160–170)
- Modificar: `lib/services/corporate-safety-report.ts` (l.41, 245, 246, 261, 296, 313 e os selects que os alimentam)
- Modificar: `lib/services/sewo-export.ts` (`getPyramidLevel`, l.650–667)
- Testes: `tests/unit/dashboard-pyramid.test.ts` (criar), e atualizar `group-safety-dashboard.test.ts`, `safety-kpi-history-*.test.ts`, `corporate-safety-report.test.ts` e `plant-safety-layout.test.ts` conforme partirem

**Interfaces produzidas:**

```ts
// lib/dashboard-pyramid.ts
export type EffectiveInjuryCategory = "ACCIDENT" | "FIRST_AID";
export function getEffectiveInjuryCategory(row: { type: string; classification: string | null }): EffectiveInjuryCategory | null;
export function isAccidentWithLeave(row: { type: string; classification: string | null }): boolean;   // === "ACCIDENT"
export function isFirstAidEquivalent(row: { type: string; classification: string | null }): boolean;  // === "FIRST_AID"
```

- [ ] **Passo 1: testes (RED)** em `tests/unit/dashboard-pyramid.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { getDashboardPyramidLevel, getEffectiveInjuryCategory, isAccidentWithLeave, isFirstAidEquivalent } from "@/lib/dashboard-pyramid";

describe("effective injury category", () => {
  it("accident without classification counts as first aid", () => {
    expect(getEffectiveInjuryCategory({ type: "ACCIDENT", classification: null })).toBe("FIRST_AID");
    expect(getDashboardPyramidLevel({ type: "ACCIDENT", classification: null })).toBe("firstAid");
    expect(isAccidentWithLeave({ type: "ACCIDENT", classification: null })).toBe(false);
    expect(isFirstAidEquivalent({ type: "ACCIDENT", classification: null })).toBe(true);
  });
  it("classified accidents stay accidents", () => {
    for (const classification of ["MINOR", "SERIOUS", "FATAL"]) {
      expect(getEffectiveInjuryCategory({ type: "ACCIDENT", classification })).toBe("ACCIDENT");
    }
    expect(getDashboardPyramidLevel({ type: "ACCIDENT", classification: "MINOR" })).toBe("minorInjury");
    expect(getDashboardPyramidLevel({ type: "ACCIDENT", classification: "SERIOUS" })).toBe("seriousInjury");
    expect(getDashboardPyramidLevel({ type: "ACCIDENT", classification: "FATAL" })).toBe("fatal");
  });
  it("first aid and other types", () => {
    expect(getEffectiveInjuryCategory({ type: "FIRST_AID", classification: null })).toBe("FIRST_AID");
    expect(getEffectiveInjuryCategory({ type: "NEAR_MISS", classification: null })).toBeNull();
  });
});
```

- [ ] **Passo 2: implementar em `lib/dashboard-pyramid.ts`.**

```ts
export type EffectiveInjuryCategory = "ACCIDENT" | "FIRST_AID";

export function getEffectiveInjuryCategory(row: { type: string; classification: string | null }): EffectiveInjuryCategory | null {
  if (row.type === "FIRST_AID") return "FIRST_AID";
  if (row.type === "ACCIDENT") return row.classification ? "ACCIDENT" : "FIRST_AID";
  return null;
}
export const isAccidentWithLeave = (row: { type: string; classification: string | null }) => getEffectiveInjuryCategory(row) === "ACCIDENT";
export const isFirstAidEquivalent = (row: { type: string; classification: string | null }) => getEffectiveInjuryCategory(row) === "FIRST_AID";
```

Em `getDashboardPyramidLevel`, no caso `ACCIDENT`, o retorno final passa de `null` para `"firstAid"`.

- [ ] **Passo 3: aplicar a regra nos consumidores.** Em cada ponto, trocar `type === "ACCIDENT"` por `isAccidentWithLeave(row)` e `type === "FIRST_AID"` por `isFirstAidEquivalent(row)`. Garantir que a query que alimenta esse ponto faz `select` de `classification`.
  - **`dashboards/page.tsx` l.76–82:** passar a usar `getDashboardPyramidLevel` por linha. Não duplicar a regra.
  - **"Dias sem acidentes"** (`dashboards/page.tsx` ~l.600 e `group-safety-dashboard-service.ts` l.47): acrescentar `classification: { not: null }` ao `where`.
  - **`lib/group-safety-dashboard.ts`:**
    - nas contagens (l.131–132) e na pirâmide (l.161–165), um acidente sem classificação incrementa `firstAids` / `pyramid.firstAid`;
    - em `hasLive(...)` (l.185–203), a chave "live" de um evento passa a ser a sua categoria efetiva. Ler a função inteira antes de mudar. O objetivo é que um mês com um acidente sem baixa seja tratado como mês com primeiros socorros "live", e não como mês com acidentes "live".
  - **`lib/safety-kpi-history/service.ts` l.160–170:** um acidente sem classificação vai para `firstAids` e `cover(..., "firstAids")`, não para `accidents`/`lostDays`.
  - **`corporate-safety-report.ts`:** as contagens das linhas indicadas. As listas de etiquetas (l.9–11, 697–698) não mudam.
  - **`sewo-export.ts` `getPyramidLevel`:** com `ACCIDENT`:
    - `FATAL` ou `isFatal` → 1;
    - `SERIOUS` → 2;
    - `MINOR` → 3;
    - caso contrário → 4 (primeiros socorros).
    Retirar o `|| (input.lostDays ?? 0) > 30`, porque a classificação já reflete os dias, e o parâmetro `lostDays` se ficar sem uso.
  - Não mexer em `lib/sif-psif-indicators.ts`.

- [ ] **Passo 4: testes de indicadores.** Em cada um dos testes abaixo, acrescentar um caso que verifica que um `ACCIDENT` com `classification: null` conta como primeiros socorros e não como acidente. Atualizar os testes existentes que partam por falta de `classification` nos dados.
  - `group-safety-dashboard.test.ts`: contagens e pirâmide;
  - `safety-kpi-history-service.test.ts`: linha LIVE;
  - `corporate-safety-report.test.ts`: injuries.

- [ ] **Passo 5: validar.** Correr os testes tocados, a validação de tipos e o eslint.

---

### Tarefa 3: API da baixa no S-EWO

**Ficheiros:**
- Modificar: `lib/validation/dtos.ts` (novo `updateSewoLeaveInput`)
- Modificar: `lib/services/sewo-service.ts` (novo método `SewaService.updateLeave`)
- Criar: `app/api/plants/[plantCode]/sewo/[id]/leave/route.ts`
- Testes: `tests/unit/sewo-leave.test.ts` (criar; seguir o padrão de mocks de prisma de `tests/unit/sewo-provisional-from-communication.test.ts`)

**Interfaces:**
- Consome: `calculateLeaveFields`, `plantDayIndex`, `dateOnlyDayIndex` (Tarefa 1).
- Produz:

```ts
// dtos.ts
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const updateSewoLeaveInput = z.object({
  expectedReturnDate: isoDay.nullable(),
  returnDate: isoDay.nullable(),
});
export type UpdateSewoLeaveInput = z.infer<typeof updateSewoLeaveInput>;

// sewo-service.ts
export type SewoLeaveSummary = {
  communicationId: string;
  expectedReturnDate: string | null; // "YYYY-MM-DD"
  returnDate: string | null;         // "YYYY-MM-DD"
  hasLeave: boolean;
  leaveOngoing: boolean;
  lostDays: number | null;
  classification: "MINOR" | "SERIOUS" | "FATAL" | null;
};
SewaService.updateLeave(input: { sewoId: string; plantId: string; actorUserId: string; payload: UpdateSewoLeaveInput }): Promise<SewoLeaveSummary>;
```

- `PATCH /api/plants/{plantCode}/sewo/{id}/leave`, com corpo `{ expectedReturnDate, returnDate }`. Responde `ok(SewoLeaveSummary)`.

- [ ] **Passo 1: testes (RED)** em `tests/unit/sewo-leave.test.ts`, com prisma e `writeAuditLog` mockados. Casos:
  1. S-EWO `APPROVED` ligado a `ACCIDENT` (evento `2026-01-01T10:00Z`, fábrica `Europe/Lisbon`), com `returnDate: "2026-01-05"`:
     - `communication.update` é chamado com `returnDate = 2026-01-05T00:00Z`, `expectedReturnDate = null`, `hasLeave: true`, `lostDays: 3`, `classification: "MINOR"`;
     - o resumo devolvido tem `lostDays: 3`;
     - `writeAuditLog` é chamado com `entityType: "Communication"` e `action: "LEAVE_UPDATE"`.
  2. Só `expectedReturnDate`: resulta em `leaveOngoing: true`. Usar `vi.setSystemTime`.
  3. As duas datas a `null`: `hasLeave: false`, `lostDays: 0`, `classification: null`.
  4. S-EWO sem comunicação ligada, ou ligado a uma comunicação que não é `ACCIDENT`: lança `SewoValidationError` com código `SEWO_LEAVE_NOT_ACCIDENT` (400).
  5. `returnDate` ou `expectedReturnDate` anterior ao dia do acidente: lança `SEWO_LEAVE_DATE_BEFORE_EVENT` (400).
  6. Comunicação fatal com alguma data: lança `SEWO_LEAVE_FATAL` (400).
  7. S-EWO apagado (`deletedAt`) ou de outra fábrica: lança `NOT_FOUND` (404).

- [ ] **Passo 2: implementar `updateLeave`** no objeto `SewaService`:
  1. Ler `prisma.sEWO.findFirst({ where: { id: sewoId, plantId, deletedAt: null }, select: { id: true, plant: { select: { timezone: true } }, communication: { select: { id, type, eventDatetime, isFatal, lostDays, expectedReturnDate, returnDate, hasLeave, classification } } } })`.
  2. Validar pela ordem dos casos 7, 4, 6 e 5 (comparar com `dateOnlyDayIndex(new Date(\`${d}T00:00:00.000Z\`))` < `plantDayIndex(eventDatetime, tz)`).
  3. Calcular com `calculateLeaveFields({ eventDatetime, expectedReturnDate, returnDate, isFatal: communication.isFatal, previousLostDays: communication.lostDays, timeZone })`.
  4. `prisma.communication.update` com as duas datas e `hasLeave`/`lostDays`/`classification`.
  5. `writeAuditLog({ entityType: "Communication", entityId, action: "LEAVE_UPDATE", actorUserId, plantId, diff: buildDiff(before, after) })`, como nos outros métodos.
  6. Devolver o `SewoLeaveSummary` (datas formatadas com `toISOString().slice(0, 10)`).

  O estado do S-EWO não é verificado (pode estar `APPROVED` ou `CLOSED`) nem alterado.

- [ ] **Passo 3: rota.** Copiar a estrutura de `app/api/plants/[plantCode]/sewo/[id]/manual-close/route.ts`:
  - `export async function PATCH`;
  - roles `[N1_CORPORATE, N2_PLANT_MANAGER, N3_SAFETY]`;
  - `parseBody(request, updateSewoLeaveInput)`;
  - `getPlantByCode`;
  - `SewaService.updateLeave({ sewoId: id, plantId: plant.id, actorUserId, payload })`;
  - `SewoValidationError` → `fail(code, message, status)`;
  - outros erros → `logger.error(..., "failed_to_update_sewo_leave")` + `fail("INTERNAL_ERROR", ..., 500)`.

- [ ] **Passo 4: validar.** Correr os testes, a validação de tipos e o eslint.

---

### Tarefa 4: Secção "Baixa" no formulário do S-EWO

**Ficheiros:**
- Modificar: `lib/sewo-ui.ts` (novo bloco de textos `getSewoLeaveCopy`, seguindo `SIF_PSIF_INFORMATION_COPY`/`getSifPsifInformationCopy`)
- Modificar: `app/(secure)/app/[plant]/sewo/page.tsx` (query e mapeamento `communications`, ~l.334–372; selecionar os campos da baixa)
- Modificar: `components/feature/create-sewo-quick.tsx` (tipo `CommunicationOption` l.62–85; nova secção)
- Criar: `components/feature/sewo-leave-section.tsx` (componente da secção, para não crescer o ficheiro de 1850 linhas)
- Testes: `tests/unit/sewo-leave-section.test.tsx` (seguir o padrão de `tests/unit/communication-detail-editor.test.ts`)

**Interfaces:**
- Consome: `PATCH /api/plants/{plantCode}/sewo/{id}/leave` e `SewoLeaveSummary` (Tarefa 3).
- `CommunicationOption` ganha:

```ts
leave: {
  expectedReturnDate: string | null; returnDate: string | null;
  hasLeave: boolean; leaveOngoing: boolean; lostDays: number | null;
  classification: "MINOR" | "SERIOUS" | "FATAL" | null; isFatal: boolean;
};
```

  `leaveOngoing` calcula-se na página como `Boolean(expectedReturnDate && !returnDate)`.

- Componente:

```ts
export function SewoLeaveSection(props: {
  plantCode: string;
  sewoId: string | null;            // null = S-EWO ainda não gravado
  initial: CommunicationOption["leave"];
  copy: SewoLeaveCopy;
}): JSX.Element;
```

- Textos (`SewoLeaveCopy`):

| chave | pt | en |
|---|---|---|
| `title` | Baixa | Sick leave |
| `expectedReturnDate` | Data expectável de retorno | Expected return date |
| `returnDate` | Data efetiva de retorno | Actual return date |
| `lostDays` | Dias perdidos | Lost days |
| `classification` | Classificação | Classification |
| `ongoing` | Baixa em curso | Leave ongoing |
| `noLeave` | Sem baixa (conta como primeiros socorros) | No leave (counts as first aid) |
| `minor` | Lesão ligeira | Minor injury |
| `serious` | Lesão grave | Serious injury |
| `fatal` | Fatal | Fatal |
| `save` | Guardar baixa | Save leave |
| `saved` | Baixa guardada. | Leave saved. |
| `saveFirst` | Grave o S-EWO para registar a baixa. | Save the S-EWO to record the leave. |
| `fatalNoDates` | Acidente fatal: sem datas de retorno. | Fatal accident: no return dates. |
| `help` | Os dias perdidos contam do dia seguinte ao acidente até à véspera do regresso. Enquanto não houver data efetiva, contam até hoje. | Lost days count from the day after the accident to the day before the return. Until there is an actual return date, they count up to today. |

- [ ] **Passo 1: testes (RED)** com Testing Library e `fetch` mockado:
  1. Com `sewoId: null`, mostra `saveFirst` e não mostra o botão `save`.
  2. Com `isFatal: true`, mostra `fatalNoDates` e não mostra os inputs.
  3. Com valores iniciais, mostra as duas datas, "3" e "Lesão ligeira" (pt).
  4. Ao mudar a data efetiva e clicar em `save`, faz `PATCH /api/plants/P/sewo/S/leave` com `{ expectedReturnDate, returnDate }` (string vazia → `null`). Depois mostra os valores devolvidos e `saved`.
  5. Com uma resposta `{ ok: false, message }`, mostra a mensagem e não mostra `saved`.
  6. Com `leaveOngoing: true`, mostra `ongoing`. Com `hasLeave: false`, mostra `noLeave`.

- [ ] **Passo 2: implementar.**
  - `lib/sewo-ui.ts`: `SewoLeaveCopy`, `SEWO_LEAVE_COPY: Record<AppLocale, SewoLeaveCopy>` com pt e en da tabela e tradução fiel nas outras 5 línguas, e `getSewoLeaveCopy(locale)` com fallback `en`.
  - `sewo/page.tsx`: selecionar `expectedReturnDate`, `returnDate`, `hasLeave`, `lostDays`, `classification` e `isFatal` na query das comunicações e mapear para `leave`.
  - `create-sewo-quick.tsx`:
    - mostrar `<SewoLeaveSection>` logo a seguir ao bloco da classificação do evento (perto de l.1225), só quando `linkedCommunicationType === "ACCIDENT"` e houver comunicação selecionada;
    - passar `sewoId={initialSewo?.id ?? null}`, `initial={selectedCommunication.leave}` e `copy={getSewoLeaveCopy(ui.locale)}`;
    - a secção fica editável qualquer que seja o estado do S-EWO.
  - Estilo: classes `.app-field`, `.app-card-muted`, botão como os outros do formulário.

- [ ] **Passo 3: validar.** Correr os testes, a validação de tipos e o eslint.

---

### Tarefa 5: Comunicação só leitura e PDF do S-EWO

**Ficheiros:**
- Modificar: `components/feature/create-communication-quick.tsx` (retirar o estado e os inputs `initialLostDays`/`returnDate`, l.97–98, 191–193, 403–404)
- Modificar: `components/feature/communication-detail-editor.tsx` (retirar os inputs l.152–153, 251–253, 541–542; acrescentar o resumo só de leitura)
- Modificar: `app/(secure)/app/[plant]/communications/[id]/page.tsx` (passar `expectedReturnDate`, `lostDays`, `classification` e o S-EWO ligado, se existir)
- Modificar: `lib/communication-ui.ts` e `lib/services/communication-ui-localization.ts` (textos novos)
- Modificar: `lib/services/sewo-export.ts` (mostrar as datas no PDF)
- Testes: `tests/unit/communication-detail-editor.test.ts`, `tests/unit/sewo-export*.test.ts` (se existir; senão acrescentar o caso a um teste de export existente)

- [ ] **Passo 1: testes (RED).**
  - `communication-detail-editor`:
    - um `ACCIDENT` já não tem input de dias perdidos nem de data de retorno;
    - mostra só para leitura "Data expectável de retorno", "Data efetiva de retorno", "Dias perdidos" e a classificação;
    - mostra uma ligação "Registar baixa no S-EWO" para `/app/{plant}/sewo?edit={sewoId}`, ou o texto "Crie o S-EWO para registar a baixa." quando não há S-EWO;
    - o corpo enviado no gravar já não contém `initialLostDays`, `hasLeave` nem `returnDate`.
  - Export: o PDF de um S-EWO de acidente com datas inclui as strings `Expected return` e `Actual return` com as datas.

- [ ] **Passo 2: implementar.**
  - Textos novos na comunicação (pt / en): `expectedReturnDate` "Data expectável de retorno" / "Expected return date"; `actualReturnDate` "Data efetiva de retorno" / "Actual return date"; `leaveInSewo` "Registar baixa no S-EWO" / "Record leave in the S-EWO"; `createSewoForLeave` "Crie o S-EWO para registar a baixa." / "Create the S-EWO to record the leave.". Reutilizar o `lostDays` existente.
  - Antes de escrever o link, confirmar com `grep -n "edit" "app/(secure)/app/[plant]/sewo/page.tsx"` como a página abre um S-EWO em edição e usar esse formato.
  - PDF: no painel onde já aparece a classificação do evento (perto de l.1268), acrescentar as linhas `Expected return: <data|->`, `Actual return: <data|->` e `Lost days: <n|->`. Ler `sewo.communication` e acrescentar `expectedReturnDate`/`returnDate` ao select da l.~1051 se faltarem. Os `lostDays`/`classification` passam a vir primeiro da comunicação e só depois de `templateData`, que é uma cópia antiga.

- [ ] **Passo 3: validar.** Correr os testes, a validação de tipos e o eslint.

---

### Tarefa 6: Recálculo diário e script de correção

**Ficheiros:**
- Criar: `lib/services/leave-recalculation.ts`
- Criar: `jobs/handlers/leave-recalculation.ts`
- Modificar: `jobs/queues.ts` (`QUEUE_NAMES.LEAVE_RECALCULATION = "leave-recalculation"`, `leaveRecalculationQueue`, incluir em `APP_QUEUES`)
- Modificar: `jobs/worker.ts` (registar o handler, concorrência 1)
- Modificar: `jobs/scheduler.ts` (por fábrica)
- Criar: `scripts/leave-backfill.ts`
- Modificar: `DEPLOY.md` (secção curta "Baixa e dias perdidos (v.4.1)": correr o script em dry-run e depois com `--apply`)
- Testes: `tests/unit/leave-recalculation.test.ts`

**Interfaces:**

```ts
// lib/services/leave-recalculation.ts
export type LeaveRow = {
  id: string; plantId: string; eventDatetime: Date;
  expectedReturnDate: Date | null; returnDate: Date | null;
  isFatal: boolean | null; initialLostDays: number | null;
  hasLeave: boolean | null; lostDays: number | null; classification: LeaveClassification | null;
};
export type LeaveChange = { id: string; before: Pick<LeaveRow, "hasLeave" | "lostDays" | "classification">; after: Pick<LeaveFields, "hasLeave" | "lostDays" | "classification"> };
export function planLeaveChanges(rows: LeaveRow[], timeZoneByPlant: Map<string, string>, now: Date): LeaveChange[];
export async function recalculateOngoingLeaves(plantId: string, now?: Date): Promise<{ checked: number; updated: number; failed: number }>;
```

- [ ] **Passo 1: testes (RED).**
  - `planLeaveChanges`:
    - devolve só as linhas cujo `hasLeave`/`lostDays`/`classification` mudam;
    - passa `legacyLostDays: row.initialLostDays` e `previousLostDays: row.lostDays`;
    - uma baixa em curso a 31 dias muda de `MINOR` para `SERIOUS`;
    - uma linha já correta não aparece.
  - `recalculateOngoingLeaves` (prisma mockado):
    - a query filtra `{ plantId, type: "ACCIDENT", expectedReturnDate: { not: null }, returnDate: null }`;
    - só chama `update` nas linhas alteradas;
    - se um `update` lançar, conta `failed`, regista em log e continua para as seguintes.

- [ ] **Passo 2: implementar.**
  - `planLeaveChanges` chama `calculateLeaveFields` por linha e compara.
  - `recalculateOngoingLeaves` lê o `timezone` da fábrica, lê as linhas, usa `planLeaveChanges` e faz um `prisma.communication.update` por alteração, cada um no seu `try/catch`. Termina com `logger.info({ plantId, checked, updated, failed }, "leave_recalculation_done")`.
  - Handler: `export async function handleLeaveRecalculation(data: { plantId: string }) { return recalculateOngoingLeaves(data.plantId); }`.
  - Scheduler, dentro do ciclo `for (const plant of plants)`, ao lado dos outros:

```ts
await leaveRecalculationQueue.upsertJobScheduler(`leave-recalculation-${plant.id}`, {
  pattern: "0 2 * * *",
  tz: plant.timezone,
}, {
  name: "leave-recalculation",
  data: { plantId: plant.id },
  opts: { attempts: 3, backoff: { type: "exponential", delay: 60_000 } },
});
```

  - `scripts/leave-backfill.ts`, a correr com `npx tsx scripts/leave-backfill.ts [--apply]`:
    1. Lê todas as comunicações `ACCIDENT` com o `plantId` e o fuso de cada fábrica.
    2. Calcula `planLeaveChanges`.
    3. Imprime uma tabela: código (`codigoCompleto ?? id`), antes e depois.
    4. Imprime a lista "Acidentes sem baixa (passam a contar como primeiros socorros)", com o código e a data dos que ficam com `classification = null`.
    5. Só grava com `--apply`; sem a flag imprime "Dry-run: nada foi gravado. Use --apply para gravar.".
    6. Termina com `prisma.$disconnect()`.

- [ ] **Passo 3: validar.**
  - Correr os testes, a validação de tipos e o eslint.
  - Correr `npx tsx scripts/leave-backfill.ts` (dry-run) contra a base local e colar o resumo no relatório.
  - Não correr `--apply`.
