# QR de reporte e quiosque por fábrica: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada fábrica gera o seu primeiro QR (reporte e quiosque), vê e partilha o QR ativo em qualquer browser, e um QR ativo só é substituído quando essa fábrica liga "Permitir substituir o QR".

**Architecture:** O servidor passa a guardar, além do *hash*, uma cópia cifrada de cada token (`PlantAccessToken.tokenCiphertext`, AES-256-GCM com chave derivada do `TOKEN_PEPPER`). As cópias dos QR antigos são capturadas na primeira leitura válida (`verifyPlantToken({ rememberValue: true })`). A regra de geração corre numa transação com a linha da fábrica bloqueada e lê um interruptor por fábrica e por tipo guardado em `SystemParameter` (`PLANT_QR_REPLACEMENT`). O cartão QR deixa de usar `localStorage` e recebe o estado do servidor.

**Tech Stack:** Next.js 16 (App Router), Prisma 6.19 + PostgreSQL, Zod 4, React 19, Vitest 3.2 + jsdom + Testing Library, `qrcode`.

**Spec:** `docs/superpowers/specs/2026-12-23-qr-por-fabrica-design.md`

## Global Constraints

- Os QR existentes nunca são alterados por esta entrega: a migração é só aditiva, o interruptor começa desligado em todas as fábricas e nenhum token é criado ou revogado sem um pedido explícito.
- Perfis que veem, geram e ligam o interruptor: N0_ADMIN, N1_CORPORATE, N2_PLANT_MANAGER, N3_SAFETY (constante `QR_TOKEN_MANAGER_ROLES`).
- A auditoria e os logs nunca contêm o token nem a cópia cifrada.
- Códigos de erro: `403 QR_REPLACEMENT_LOCKED` (QR ativo e interruptor desligado), `403 QR_DEMO_DISABLED` (gerar QR de reporte com `DEMO_MODE=true`).
- Textos novos nas 7 línguas (en, pt, it, pl, de, ro, fr); `tests/unit/ui-dictionary-coverage.test.ts` tem de continuar verde.
- Nunca abrir nem imprimir `.env`, `.env.production` ou `.env.production.example`.
- Sem commits durante a execução, salvo indicação em contrário do utilizador; a entrega fica num único commit `v.4.2.3` feito no fim.
- Máquina local (Windows, Git Bash):
  - antes de qualquer comando Node: `export PATH="/c/Program Files/nodejs:$PATH"`;
  - testes: `npx vitest run <ficheiros>`; suite completa `npx vitest run --maxWorkers=3`;
  - tsc: `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit`; base de referência: 103 erros, todos em `tests/unit/*.test.ts`;
  - ficheiros de teste que já falham antes desta entrega (não são para corrigir): `action-service`, `agent-mock-agent`, `create-communication-quick`, `dashboard-department-charts`, `group-safety-dashboard`, `i18n-batch11-dictionaries`, `onboarding-demo-tour`, `plant-training-routes`, `plant-training-service`, `plant-training`, `recipient-list-access`, `sewo-report-recipients-route`, `shell-status-ui` (todos `tests/unit/*.test.ts`). `qr-token-manager.test.ts` também falhava (o Node 26 esconde o `localStorage` do jsdom) e deve passar depois da Tarefa 6.

---

### Task 1: Tipos partilhados e cifra do token

**Files:**
- Create: `lib/plant-qr.ts`
- Create: `lib/plant-token-crypto.ts`
- Test: `tests/unit/plant-qr.test.ts`
- Test: `tests/unit/plant-token-crypto.test.ts`

**Interfaces:**
- Produces (`lib/plant-qr.ts`, sem Prisma Client nem código de servidor, para ser usado também no cartão):
  - `QR_TOKEN_MANAGER_ROLES: RoleCode[]`
  - `canManagePlantQr(role: RoleCode | null | undefined): boolean`
  - `type PlantQrState = { type: PlantAccessTokenType; active: boolean; createdAt: string | null; token: string | null; replacementAllowed: boolean }`
  - `type PlantQrStates = Record<PlantAccessTokenType, PlantQrState>`
  - `type PlantQrReplacement = Record<PlantAccessTokenType, boolean>`
  - `DEFAULT_QR_REPLACEMENT: PlantQrReplacement`
  - `plantQrPath(plantCode: string, type: PlantAccessTokenType): string`
- Produces (`lib/plant-token-crypto.ts`):
  - `sealPlantToken(token: string): string`
  - `openPlantToken(sealed: string | null | undefined): string | null`

- [ ] **Step 1: Write the failing tests**

`tests/unit/plant-qr.test.ts`:

```ts
import { PlantAccessTokenType, RoleCode } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { canManagePlantQr, plantQrPath, QR_TOKEN_MANAGER_ROLES } from "@/lib/plant-qr";

describe("plant QR helpers", () => {
  it.each([RoleCode.N0_ADMIN, RoleCode.N1_CORPORATE, RoleCode.N2_PLANT_MANAGER, RoleCode.N3_SAFETY])(
    "lets %s manage the plant's QR codes",
    (role) => {
      expect(canManagePlantQr(role)).toBe(true);
    },
  );

  it.each([RoleCode.N4_SUPERVISOR, RoleCode.N5_OPERATOR, RoleCode.N6_HR, undefined, null])(
    "keeps the plant's QR codes away from %s",
    (role) => {
      expect(canManagePlantQr(role)).toBe(false);
    },
  );

  it("lists exactly the four admin profiles", () => {
    expect(QR_TOKEN_MANAGER_ROLES).toEqual(["N0_ADMIN", "N1_CORPORATE", "N2_PLANT_MANAGER", "N3_SAFETY"]);
  });

  it("builds the public path of each QR type", () => {
    expect(plantQrPath("pl01", PlantAccessTokenType.REPORT)).toBe("/r/pl01/report");
    expect(plantQrPath("pl01", PlantAccessTokenType.KIOSK)).toBe("/r/pl01/kiosk");
  });
});
```

`tests/unit/plant-token-crypto.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: { TOKEN_PEPPER: "pepper-one-1234567890" } }));

vi.mock("@/lib/env", () => ({ env: mocks.env }));

import { openPlantToken, sealPlantToken } from "@/lib/plant-token-crypto";

describe("plant token sealing", () => {
  beforeEach(() => {
    mocks.env.TOKEN_PEPPER = "pepper-one-1234567890";
  });

  it("opens what it sealed and never keeps the token in clear", () => {
    const sealed = sealPlantToken("abc123");
    expect(sealed).not.toContain("abc123");
    expect(openPlantToken(sealed)).toBe("abc123");
  });

  it("uses a fresh IV every time", () => {
    expect(sealPlantToken("same-token")).not.toBe(sealPlantToken("same-token"));
  });

  it("returns null instead of throwing when TOKEN_PEPPER changed", () => {
    const sealed = sealPlantToken("abc123");
    mocks.env.TOKEN_PEPPER = "pepper-two-1234567890";
    expect(openPlantToken(sealed)).toBeNull();
  });

  it.each([null, undefined, "", "not-base64!!", "AAAA"])("returns null for an unreadable copy (%j)", (value) => {
    expect(openPlantToken(value)).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/unit/plant-qr.test.ts tests/unit/plant-token-crypto.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/plant-qr"" and "@/lib/plant-token-crypto".

- [ ] **Step 3: Write the implementation**

`lib/plant-qr.ts`:

```ts
import { PlantAccessTokenType, RoleCode } from "@prisma/client";

/** Profiles that see, share and generate a plant's QR codes and switch their replacement on or off. */
export const QR_TOKEN_MANAGER_ROLES: RoleCode[] = [
  RoleCode.N0_ADMIN,
  RoleCode.N1_CORPORATE,
  RoleCode.N2_PLANT_MANAGER,
  RoleCode.N3_SAFETY,
];

export function canManagePlantQr(role: RoleCode | null | undefined) {
  return Boolean(role && QR_TOKEN_MANAGER_ROLES.includes(role));
}

/** What the admin QR card shows for one QR type. Never carries the hash or the sealed copy. */
export type PlantQrState = {
  type: PlantAccessTokenType;
  /** At least one active token of this type exists. */
  active: boolean;
  /** Creation time (ISO) of the newest active token. */
  createdAt: string | null;
  /** The active token, once the server holds a readable copy of it. */
  token: string | null;
  /** "Allow replacing the QR" is on for this plant and type. */
  replacementAllowed: boolean;
};

export type PlantQrStates = Record<PlantAccessTokenType, PlantQrState>;

/** Per plant and per type: whether the next generation may replace the active QR. */
export type PlantQrReplacement = Record<PlantAccessTokenType, boolean>;

export const DEFAULT_QR_REPLACEMENT: PlantQrReplacement = {
  [PlantAccessTokenType.REPORT]: false,
  [PlantAccessTokenType.KIOSK]: false,
};

export function plantQrPath(plantCode: string, type: PlantAccessTokenType) {
  return type === PlantAccessTokenType.REPORT ? `/r/${plantCode}/report` : `/r/${plantCode}/kiosk`;
}
```

`lib/plant-token-crypto.ts`:

```ts
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

// The server keeps a sealed copy of each QR token so any admin of the plant can show and share it again.
// The key follows TOKEN_PEPPER on purpose: TOKEN_PEPPER can never change while QR codes exist (that would
// invalidate them all), whereas NEXTAUTH_SECRET is rotated to end every session.
function sealingKey() {
  return createHash("sha256").update(`maxsafety-plant-access-token:${env.TOKEN_PEPPER}`).digest();
}

export function sealPlantToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealingKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

/** Null when the copy cannot be read (another key, a damaged value): the QR then shows as not recovered. */
export function openPlantToken(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, "base64");
    if (raw.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", sealingKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run tests/unit/plant-qr.test.ts tests/unit/plant-token-crypto.test.ts`
Expected: PASS (all tests).

- [ ] **Step 5: Lint**

Run: `npx eslint lib/plant-qr.ts lib/plant-token-crypto.ts tests/unit/plant-qr.test.ts tests/unit/plant-token-crypto.test.ts`
Expected: no output.

---

### Task 2: Coluna da cópia cifrada, chave do interruptor e serviço de estado

**Files:**
- Modify: `prisma/schema.prisma` (model `PlantAccessToken`, linha ~181)
- Create: `prisma/migrations/20261223120000_add_plant_access_token_ciphertext/migration.sql`
- Modify: `lib/constants.ts` (`SYSTEM_PARAMETER_KEYS`)
- Create: `lib/services/plant-qr-service.ts`
- Test: `tests/unit/plant-qr-service.test.ts`

**Interfaces:**
- Consumes: `openPlantToken` (Task 1); `DEFAULT_QR_REPLACEMENT`, `PlantQrReplacement`, `PlantQrState`, `PlantQrStates` (Task 1); `writeAuditLog` (`lib/audit.ts`).
- Produces (`lib/services/plant-qr-service.ts`):
  - `readQrReplacement(client: Prisma.TransactionClient, plantId: string): Promise<PlantQrReplacement>`
  - `writeQrReplacement(client: Prisma.TransactionClient, plantId: string, value: PlantQrReplacement): Promise<void>`
  - `getPlantQrState(plantId: string): Promise<PlantQrStates>`
  - `setPlantQrReplacement(input: { plantId: string; type: PlantAccessTokenType; enabled: boolean; actorUserId: string }): Promise<PlantQrState>`
- Produces: coluna `PlantAccessToken.tokenCiphertext String?`; chave `SYSTEM_PARAMETER_KEYS.PLANT_QR_REPLACEMENT = "PLANT_QR_REPLACEMENT"`.

- [ ] **Step 1: Write the failing test**

`tests/unit/plant-qr-service.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tokens: { findMany: vi.fn() },
  parameters: { findUnique: vi.fn(), upsert: vi.fn() },
  auditLog: { create: vi.fn() },
  transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    plantAccessToken: mocks.tokens,
    systemParameter: mocks.parameters,
    auditLog: mocks.auditLog,
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/plant-token-crypto", () => ({
  openPlantToken: (value: string | null) => (value?.startsWith("sealed:") ? value.slice("sealed:".length) : null),
}));

import { getPlantQrState, setPlantQrReplacement } from "@/lib/services/plant-qr-service";

const DECEMBER_1 = new Date("2026-12-01T10:00:00.000Z");
const NOVEMBER_1 = new Date("2026-11-01T10:00:00.000Z");
const SWITCH_KEY = { plantId_key: { plantId: "plant-1", key: "PLANT_QR_REPLACEMENT" } };

describe("plant QR state", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.parameters.findUnique.mockResolvedValue(null);
    mocks.transaction.mockImplementation(async (callback) => callback({
      systemParameter: mocks.parameters,
      auditLog: mocks.auditLog,
    }));
  });

  it("describes each QR type without ever reading the stored hash", async () => {
    mocks.tokens.findMany.mockResolvedValue([
      { type: "REPORT", createdAt: DECEMBER_1, tokenCiphertext: "sealed:report-token" },
      { type: "KIOSK", createdAt: NOVEMBER_1, tokenCiphertext: null },
    ]);

    expect(await getPlantQrState("plant-1")).toEqual({
      REPORT: { type: "REPORT", active: true, createdAt: DECEMBER_1.toISOString(), token: "report-token", replacementAllowed: false },
      KIOSK: { type: "KIOSK", active: true, createdAt: NOVEMBER_1.toISOString(), token: null, replacementAllowed: false },
    });
    expect(mocks.tokens.findMany).toHaveBeenCalledWith({
      where: { plantId: "plant-1", isActive: true, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { type: true, createdAt: true, tokenCiphertext: true },
    });
  });

  it("reports a plant without any QR", async () => {
    mocks.tokens.findMany.mockResolvedValue([]);
    const state = await getPlantQrState("plant-1");
    expect(state.REPORT).toEqual({ type: "REPORT", active: false, createdAt: null, token: null, replacementAllowed: false });
    expect(state.KIOSK.active).toBe(false);
  });

  it("falls back to an older readable copy and keeps the newest date", async () => {
    mocks.tokens.findMany.mockResolvedValue([
      { type: "REPORT", createdAt: DECEMBER_1, tokenCiphertext: "unreadable" },
      { type: "REPORT", createdAt: NOVEMBER_1, tokenCiphertext: "sealed:older-token" },
    ]);
    expect((await getPlantQrState("plant-1")).REPORT).toMatchObject({
      createdAt: DECEMBER_1.toISOString(),
      token: "older-token",
    });
  });

  it("reads the replacement switch per type and only accepts true", async () => {
    mocks.tokens.findMany.mockResolvedValue([]);
    mocks.parameters.findUnique.mockResolvedValue({ valueJson: { REPORT: true, KIOSK: "yes" } });
    const state = await getPlantQrState("plant-1");
    expect(state.REPORT.replacementAllowed).toBe(true);
    expect(state.KIOSK.replacementAllowed).toBe(false);
    expect(mocks.parameters.findUnique).toHaveBeenCalledWith({ where: SWITCH_KEY });
  });

  it("switches replacement for one type and records the change in the audit", async () => {
    mocks.parameters.findUnique
      .mockResolvedValueOnce({ valueJson: { REPORT: false, KIOSK: true } })
      .mockResolvedValue({ valueJson: { REPORT: true, KIOSK: true } });
    mocks.tokens.findMany.mockResolvedValue([]);

    const state = await setPlantQrReplacement({ plantId: "plant-1", type: "REPORT", enabled: true, actorUserId: "admin-1" });

    expect(mocks.parameters.upsert).toHaveBeenCalledWith({
      where: SWITCH_KEY,
      create: { plantId: "plant-1", key: "PLANT_QR_REPLACEMENT", valueJson: { REPORT: true, KIOSK: true } },
      update: { valueJson: { REPORT: true, KIOSK: true } },
    });
    expect(mocks.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "PlantQrReplacement",
        entityId: "plant-1",
        action: "UPDATE",
        actorUserId: "admin-1",
        plantId: "plant-1",
        diffJson: { before: { REPORT: false }, after: { REPORT: true }, fieldsChanged: ["REPORT"] },
      }),
    });
    expect(state).toMatchObject({ type: "REPORT", replacementAllowed: true });
  });
});
```

- [ ] **Step 2: Run the test to see it fail**

Run: `npx vitest run tests/unit/plant-qr-service.test.ts`
Expected: FAIL, "Failed to resolve import "@/lib/services/plant-qr-service"".

- [ ] **Step 3: Add the column, the migration and the key**

In `prisma/schema.prisma`, model `PlantAccessToken`, replace:

```prisma
  tokenHash String
  isActive  Boolean              @default(true)
```

with:

```prisma
  tokenHash String
  /// Sealed copy of the token (lib/plant-token-crypto.ts), so admins of the plant can show and share the QR again.
  tokenCiphertext String?
  isActive  Boolean              @default(true)
```

Create `prisma/migrations/20261223120000_add_plant_access_token_ciphertext/migration.sql`:

```sql
-- AlterTable
ALTER TABLE "PlantAccessToken" ADD COLUMN "tokenCiphertext" TEXT;
```

In `lib/constants.ts`, inside `SYSTEM_PARAMETER_KEYS`, after `FIRE_EQUIPMENT_ANNUAL_WARNING_DAYS: "FIRE_EQUIPMENT_ANNUAL_WARNING_DAYS",` add:

```ts
  PLANT_QR_REPLACEMENT: "PLANT_QR_REPLACEMENT",
```

Run: `npx prisma format && npx prisma generate`
Expected: "Formatted prisma/schema.prisma" and "Generated Prisma Client". `prisma format` may realign the columns of the model; that is fine.

- [ ] **Step 4: Write the service**

`lib/services/plant-qr-service.ts`:

```ts
import { PlantAccessTokenType, type Prisma } from "@prisma/client";
import { writeAuditLog } from "@/lib/audit";
import { SYSTEM_PARAMETER_KEYS } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { openPlantToken } from "@/lib/plant-token-crypto";
import {
  DEFAULT_QR_REPLACEMENT,
  type PlantQrReplacement,
  type PlantQrState,
  type PlantQrStates,
} from "@/lib/plant-qr";

function replacementKey(plantId: string) {
  return { plantId_key: { plantId, key: SYSTEM_PARAMETER_KEYS.PLANT_QR_REPLACEMENT } };
}

function normalizeReplacement(value: unknown): PlantQrReplacement {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    [PlantAccessTokenType.REPORT]: raw[PlantAccessTokenType.REPORT] === true,
    [PlantAccessTokenType.KIOSK]: raw[PlantAccessTokenType.KIOSK] === true,
  };
}

/** "Allow replacing the QR" of one plant, per type; off when never set. */
export async function readQrReplacement(client: Prisma.TransactionClient, plantId: string): Promise<PlantQrReplacement> {
  const parameter = await client.systemParameter.findUnique({ where: replacementKey(plantId) });
  return parameter ? normalizeReplacement(parameter.valueJson) : { ...DEFAULT_QR_REPLACEMENT };
}

export async function writeQrReplacement(client: Prisma.TransactionClient, plantId: string, value: PlantQrReplacement) {
  await client.systemParameter.upsert({
    where: replacementKey(plantId),
    create: { plantId, key: SYSTEM_PARAMETER_KEYS.PLANT_QR_REPLACEMENT, valueJson: value },
    update: { valueJson: value },
  });
}

/** What the admin QR card shows for each type. Reads neither the hash nor returns the sealed copy. */
export async function getPlantQrState(plantId: string): Promise<PlantQrStates> {
  const [tokens, replacement] = await Promise.all([
    prisma.plantAccessToken.findMany({
      where: { plantId, isActive: true, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { type: true, createdAt: true, tokenCiphertext: true },
    }),
    readQrReplacement(prisma, plantId),
  ]);

  const stateFor = (type: PlantAccessTokenType): PlantQrState => {
    const active = tokens.filter((row) => row.type === type);
    let token: string | null = null;
    for (const row of active) {
      token = openPlantToken(row.tokenCiphertext);
      if (token) break;
    }
    return {
      type,
      active: active.length > 0,
      createdAt: active[0]?.createdAt.toISOString() ?? null,
      token,
      replacementAllowed: replacement[type],
    };
  };

  return {
    [PlantAccessTokenType.REPORT]: stateFor(PlantAccessTokenType.REPORT),
    [PlantAccessTokenType.KIOSK]: stateFor(PlantAccessTokenType.KIOSK),
  };
}

/** Turns "Allow replacing the QR" on or off for one plant and type, with an audit entry. */
export async function setPlantQrReplacement(input: {
  plantId: string;
  type: PlantAccessTokenType;
  enabled: boolean;
  actorUserId: string;
}): Promise<PlantQrState> {
  await prisma.$transaction(async (tx) => {
    const before = await readQrReplacement(tx, input.plantId);
    await writeQrReplacement(tx, input.plantId, { ...before, [input.type]: input.enabled });
    await writeAuditLog({
      entityType: "PlantQrReplacement",
      entityId: input.plantId,
      action: "UPDATE",
      actorUserId: input.actorUserId,
      plantId: input.plantId,
      diff: {
        before: { [input.type]: before[input.type] },
        after: { [input.type]: input.enabled },
        fieldsChanged: [input.type],
      },
    }, tx);
  });

  return (await getPlantQrState(input.plantId))[input.type];
}
```

- [ ] **Step 5: Run the test to see it pass**

Run: `npx vitest run tests/unit/plant-qr-service.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Validate and lint**

Run: `npx prisma validate && npx eslint lib/services/plant-qr-service.ts lib/constants.ts tests/unit/plant-qr-service.test.ts`
Expected: "The schema at prisma/schema.prisma is valid" and no eslint output.

---

### Task 3: Regra de geração por fábrica e rota `qr-tokens`

**Files:**
- Modify (rewrite): `lib/auth/plant-token.ts`
- Modify (rewrite): `app/api/plants/[plantCode]/admin/qr-tokens/route.ts`
- Test (create): `tests/unit/plant-token.test.ts`
- Test (rewrite): `tests/unit/qr-tokens-route.test.ts`

**Interfaces:**
- Consumes: `sealPlantToken` (Task 1); `readQrReplacement`, `writeQrReplacement`, `getPlantQrState` (Task 2); `plantQrPath`, `QR_TOKEN_MANAGER_ROLES` (Task 1).
- Produces (`lib/auth/plant-token.ts`):
  - `class PlantQrReplacementLockedError extends Error`
  - `class PlantQrDemoDisabledError extends Error`
  - `verifyPlantToken(input: { plantId: string; type: PlantAccessTokenType | PlantAccessTokenType[]; token: string; rememberValue?: boolean })` (returns the `PlantAccessToken` row or `null`)
  - `regeneratePlantToken(input: { plantId: string; type: PlantAccessTokenType; actorUserId: string }): Promise<{ token: string; createdAt: Date; replaced: boolean }>`
  - `ReportQrRegenerationDisabledError` deixa de existir.
- Produces (API): `GET /api/plants/{plantCode}/admin/qr-tokens` → `{ ok: true, data: PlantQrStates }`; `POST` com `regenerate: true` → `{ ok: true, data: { type, token, path, publicUrl, createdAt, replaced } }` ou `403 QR_REPLACEMENT_LOCKED` / `403 QR_DEMO_DISABLED`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/plant-token.test.ts`:

```ts
import { PlantAccessTokenType } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { DEMO_MODE: false },
  generateAccessTokenValue: vi.fn(),
  hashAccessToken: vi.fn(),
  tokens: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn(), count: vi.fn() },
  parameters: { findUnique: vi.fn(), upsert: vi.fn() },
  auditLog: { create: vi.fn() },
  queryRaw: vi.fn(),
  transaction: vi.fn(),
  logger: { warn: vi.fn() },
}));

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/security", () => ({
  generateAccessTokenValue: mocks.generateAccessTokenValue,
  hashAccessToken: mocks.hashAccessToken,
}));
vi.mock("@/lib/plant-token-crypto", () => ({
  sealPlantToken: (token: string) => `sealed:${token}`,
  openPlantToken: () => null,
}));
vi.mock("@/lib/logger", () => ({ logger: mocks.logger }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    plantAccessToken: mocks.tokens,
    systemParameter: mocks.parameters,
    auditLog: mocks.auditLog,
    $transaction: mocks.transaction,
  },
}));

import {
  PlantQrDemoDisabledError,
  PlantQrReplacementLockedError,
  regeneratePlantToken,
  verifyPlantToken,
} from "@/lib/auth/plant-token";

const ACTIVE_REPORT = { plantId: "plant-1", type: "REPORT", isActive: true, revokedAt: null };
const CREATED_AT = new Date("2026-12-23T09:00:00.000Z");

function generate(type: PlantAccessTokenType = PlantAccessTokenType.REPORT) {
  return regeneratePlantToken({ plantId: "plant-1", type, actorUserId: "admin-1" });
}

describe("plant QR generation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.env.DEMO_MODE = false;
    mocks.generateAccessTokenValue.mockReturnValue("new-token");
    mocks.hashAccessToken.mockImplementation((token: string) => `hash:${token}`);
    mocks.tokens.count.mockResolvedValue(0);
    mocks.parameters.findUnique.mockResolvedValue(null);
    mocks.tokens.create.mockResolvedValue({ id: "token-1", createdAt: CREATED_AT });
    mocks.transaction.mockImplementation(async (callback) => callback({
      plantAccessToken: mocks.tokens,
      systemParameter: mocks.parameters,
      auditLog: mocks.auditLog,
      $queryRaw: mocks.queryRaw,
    }));
  });

  it("creates the plant's first QR with a sealed copy and revokes nothing", async () => {
    await expect(generate()).resolves.toEqual({ token: "new-token", createdAt: CREATED_AT, replaced: false });
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
    expect(mocks.parameters.upsert).not.toHaveBeenCalled();
    expect(mocks.tokens.create).toHaveBeenCalledWith({
      data: {
        plantId: "plant-1",
        type: "REPORT",
        tokenHash: "hash:new-token",
        tokenCiphertext: "sealed:new-token",
        createdBy: "admin-1",
        isActive: true,
      },
    });
    expect(mocks.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entityType: "PlantAccessToken", action: "CREATE" }),
    });
    expect(JSON.stringify(mocks.auditLog.create.mock.calls)).not.toContain("new-token");
  });

  it("never touches a protected QR", async () => {
    mocks.tokens.count.mockResolvedValue(1);
    await expect(generate()).rejects.toBeInstanceOf(PlantQrReplacementLockedError);
    expect(mocks.tokens.count).toHaveBeenCalledWith({ where: ACTIVE_REPORT });
    expect(mocks.generateAccessTokenValue).not.toHaveBeenCalled();
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
    expect(mocks.tokens.create).not.toHaveBeenCalled();
    expect(mocks.parameters.upsert).not.toHaveBeenCalled();
    expect(mocks.auditLog.create).not.toHaveBeenCalled();
  });

  it("replaces the QR when the plant allowed it, then turns the switch off", async () => {
    mocks.tokens.count.mockResolvedValue(1);
    mocks.parameters.findUnique.mockResolvedValue({ valueJson: { REPORT: true, KIOSK: true } });
    await expect(generate()).resolves.toMatchObject({ token: "new-token", replaced: true });
    expect(mocks.tokens.updateMany).toHaveBeenCalledWith({
      where: ACTIVE_REPORT,
      data: { isActive: false, revokedAt: expect.any(Date) },
    });
    expect(mocks.parameters.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { valueJson: { REPORT: false, KIOSK: true } },
    }));
    expect(mocks.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "REGENERATE" }) });
  });

  it("locks the plant row before reading its tokens", async () => {
    await generate();
    const [strings, plantId] = mocks.queryRaw.mock.calls[0];
    expect((strings as string[]).join("?")).toContain("FOR UPDATE");
    expect(plantId).toBe("plant-1");
    expect(mocks.queryRaw.mock.invocationCallOrder[0]).toBeLessThan(mocks.tokens.count.mock.invocationCallOrder[0]);
  });

  it("blocks the report QR in demo mode while the kiosk follows the normal rule", async () => {
    mocks.env.DEMO_MODE = true;
    await expect(generate(PlantAccessTokenType.REPORT)).rejects.toBeInstanceOf(PlantQrDemoDisabledError);
    expect(mocks.transaction).not.toHaveBeenCalled();
    await expect(generate(PlantAccessTokenType.KIOSK)).resolves.toMatchObject({ replaced: false });
  });
});

describe("plant QR token check", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.hashAccessToken.mockImplementation((token: string) => `hash:${token}`);
  });

  it("checks one or several types in a single lookup", async () => {
    mocks.tokens.findFirst.mockResolvedValue(null);
    expect(await verifyPlantToken({
      plantId: "plant-1",
      type: [PlantAccessTokenType.REPORT, PlantAccessTokenType.KIOSK],
      token: "any",
    })).toBeNull();
    expect(mocks.tokens.findFirst).toHaveBeenCalledWith({
      where: { plantId: "plant-1", type: { in: ["REPORT", "KIOSK"] }, tokenHash: "hash:any", isActive: true, revokedAt: null },
    });
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
  });

  it("keeps a sealed copy of a valid token the server did not know yet", async () => {
    const record = { id: "token-1", tokenCiphertext: null };
    mocks.tokens.findFirst.mockResolvedValue(record);
    expect(await verifyPlantToken({
      plantId: "plant-1", type: PlantAccessTokenType.REPORT, token: "posted-token", rememberValue: true,
    })).toBe(record);
    expect(mocks.tokens.updateMany).toHaveBeenCalledWith({
      where: { id: "token-1", tokenCiphertext: null },
      data: { tokenCiphertext: "sealed:posted-token" },
    });
  });

  it.each([
    { record: { id: "token-1", tokenCiphertext: "sealed:known" }, rememberValue: true },
    { record: { id: "token-1", tokenCiphertext: null }, rememberValue: undefined },
  ])("writes nothing when a copy exists or nobody asked for one (rememberValue: $rememberValue)", async ({ record, rememberValue }) => {
    mocks.tokens.findFirst.mockResolvedValue(record);
    await verifyPlantToken({ plantId: "plant-1", type: PlantAccessTokenType.REPORT, token: "posted-token", rememberValue });
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
  });

  it("never fails the caller when the copy cannot be stored", async () => {
    const record = { id: "token-1", tokenCiphertext: null };
    mocks.tokens.findFirst.mockResolvedValue(record);
    mocks.tokens.updateMany.mockRejectedValue(new Error("database unavailable"));
    expect(await verifyPlantToken({
      plantId: "plant-1", type: PlantAccessTokenType.REPORT, token: "posted-token", rememberValue: true,
    })).toBe(record);
    expect(mocks.logger.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.logger.warn.mock.calls)).not.toContain("posted-token");
  });
});
```

`tests/unit/qr-tokens-route.test.ts` (replace the whole file):

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class PlantQrReplacementLockedError extends Error {}
  class PlantQrDemoDisabledError extends Error {}
  return {
    PlantQrReplacementLockedError,
    PlantQrDemoDisabledError,
    env: { APP_URL: "http://localhost:3000" },
    requirePlantAccess: vi.fn(),
    findPlantByCode: vi.fn(),
    regeneratePlantToken: vi.fn(),
    getPlantQrState: vi.fn(),
    tokens: { updateMany: vi.fn() },
  };
});

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/rbac/guards", () => ({ requirePlantAccess: mocks.requirePlantAccess }));
vi.mock("@/lib/plant", () => ({ findPlantByCode: mocks.findPlantByCode }));
vi.mock("@/lib/prisma", () => ({ prisma: { plantAccessToken: mocks.tokens } }));
vi.mock("@/lib/auth/plant-token", () => ({
  regeneratePlantToken: mocks.regeneratePlantToken,
  PlantQrReplacementLockedError: mocks.PlantQrReplacementLockedError,
  PlantQrDemoDisabledError: mocks.PlantQrDemoDisabledError,
}));
vi.mock("@/lib/services/plant-qr-service", () => ({ getPlantQrState: mocks.getPlantQrState }));

import { GET, POST } from "@/app/api/plants/[plantCode]/admin/qr-tokens/route";

const QR_TOKENS_URL = "http://localhost/api/plants/pl01/admin/qr-tokens";

function context() {
  return { params: Promise.resolve({ plantCode: "pl01" }) };
}

function post(body: Record<string, unknown>) {
  return POST(new Request(QR_TOKENS_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }), context());
}

describe("plant QR tokens route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePlantAccess.mockResolvedValue({ session: { user: { id: "admin-1" } } });
    mocks.findPlantByCode.mockResolvedValue({ id: "plant-1", code: "pl01" });
  });

  it("returns the plant's QR summary, never the stored rows", async () => {
    const state = {
      REPORT: { type: "REPORT", active: true, createdAt: "2026-12-01T10:00:00.000Z", token: "report-token", replacementAllowed: false },
      KIOSK: { type: "KIOSK", active: false, createdAt: null, token: null, replacementAllowed: false },
    };
    mocks.getPlantQrState.mockResolvedValue(state);
    const response = await GET(new Request(QR_TOKENS_URL), context());
    expect(await response.json()).toEqual({ ok: true, data: state });
    expect(mocks.getPlantQrState).toHaveBeenCalledWith("plant-1");
  });

  it("only lets N0 to N3 manage QR codes", async () => {
    mocks.requirePlantAccess.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await post({ type: "REPORT", regenerate: true })).status).toBe(403);
    expect(mocks.requirePlantAccess).toHaveBeenCalledWith("pl01", ["N0_ADMIN", "N1_CORPORATE", "N2_PLANT_MANAGER", "N3_SAFETY"]);
    expect(mocks.regeneratePlantToken).not.toHaveBeenCalled();
  });

  it("returns the new QR with its public link", async () => {
    mocks.regeneratePlantToken.mockResolvedValue({
      token: "new-token",
      createdAt: new Date("2026-12-23T09:00:00.000Z"),
      replaced: false,
    });
    const response = await post({ type: "KIOSK", regenerate: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      data: {
        type: "KIOSK",
        token: "new-token",
        path: "/r/pl01/kiosk",
        publicUrl: "http://localhost:3000/r/pl01/kiosk?t=new-token",
        createdAt: "2026-12-23T09:00:00.000Z",
        replaced: false,
      },
    });
    expect(mocks.regeneratePlantToken).toHaveBeenCalledWith({ plantId: "plant-1", type: "KIOSK", actorUserId: "admin-1" });
  });

  it.each([
    { error: new mocks.PlantQrReplacementLockedError("protected"), errorCode: "QR_REPLACEMENT_LOCKED" },
    { error: new mocks.PlantQrDemoDisabledError("demo"), errorCode: "QR_DEMO_DISABLED" },
  ])("answers 403 $errorCode", async ({ error, errorCode }) => {
    mocks.regeneratePlantToken.mockRejectedValue(error);
    const response = await post({ type: "REPORT", regenerate: true });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ok: false, errorCode });
  });

  it.each([
    { type: "REPORT" },
    { type: "REPORT", regenerate: false },
    { type: "REPORT", regenerate: true, revoke: true },
    { type: "KIOSK" },
  ])("requires exactly one explicit action: %j", async (body) => {
    expect((await post(body)).status).toBe(422);
    expect(mocks.regeneratePlantToken).not.toHaveBeenCalled();
    expect(mocks.tokens.updateMany).not.toHaveBeenCalled();
  });

  it("keeps emergency revocation without creating a token", async () => {
    const response = await post({ type: "REPORT", revoke: true });
    expect(response.status).toBe(200);
    expect(mocks.tokens.updateMany).toHaveBeenCalledWith({
      where: { plantId: "plant-1", type: "REPORT", isActive: true, revokedAt: null },
      data: { isActive: false, revokedAt: expect.any(Date) },
    });
    expect(mocks.regeneratePlantToken).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/unit/plant-token.test.ts tests/unit/qr-tokens-route.test.ts`
Expected: FAIL. `plant-token.test.ts`: `PlantQrReplacementLockedError` is not exported / "Report QR token regeneration is disabled." thrown. `qr-tokens-route.test.ts`: GET returns the raw rows from `prisma.plantAccessToken.findMany` (not mocked → TypeError) and POST responses lack `createdAt`/`replaced`.

- [ ] **Step 3: Rewrite `lib/auth/plant-token.ts`**

```ts
import { PlantAccessTokenType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { writeAuditLog } from "@/lib/audit";
import { generateAccessTokenValue, hashAccessToken } from "@/lib/security";
import { sealPlantToken } from "@/lib/plant-token-crypto";
import { readQrReplacement, writeQrReplacement } from "@/lib/services/plant-qr-service";

/** The plant has an active QR of this type and has not turned on "Allow replacing the QR". */
export class PlantQrReplacementLockedError extends Error {
  constructor() {
    super("This plant's QR is protected. Turn on \"Allow replacing the QR\" to replace it.");
    this.name = "PlantQrReplacementLockedError";
  }
}

export class PlantQrDemoDisabledError extends Error {
  constructor() {
    super("Report QR generation is unavailable in demo mode.");
    this.name = "PlantQrDemoDisabledError";
  }
}

export async function verifyPlantToken(input: {
  plantId: string;
  /** One type, or several accepted types checked in a single lookup. */
  type: PlantAccessTokenType | PlantAccessTokenType[];
  token: string;
  /** Keep a sealed copy of a valid token the server does not hold yet (QR codes created before copies existed). */
  rememberValue?: boolean;
}) {
  const tokenHash = hashAccessToken(input.token);

  const record = await prisma.plantAccessToken.findFirst({
    where: {
      plantId: input.plantId,
      type: Array.isArray(input.type) ? { in: input.type } : input.type,
      tokenHash,
      isActive: true,
      revokedAt: null,
    },
  });

  if (record && input.rememberValue && !record.tokenCiphertext) {
    await rememberTokenValue(record.id, input.token);
  }

  return record;
}

// Best effort: the public form and the admin page never fail because the copy could not be stored.
async function rememberTokenValue(tokenId: string, token: string) {
  try {
    await prisma.plantAccessToken.updateMany({
      where: { id: tokenId, tokenCiphertext: null },
      data: { tokenCiphertext: sealPlantToken(token) },
    });
  } catch (error) {
    const { logger } = await import("@/lib/logger");
    logger.warn(
      { tokenId, errorName: error instanceof Error ? error.name : "UnknownError" },
      "plant access token copy not stored",
    );
  }
}

/**
 * Creates the plant's first QR of this type, or replaces the active one when the plant turned on
 * "Allow replacing the QR" for this type. That switch turns itself off after the replacement.
 */
export async function regeneratePlantToken(input: {
  plantId: string;
  type: PlantAccessTokenType;
  actorUserId: string;
}) {
  if (input.type === PlantAccessTokenType.REPORT && env.DEMO_MODE) {
    throw new PlantQrDemoDisabledError();
  }

  return prisma.$transaction(async (tx) => {
    // One generation per plant at a time, so two clicks cannot revoke each other's new QR.
    await tx.$queryRaw`SELECT "id" FROM "Plant" WHERE "id" = ${input.plantId} FOR UPDATE`;

    const activeWhere = { plantId: input.plantId, type: input.type, isActive: true, revokedAt: null };
    const activeCount = await tx.plantAccessToken.count({ where: activeWhere });
    const replacement = await readQrReplacement(tx, input.plantId);
    const replacing = activeCount > 0;

    if (replacing && !replacement[input.type]) {
      throw new PlantQrReplacementLockedError();
    }

    if (replacing) {
      await tx.plantAccessToken.updateMany({
        where: activeWhere,
        data: { isActive: false, revokedAt: new Date() },
      });
      await writeQrReplacement(tx, input.plantId, { ...replacement, [input.type]: false });
    }

    const tokenValue = generateAccessTokenValue();
    const token = await tx.plantAccessToken.create({
      data: {
        plantId: input.plantId,
        type: input.type,
        tokenHash: hashAccessToken(tokenValue),
        tokenCiphertext: sealPlantToken(tokenValue),
        createdBy: input.actorUserId,
        isActive: true,
      },
    });
    await writeAuditLog({
      entityType: "PlantAccessToken",
      entityId: token.id,
      action: replacing ? "REGENERATE" : "CREATE",
      actorUserId: input.actorUserId,
      plantId: input.plantId,
      diff: { after: { type: input.type, isActive: true }, fieldsChanged: ["tokenHash", "isActive"] },
    }, tx);

    return { token: tokenValue, createdAt: token.createdAt, replaced: replacing };
  });
}
```

- [ ] **Step 4: Rewrite `app/api/plants/[plantCode]/admin/qr-tokens/route.ts`**

```ts
import { PlantAccessTokenType, Prisma } from "@prisma/client";
import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { env } from "@/lib/env";
import { parseBody } from "@/lib/http";
import { findPlantByCode } from "@/lib/plant";
import { prisma } from "@/lib/prisma";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { PlantQrDemoDisabledError, PlantQrReplacementLockedError, regeneratePlantToken } from "@/lib/auth/plant-token";
import { plantQrPath, QR_TOKEN_MANAGER_ROLES } from "@/lib/plant-qr";
import { getPlantQrState } from "@/lib/services/plant-qr-service";

const qrTokenSchema = z.object({
  type: z.nativeEnum(PlantAccessTokenType),
  regenerate: z.boolean().default(false),
  revoke: z.boolean().default(false),
}).refine((value) => value.regenerate !== value.revoke, {
  message: "Choose exactly one action: regenerate or revoke.",
});

function isMissingDatabaseObjectError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError
    && (error.code === "P2021" || error.code === "P2022");
}

function migrationRequired() {
  return fail("DATABASE_MIGRATION_REQUIRED", "QR token storage is not available.", 503);
}

/** The QR card's summary per type: active or not, creation date, the token once recovered, the replacement switch. */
export async function GET(_request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, QR_TOKEN_MANAGER_ROLES);
  if ("error" in auth) return auth.error;

  const plant = await findPlantByCode(plantCode);
  if (!plant) {
    return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  }

  try {
    return ok(await getPlantQrState(plant.id));
  } catch (error) {
    if (isMissingDatabaseObjectError(error)) return migrationRequired();
    throw error;
  }
}

export async function POST(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, QR_TOKEN_MANAGER_ROLES);
  if ("error" in auth) return auth.error;

  const parsed = await parseBody(request, qrTokenSchema);
  if ("error" in parsed) return parsed.error;

  const plant = await findPlantByCode(plantCode);
  if (!plant) {
    return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  }

  if (parsed.data.revoke) {
    try {
      await prisma.plantAccessToken.updateMany({
        where: {
          plantId: plant.id,
          type: parsed.data.type,
          isActive: true,
          revokedAt: null,
        },
        data: {
          isActive: false,
          revokedAt: new Date(),
        },
      });
    } catch (error) {
      if (isMissingDatabaseObjectError(error)) return migrationRequired();
      throw error;
    }

    return ok({ revoked: true, type: parsed.data.type });
  }

  let generated: Awaited<ReturnType<typeof regeneratePlantToken>>;
  try {
    generated = await regeneratePlantToken({
      plantId: plant.id,
      type: parsed.data.type,
      actorUserId: auth.session.user.id,
    });
  } catch (error) {
    if (error instanceof PlantQrReplacementLockedError) {
      return fail("QR_REPLACEMENT_LOCKED", error.message, 403);
    }
    if (error instanceof PlantQrDemoDisabledError) {
      return fail("QR_DEMO_DISABLED", error.message, 403);
    }
    if (isMissingDatabaseObjectError(error)) return migrationRequired();
    throw error;
  }

  const path = plantQrPath(plant.code, parsed.data.type);
  const publicUrl = new URL(path, env.APP_URL);
  publicUrl.searchParams.set("t", generated.token);

  return ok({
    type: parsed.data.type,
    token: generated.token,
    path,
    publicUrl: publicUrl.toString(),
    createdAt: generated.createdAt.toISOString(),
    replaced: generated.replaced,
  });
}
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `npx vitest run tests/unit/plant-token.test.ts tests/unit/qr-tokens-route.test.ts`
Expected: PASS (all tests).

- [ ] **Step 6: Lint**

Run: `npx eslint lib/auth/plant-token.ts "app/api/plants/[plantCode]/admin/qr-tokens/route.ts" tests/unit/plant-token.test.ts tests/unit/qr-tokens-route.test.ts`
Expected: no output.

---

### Task 4: Rota do interruptor e rota `status` (cópia do browser)

**Files:**
- Create: `app/api/plants/[plantCode]/admin/qr-tokens/replacement/route.ts`
- Modify: `app/api/plants/[plantCode]/admin/qr-tokens/status/route.ts`
- Test (create): `tests/unit/qr-token-replacement-route.test.ts`
- Test (modify): `tests/unit/qr-token-status-route.test.ts`

**Interfaces:**
- Consumes: `setPlantQrReplacement` (Task 2); `QR_TOKEN_MANAGER_ROLES` (Task 1); `verifyPlantToken({ rememberValue })` (Task 3).
- Produces (API): `PUT /api/plants/{plantCode}/admin/qr-tokens/replacement` com `{ type: "REPORT" | "KIOSK", enabled: boolean }` → `{ ok: true, data: PlantQrState }`; `POST .../qr-tokens/status` passa a guardar a cópia de um token válido e continua a devolver `{ active: boolean }`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/qr-token-replacement-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePlantAccess: vi.fn(),
  findPlantByCode: vi.fn(),
  setPlantQrReplacement: vi.fn(),
}));

vi.mock("@/lib/rbac/guards", () => ({ requirePlantAccess: mocks.requirePlantAccess }));
vi.mock("@/lib/plant", () => ({ findPlantByCode: mocks.findPlantByCode }));
vi.mock("@/lib/services/plant-qr-service", () => ({ setPlantQrReplacement: mocks.setPlantQrReplacement }));

import { PUT } from "@/app/api/plants/[plantCode]/admin/qr-tokens/replacement/route";

function put(body: unknown) {
  return PUT(new Request("http://localhost/api/plants/pl01/admin/qr-tokens/replacement", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ plantCode: "pl01" }) });
}

describe("QR replacement switch route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePlantAccess.mockResolvedValue({ session: { user: { id: "admin-1" } } });
    mocks.findPlantByCode.mockResolvedValue({ id: "plant-1", code: "pl01" });
  });

  it("turns the switch on for one type and returns that type's state", async () => {
    const state = { type: "KIOSK", active: true, createdAt: null, token: null, replacementAllowed: true };
    mocks.setPlantQrReplacement.mockResolvedValue(state);
    const response = await put({ type: "KIOSK", enabled: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, data: state });
    expect(mocks.setPlantQrReplacement).toHaveBeenCalledWith({
      plantId: "plant-1",
      type: "KIOSK",
      enabled: true,
      actorUserId: "admin-1",
    });
  });

  it("uses the same profiles as the QR card", async () => {
    mocks.requirePlantAccess.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await put({ type: "REPORT", enabled: true })).status).toBe(403);
    expect(mocks.requirePlantAccess).toHaveBeenCalledWith("pl01", ["N0_ADMIN", "N1_CORPORATE", "N2_PLANT_MANAGER", "N3_SAFETY"]);
    expect(mocks.setPlantQrReplacement).not.toHaveBeenCalled();
  });

  it.each([
    { type: "REPORT" },
    { type: "OTHER", enabled: true },
    { type: "REPORT", enabled: "yes" },
  ])("rejects an invalid body %j", async (body) => {
    expect((await put(body)).status).toBe(422);
    expect(mocks.setPlantQrReplacement).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown plant", async () => {
    mocks.findPlantByCode.mockResolvedValue(null);
    expect((await put({ type: "REPORT", enabled: false })).status).toBe(404);
    expect(mocks.setPlantQrReplacement).not.toHaveBeenCalled();
  });
});
```

In `tests/unit/qr-token-status-route.test.ts`, replace:

```ts
    expect(mocks.verifyPlantToken).toHaveBeenCalledWith({
      plantId: "plant-1",
      type: PlantAccessTokenType.REPORT,
      token: "saved-token",
    });
  });

  it("requires the same admin access as the QR token manager", async () => {
    mocks.requirePlantAccess.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await post({ type: "KIOSK", token: "saved-token" }))?.status).toBe(403);
    expect(mocks.verifyPlantToken).not.toHaveBeenCalled();
  });
```

with:

```ts
    // A valid copy from the admin's browser is kept by the server, so the QR becomes visible everywhere.
    expect(mocks.verifyPlantToken).toHaveBeenCalledWith({
      plantId: "plant-1",
      type: PlantAccessTokenType.REPORT,
      token: "saved-token",
      rememberValue: true,
    });
  });

  it("requires the same admin access as the QR token manager", async () => {
    mocks.requirePlantAccess.mockResolvedValue({ error: new Response(null, { status: 403 }) });
    expect((await post({ type: "KIOSK", token: "saved-token" }))?.status).toBe(403);
    expect(mocks.requirePlantAccess).toHaveBeenCalledWith("pl01", ["N0_ADMIN", "N1_CORPORATE", "N2_PLANT_MANAGER", "N3_SAFETY"]);
    expect(mocks.verifyPlantToken).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/unit/qr-token-replacement-route.test.ts tests/unit/qr-token-status-route.test.ts`
Expected: FAIL, "Failed to resolve import ".../qr-tokens/replacement/route"" and the status test reports the call without `rememberValue: true`.

- [ ] **Step 3: Create the switch route**

`app/api/plants/[plantCode]/admin/qr-tokens/replacement/route.ts`:

```ts
import { PlantAccessTokenType } from "@prisma/client";
import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { parseBody } from "@/lib/http";
import { findPlantByCode } from "@/lib/plant";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { QR_TOKEN_MANAGER_ROLES } from "@/lib/plant-qr";
import { setPlantQrReplacement } from "@/lib/services/plant-qr-service";

const replacementSchema = z.object({
  type: z.nativeEnum(PlantAccessTokenType),
  enabled: z.boolean(),
});

/** Turns "Allow replacing the QR" on or off for one plant and one QR type. */
export async function PUT(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, QR_TOKEN_MANAGER_ROLES);
  if ("error" in auth) return auth.error;

  const parsed = await parseBody(request, replacementSchema);
  if ("error" in parsed) return parsed.error;

  const plant = await findPlantByCode(plantCode);
  if (!plant) {
    return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  }

  return ok(await setPlantQrReplacement({
    plantId: plant.id,
    type: parsed.data.type,
    enabled: parsed.data.enabled,
    actorUserId: auth.session.user.id,
  }));
}
```

- [ ] **Step 4: Update the status route**

Replace the whole of `app/api/plants/[plantCode]/admin/qr-tokens/status/route.ts` with:

```ts
import { PlantAccessTokenType } from "@prisma/client";
import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { parseBody } from "@/lib/http";
import { findPlantByCode } from "@/lib/plant";
import { requirePlantAccess } from "@/lib/rbac/guards";
import { verifyPlantToken } from "@/lib/auth/plant-token";
import { QR_TOKEN_MANAGER_ROLES } from "@/lib/plant-qr";

// The token travels in the body (never the URL) so it does not end up in access logs.
const qrTokenStatusSchema = z.object({
  type: z.nativeEnum(PlantAccessTokenType),
  token: z.string().min(1).max(256),
});

/**
 * Receives a QR copy that an older version left in the admin's browser: says whether it still works and,
 * when it does, keeps it on the server so every admin of the plant sees the QR.
 */
export async function POST(request: Request, context: { params: Promise<{ plantCode: string }> }) {
  const { plantCode } = await context.params;
  const auth = await requirePlantAccess(plantCode, QR_TOKEN_MANAGER_ROLES);
  if ("error" in auth) return auth.error;

  const parsed = await parseBody(request, qrTokenStatusSchema);
  if ("error" in parsed) return parsed.error;

  const plant = await findPlantByCode(plantCode);
  if (!plant) {
    return fail("PLANT_NOT_FOUND", "Plant not found", 404);
  }

  const tokenRecord = await verifyPlantToken({
    plantId: plant.id,
    type: parsed.data.type,
    token: parsed.data.token,
    rememberValue: true,
  });

  return ok({ active: Boolean(tokenRecord) });
}
```

- [ ] **Step 5: Run the tests to see them pass**

Run: `npx vitest run tests/unit/qr-token-replacement-route.test.ts tests/unit/qr-token-status-route.test.ts`
Expected: PASS.

- [ ] **Step 6: Lint**

Run: `npx eslint "app/api/plants/[plantCode]/admin/qr-tokens/replacement/route.ts" "app/api/plants/[plantCode]/admin/qr-tokens/status/route.ts" tests/unit/qr-token-replacement-route.test.ts tests/unit/qr-token-status-route.test.ts`
Expected: no output.

---

### Task 5: Recuperar os QR existentes na primeira leitura

**Files:**
- Modify: `app/(public)/r/[plantCode]/report/route.ts` (GET, linha ~995)
- Modify: `app/(public)/r/[plantCode]/kiosk/route.ts` (GET, linha ~58)
- Test (modify): `tests/unit/public-report-route.test.ts` (linhas 425-429)
- Test (modify): `tests/unit/kiosk-route.test.ts`

**Interfaces:**
- Consumes: `verifyPlantToken({ rememberValue: true })` (Task 3).
- Produces: nada de novo; só o `GET` das páginas públicas pede a cópia, o `POST` do formulário não.

- [ ] **Step 1: Write the failing assertions**

In `tests/unit/public-report-route.test.ts`, inside the test "accepts the plant kiosk token on open and submit so the kiosk 'Open report' link works", replace:

```ts
    expect(tokenMock.verifyPlantToken).toHaveBeenLastCalledWith({
      plantId: "plant-1",
      type: publicReportTokenTypes,
      token: "kiosk-token",
    });

    const submitted = await POST(
```

with:

```ts
    // Opening the form is the "first reading" that lets the server keep a copy of an older QR.
    expect(tokenMock.verifyPlantToken).toHaveBeenLastCalledWith({
      plantId: "plant-1",
      type: publicReportTokenTypes,
      token: "kiosk-token",
      rememberValue: true,
    });

    const submitted = await POST(
```

(The second `toHaveBeenLastCalledWith` after the `POST`, without `rememberValue`, stays as it is: submitting never stores the copy.)

In `tests/unit/kiosk-route.test.ts`, after the line `expect(html).toContain(\`href="/r/lis/report?t=${encodeURIComponent(token)}"\`);` add:

```ts
    expect(tokenMock.verifyPlantToken).toHaveBeenCalledWith({
      plantId: "plant-1",
      type: "KIOSK",
      token,
      rememberValue: true,
    });
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/unit/public-report-route.test.ts tests/unit/kiosk-route.test.ts`
Expected: FAIL in the two changed assertions (calls lack `rememberValue: true`).

- [ ] **Step 3: Pass `rememberValue: true` on open**

In `app/(public)/r/[plantCode]/report/route.ts`, inside `GET`, replace:

```ts
      return await verifyPlantToken({
        plantId: plant.id,
        // The kiosk page links here with its own token, so it is accepted too.
        type: [PlantAccessTokenType.REPORT, PlantAccessTokenType.KIOSK],
        token,
      });
    } catch (error) {
      if (isMissingDatabaseObjectError(error)) {
        logger.error({ plantCode, route: "report", reason: "database_migration_required" }, "public report token storage unavailable");
```

with:

```ts
      return await verifyPlantToken({
        plantId: plant.id,
        // The kiosk page links here with its own token, so it is accepted too.
        type: [PlantAccessTokenType.REPORT, PlantAccessTokenType.KIOSK],
        token,
        // First reading of a QR created before the server kept copies: keep one so admins can share it.
        rememberValue: true,
      });
    } catch (error) {
      if (isMissingDatabaseObjectError(error)) {
        logger.error({ plantCode, route: "report", reason: "database_migration_required" }, "public report token storage unavailable");
```

(The `POST` block has `route: "report-submit"` in its log line, so this replacement only matches `GET`.)

In `app/(public)/r/[plantCode]/kiosk/route.ts`, replace:

```ts
  const tokenRecord = await verifyPlantToken({
    plantId: plant.id,
    type: PlantAccessTokenType.KIOSK,
    token,
  });
```

with:

```ts
  const tokenRecord = await verifyPlantToken({
    plantId: plant.id,
    type: PlantAccessTokenType.KIOSK,
    token,
    // First reading of a QR created before the server kept copies: keep one so admins can share it.
    rememberValue: true,
  });
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run tests/unit/public-report-route.test.ts tests/unit/kiosk-route.test.ts`
Expected: PASS.

- [ ] **Step 5: Lint**

Run: `npx eslint "app/(public)/r/[plantCode]/report/route.ts" "app/(public)/r/[plantCode]/kiosk/route.ts" tests/unit/public-report-route.test.ts tests/unit/kiosk-route.test.ts`
Expected: no output.

---

### Task 6: Cartão QR, textos nas 7 línguas e página de Administração

**Files:**
- Modify (rewrite): `components/feature/qr-token-manager.tsx`
- Modify: `lib/master-data-ui.ts` (bloco `qr` em inglês, linhas ~176-186; bloco `qr` em português, linhas ~607-618)
- Modify: `lib/services/master-data-ui-translations.ts` (blocos `qr` de it, pl, de, ro, fr)
- Modify: `app/(secure)/app/[plant]/admin/page.tsx`
- Test (rewrite): `tests/unit/qr-token-manager.test.ts`
- Test (existing, must stay green): `tests/unit/ui-dictionary-coverage.test.ts`

**Interfaces:**
- Consumes: `PlantQrState`, `PlantQrStates`, `plantQrPath`, `canManagePlantQr` (Task 1); `getPlantQrState` (Task 2); API de Tasks 3 e 4.
- Produces: `QrTokenManager({ initialState: PlantQrStates; labels?: N0MasterDataUi; reportGenerationBlocked?: boolean })`. A prop `reportRegenerationEnabled` deixa de existir. Chaves `labels.qr` novas: `generate`, `replace`, `working`, `noActive`, `notRecovered`, `createdAt`, `allowReplace`, `protectedNotice`, `demoDisabled`, `confirmGenerate`, `confirmReplace`, `generated`, `replaced`, `failedGenerate`, `failedSwitch`; removidas: `regenerate`, `regenerating`, `reportRegenerationDisabled`, `confirmRegenerate`, `failedRegenerate`, `regenerated`; `help` reescrito.

- [ ] **Step 1: Write the failing card test**

Replace the whole of `tests/unit/qr-token-manager.test.ts` with:

```ts
// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QrTokenManager } from "@/components/feature/qr-token-manager";
import type { PlantQrState, PlantQrStates } from "@/lib/plant-qr";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/pl01/admin" }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,test") } }));

const QR_URL = "/api/plants/pl01/admin/qr-tokens";
const STATUS_URL = "/api/plants/pl01/admin/qr-tokens/status";
const SWITCH_URL = "/api/plants/pl01/admin/qr-tokens/replacement";
const LEGACY_KEY = "ma-hse:qr:pl01:REPORT";

type Overrides = Partial<Record<"REPORT" | "KIOSK", Partial<PlantQrState>>>;

function qrState(overrides: Overrides = {}): PlantQrStates {
  const state = (type: "REPORT" | "KIOSK"): PlantQrState => ({
    type,
    active: false,
    createdAt: null,
    token: null,
    replacementAllowed: false,
    ...overrides[type],
  });
  return { REPORT: state("REPORT"), KIOSK: state("KIOSK") };
}

const RECOVERED_REPORT: Overrides = {
  REPORT: { active: true, token: "report-token", createdAt: "2026-12-01T10:00:00.000Z" },
};

// Node 26 ships its own localStorage (undefined without --localstorage-file), which hides jsdom's.
function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
  };
}

type Reply = { ok: boolean; data?: unknown; errorCode?: string; message?: string };

function mockFetch(replies: { qr?: Reply; status?: Reply; replacement?: Reply } = {}) {
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => ({
    json: async () => (url === STATUS_URL ? replies.status : url === SWITCH_URL ? replies.replacement : replies.qr) ?? { ok: false },
  })));
}

function renderCard(state: PlantQrStates, props: { reportGenerationBlocked?: boolean } = {}) {
  return render(createElement(QrTokenManager, { initialState: state, ...props }));
}

function button(name: string) {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  mockFetch();
  vi.spyOn(window, "confirm").mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("QR card without an active QR", () => {
  it("generates the plant's first QR only after confirmation", async () => {
    mockFetch({ qr: { ok: true, data: { type: "REPORT", token: "first-token", createdAt: "2026-12-23T09:00:00.000Z", replaced: false } } });
    renderCard(qrState());
    expect(screen.getByText("This plant has no Report QR token yet.")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();

    fireEvent.click(button("Generate Report QR token"));
    expect(window.confirm).toHaveBeenCalledWith("Generate the first Report QR token for this plant?");
    expect(fetch).not.toHaveBeenCalled();

    vi.mocked(window.confirm).mockReturnValue(true);
    fireEvent.click(button("Generate Report QR token"));
    await waitFor(() => expect(screen.getByRole("img", { name: "REPORT QR code" })).toBeTruthy());
    expect(fetch).toHaveBeenCalledWith(QR_URL, expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ type: "REPORT", regenerate: true }),
    }));
    expect(screen.getByText("QR generated.")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toContain("/r/pl01/report?t=first-token");
    expect(button("Replace Report QR token").disabled).toBe(true);
  });

  it("blocks the report QR in demo mode but not the kiosk", () => {
    renderCard(qrState(), { reportGenerationBlocked: true });
    expect(button("Generate Report QR token").disabled).toBe(true);
    expect(screen.getByText("Unavailable in demo mode.")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "KIOSK" } });
    expect(button("Generate Kiosk QR token").disabled).toBe(false);
  });
});

describe("QR card with an active QR", () => {
  it("shows and shares the recovered QR while protecting it", async () => {
    renderCard(qrState(RECOVERED_REPORT));
    await waitFor(() => expect(screen.getByRole("img", { name: "REPORT QR code" })).toBeTruthy());
    expect(screen.getByRole("link").getAttribute("href")).toContain("/r/pl01/report?t=report-token");
    expect(screen.getByText("report-token")).toBeTruthy();
    expect(screen.getByText("Created on 2026-12-01")).toBeTruthy();
    for (const name of ["Copy link", "Open link", "Save image", "Print QR"]) {
      expect(button(name).disabled).toBe(false);
    }

    const replace = button("Replace Report QR token");
    expect(replace.disabled).toBe(true);
    expect(screen.getByText("The current QR is protected. To replace it, turn on \"Allow replacing the QR\".")).toBeTruthy();
    fireEvent.click(replace);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks for one reading when the server does not hold the QR yet", () => {
    renderCard(qrState({ REPORT: { active: true } }));
    expect(screen.getByText(/has not been read since the update/)).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    expect(button("Replace Report QR token").disabled).toBe(true);
  });

  it("replaces the QR only once the switch is on, and shows the switch off afterwards", async () => {
    mockFetch({
      replacement: {
        ok: true,
        data: { type: "REPORT", active: true, createdAt: "2026-12-01T10:00:00.000Z", token: "report-token", replacementAllowed: true },
      },
      qr: { ok: true, data: { type: "REPORT", token: "new-token", createdAt: "2026-12-23T09:00:00.000Z", replaced: true } },
    });
    vi.mocked(window.confirm).mockReturnValue(true);
    renderCard(qrState(RECOVERED_REPORT));

    fireEvent.click(screen.getByRole("switch", { name: "Allow replacing the QR" }));
    await waitFor(() => expect(button("Replace Report QR token").disabled).toBe(false));
    expect(fetch).toHaveBeenCalledWith(SWITCH_URL, expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ type: "REPORT", enabled: true }),
    }));

    fireEvent.click(button("Replace Report QR token"));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("will stop working"));
    await waitFor(() => expect(screen.getByText("QR replaced. The previous QR no longer works.")).toBeTruthy());
    expect(screen.getByRole("link").getAttribute("href")).toContain("t=new-token");
    expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false);
    expect(button("Replace Report QR token").disabled).toBe(true);
  });

  it("falls back to protection when the server refuses the replacement", async () => {
    mockFetch({ qr: { ok: false, errorCode: "QR_REPLACEMENT_LOCKED", message: "locked" } });
    vi.mocked(window.confirm).mockReturnValue(true);
    renderCard(qrState({ REPORT: { ...RECOVERED_REPORT.REPORT, replacementAllowed: true } }));
    fireEvent.click(button("Replace Report QR token"));
    await waitFor(() => expect((screen.getByRole("switch") as HTMLInputElement).checked).toBe(false));
    expect(button("Replace Report QR token").disabled).toBe(true);
  });

  it("protects the kiosk QR the same way", () => {
    renderCard(qrState({ KIOSK: { active: true, token: "kiosk-token", createdAt: "2026-12-01T10:00:00.000Z" } }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "KIOSK" } });
    expect(button("Replace Kiosk QR token").disabled).toBe(true);
    expect(screen.getByRole("link").getAttribute("href")).toContain("/r/pl01/kiosk?t=kiosk-token");
  });
});

describe("QR copies left in this browser by older versions", () => {
  const saved = JSON.stringify({
    type: "REPORT",
    token: "existing-token",
    publicUrl: "http://localhost/r/pl01/report?t=existing-token",
    qrDataUrl: "data:image/png;base64,existing",
  });

  it("hands the copy to the server once and then forgets it", async () => {
    localStorage.setItem(LEGACY_KEY, saved);
    mockFetch({ status: { ok: true, data: { active: true } } });
    renderCard(qrState({ REPORT: { active: true } }));
    await waitFor(() => expect(screen.getByRole("link").getAttribute("href")).toContain("t=existing-token"));
    expect(fetch).toHaveBeenCalledWith(STATUS_URL, expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ type: "REPORT", token: "existing-token" }),
    }));
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it("warns and forgets a copy that no longer works", async () => {
    localStorage.setItem(LEGACY_KEY, saved);
    mockFetch({ status: { ok: true, data: { active: false } } });
    renderCard(qrState({ REPORT: { active: true } }));
    await waitFor(() => expect(screen.getByText(
      "The link saved in this browser was revoked or replaced and no longer works.",
    )).toBeTruthy());
    expect(screen.queryByRole("link")).toBeNull();
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it("keeps the copy for the next visit when the server cannot be reached", async () => {
    localStorage.setItem(LEGACY_KEY, saved);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    renderCard(qrState({ REPORT: { active: true } }));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(localStorage.getItem(LEGACY_KEY)).toBe(saved);
  });

  it("drops the copy without asking when the server already holds the QR", () => {
    localStorage.setItem(LEGACY_KEY, saved);
    renderCard(qrState(RECOVERED_REPORT));
    expect(fetch).not.toHaveBeenCalled();
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run tests/unit/qr-token-manager.test.ts`
Expected: FAIL (the current card has no `initialState`, shows "Regenerate …" buttons and no switch).

- [ ] **Step 3: Replace the QR texts in English and Portuguese**

In `lib/master-data-ui.ts`, in the English `qr` block (inside `BASE_N0_MASTER_DATA_UI`), replace the lines from `help:` through `regenerated:` (`help`, `tokenType`, `reportToken`, `kioskToken`, `regenerate`, `regenerating`, `reportRegenerationDisabled`, `savedLinkRevoked`, `confirmRegenerate`, `failedRegenerate`, `regenerated`) with:

```ts
    help: "Each plant has its own report QR and kiosk QR. An active QR is protected: it is only replaced when \"Allow replacing the QR\" is on, and that switch turns itself off after the replacement.",
    tokenType: "Token type",
    reportToken: "Report QR token",
    kioskToken: "Kiosk QR token",
    generate: "Generate {token}",
    replace: "Replace {token}",
    working: "Working...",
    noActive: "This plant has no {token} yet.",
    notRecovered: "This plant has an active QR, but it has not been read since the update. Scan the posted QR once with a phone and reload this page.",
    createdAt: "Created on {date}",
    allowReplace: "Allow replacing the QR",
    protectedNotice: "The current QR is protected. To replace it, turn on \"Allow replacing the QR\".",
    demoDisabled: "Unavailable in demo mode.",
    confirmGenerate: "Generate the first {token} for this plant?",
    confirmReplace: "The current QR will stop working, including printed copies. Continue?",
    generated: "QR generated.",
    replaced: "QR replaced. The previous QR no longer works.",
    failedGenerate: "Could not generate the QR.",
    failedSwitch: "Could not change the setting.",
    savedLinkRevoked: "The link saved in this browser was revoked or replaced and no longer works.",
```

In the Portuguese `qr` block (inside `STATIC_N0_MASTER_DATA_UI.pt`, 6-space indentation), replace the same eleven lines with:

```ts
      help: "Cada fábrica tem o seu QR de reporte e o seu QR de quiosque. Um QR ativo está protegido: só é substituído com \"Permitir substituir o QR\" ligado, e esse interruptor desliga-se sozinho depois da substituição.",
      tokenType: "Tipo de token",
      reportToken: "Token QR de reporte",
      kioskToken: "Token QR de quiosque",
      generate: "Gerar {token}",
      replace: "Substituir {token}",
      working: "A processar...",
      noActive: "Esta fábrica ainda não tem {token}.",
      notRecovered: "Esta fábrica tem um QR ativo, mas ainda não foi lido desde a atualização. Leia o QR afixado uma vez com um telemóvel e recarregue esta página.",
      createdAt: "Criado em {date}",
      allowReplace: "Permitir substituir o QR",
      protectedNotice: "O QR atual está protegido. Para o substituir, ligue \"Permitir substituir o QR\".",
      demoDisabled: "Indisponível no modo demo.",
      confirmGenerate: "Gerar o primeiro {token} desta fábrica?",
      confirmReplace: "O QR atual deixa de funcionar, incluindo os exemplares impressos. Continuar?",
      generated: "QR gerado.",
      replaced: "QR substituído. O QR anterior já não funciona.",
      failedGenerate: "Não foi possível gerar o QR.",
      failedSwitch: "Não foi possível alterar a definição.",
      savedLinkRevoked: "O link guardado neste browser foi revogado ou substituído e já não funciona.",
```

- [ ] **Step 4: Replace the QR texts in it, pl, de, ro and fr**

In `lib/services/master-data-ui-translations.ts`, each locale object (`it`, `pl`, `de`, `ro`, `fr`) has a `qr` block with the same eleven lines from `help:` through `regenerated:` (4-space indentation). Replace them, locale by locale, with:

`it`:

```ts
    help: "Ogni stabilimento ha il proprio QR del report e il proprio QR del kiosk. Un QR attivo è protetto: viene sostituito solo con \"Consenti la sostituzione del QR\" attivo, e questo interruttore si disattiva da solo dopo la sostituzione.",
    tokenType: "Tipo di token",
    reportToken: "Token QR del report",
    kioskToken: "Token QR del kiosk",
    generate: "Genera {token}",
    replace: "Sostituisci {token}",
    working: "Elaborazione...",
    noActive: "Questo stabilimento non ha ancora un {token}.",
    notRecovered: "Questo stabilimento ha un QR attivo, ma non è ancora stato letto dopo l'aggiornamento. Scansiona una volta con un telefono il QR affisso e ricarica questa pagina.",
    createdAt: "Creato il {date}",
    allowReplace: "Consenti la sostituzione del QR",
    protectedNotice: "Il QR attuale è protetto. Per sostituirlo, attiva \"Consenti la sostituzione del QR\".",
    demoDisabled: "Non disponibile in modalità demo.",
    confirmGenerate: "Generare il primo {token} per questo stabilimento?",
    confirmReplace: "Il QR attuale smetterà di funzionare, comprese le copie stampate. Continuare?",
    generated: "QR generato.",
    replaced: "QR sostituito. Il QR precedente non funziona più.",
    failedGenerate: "Impossibile generare il QR.",
    failedSwitch: "Impossibile modificare l'impostazione.",
    savedLinkRevoked: "Il link salvato in questo browser è stato revocato o sostituito e non funziona più.",
```

`pl`:

```ts
    help: "Każdy zakład ma własny kod QR zgłoszeń i własny kod QR kiosku. Aktywny kod QR jest chroniony: zostaje zastąpiony tylko przy włączonej opcji „Zezwól na zastąpienie kodu QR”, która po zastąpieniu wyłącza się sama.",
    tokenType: "Typ tokenu",
    reportToken: "Token QR zgłoszeń",
    kioskToken: "Token QR kiosku",
    generate: "Wygeneruj: {token}",
    replace: "Zastąp: {token}",
    working: "Przetwarzanie...",
    noActive: "Ten zakład nie ma jeszcze: {token}.",
    notRecovered: "Ten zakład ma aktywny kod QR, ale od aktualizacji nie został jeszcze odczytany. Zeskanuj raz telefonem wywieszony kod QR i odśwież tę stronę.",
    createdAt: "Utworzono: {date}",
    allowReplace: "Zezwól na zastąpienie kodu QR",
    protectedNotice: "Obecny kod QR jest chroniony. Aby go zastąpić, włącz „Zezwól na zastąpienie kodu QR”.",
    demoDisabled: "Niedostępne w trybie demo.",
    confirmGenerate: "Wygenerować pierwszy kod dla tego zakładu: {token}?",
    confirmReplace: "Obecny kod QR przestanie działać, także na wydrukowanych egzemplarzach. Kontynuować?",
    generated: "Kod QR wygenerowany.",
    replaced: "Kod QR zastąpiony. Poprzedni kod QR już nie działa.",
    failedGenerate: "Nie udało się wygenerować kodu QR.",
    failedSwitch: "Nie udało się zmienić ustawienia.",
    savedLinkRevoked: "Link zapisany w tej przeglądarce został unieważniony lub zastąpiony i już nie działa.",
```

`de`:

```ts
    help: "Jedes Werk hat einen eigenen Melde-QR-Code und einen eigenen Kiosk-QR-Code. Ein aktiver QR-Code ist geschützt: Er wird nur ersetzt, wenn „Ersetzen des QR-Codes erlauben“ eingeschaltet ist, und dieser Schalter schaltet sich nach dem Ersetzen selbst aus.",
    tokenType: "Token-Art",
    reportToken: "Melde-QR-Token",
    kioskToken: "Kiosk-QR-Token",
    generate: "{token} erzeugen",
    replace: "{token} ersetzen",
    working: "Wird verarbeitet…",
    noActive: "Dieses Werk hat noch kein {token}.",
    notRecovered: "Dieses Werk hat einen aktiven QR-Code, der seit dem Update aber noch nicht gelesen wurde. Scannen Sie den ausgehängten QR-Code einmal mit einem Telefon und laden Sie diese Seite neu.",
    createdAt: "Erstellt am {date}",
    allowReplace: "Ersetzen des QR-Codes erlauben",
    protectedNotice: "Der aktuelle QR-Code ist geschützt. Um ihn zu ersetzen, schalten Sie „Ersetzen des QR-Codes erlauben“ ein.",
    demoDisabled: "Im Demomodus nicht verfügbar.",
    confirmGenerate: "Das erste {token} für dieses Werk erzeugen?",
    confirmReplace: "Der aktuelle QR-Code funktioniert dann nicht mehr, auch nicht auf ausgedruckten Exemplaren. Fortfahren?",
    generated: "QR-Code erzeugt.",
    replaced: "QR-Code ersetzt. Der bisherige QR-Code funktioniert nicht mehr.",
    failedGenerate: "Der QR-Code konnte nicht erzeugt werden.",
    failedSwitch: "Die Einstellung konnte nicht geändert werden.",
    savedLinkRevoked: "Der in diesem Browser gespeicherte Link wurde widerrufen oder ersetzt und funktioniert nicht mehr.",
```

`ro`:

```ts
    help: "Fiecare fabrică are propriul QR de raportare și propriul QR de kiosk. Un QR activ este protejat: este înlocuit doar când „Permite înlocuirea QR-ului” este activat, iar acest comutator se dezactivează singur după înlocuire.",
    tokenType: "Tip de token",
    reportToken: "Token QR pentru raportare",
    kioskToken: "Token QR pentru kiosk",
    generate: "Generează {token}",
    replace: "Înlocuiește {token}",
    working: "Se procesează...",
    noActive: "Această fabrică nu are încă {token}.",
    notRecovered: "Această fabrică are un QR activ, dar nu a mai fost citit de la actualizare. Scanează o dată QR-ul afișat cu un telefon și reîncarcă această pagină.",
    createdAt: "Creat la {date}",
    allowReplace: "Permite înlocuirea QR-ului",
    protectedNotice: "QR-ul actual este protejat. Pentru a-l înlocui, activează „Permite înlocuirea QR-ului”.",
    demoDisabled: "Indisponibil în modul demo.",
    confirmGenerate: "Generezi primul {token} pentru această fabrică?",
    confirmReplace: "QR-ul actual nu va mai funcționa, inclusiv exemplarele tipărite. Continui?",
    generated: "QR generat.",
    replaced: "QR înlocuit. QR-ul anterior nu mai funcționează.",
    failedGenerate: "QR-ul nu a putut fi generat.",
    failedSwitch: "Setarea nu a putut fi modificată.",
    savedLinkRevoked: "Linkul salvat în acest browser a fost revocat sau înlocuit și nu mai funcționează.",
```

`fr`:

```ts
    help: "Chaque usine a son propre QR de déclaration et son propre QR de borne. Un QR actif est protégé : il n'est remplacé que si « Autoriser le remplacement du QR » est activé, et cet interrupteur se désactive tout seul après le remplacement.",
    tokenType: "Type de jeton",
    reportToken: "Jeton QR de déclaration",
    kioskToken: "Jeton QR de borne",
    generate: "Générer {token}",
    replace: "Remplacer {token}",
    working: "Traitement…",
    noActive: "Cette usine n'a pas encore de {token}.",
    notRecovered: "Cette usine a un QR actif, mais il n'a pas encore été lu depuis la mise à jour. Scannez une fois le QR affiché avec un téléphone, puis rechargez cette page.",
    createdAt: "Créé le {date}",
    allowReplace: "Autoriser le remplacement du QR",
    protectedNotice: "Le QR actuel est protégé. Pour le remplacer, activez « Autoriser le remplacement du QR ».",
    demoDisabled: "Indisponible en mode démo.",
    confirmGenerate: "Générer le premier {token} de cette usine ?",
    confirmReplace: "Le QR actuel cessera de fonctionner, y compris les exemplaires imprimés. Continuer ?",
    generated: "QR généré.",
    replaced: "QR remplacé. L'ancien QR ne fonctionne plus.",
    failedGenerate: "Impossible de générer le QR.",
    failedSwitch: "Impossible de modifier le réglage.",
    savedLinkRevoked: "Le lien enregistré dans ce navigateur a été révoqué ou remplacé et ne fonctionne plus.",
```

Run: `npx vitest run tests/unit/ui-dictionary-coverage.test.ts`
Expected: PASS (every new key translated, placeholders `{token}` and `{date}` kept).

- [ ] **Step 5: Rewrite the card**

Replace the whole of `components/feature/qr-token-manager.tsx` with:

```tsx
"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PlantAccessTokenType } from "@prisma/client";
import { usePathname } from "next/navigation";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { HelpPopover } from "@/components/ui/help-popover";
import { formatMasterDataMessage, getStaticN0MasterDataUi, type N0MasterDataUi } from "@/lib/master-data-ui";
import { plantQrPath, type PlantQrState, type PlantQrStates } from "@/lib/plant-qr";

const TOKEN_TYPES = [PlantAccessTokenType.REPORT, PlantAccessTokenType.KIOSK];

// Before v.4.2.3 the generated QR was kept only in the browser that made it.
function legacyStorageKey(plant: string, type: PlantAccessTokenType) {
  return `ma-hse:qr:${plant}:${type}`;
}

function readLegacyToken(key: string) {
  const saved = localStorage.getItem(key);
  if (!saved) return null;
  try {
    const token = (JSON.parse(saved) as { token?: unknown }).token;
    if (typeof token === "string" && token) return token;
  } catch {
    // Unreadable copy: dropped below.
  }
  localStorage.removeItem(key);
  return null;
}

const subscribeToNothing = () => () => {};

export function QrTokenManager({
  initialState,
  labels = getStaticN0MasterDataUi("en"),
  reportGenerationBlocked = false,
}: {
  initialState: PlantQrStates;
  labels?: N0MasterDataUi;
  /** Demo mode: the report QR can be viewed but not generated. */
  reportGenerationBlocked?: boolean;
}) {
  const pathname = usePathname();
  const plant = pathname.split("/")[2];
  // Empty while rendering on the server, so the link only appears once the page runs in the browser.
  const origin = useSyncExternalStore(subscribeToNothing, () => window.location.origin, () => "");
  const [states, setStates] = useState<PlantQrStates>(initialState);
  const [tokenType, setTokenType] = useState<PlantAccessTokenType>(PlantAccessTokenType.REPORT);
  const [qrImage, setQrImage] = useState<{ url: string; dataUrl: string } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const current = states[tokenType];
  const title = tokenType === PlantAccessTokenType.REPORT ? labels.qr.reportToken : labels.qr.kioskToken;
  const publicUrl = origin && current.token
    ? `${origin}${plantQrPath(plant, tokenType)}?t=${encodeURIComponent(current.token)}`
    : "";
  const qrDataUrl = qrImage && qrImage.url === publicUrl ? qrImage.dataUrl : "";
  const demoBlocked = reportGenerationBlocked && tokenType === PlantAccessTokenType.REPORT;
  const isProtected = current.active && !current.replacementAllowed;
  const generationDisabled = busy || demoBlocked || isProtected;

  function updateState(type: PlantAccessTokenType, patch: Partial<PlantQrState>) {
    setStates((previous) => ({ ...previous, [type]: { ...previous[type], ...patch } }));
  }

  useEffect(() => {
    let cancelled = false;
    for (const type of TOKEN_TYPES) {
      const key = legacyStorageKey(plant, type);
      const savedToken = readLegacyToken(key);
      if (!savedToken) continue;
      if (initialState[type].token) {
        localStorage.removeItem(key);
        continue;
      }

      // The server checks the copy and keeps it when it still matches the plant's active QR.
      fetch(`/api/plants/${plant}/admin/qr-tokens/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, token: savedToken }),
      })
        .then((response) => response.json())
        .then((json) => {
          if (cancelled || !json.ok) return;
          localStorage.removeItem(key);
          if (json.data?.active) {
            setStates((previous) => ({ ...previous, [type]: { ...previous[type], active: true, token: savedToken } }));
          } else {
            setMessage(labels.qr.savedLinkRevoked);
          }
        })
        .catch(() => {
          // No answer: the copy stays for the next visit.
        });
    }

    return () => {
      cancelled = true;
    };
  }, [initialState, labels.qr.savedLinkRevoked, plant]);

  useEffect(() => {
    if (!publicUrl) return;
    let cancelled = false;
    QRCode.toDataURL(publicUrl, {
      margin: 1,
      width: 360,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrImage({ url: publicUrl, dataUrl });
      })
      .catch(() => {
        // Without an image the link and the token stay available.
      });

    return () => {
      cancelled = true;
    };
  }, [publicUrl]);

  async function generate() {
    if (generationDisabled) return;
    const confirmation = current.active
      ? labels.qr.confirmReplace
      : formatMasterDataMessage(labels.qr.confirmGenerate, { token: title });
    if (!window.confirm(confirmation)) return;

    const type = tokenType;
    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(`/api/plants/${plant}/admin/qr-tokens`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, regenerate: true }),
      });
      const json = await response.json();

      if (!json.ok) {
        if (json.errorCode === "QR_REPLACEMENT_LOCKED") {
          // Someone switched replacement off (or used it) in the meantime: the QR stays protected.
          updateState(type, { active: true, replacementAllowed: false });
          setMessage(labels.qr.protectedNotice);
        } else if (json.errorCode === "QR_DEMO_DISABLED") {
          setMessage(labels.qr.demoDisabled);
        } else {
          setMessage(json.message ?? labels.qr.failedGenerate);
        }
        return;
      }

      updateState(type, {
        active: true,
        token: String(json.data.token ?? ""),
        createdAt: typeof json.data.createdAt === "string" ? json.data.createdAt : new Date().toISOString(),
        replacementAllowed: false,
      });
      setMessage(json.data.replaced ? labels.qr.replaced : labels.qr.generated);
    } catch {
      setMessage(labels.qr.failedGenerate);
    } finally {
      setBusy(false);
    }
  }

  async function toggleReplacement(enabled: boolean) {
    const type = tokenType;
    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(`/api/plants/${plant}/admin/qr-tokens/replacement`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type, enabled }),
      });
      const json = await response.json();
      if (!json.ok) {
        setMessage(json.message ?? labels.qr.failedSwitch);
        return;
      }
      updateState(type, { replacementAllowed: Boolean(json.data?.replacementAllowed) });
    } catch {
      setMessage(labels.qr.failedSwitch);
    } finally {
      setBusy(false);
    }
  }

  function openLink() {
    if (!publicUrl) return;
    window.open(publicUrl, "_blank", "noopener,noreferrer");
  }

  async function copyLink() {
    if (!publicUrl) return;
    await navigator.clipboard.writeText(publicUrl);
    setMessage(labels.qr.linkCopied);
  }

  function downloadImage() {
    if (!qrDataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = qrDataUrl;
    anchor.download = `qr-${plant}-${tokenType.toLowerCase()}.png`;
    anchor.click();
  }

  function printQr() {
    if (!qrDataUrl) return;
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      setMessage(labels.qr.printBlocked);
      return;
    }

    const escapedUrl = publicUrl
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");

    const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${labels.qr.printQr}</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 24px; color: #0f172a; }
      .wrap { max-width: 640px; margin: 0 auto; text-align: center; }
      img { width: 320px; height: 320px; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px; }
      .meta { margin-top: 14px; font-size: 13px; line-height: 1.5; word-break: break-all; }
      .actions { margin-top: 16px; }
      button { padding: 8px 12px; font-weight: 600; border: 0; border-radius: 8px; background: #0f172a; color: #fff; cursor: pointer; }
      .hint { margin-top: 10px; color: #475569; font-size: 12px; }
    </style>
  </head>
  <body>
    <main class="wrap">
      <h1>${tokenType} - ${plant.toUpperCase()}</h1>
      <img src="${qrDataUrl}" alt="QR code" />
      <p class="meta">${escapedUrl}</p>
      <div class="actions">
        <button type="button" onclick="window.print()">${labels.qr.print}</button>
      </div>
      <p class="hint">${labels.qr.printHint}</p>
    </main>
  </body>
</html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();

    const runPrint = () => {
      try {
        win.focus();
        win.print();
      } catch {
        setMessage(labels.qr.printFailed);
      }
    };

    win.addEventListener("load", () => window.setTimeout(runPrint, 150), { once: true });
  }

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{labels.qr.title}</h3>
        <HelpPopover title={labels.qr.title} body={labels.qr.help} buttonLabel={labels.helpButton} />
      </div>

      <select
        value={tokenType}
        disabled={busy}
        onChange={(event) => {
          setTokenType(event.target.value as PlantAccessTokenType);
          setMessage("");
        }}
        aria-label={labels.qr.tokenType}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
      >
        <option value={PlantAccessTokenType.REPORT}>{labels.qr.reportToken}</option>
        <option value={PlantAccessTokenType.KIOSK}>{labels.qr.kioskToken}</option>
      </select>

      {!current.active ? (
        <p className="text-xs text-slate-700">{formatMasterDataMessage(labels.qr.noActive, { token: title })}</p>
      ) : null}
      {current.active && !current.token ? <p className="text-xs text-slate-700">{labels.qr.notRecovered}</p> : null}

      {current.active ? (
        <label className="flex items-center gap-2 text-sm text-slate-800">
          <input
            type="checkbox"
            role="switch"
            checked={current.replacementAllowed}
            disabled={busy || demoBlocked}
            onChange={(event) => toggleReplacement(event.target.checked)}
            className="h-4 w-4"
          />
          {labels.qr.allowReplace}
        </label>
      ) : null}

      <Button type="button" size="sm" onClick={generate} disabled={generationDisabled}>
        {busy
          ? labels.qr.working
          : formatMasterDataMessage(current.active ? labels.qr.replace : labels.qr.generate, { token: title })}
      </Button>

      {demoBlocked ? (
        <p className="text-xs text-slate-700">{labels.qr.demoDisabled}</p>
      ) : isProtected ? (
        <p className="text-xs text-slate-700">{labels.qr.protectedNotice}</p>
      ) : null}

      {message ? <FormMessage className="text-xs text-slate-700">{message}</FormMessage> : null}

      {publicUrl && current.token ? (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          {qrDataUrl ? (
            <div className="flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={formatMasterDataMessage(labels.qr.qrAlt, { type: tokenType })}
                className="h-56 w-56 rounded-lg border border-slate-300 bg-white p-2"
              />
            </div>
          ) : null}

          {current.createdAt ? (
            <p className="text-xs text-slate-500">
              {formatMasterDataMessage(labels.qr.createdAt, { date: current.createdAt.slice(0, 10) })}
            </p>
          ) : null}

          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.qr.publicLink}</p>
            <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block break-all text-xs text-teal-700 hover:underline"
            >
              {publicUrl}
            </a>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{labels.qr.rawToken}</p>
            <code className="block break-all rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700">
              {current.token}
            </code>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={copyLink}>
              {labels.qr.copyLink}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={openLink}>
              {labels.qr.openLink}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={downloadImage}>
              {labels.qr.saveImage}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={printQr}>
              {labels.qr.printQr}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 6: Give the card its state on the admin page, only for N0 to N3**

In `app/(secure)/app/[plant]/admin/page.tsx`:

Add the imports (next to the other `@/lib/...` imports):

```ts
import { canManagePlantQr } from "@/lib/plant-qr";
import { getPlantQrState } from "@/lib/services/plant-qr-service";
```

Replace:

```ts
  const canImportHistoricalSafetyKpis = actorRole === RoleCode.N0_ADMIN || actorRole === RoleCode.N1_CORPORATE || actorRole === RoleCode.N3_SAFETY;
```

with:

```ts
  const canImportHistoricalSafetyKpis = actorRole === RoleCode.N0_ADMIN || actorRole === RoleCode.N1_CORPORATE || actorRole === RoleCode.N3_SAFETY;
  // The QR card carries the plant's live QR links: only the profiles that manage them receive it.
  const qrStatePromise = canManagePlantQr(actorRole) ? getPlantQrState(plantRow.id) : Promise.resolve(null);
```

Replace:

```ts
  const [localizedAreas, localizedWorkstations, localizedEquipments] = await Promise.all([
```

with:

```ts
  const qrState = await qrStatePromise;
  const [localizedAreas, localizedWorkstations, localizedEquipments] = await Promise.all([
```

Replace:

```tsx
        <QrTokenManager labels={masterDataUi} reportRegenerationEnabled={env.REPORT_QR_REGENERATION_ENABLED} />
```

with:

```tsx
        {qrState ? (
          <QrTokenManager labels={masterDataUi} initialState={qrState} reportGenerationBlocked={env.DEMO_MODE} />
        ) : null}
```

- [ ] **Step 7: Run the tests to see them pass**

Run: `npx vitest run tests/unit/qr-token-manager.test.ts tests/unit/ui-dictionary-coverage.test.ts`
Expected: PASS (12 card tests, dictionary coverage green).

- [ ] **Step 8: Lint and type-check the touched files**

Run: `npx eslint components/feature/qr-token-manager.tsx lib/master-data-ui.ts lib/services/master-data-ui-translations.ts "app/(secure)/app/[plant]/admin/page.tsx" tests/unit/qr-token-manager.test.ts`
Expected: no output.

Run: `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit 2>&1 | grep "error TS" | grep -v "^tests/unit/" ; echo "exit: done"`
Expected: only `exit: done` (no type error outside `tests/unit/`).

---

### Task 7: Fim do interruptor global, documentação e verificação final

**Files:**
- Modify: `lib/env.ts` (linha 110)
- Modify: `tests/unit/env.test.ts` (linhas 4-12)
- Modify: `.env.example` (linhas 12-13)
- Modify (rewrite): `docs/report-qr-regeneration.md`
- Modify: `AGENTS.md` (secção "Important Gotchas")

**Interfaces:**
- Consumes: tudo o que as Tasks 1-6 produziram.
- Produces: `env.REPORT_QR_REGENERATION_ENABLED` deixa de existir; `prisma/seed.ts`, `scripts/prepare-e2e.mjs` e `lib/demo-instance-env.mjs` mantêm-se como estão.

- [ ] **Step 1: Remove the variable from the app's environment**

In `tests/unit/env.test.ts`, delete:

```ts
  it.each([undefined, "", "false", "TRUE", "1", "true"])(
    "enables report QR regeneration only for explicit true (%j)",
    async (value) => {
      vi.stubEnv("REPORT_QR_REGENERATION_ENABLED", value);
      vi.resetModules();
      const { env } = await import("@/lib/env");
      expect(env.REPORT_QR_REGENERATION_ENABLED).toBe(value === "true");
    },
  );

```

In `lib/env.ts`, delete:

```ts
    REPORT_QR_REGENERATION_ENABLED: z.string().optional().transform((value) => value === "true"),
```

Run: `grep -rn "REPORT_QR_REGENERATION_ENABLED" --include=*.ts --include=*.tsx app components lib`
Expected: no output (only `prisma/seed.ts`, `scripts/prepare-e2e.mjs`, `lib/demo-instance-env.mjs` and tests still mention it; `lib/demo-instance-env.mjs` is `.mjs`, so it is not listed here).

In `.env.example`, replace:

```
# Report QR rotation is disabled by default. See docs/report-qr-regeneration.md.
REPORT_QR_REGENERATION_ENABLED=false
```

with:

```
# Only read by prisma/seed.ts and scripts/prepare-e2e.mjs, to create test report QR tokens in an isolated
# database. The application ignores it: QR protection is per plant (docs/report-qr-regeneration.md).
REPORT_QR_REGENERATION_ENABLED=false
```

- [ ] **Step 2: Rewrite `docs/report-qr-regeneration.md`**

```markdown
# QR de reporte e de quiosque

Cada fábrica tem um QR de reporte e um QR de quiosque. São geridos no cartão "QR Token Manager" da Administração da fábrica, por N0, N1, N2 e N3. Desenho completo: `docs/superpowers/specs/2026-12-23-qr-por-fabrica-design.md`.

## Regra

- **Fábrica sem QR ativo de um tipo:** o botão "Gerar" cria o primeiro.
- **Fábrica com QR ativo:** o QR está protegido. O botão fica bloqueado e o QR nunca é alterado.
- **Para substituir:** ligar "Permitir substituir o QR" (por fábrica e por tipo). O botão passa a "Substituir" e pede confirmação. O QR anterior deixa de funcionar, incluindo os exemplares impressos. Depois da substituição, o interruptor desliga-se sozinho.
- Gerar, substituir e ligar ou desligar o interruptor ficam na auditoria, sem o token.
- No modo demo não se gera nem substitui o QR de reporte.

## Ver e partilhar

O servidor guarda uma cópia cifrada de cada token (AES-256-GCM, chave derivada do `TOKEN_PEPPER`). Qualquer admin da fábrica vê o QR, o link e o token em qualquer browser, e pode copiar, abrir, guardar a imagem e imprimir.

Os QR criados antes da v.4.2.3 só tinham o *hash* na base de dados. São recuperados automaticamente:

- na primeira vez que alguém abre o QR (um operador a reportar, ou um admin a lê-lo com o telemóvel);
- ou quando um admin abre a Administração num browser que ainda tenha a cópia antiga.

Até lá, o cartão mostra: "Esta fábrica tem um QR ativo, mas ainda não foi lido desde a atualização."

## Fuga de um link

Não há botão de revogação. Com a sessão de um N0–N3 iniciada no browser, enviar:

    POST /api/plants/{fábrica}/admin/qr-tokens
    { "type": "REPORT", "revoke": true }

A revogação desliga todos os QR ativos desse tipo. A fábrica fica sem QR desse tipo e pode gerar um novo.

## Configuração

- Não alterar o `TOKEN_PEPPER`: invalida todos os QR e torna ilegíveis as cópias guardadas.
- `REPORT_QR_REGENERATION_ENABLED` já não tem efeito na aplicação. Só `prisma/seed.ts` e `scripts/prepare-e2e.mjs` a leem, para criarem tokens de reporte de teste numa base isolada, fora de produção e só com o valor `true`. Nunca executar esses scripts contra a base de dados real.
```

- [ ] **Step 3: Note the rule for future agents**

In `AGENTS.md`, in "Important Gotchas", after the bullet that starts with `- Demo mode (docs/modo-demo.md):`, add:

```markdown
- Plant QR codes (`lib/plant-qr.ts`, `lib/auth/plant-token.ts`, docs/report-qr-regeneration.md): an active report/kiosk QR is protected per plant and type; generating only replaces it while the plant's "Allow replacing the QR" switch (`SystemParameter` key `PLANT_QR_REPLACEMENT`) is on, and the switch turns itself off after one replacement. Tokens are stored as a hash plus a sealed copy (`tokenCiphertext`, key derived from `TOKEN_PEPPER`); copies of older tokens are captured the first time a valid token is used (`verifyPlantToken({ rememberValue: true })`).
```

- [ ] **Step 4: Run the whole suite**

Run: `npx vitest run --maxWorkers=3 2>&1 | grep -E "FAIL|Test Files|Tests " | sort -u`
Expected: the failing files are exactly the 13 listed in Global Constraints (`qr-token-manager.test.ts` no longer among them); every other file passes.

- [ ] **Step 5: Type-check, lint and validate**

Run: `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit 2>&1 | grep -c "error TS"`
Expected: 103 or fewer.

Run: `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit 2>&1 | grep "error TS" | grep -v "^tests/unit/"`
Expected: no output.

Run: `npx eslint lib/env.ts tests/unit/env.test.ts`
Expected: no output.

Run: `npx prisma validate`
Expected: "The schema at prisma/schema.prisma is valid".

- [ ] **Step 6: Hand over**

No commit. Report to the user: files changed, test/tsc/lint results, that the migration runs on deploy, and that the suggested commit is `v.4.2.3`.
