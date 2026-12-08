# Medidas aplicadas na base de conhecimento — plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: usar superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para executar este plano tarefa a tarefa. Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** as ações em curso e fechadas de comunicações, SMAT e manuais passam a ser "medidas aplicadas" pesquisáveis em todo o grupo, usadas pelas sugestões de medidas por IA e por uma nova ferramenta do assistente.

**Arquitetura:**
- Nova tabela `ActionKnowledgeEntry`, com uma linha por ação elegível: texto filtrado e embedding pgvector.
- Uma função pura decide a elegibilidade e constrói o texto.
- Um serviço de sincronização grava, reindexa ou apaga a entrada. É chamado por uma fila BullMQ, alimentada pelos métodos do `ActionService` e do `CommunicationService`, por uma reconciliação diária e por um script de carga inicial.
- A pesquisa por semelhança e por texto serve as sugestões de IA e a ferramenta `find_applied_measures`.

**Stack:** Next.js 16, Prisma 6.19 / PostgreSQL 16 com pgvector, BullMQ 5, Vitest, `@openai/agents` (ferramentas do assistente), Zod 4.

**Spec:** `docs/superpowers/specs/2026-12-07-medidas-aplicadas-base-conhecimento-design.md`

## Restrições globais

- **Nunca** fazer `git commit`, `git add`, push, stash, checkout ou reset. O dono faz os commits. Os passos "Commit" do modelo da skill são substituídos por "deixar as alterações na árvore de trabalho".
- Há outro trabalho por commitar no branch `correcoesluis` (baixa e dias perdidos, demo em inglês, acesso à base de conhecimento). Não tocar em ficheiros fora do âmbito da tarefa.
- Nunca modificar ficheiros de equipamentos de incêndio (SCIE).
- Não ler o conteúdo de `.env*`. Não matar processos que não foram lançados pelo agente. Se `prisma generate` falhar com EPERM (servidor de desenvolvimento a correr), parar e reportar.
- Elegibilidade (verbatim do spec): origem `COMMUNICATION`, `SMAT` ou `MANUAL`; estado `ONGOING` ou `CLOSED`; pelo menos **20 caracteres úteis** no título e na descrição juntos, sem as palavras genéricas.
- Privacidade: todo o texto livre passa por `sanitizeIncidentKnowledgeText`; o texto enviado para indexação passa por `sanitizeIncidentKnowledgeEmbeddingText`. Nunca guardar nomes de responsáveis, co-responsáveis ou de quem fechou, anexos, evidências ou comentários de acompanhamento.
- Limiar de semelhança: `SIMILARITY_THRESHOLD` (0,35) de `lib/services/incident-knowledge-retrieval.ts`.
- Peso do estado nas sugestões: `CLOSED` 1,0 e `ONGOING` 0,8.
- Fila `action-knowledge-sync`; `jobId` `action-knowledge-<actionId>`; `removeOnComplete: true` e `removeOnFail: true`; 3 tentativas com espera exponencial.
- Reconciliação diária às 03:00 (UTC), no máximo 500 ações por execução.
- Ferramenta do assistente `find_applied_measures`: papéis N0, N1 e N3; `limit` no máximo 10.
- Falhar a pôr uma tarefa na fila nunca faz falhar a operação do utilizador.
- Validação: `npx vitest run <testes>`. Type-check com
  `npx tsc --noEmit -p "C:/Users/LA27E~1.SAN/AppData/Local/Temp/claude/ac0567a4c67c60c7/4bd10280-b1e9-4507-b5d7-776c7be018d6/scratchpad/tsconfig.check.json"`
  (o tsconfig por defeito está estragado pelos tipos antigos de `.next-demo`). Só contam erros em ficheiros não-teste tocados. Correr `npx eslint <ficheiros tocados>` com 0 erros.
- Comentários de código em inglês.

## Mapa de ficheiros

| Ficheiro | Responsabilidade |
|---|---|
| `prisma/schema.prisma`, `prisma/migrations/20261207120000_add_action_knowledge_entry/migration.sql` | Tabela nova e colunas de fonte nas sugestões |
| `lib/action-knowledge.ts` (novo) | Regras puras: elegibilidade, filtro de qualidade, construção do texto |
| `lib/services/action-knowledge-sync.ts` (novo) | `syncActionKnowledge(actionId)` |
| `lib/services/action-knowledge-queue.ts` (novo) | `enqueueActionKnowledgeSync(ids)`, `buildActionKnowledgeJobs(ids)` |
| `lib/services/action-knowledge-reconcile.ts` (novo) | `findActionKnowledgeDrift(limit)`, `reconcileActionKnowledge()` |
| `jobs/queues.ts`, `jobs/worker.ts`, `jobs/scheduler.ts`, `jobs/handlers/action-knowledge-sync.ts` (novo) | Fila, tratador, agendamento |
| `lib/services/action-service.ts`, `lib/services/communication-service.ts` | Pedidos de sincronização |
| `scripts/action-knowledge-backfill.ts` (novo), `DEPLOY.md` | Carga inicial e passos de implantação |
| `lib/services/action-knowledge-retrieval.ts` (novo) | Pesquisa por semelhança, por texto e carregamento |
| `lib/action-suggestion-scoring.ts`, `lib/services/action-suggestion-service.ts`, `lib/action-suggestions-ui.ts`, `components/feature/action-suggestions-panel.tsx` | Medidas aplicadas nas sugestões de IA |
| `lib/agent/tools/applied-measures.ts` (novo), `lib/agent/agent.ts` | Ferramenta do assistente |
| `tests/unit/setup.ts` | Mock global de `@/lib/services/action-knowledge-queue` |

---

### Tarefa 1: Modelo de dados e regras puras

**Ficheiros:**
- Modificar: `prisma/schema.prisma` (modelos `Action` ~linha 1413, `Plant`, `ActionSuggestionSource` ~linha 2672)
- Criar: `prisma/migrations/20261207120000_add_action_knowledge_entry/migration.sql`
- Criar: `lib/action-knowledge.ts`
- Teste: `tests/unit/action-knowledge.test.ts`

**Interfaces:**
- Produz:
  - `ACTION_KNOWLEDGE_SOURCE_TYPES: readonly ActionSourceType[]` (`COMMUNICATION`, `SMAT`, `MANUAL`)
  - `ACTION_KNOWLEDGE_STATUSES: readonly ActionStatus[]` (`ONGOING`, `CLOSED`)
  - `MIN_INFORMATIVE_CHARS = 20`
  - `informativeCharCount(text: string): number`
  - `type ActionKnowledgeExclusion = "SOURCE" | "STATUS" | "QUALITY"`
  - `getActionKnowledgeExclusion(action: { sourceType: ActionSourceType; status: ActionStatus; title: string; description: string }): ActionKnowledgeExclusion | null`
  - `type ActionKnowledgeSourceInput` e `type ActionKnowledgeContent` (abaixo)
  - `buildActionKnowledgeContent(input: ActionKnowledgeSourceInput): ActionKnowledgeContent`
  - Modelo Prisma `ActionKnowledgeEntry`; relação `Action.knowledgeEntry`; colunas `ActionSuggestionSource.sourceActionId` e `sourceActionStatus`.

- [ ] **Passo 1: Escrever o teste que falha** — `tests/unit/action-knowledge.test.ts`

```ts
import { describe, expect, it } from "vitest";
import {
  buildActionKnowledgeContent,
  getActionKnowledgeExclusion,
  informativeCharCount,
  type ActionKnowledgeSourceInput,
} from "@/lib/action-knowledge";

const base = { sourceType: "COMMUNICATION", status: "ONGOING", title: "Fixed guard", description: "Install a fixed guard on roller 2" } as const;

describe("getActionKnowledgeExclusion", () => {
  it("accepts communication, SMAT and manual actions that are ongoing or closed", () => {
    for (const sourceType of ["COMMUNICATION", "SMAT", "MANUAL"] as const) {
      for (const status of ["ONGOING", "CLOSED"] as const) {
        expect(getActionKnowledgeExclusion({ ...base, sourceType, status })).toBeNull();
      }
    }
  });

  it("excludes other sources", () => {
    for (const sourceType of ["SEWO", "COMPETENCE", "FIRE_SAFETY_EQUIPMENT"] as const) {
      expect(getActionKnowledgeExclusion({ ...base, sourceType })).toBe("SOURCE");
    }
  });

  it("excludes open actions", () => {
    expect(getActionKnowledgeExclusion({ ...base, status: "OPEN" })).toBe("STATUS");
  });

  it("excludes generic or too short text", () => {
    expect(getActionKnowledgeExclusion({ ...base, title: "Ok", description: "Feito." })).toBe("QUALITY");
    expect(getActionKnowledgeExclusion({ ...base, title: "Done", description: "Ver email" })).toBe("QUALITY");
    expect(getActionKnowledgeExclusion({ ...base, title: "Guard", description: "Roller" })).toBe("QUALITY");
  });
});

describe("informativeCharCount", () => {
  it("counts letters and digits without accents, punctuation or generic words", () => {
    expect(informativeCharCount("Feito. OK, ver email!")).toBe(0);
    expect(informativeCharCount("Colocar proteção")).toBe(15);
  });

  it("puts the boundary at 20 informative characters", () => {
    expect(getActionKnowledgeExclusion({ ...base, title: "abcdefghij", description: "klmnopqrs" })).toBe("QUALITY");
    expect(getActionKnowledgeExclusion({ ...base, title: "abcdefghij", description: "klmnopqrst" })).toBeNull();
  });
});

function input(overrides: Partial<ActionKnowledgeSourceInput>): ActionKnowledgeSourceInput {
  return {
    sourceType: "COMMUNICATION",
    status: "CLOSED",
    title: "Fixed guard",
    description: "Install a fixed guard on roller 2",
    closureComment: "Guard installed and checked",
    manualOrigin: null,
    communication: { type: "NEAR_MISS", description: "Hand close to roller", areaName: "Stamping", workstationName: "Line 2" },
    smat: null,
    ...overrides,
  };
}

describe("buildActionKnowledgeContent", () => {
  it("builds communication context", () => {
    const result = buildActionKnowledgeContent(input({}));
    expect(result.originLabel).toBe("Near miss");
    expect(result.measureText).toBe("Fixed guard. Install a fixed guard on roller 2");
    expect(result.closureText).toBe("Guard installed and checked");
    expect(result.contextText).toBe("Hand close to roller");
    expect(result.areaName).toBe("Stamping");
    expect(result.workstationName).toBe("Line 2");
    expect(result.content).toBe([
      "Measure: Fixed guard. Install a fixed guard on roller 2",
      "Closure: Guard installed and checked",
      "Origin: Near miss",
      "Context: Hand close to roller",
      "Area: Stamping",
      "Workstation: Line 2",
    ].join("\n"));
  });

  it("drops the closure comment while the action is ongoing", () => {
    const result = buildActionKnowledgeContent(input({ status: "ONGOING" }));
    expect(result.closureText).toBeNull();
    expect(result.content).not.toContain("Closure:");
  });

  it("does not repeat a title equal to the description", () => {
    const result = buildActionKnowledgeContent(input({ title: "Install a fixed guard on roller 2" }));
    expect(result.measureText).toBe("Install a fixed guard on roller 2");
  });

  it("builds SMAT context", () => {
    const result = buildActionKnowledgeContent(input({
      sourceType: "SMAT",
      communication: null,
      smat: { areaExamined: "Warehouse", locationExamined: "Dock 3", notes: "Pallets stacked too high" },
    }));
    expect(result.originLabel).toBe("SMAT");
    expect(result.contextText).toBe("Warehouse · Dock 3 · Pallets stacked too high");
    expect(result.areaName).toBe("Warehouse");
    expect(result.workstationName).toBe("Dock 3");
  });

  it("labels manual actions with their origin", () => {
    expect(buildActionKnowledgeContent(input({ sourceType: "MANUAL", communication: null, manualOrigin: "AUDITS" })).originLabel).toBe("Manual – Audits");
    expect(buildActionKnowledgeContent(input({ sourceType: "MANUAL", communication: null, manualOrigin: null })).originLabel).toBe("Manual");
  });

  it("sanitizes personal data in every text field", () => {
    const result = buildActionKnowledgeContent(input({
      description: "Call operator Maria Lopes at maria@example.com",
      closureComment: "Phone +351 912 345 678",
      communication: { type: "NEAR_MISS", description: "worker Joao Silva slipped", areaName: null, workstationName: null },
    }));
    expect(result.content).not.toMatch(/Maria Lopes|maria@example\.com|912 345 678|Joao Silva/);
  });
});
```

- [ ] **Passo 2: Correr o teste e confirmar que falha**

Correr: `npx vitest run tests/unit/action-knowledge.test.ts`
Esperado: FAIL ("Cannot find module '@/lib/action-knowledge'").

- [ ] **Passo 3: Implementar `lib/action-knowledge.ts`**

```ts
// Pure rules for turning actions into "applied measures" in the knowledge base.
import type { ActionManualOrigin, ActionSourceType, ActionStatus, CommunicationType } from "@prisma/client";
import { sanitizeIncidentKnowledgeText } from "@/lib/services/incident-knowledge-privacy";

export const ACTION_KNOWLEDGE_SOURCE_TYPES = ["COMMUNICATION", "SMAT", "MANUAL"] as const satisfies readonly ActionSourceType[];
export const ACTION_KNOWLEDGE_STATUSES = ["ONGOING", "CLOSED"] as const satisfies readonly ActionStatus[];
export const MIN_INFORMATIVE_CHARS = 20;

// Phrases and words that carry no knowledge on their own (PT and EN, accents removed, lowercase).
const GENERIC_PHRASES = ["ver email", "ver e mail", "ver anexo", "ver acima", "see email", "see e mail", "see attachment", "see above", "em curso", "in progress", "n a"];
const GENERIC_WORDS = new Set([
  "ok", "feito", "feita", "concluido", "concluida", "fechado", "fechada", "resolvido", "resolvida", "sim",
  "done", "closed", "resolved", "yes", "tbd", "na", "nok", "acao", "action", "email", "anexo", "attachment",
]);

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function informativeCharCount(text: string) {
  let normalized = ` ${normalize(text)} `;
  for (const phrase of GENERIC_PHRASES) normalized = normalized.split(` ${phrase} `).join(" ");
  return normalized
    .split(" ")
    .filter((word) => word && !GENERIC_WORDS.has(word))
    .join("")
    .length;
}

export type ActionKnowledgeExclusion = "SOURCE" | "STATUS" | "QUALITY";

export function getActionKnowledgeExclusion(action: {
  sourceType: ActionSourceType;
  status: ActionStatus;
  title: string;
  description: string;
}): ActionKnowledgeExclusion | null {
  if (!(ACTION_KNOWLEDGE_SOURCE_TYPES as readonly ActionSourceType[]).includes(action.sourceType)) return "SOURCE";
  if (!(ACTION_KNOWLEDGE_STATUSES as readonly ActionStatus[]).includes(action.status)) return "STATUS";
  if (informativeCharCount(`${action.title} ${action.description}`) < MIN_INFORMATIVE_CHARS) return "QUALITY";
  return null;
}

export type ActionKnowledgeSourceInput = {
  sourceType: ActionSourceType;
  status: ActionStatus;
  title: string;
  description: string;
  closureComment: string | null;
  manualOrigin: ActionManualOrigin | null;
  communication: { type: CommunicationType; description: string; areaName: string | null; workstationName: string | null } | null;
  smat: { areaExamined: string | null; locationExamined: string | null; notes: string | null } | null;
};

export type ActionKnowledgeContent = {
  originLabel: string;
  measureText: string;
  closureText: string | null;
  contextText: string | null;
  areaName: string | null;
  workstationName: string | null;
  content: string;
};

const COMMUNICATION_TYPE_LABEL: Record<CommunicationType, string> = {
  UNSAFE_ACT: "Unsafe act",
  UNSAFE_CONDITION: "Unsafe condition",
  NEAR_MISS: "Near miss",
  FIRST_AID: "First aid",
  ACCIDENT: "Accident",
  FIVE_S_IMPROVEMENT: "5S improvement",
  IMPROVEMENT_SUGGESTION: "Improvement suggestion",
};

const MANUAL_ORIGIN_LABEL: Record<ActionManualOrigin, string> = {
  AUDITS: "Audits",
  EXTERNAL_VERIFICATIONS: "External verifications",
  OTHER: "Other",
};

function clean(value: string | null | undefined) {
  const sanitized = sanitizeIncidentKnowledgeText(value)?.replace(/\s+/g, " ").trim();
  return sanitized ? sanitized : null;
}

function originLabel(input: ActionKnowledgeSourceInput) {
  if (input.sourceType === "COMMUNICATION" && input.communication) return COMMUNICATION_TYPE_LABEL[input.communication.type];
  if (input.sourceType === "SMAT") return "SMAT";
  if (input.sourceType === "MANUAL") return input.manualOrigin ? `Manual – ${MANUAL_ORIGIN_LABEL[input.manualOrigin]}` : "Manual";
  return input.sourceType;
}

export function buildActionKnowledgeContent(input: ActionKnowledgeSourceInput): ActionKnowledgeContent {
  const title = clean(input.title);
  const description = clean(input.description);
  const measureText = title && description && normalize(title) !== normalize(description)
    ? `${title}. ${description}`
    : (description ?? title ?? "");
  const closureText = input.status === "CLOSED" ? clean(input.closureComment) : null;

  let contextText: string | null = null;
  let areaName: string | null = null;
  let workstationName: string | null = null;
  if (input.communication) {
    contextText = clean(input.communication.description);
    areaName = clean(input.communication.areaName);
    workstationName = clean(input.communication.workstationName);
  } else if (input.smat) {
    areaName = clean(input.smat.areaExamined);
    workstationName = clean(input.smat.locationExamined);
    const parts = [areaName, workstationName, clean(input.smat.notes)].filter(Boolean);
    contextText = parts.length ? parts.join(" · ") : null;
  }

  const label = originLabel(input);
  const content = [
    `Measure: ${measureText}`,
    closureText ? `Closure: ${closureText}` : null,
    `Origin: ${label}`,
    contextText ? `Context: ${contextText}` : null,
    areaName ? `Area: ${areaName}` : null,
    workstationName ? `Workstation: ${workstationName}` : null,
  ].filter(Boolean).join("\n");

  return { originLabel: label, measureText, closureText, contextText, areaName, workstationName, content };
}
```

- [ ] **Passo 4: Correr o teste e confirmar que passa**

Correr: `npx vitest run tests/unit/action-knowledge.test.ts`
Esperado: PASS. Se o caso "sanitizes personal data" falhar por limitação conhecida do filtro (nomes só depois de uma palavra de contexto em minúsculas), ajustar **o teste** para usar exemplos que o filtro existente apanha (como "operator Maria Lopes", "worker Joao Silva", email e telefone). Não alterar `incident-knowledge-privacy.ts`.

- [ ] **Passo 5: Schema Prisma**

Em `prisma/schema.prisma`, acrescentar o modelo:

```prisma
model ActionKnowledgeEntry {
  id              String                       @id @default(uuid())
  actionId        String                       @unique
  plantId         String
  sourceType      ActionSourceType
  actionCode      String?
  status          ActionStatus
  originLabel     String
  measureText     String                       @db.Text
  closureText     String?                      @db.Text
  contextText     String?                      @db.Text
  areaName        String?
  workstationName String?
  content         String                       @db.Text
  contentHash     String                       @db.Char(64)
  embedding       Unsupported("vector(1536)")?
  embeddingModel  String?
  indexedAt       DateTime?
  actionCreatedAt DateTime
  actionClosedAt  DateTime?
  createdAt       DateTime                     @default(now())
  updatedAt       DateTime                     @updatedAt
  action          Action                       @relation(fields: [actionId], references: [id], onDelete: Cascade)
  plant           Plant                        @relation(fields: [plantId], references: [id], onDelete: Cascade)

  @@index([plantId, status])
  @@index([sourceType])
}
```

- No modelo `Action`, acrescentar `knowledgeEntry ActionKnowledgeEntry?`.
- No modelo `Plant`, acrescentar `actionKnowledgeEntries ActionKnowledgeEntry[]`.
- No modelo `ActionSuggestionSource`, acrescentar `sourceActionId String?` e `sourceActionStatus ActionStatus?`, e `@@index([sourceActionId])`. Manter o comentário existente sobre a ausência de chaves estrangeiras e acrescentar "Applied measures (ActionKnowledgeEntry) keep the action id and status snapshot."

- [ ] **Passo 6: Migração** — `prisma/migrations/20261207120000_add_action_knowledge_entry/migration.sql`

```sql
-- CreateTable
CREATE TABLE "ActionKnowledgeEntry" (
    "id" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "plantId" TEXT NOT NULL,
    "sourceType" "ActionSourceType" NOT NULL,
    "actionCode" TEXT,
    "status" "ActionStatus" NOT NULL,
    "originLabel" TEXT NOT NULL,
    "measureText" TEXT NOT NULL,
    "closureText" TEXT,
    "contextText" TEXT,
    "areaName" TEXT,
    "workstationName" TEXT,
    "content" TEXT NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "embedding" vector(1536),
    "embeddingModel" TEXT,
    "indexedAt" TIMESTAMP(3),
    "actionCreatedAt" TIMESTAMP(3) NOT NULL,
    "actionClosedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActionKnowledgeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ActionKnowledgeEntry_actionId_key" ON "ActionKnowledgeEntry"("actionId");
CREATE INDEX "ActionKnowledgeEntry_plantId_status_idx" ON "ActionKnowledgeEntry"("plantId", "status");
CREATE INDEX "ActionKnowledgeEntry_sourceType_idx" ON "ActionKnowledgeEntry"("sourceType");

-- AddForeignKey
ALTER TABLE "ActionKnowledgeEntry" ADD CONSTRAINT "ActionKnowledgeEntry_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "Action"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ActionKnowledgeEntry" ADD CONSTRAINT "ActionKnowledgeEntry_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "Plant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "ActionSuggestionSource" ADD COLUMN "sourceActionId" TEXT,
ADD COLUMN "sourceActionStatus" "ActionStatus";

-- CreateIndex
CREATE INDEX "ActionSuggestionSource_sourceActionId_idx" ON "ActionSuggestionSource"("sourceActionId");
```

- [ ] **Passo 7: Validar e aplicar a migração na BD local**

- Se a BD local estiver em baixo: `docker start ehs-postgres`.
- Correr `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW"` só se houver uma shadow DB configurada. Caso contrário, saltar este diff.
- Correr `npx prisma migrate deploy` e depois `npx prisma generate`. Se `generate` falhar com EPERM, parar e reportar.
- Esperado: a migração é aplicada e o cliente Prisma passa a ter `prisma.actionKnowledgeEntry`.

- [ ] **Passo 8: tsc e eslint**

Correr o tsc gate e `npx eslint lib/action-knowledge.ts tests/unit/action-knowledge.test.ts`. Esperado: 0 erros nos ficheiros tocados.

---

### Tarefa 2: Serviço de sincronização

**Ficheiros:**
- Criar: `lib/services/action-knowledge-sync.ts`
- Teste: `tests/unit/action-knowledge-sync.test.ts`

**Interfaces:**
- Consome: `getActionKnowledgeExclusion`, `buildActionKnowledgeContent` (Tarefa 1); `createIncidentKnowledgeEmbeddings(texts, signal?)` de `lib/services/incident-knowledge-index-service.ts` (lança erro sem `OPENAI_API_KEY`); `formatActionCode(plantCode, sequenceNumber)` de `lib/helpers.ts`; `env.OPENAI_API_KEY`, `env.OPENAI_EMBEDDING_MODEL`.
- Produz:
  - `type ActionKnowledgeSyncResult = "SKIPPED_MISSING" | "DELETED" | "UNCHANGED" | "STORED_WITHOUT_EMBEDDING" | "INDEXED"`
  - `syncActionKnowledge(actionId: string): Promise<ActionKnowledgeSyncResult>`

- [ ] **Passo 1: Escrever os testes que falham** — `tests/unit/action-knowledge-sync.test.ts`

Mocks: `@/lib/prisma` (`action.findUnique`, `actionKnowledgeEntry.findUnique/upsert/update/deleteMany`, `$executeRaw`), `@/lib/env` (`env` com `OPENAI_API_KEY` mutável e `OPENAI_EMBEDDING_MODEL: "text-embedding-3-small"`), `@/lib/services/incident-knowledge-index-service` (`createIncidentKnowledgeEmbeddings`).

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actionFindUnique: vi.fn(),
  entryFindUnique: vi.fn(),
  entryUpsert: vi.fn(),
  entryUpdate: vi.fn(),
  entryDeleteMany: vi.fn(),
  executeRaw: vi.fn(),
  embed: vi.fn(),
  env: { OPENAI_API_KEY: "key", OPENAI_EMBEDDING_MODEL: "text-embedding-3-small" } as { OPENAI_API_KEY: string | undefined; OPENAI_EMBEDDING_MODEL: string },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    action: { findUnique: mocks.actionFindUnique },
    actionKnowledgeEntry: { findUnique: mocks.entryFindUnique, upsert: mocks.entryUpsert, update: mocks.entryUpdate, deleteMany: mocks.entryDeleteMany },
    $executeRaw: mocks.executeRaw,
  },
}));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/services/incident-knowledge-index-service", () => ({ createIncidentKnowledgeEmbeddings: mocks.embed }));

import { syncActionKnowledge } from "@/lib/services/action-knowledge-sync";

function action(overrides: Record<string, unknown> = {}) {
  return {
    id: "a1",
    plantId: "p1",
    sourceType: "COMMUNICATION",
    status: "CLOSED",
    title: "Fixed guard",
    description: "Install a fixed guard on roller 2",
    closureComment: "Guard installed",
    closedAt: new Date("2026-12-01T10:00:00Z"),
    createdAt: new Date("2026-11-01T10:00:00Z"),
    sequenceNumber: 12,
    manualOrigin: null,
    plant: { code: "lis" },
    communication: { type: "NEAR_MISS", description: "Hand close to roller", area: { name: "Stamping" }, workstation: { name: "Line 2" } },
    smatLinks: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.OPENAI_API_KEY = "key";
  mocks.entryUpsert.mockResolvedValue({});
  mocks.entryUpdate.mockResolvedValue({});
  mocks.entryDeleteMany.mockResolvedValue({ count: 1 });
  mocks.executeRaw.mockResolvedValue(1);
  mocks.embed.mockResolvedValue([[0.1, 0.2]]);
});

describe("syncActionKnowledge", () => {
  it("returns SKIPPED_MISSING when the action no longer exists", async () => {
    mocks.actionFindUnique.mockResolvedValue(null);
    await expect(syncActionKnowledge("a1")).resolves.toBe("SKIPPED_MISSING");
    expect(mocks.entryUpsert).not.toHaveBeenCalled();
  });

  it("deletes the entry when the action is no longer eligible", async () => {
    mocks.actionFindUnique.mockResolvedValue(action({ status: "OPEN" }));
    await expect(syncActionKnowledge("a1")).resolves.toBe("DELETED");
    expect(mocks.entryDeleteMany).toHaveBeenCalledWith({ where: { actionId: "a1" } });
  });

  it("stores and indexes a new eligible action", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    await expect(syncActionKnowledge("a1")).resolves.toBe("INDEXED");
    const upsert = mocks.entryUpsert.mock.calls[0][0];
    expect(upsert.where).toEqual({ actionId: "a1" });
    expect(upsert.create).toMatchObject({
      actionId: "a1", plantId: "p1", sourceType: "COMMUNICATION", actionCode: "LIS-0012", status: "CLOSED",
      originLabel: "Near miss", areaName: "Stamping", workstationName: "Line 2", actionClosedAt: new Date("2026-12-01T10:00:00Z"),
    });
    expect(upsert.create.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.embed).toHaveBeenCalledTimes(1);
    expect(mocks.executeRaw).toHaveBeenCalled();
  });

  it("only refreshes simple fields when the content did not change and it is indexed", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    await syncActionKnowledge("a1");
    const hash = mocks.entryUpsert.mock.calls[0][0].create.contentHash;
    vi.clearAllMocks();
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue({ contentHash: hash, indexedAt: new Date() });
    await expect(syncActionKnowledge("a1")).resolves.toBe("UNCHANGED");
    expect(mocks.entryUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.embed).not.toHaveBeenCalled();
  });

  it("reindexes when the content changed", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue({ contentHash: "0".repeat(64), indexedAt: new Date() });
    await expect(syncActionKnowledge("a1")).resolves.toBe("INDEXED");
    expect(mocks.entryUpsert.mock.calls[0][0].update).toMatchObject({ embeddingModel: null, indexedAt: null });
    expect(mocks.embed).toHaveBeenCalledTimes(1);
  });

  it("stores without embedding when there is no AI key", async () => {
    mocks.env.OPENAI_API_KEY = undefined;
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    await expect(syncActionKnowledge("a1")).resolves.toBe("STORED_WITHOUT_EMBEDDING");
    expect(mocks.embed).not.toHaveBeenCalled();
  });

  it("rethrows embedding errors so the queue retries", async () => {
    mocks.actionFindUnique.mockResolvedValue(action());
    mocks.entryFindUnique.mockResolvedValue(null);
    mocks.embed.mockRejectedValue(new Error("503"));
    await expect(syncActionKnowledge("a1")).rejects.toThrow("503");
  });

  it("uses the first linked SMAT audit as context and never selects owner names", async () => {
    mocks.actionFindUnique.mockResolvedValue(action({
      sourceType: "SMAT",
      communication: null,
      smatLinks: [{ smatAudit: { areaExamined: "Warehouse", locationExamined: "Dock 3", notes: "Pallets too high" } }],
    }));
    mocks.entryFindUnique.mockResolvedValue(null);
    await syncActionKnowledge("a1");
    expect(mocks.entryUpsert.mock.calls[0][0].create).toMatchObject({ originLabel: "SMAT", areaName: "Warehouse", workstationName: "Dock 3" });
    const select = mocks.actionFindUnique.mock.calls[0][0].select;
    expect(select.ownerUser).toBeUndefined();
    expect(select.coOwners).toBeUndefined();
    expect(select.closedByUser).toBeUndefined();
  });
});
```

- [ ] **Passo 2: Correr e confirmar que falha**

Correr: `npx vitest run tests/unit/action-knowledge-sync.test.ts` — Esperado: FAIL (módulo inexistente).

- [ ] **Passo 3: Implementar `lib/services/action-knowledge-sync.ts`**

```ts
import { createHash } from "node:crypto";
import { ActionStatus, Prisma } from "@prisma/client";
import { buildActionKnowledgeContent, getActionKnowledgeExclusion } from "@/lib/action-knowledge";
import { env } from "@/lib/env";
import { formatActionCode } from "@/lib/helpers";
import { prisma } from "@/lib/prisma";
import { createIncidentKnowledgeEmbeddings } from "@/lib/services/incident-knowledge-index-service";
import { sanitizeIncidentKnowledgeEmbeddingText } from "@/lib/services/incident-knowledge-privacy";

export type ActionKnowledgeSyncResult = "SKIPPED_MISSING" | "DELETED" | "UNCHANGED" | "STORED_WITHOUT_EMBEDDING" | "INDEXED";

// Owners, co-owners, closers, attachments and follow-ups are deliberately not selected.
const ACTION_SELECT = {
  id: true,
  plantId: true,
  sourceType: true,
  status: true,
  title: true,
  description: true,
  closureComment: true,
  closedAt: true,
  createdAt: true,
  sequenceNumber: true,
  manualOrigin: true,
  plant: { select: { code: true } },
  communication: {
    select: { type: true, description: true, area: { select: { name: true } }, workstation: { select: { name: true } } },
  },
  smatLinks: {
    take: 1,
    orderBy: { createdAt: "asc" },
    select: { smatAudit: { select: { areaExamined: true, locationExamined: true, notes: true } } },
  },
} satisfies Prisma.ActionSelect;

export async function syncActionKnowledge(actionId: string): Promise<ActionKnowledgeSyncResult> {
  const action = await prisma.action.findUnique({ where: { id: actionId }, select: ACTION_SELECT });
  if (!action) return "SKIPPED_MISSING";

  if (getActionKnowledgeExclusion(action)) {
    await prisma.actionKnowledgeEntry.deleteMany({ where: { actionId } });
    return "DELETED";
  }

  const built = buildActionKnowledgeContent({
    sourceType: action.sourceType,
    status: action.status,
    title: action.title,
    description: action.description,
    closureComment: action.closureComment,
    manualOrigin: action.manualOrigin,
    communication: action.communication
      ? {
          type: action.communication.type,
          description: action.communication.description,
          areaName: action.communication.area?.name ?? null,
          workstationName: action.communication.workstation?.name ?? null,
        }
      : null,
    smat: action.smatLinks[0]?.smatAudit ?? null,
  });
  const contentHash = createHash("sha256").update(built.content).digest("hex");
  const fields = {
    plantId: action.plantId,
    sourceType: action.sourceType,
    actionCode: formatActionCode(action.plant.code, action.sequenceNumber),
    status: action.status,
    originLabel: built.originLabel,
    measureText: built.measureText,
    closureText: built.closureText,
    contextText: built.contextText,
    areaName: built.areaName,
    workstationName: built.workstationName,
    actionCreatedAt: action.createdAt,
    actionClosedAt: action.status === ActionStatus.CLOSED ? action.closedAt : null,
  };

  const existing = await prisma.actionKnowledgeEntry.findUnique({ where: { actionId }, select: { contentHash: true, indexedAt: true } });
  if (existing && existing.contentHash === contentHash && existing.indexedAt) {
    await prisma.actionKnowledgeEntry.update({ where: { actionId }, data: fields });
    return "UNCHANGED";
  }

  await prisma.actionKnowledgeEntry.upsert({
    where: { actionId },
    create: { actionId, ...fields, content: built.content, contentHash },
    update: { ...fields, content: built.content, contentHash, embeddingModel: null, indexedAt: null },
  });
  if (existing && existing.contentHash !== contentHash) {
    await prisma.$executeRaw(Prisma.sql`UPDATE "ActionKnowledgeEntry" SET "embedding" = NULL WHERE "actionId" = ${actionId}`);
  }

  if (!env.OPENAI_API_KEY) return "STORED_WITHOUT_EMBEDDING";
  const embeddingText = sanitizeIncidentKnowledgeEmbeddingText(built.content);
  if (!embeddingText) return "STORED_WITHOUT_EMBEDDING";

  // Throws on API errors so the queue retries.
  const [vector] = await createIncidentKnowledgeEmbeddings([embeddingText]);
  await prisma.$executeRaw(Prisma.sql`
    UPDATE "ActionKnowledgeEntry"
    SET "embedding" = ${`[${vector.join(",")}]`}::vector,
        "embeddingModel" = ${env.OPENAI_EMBEDDING_MODEL},
        "indexedAt" = NOW()
    WHERE "actionId" = ${actionId} AND "contentHash" = ${contentHash}
  `);
  return "INDEXED";
}
```

Confirmar no schema os nomes das relações usadas (`Communication.area`, `Communication.workstation`, `SmatAuditActionLink.createdAt`). Se algum for diferente, usar o nome real e ajustar o teste.

- [ ] **Passo 4: Correr e confirmar que passa**

Correr: `npx vitest run tests/unit/action-knowledge-sync.test.ts` — Esperado: PASS.

- [ ] **Passo 5: tsc e eslint** nos ficheiros tocados — 0 erros.

---

### Tarefa 3: Fila, tratador e pedidos de sincronização

**Ficheiros:**
- Criar: `lib/services/action-knowledge-queue.ts`, `jobs/handlers/action-knowledge-sync.ts`
- Modificar: `jobs/queues.ts`, `jobs/worker.ts`, `lib/services/action-service.ts`, `lib/services/communication-service.ts`, `tests/unit/setup.ts`
- Teste: `tests/unit/action-knowledge-queue.test.ts`, `tests/unit/action-knowledge-hooks.test.ts`

**Interfaces:**
- Consome: `syncActionKnowledge` (Tarefa 2); `reconcileActionKnowledge` (Tarefa 4). O tratador desta tarefa chama-o de forma dinâmica; a Tarefa 4 cria-o. Nesta tarefa, o ramo `reconcile` chama `import("@/lib/services/action-knowledge-reconcile")`. Se o ficheiro ainda não existir, criar um stub `export async function reconcileActionKnowledge() { return { enqueued: 0 }; }` que a Tarefa 4 substitui.
- Produz:
  - `QUEUE_NAMES.ACTION_KNOWLEDGE_SYNC = "action-knowledge-sync"`, `actionKnowledgeSyncQueue` (em `APP_QUEUES`)
  - `type ActionKnowledgeJob = { actionId: string } | { reconcile: true }`
  - `buildActionKnowledgeJobs(actionIds: string[]): Array<{ name: string; data: { actionId: string }; opts: JobsOptions }>`
  - `enqueueActionKnowledgeSync(actionIds: string[]): Promise<void>` (nunca lança erro)
  - `handleActionKnowledgeSync(data: ActionKnowledgeJob): Promise<void>`

- [ ] **Passo 1: Testes que falham**

`tests/unit/action-knowledge-queue.test.ts` (faz `vi.unmock("@/lib/services/action-knowledge-queue")` porque o setup global vai mocká-lo):

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/services/action-knowledge-queue");

const mocks = vi.hoisted(() => ({ addBulk: vi.fn(), warn: vi.fn() }));
vi.mock("@/jobs/queues", () => ({ actionKnowledgeSyncQueue: { addBulk: mocks.addBulk } }));
vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.warn, info: vi.fn(), error: vi.fn() } }));

import { buildActionKnowledgeJobs, enqueueActionKnowledgeSync } from "@/lib/services/action-knowledge-queue";

beforeEach(() => vi.clearAllMocks());

describe("action knowledge queue", () => {
  it("builds deduplicated jobs with the agreed options", () => {
    expect(buildActionKnowledgeJobs(["a1", "a1", "a2"])).toEqual([
      { name: "sync-action", data: { actionId: "a1" }, opts: { jobId: "action-knowledge-a1", attempts: 3, backoff: { type: "exponential", delay: 5_000 }, removeOnComplete: true, removeOnFail: true } },
      { name: "sync-action", data: { actionId: "a2" }, opts: { jobId: "action-knowledge-a2", attempts: 3, backoff: { type: "exponential", delay: 5_000 }, removeOnComplete: true, removeOnFail: true } },
    ]);
  });

  it("enqueues and ignores an empty list", async () => {
    await enqueueActionKnowledgeSync([]);
    expect(mocks.addBulk).not.toHaveBeenCalled();
    await enqueueActionKnowledgeSync(["a1"]);
    expect(mocks.addBulk).toHaveBeenCalledTimes(1);
  });

  it("never throws when the queue fails", async () => {
    mocks.addBulk.mockRejectedValue(new Error("redis down"));
    await expect(enqueueActionKnowledgeSync(["a1"])).resolves.toBeUndefined();
    expect(mocks.warn).toHaveBeenCalled();
  });
});
```

`tests/unit/action-knowledge-hooks.test.ts`: segue o padrão de `tests/unit/action-service.test.ts` (ler esse ficheiro primeiro e reutilizar os seus mocks de prisma). Usa o mock global `enqueueActionKnowledgeSync` e verifica que:
- `ActionService.create` chama `enqueueActionKnowledgeSync([<id criado>])` depois da transação;
- `update`, `close`, `addFollowUp` e `reopen` chamam com `[actionId]`;
- `closeMany` chama uma vez por ação (através de `close`);
- `CommunicationService.update` chama com os ids das ações da comunicação **só** quando muda `description`, `areaId` ou `workstationId`;
- uma rejeição de `enqueueActionKnowledgeSync` não é possível, porque o helper nunca lança erro. Basta um teste ao helper (já acima).

Se reutilizar os mocks de `action-service.test.ts` ficar demasiado pesado para algum método, testar esse método num ficheiro com mocks mínimos (prisma `$transaction` a executar o callback com o mesmo objeto mock).

- [ ] **Passo 2: Correr e confirmar que falham.**

- [ ] **Passo 3: Implementar**

`lib/services/action-knowledge-queue.ts`:

```ts
import type { JobsOptions } from "bullmq";
import { logger } from "@/lib/logger";

const JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: true,
  // Failed jobs are dropped too: a kept job id would block new requests; the daily reconcile catches up.
  removeOnFail: true,
} as const;

export function buildActionKnowledgeJobs(actionIds: string[]) {
  return [...new Set(actionIds)].map((actionId) => ({
    name: "sync-action",
    data: { actionId },
    opts: { jobId: `action-knowledge-${actionId}`, ...JOB_OPTIONS } satisfies JobsOptions,
  }));
}

/** Requests a knowledge sync for these actions. Never throws: user operations must not fail on the queue. */
export async function enqueueActionKnowledgeSync(actionIds: string[]) {
  if (!actionIds.length) return;
  try {
    const { actionKnowledgeSyncQueue } = await import("@/jobs/queues");
    await actionKnowledgeSyncQueue.addBulk(buildActionKnowledgeJobs(actionIds));
  } catch (error) {
    logger.warn({ err: error, count: actionIds.length }, "action_knowledge_sync_enqueue_failed");
  }
}
```

`tests/unit/setup.ts` — acrescentar junto dos mocks existentes (com o mesmo comentário "Tests of these modules opt out with vi.unmock(...)"):

```ts
vi.mock("@/lib/services/action-knowledge-queue", () => ({
  enqueueActionKnowledgeSync: vi.fn(async () => undefined),
  buildActionKnowledgeJobs: vi.fn(() => []),
}));
```

`jobs/queues.ts`: acrescentar `ACTION_KNOWLEDGE_SYNC: "action-knowledge-sync"` a `QUEUE_NAMES`, `export const actionKnowledgeSyncQueue = new Queue(QUEUE_NAMES.ACTION_KNOWLEDGE_SYNC, { connection });` e acrescentá-la a `APP_QUEUES`.

`jobs/handlers/action-knowledge-sync.ts`:

```ts
import { logger } from "@/lib/logger";
import { syncActionKnowledge } from "@/lib/services/action-knowledge-sync";

export type ActionKnowledgeJob = { actionId: string } | { reconcile: true };

export async function handleActionKnowledgeSync(data: ActionKnowledgeJob) {
  if ("reconcile" in data) {
    const { reconcileActionKnowledge } = await import("@/lib/services/action-knowledge-reconcile");
    const result = await reconcileActionKnowledge();
    logger.info(result, "action_knowledge_reconcile_done");
    return;
  }
  const result = await syncActionKnowledge(data.actionId);
  logger.info({ actionId: data.actionId, result }, "action_knowledge_sync_done");
}
```

`jobs/worker.ts`: importar o tratador e acrescentar a `workerMap`:
`[QUEUE_NAMES.ACTION_KNOWLEDGE_SYNC, (data) => handleActionKnowledgeSync(data as ActionKnowledgeJob), 2],`

`lib/services/action-service.ts`: importar `enqueueActionKnowledgeSync` de `@/lib/services/action-knowledge-queue` e chamar `await enqueueActionKnowledgeSync([id])` **depois** da transação e de `syncParentStatuses`, antes do `return`, em:
- `create` (id: `action.id`; também quando `reusedExistingAction`, porque é inofensivo);
- `update` (`input.actionId`);
- `close` (`input.actionId`). `closeMany` passa por `close` e não precisa de nada;
- `addFollowUp` (`input.actionId`);
- `reopen` (`input.actionId`).

Não chamar em `deleteAction`: a entrada desaparece por cascata.

`lib/services/communication-service.ts` → `update`: depois de a atualização terminar, se `before.description`, `before.areaId` ou `before.workstationId` forem diferentes dos valores gravados, ler `prisma.action.findMany({ where: { communicationId: input.communicationId }, select: { id: true } })` e chamar `enqueueActionKnowledgeSync(ids)`. Usar o mesmo módulo helper (não importar `ActionService`: este importa `CommunicationService`, e isso criava um ciclo).

- [ ] **Passo 4: Correr os testes novos e as suites existentes**

Correr: `npx vitest run tests/unit/action-knowledge-queue.test.ts tests/unit/action-knowledge-hooks.test.ts tests/unit/action-service.test.ts tests/unit/communication-service.test.ts`
Esperado: os testes novos passam. As falhas de `action-service.test.ts` iguais às da baseline (3 testes já falhavam antes: "creates the CompetenceActionLink…", "creates the SMAT action link…", "stores manual origin…") continuam iguais; nenhuma falha nova.

- [ ] **Passo 5: tsc e eslint** — 0 erros nos ficheiros tocados.

---

### Tarefa 4: Reconciliação diária, carga inicial e documentação de implantação

**Ficheiros:**
- Criar (ou substituir o stub da Tarefa 3): `lib/services/action-knowledge-reconcile.ts`
- Criar: `scripts/action-knowledge-backfill.ts`
- Modificar: `jobs/scheduler.ts`, `DEPLOY.md`
- Teste: `tests/unit/action-knowledge-reconcile.test.ts`

**Interfaces:**
- Consome: `getActionKnowledgeExclusion`, `ACTION_KNOWLEDGE_SOURCE_TYPES`, `ACTION_KNOWLEDGE_STATUSES` (Tarefa 1); `enqueueActionKnowledgeSync`, `buildActionKnowledgeJobs`, `actionKnowledgeSyncQueue` (Tarefa 3).
- Produz:
  - `RECONCILE_BATCH_LIMIT = 500`
  - `findActionKnowledgeDrift(limit?: number): Promise<string[]>`
  - `reconcileActionKnowledge(): Promise<{ enqueued: number }>`
  - `planActionKnowledgeBackfill(rows): { eligible: string[]; excluded: Record<ActionKnowledgeExclusion, number> }` (puro, exportado para teste)

- [ ] **Passo 1: Testes que falham** — `tests/unit/action-knowledge-reconcile.test.ts`

Mocks: `@/lib/prisma` (`action.findMany`, `$queryRaw`), `@/lib/env` (`OPENAI_API_KEY` mutável). O mock global da fila já existe.

Casos:
1. `planActionKnowledgeBackfill` com seis linhas (comunicação em curso válida, SMAT fechada válida, manual aberta, S-EWO fechada, comunicação "Ok/Feito", manual fechada válida) devolve 3 elegíveis e `{ SOURCE: 1, STATUS: 1, QUALITY: 1 }`.
2. `findActionKnowledgeDrift` junta:
   - ações elegíveis sem entrada (de `action.findMany` com `knowledgeEntry: { is: null }`, filtradas pela qualidade);
   - ids devolvidos pelo `$queryRaw` (entradas desatualizadas, não elegíveis ou sem indexação).

   Remove duplicados e corta em `limit`.
3. Sem `OPENAI_API_KEY`, o SQL não inclui a condição `"indexedAt" IS NULL`. Verificar pelo texto do `Prisma.sql` passado ao mock: `call[0].strings.join("?")` não contém `indexedAt`.
4. `reconcileActionKnowledge` chama `enqueueActionKnowledgeSync` com os ids e devolve `{ enqueued: n }`.

- [ ] **Passo 2: Correr e confirmar que falham.**

- [ ] **Passo 3: Implementar `lib/services/action-knowledge-reconcile.ts`**

```ts
import { Prisma, type ActionSourceType, type ActionStatus } from "@prisma/client";
import {
  ACTION_KNOWLEDGE_SOURCE_TYPES,
  ACTION_KNOWLEDGE_STATUSES,
  getActionKnowledgeExclusion,
  type ActionKnowledgeExclusion,
} from "@/lib/action-knowledge";
import { env } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { enqueueActionKnowledgeSync } from "@/lib/services/action-knowledge-queue";

export const RECONCILE_BATCH_LIMIT = 500;

type BackfillRow = { id: string; sourceType: ActionSourceType; status: ActionStatus; title: string; description: string };

export function planActionKnowledgeBackfill(rows: BackfillRow[]) {
  const excluded: Record<ActionKnowledgeExclusion, number> = { SOURCE: 0, STATUS: 0, QUALITY: 0 };
  const eligible: string[] = [];
  for (const row of rows) {
    const reason = getActionKnowledgeExclusion(row);
    if (reason) excluded[reason] += 1;
    else eligible.push(row.id);
  }
  return { eligible, excluded };
}

export async function findActionKnowledgeDrift(limit = RECONCILE_BATCH_LIMIT): Promise<string[]> {
  const missing = await prisma.action.findMany({
    where: {
      sourceType: { in: [...ACTION_KNOWLEDGE_SOURCE_TYPES] },
      status: { in: [...ACTION_KNOWLEDGE_STATUSES] },
      knowledgeEntry: { is: null },
    },
    select: { id: true, sourceType: true, status: true, title: true, description: true },
  });
  const missingIds = planActionKnowledgeBackfill(missing).eligible;

  const unindexed = env.OPENAI_API_KEY ? Prisma.sql`OR e."indexedAt" IS NULL` : Prisma.empty;
  const drifted = await prisma.$queryRaw<Array<{ actionId: string }>>(Prisma.sql`
    SELECT e."actionId"
    FROM "ActionKnowledgeEntry" e
    INNER JOIN "Action" a ON a."id" = e."actionId"
    WHERE a."updatedAt" > e."updatedAt"
      OR a."status"::text NOT IN (${Prisma.join([...ACTION_KNOWLEDGE_STATUSES])})
      OR a."sourceType"::text NOT IN (${Prisma.join([...ACTION_KNOWLEDGE_SOURCE_TYPES])})
      ${unindexed}
    LIMIT ${limit}
  `);

  return [...new Set([...missingIds, ...drifted.map((row) => row.actionId)])].slice(0, limit);
}

export async function reconcileActionKnowledge() {
  const ids = await findActionKnowledgeDrift();
  await enqueueActionKnowledgeSync(ids);
  return { enqueued: ids.length };
}
```

Nota: as ações elegíveis pela origem e pelo estado mas com texto fraco nunca têm entrada. Por isso são filtradas em memória pela qualidade, para não voltarem à fila todas as noites.

`jobs/scheduler.ts`: fora do ciclo por fábrica (é uma tarefa global), acrescentar:

```ts
await actionKnowledgeSyncQueue.upsertJobScheduler("action-knowledge-reconcile", {
  pattern: "0 3 * * *",
  tz: "UTC",
}, {
  name: "reconcile",
  data: { reconcile: true },
  opts: { attempts: 3, backoff: { type: "exponential", delay: 60_000 } },
});
```

`scripts/action-knowledge-backfill.ts` (segue o estilo de `scripts/leave-backfill.ts`; ler esse ficheiro primeiro):
- Sem argumentos: lê todas as ações (`id, sourceType, status, title, description`), aplica `planActionKnowledgeBackfill`, conta as entradas existentes e imprime:
  - total de ações;
  - elegíveis;
  - excluídas por motivo (origem, estado, qualidade);
  - entradas já existentes;
  - indexações estimadas (= elegíveis).

  No fim imprime "Dry-run: nothing was queued. Re-run with --apply."
- Com `--apply`: põe as elegíveis na fila com `actionKnowledgeSyncQueue.addBulk(buildActionKnowledgeJobs(batch))`, em lotes de 500, e imprime o total. Os erros da fila **propagam-se** (o script falha de forma visível).
- No fim, fechar as ligações: `await prisma.$disconnect()` e `await actionKnowledgeSyncQueue.close()`.

`DEPLOY.md`: nova secção "Medidas aplicadas na base de conhecimento (v.4.2)", depois da secção "Baixa e dias perdidos (v.4.1)", com:
1. a migração `20261207120000_add_action_knowledge_entry` (corre no deploy);
2. reiniciar o worker e correr o scheduler (nova fila e reconciliação às 03:00 UTC);
3. `$DC exec -T app npx tsx scripts/action-knowledge-backfill.ts` (modo de teste), rever as contagens e depois `... --apply`;
4. `OPENAI_API_KEY` definida. Sem ela, as medidas só têm pesquisa por texto.

- [ ] **Passo 4: Correr e confirmar que passa** — `npx vitest run tests/unit/action-knowledge-reconcile.test.ts`.

- [ ] **Passo 5: Modo de teste na BD local**

Com a BD local a correr: `npx tsx scripts/action-knowledge-backfill.ts`. Esperado: imprime as contagens e não põe nada na fila. Não correr `--apply`.

- [ ] **Passo 6: tsc e eslint** — 0 erros nos ficheiros tocados.

---

### Tarefa 5: Pesquisa e medidas aplicadas nas sugestões de IA

**Ficheiros:**
- Criar: `lib/services/action-knowledge-retrieval.ts`
- Modificar: `lib/action-suggestion-scoring.ts`, `lib/services/action-suggestion-service.ts`, `lib/action-suggestions-ui.ts`, `components/feature/action-suggestions-panel.tsx`
- Teste: `tests/unit/action-knowledge-retrieval.test.ts`; atualizar `tests/unit/action-suggestion-service.test.ts`, `tests/unit/action-suggestions-panel.test.ts`, `tests/unit/action-suggestion-scoring.test.ts`

**Interfaces:**
- Consome: tabela `ActionKnowledgeEntry` (Tarefa 1); `SIMILARITY_THRESHOLD` de `lib/services/incident-knowledge-retrieval.ts`; `createIncidentKnowledgeEmbeddings`; `sanitizeIncidentKnowledgeEmbeddingText`.
- Produz:
  - `type AppliedMeasureFilters = { plantId?: string; sourceType?: "COMMUNICATION" | "SMAT" | "MANUAL"; status?: "ONGOING" | "CLOSED" }`
  - `findSimilarActionKnowledge(input: { text: string; excludeActionIds?: string[]; filters?: AppliedMeasureFilters; limit: number; signal?: AbortSignal }): Promise<Array<{ actionId: string; similarity: number }>>`. Lança erro quando a indexação não está disponível.
  - `searchActionKnowledgeText(input: { query: string; excludeActionIds?: string[]; filters?: AppliedMeasureFilters; limit: number }): Promise<string[]>`
  - `type AppliedMeasure = { actionId; plantId; plantCode; plantName; actionCode: string | null; sourceType: ActionSourceType; status: ActionStatus; originLabel; measureText; closureText: string | null; contextText: string | null; areaName: string | null; workstationName: string | null; actionCreatedAt: Date; actionClosedAt: Date | null }`
  - `loadAppliedMeasures(actionIds: string[]): Promise<AppliedMeasure[]>`. Mantém a ordem dos ids.
  - `APPLIED_MEASURE_STATUS_WEIGHT = { CLOSED: 1, ONGOING: 0.8 }` em `lib/action-suggestion-scoring.ts`
  - `MeasureCandidate` passa a ter `recordId: string | null`, `sourceActionId?: string | null` e `sourceActionStatus?: ActionStatus | null`
  - `ActionSuggestionView.sources[]` ganha `appliedStatus: ActionStatus | null`

- [ ] **Passo 1: Testes que falham**

`tests/unit/action-knowledge-retrieval.test.ts` (mocks: `@/lib/prisma` com `$queryRaw`, `actionKnowledgeEntry.findMany`; `@/lib/services/incident-knowledge-index-service`):
1. `findSimilarActionKnowledge`:
   - filtra pelo limiar: uma linha com 0,34 é removida e uma com 0,5 fica;
   - devolve `[]` sem chamar a indexação quando o texto filtrado é vazio;
   - o SQL inclui a exclusão e os filtros quando são dados (verificar `strings.join("?")` e os `values`).
2. `searchActionKnowledgeText` divide a pesquisa em palavras com 3 ou mais caracteres e exige todas: `AND` de `content: { contains, mode: "insensitive" }`. Também aplica os filtros e a exclusão, e ordena por `actionClosedAt desc` e depois `updatedAt desc`.
3. `loadAppliedMeasures` devolve na ordem dos ids pedidos e inclui o código e o nome da fábrica.

Em `tests/unit/action-suggestion-service.test.ts` (ler os mocks existentes e acrescentar o mock de `@/lib/services/action-knowledge-retrieval`):
1. Uma medida aplicada semelhante (similaridade 0,6, `CLOSED`) entra nos candidatos com `score = scoreCandidate({ similarity: 0.6, causeMatch: false }) * 1`; uma `ONGOING` igual fica com o fator 0,8.
2. As ações do próprio caso (comunicação: `action.findMany({ where: { communicationId } })`; S-EWO: `sewoId` direto ou ligado) são passadas em `excludeActionIds`.
3. A fonte gravada tem `sourceActionId`, `sourceActionStatus`, `incidentKnowledgeActionId: null`, `incidentKnowledgeRecordId: null` e `sourceCode` igual ao código da ação.
4. Se `findSimilarActionKnowledge` lançar erro, o aviso é `SEMANTIC_UNAVAILABLE` e as sugestões da base de conhecimento continuam.

Em `tests/unit/action-suggestions-panel.test.ts`: uma fonte com `appliedStatus: "CLOSED"` mostra "Medida aplicada (fechada)" em PT e "Applied measure (closed)" em EN.

- [ ] **Passo 2: Correr e confirmar que falham.**

- [ ] **Passo 3: Implementar `lib/services/action-knowledge-retrieval.ts`**

```ts
import { Prisma, type ActionSourceType, type ActionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createIncidentKnowledgeEmbeddings } from "@/lib/services/incident-knowledge-index-service";
import { sanitizeIncidentKnowledgeEmbeddingText } from "@/lib/services/incident-knowledge-privacy";
import { SIMILARITY_THRESHOLD } from "@/lib/services/incident-knowledge-retrieval";

export type AppliedMeasureFilters = {
  plantId?: string;
  sourceType?: "COMMUNICATION" | "SMAT" | "MANUAL";
  status?: "ONGOING" | "CLOSED";
};

function sqlFilters(filters: AppliedMeasureFilters | undefined, excludeActionIds: string[] | undefined) {
  const parts: Prisma.Sql[] = [];
  if (filters?.plantId) parts.push(Prisma.sql`AND e."plantId" = ${filters.plantId}`);
  if (filters?.sourceType) parts.push(Prisma.sql`AND e."sourceType"::text = ${filters.sourceType}`);
  if (filters?.status) parts.push(Prisma.sql`AND e."status"::text = ${filters.status}`);
  if (excludeActionIds?.length) parts.push(Prisma.sql`AND e."actionId" NOT IN (${Prisma.join(excludeActionIds)})`);
  return parts.length ? Prisma.join(parts, " ") : Prisma.empty;
}

/** Semantic search over applied measures of every plant. Throws when embeddings are unavailable. */
export async function findSimilarActionKnowledge(input: {
  text: string;
  excludeActionIds?: string[];
  filters?: AppliedMeasureFilters;
  limit: number;
  signal?: AbortSignal;
}): Promise<Array<{ actionId: string; similarity: number }>> {
  const safeText = sanitizeIncidentKnowledgeEmbeddingText(input.text)?.slice(0, 2_000);
  if (!safeText) return [];
  const [queryVector] = await createIncidentKnowledgeEmbeddings([safeText], input.signal);
  const vector = `[${queryVector.join(",")}]`;
  const rows = await prisma.$queryRaw<Array<{ actionId: string; similarity: number }>>(Prisma.sql`
    SELECT e."actionId" AS "actionId", (1 - (e."embedding" <=> ${vector}::vector))::float8 AS "similarity"
    FROM "ActionKnowledgeEntry" e
    WHERE e."embedding" IS NOT NULL
      ${sqlFilters(input.filters, input.excludeActionIds)}
    ORDER BY e."embedding" <=> ${vector}::vector
    LIMIT ${input.limit}
  `);
  return rows.filter((row) => row.similarity >= SIMILARITY_THRESHOLD);
}

/** Text fallback when semantic search is unavailable: every word (3+ chars) must appear. */
export async function searchActionKnowledgeText(input: {
  query: string;
  excludeActionIds?: string[];
  filters?: AppliedMeasureFilters;
  limit: number;
}): Promise<string[]> {
  const words = input.query.split(/\s+/).map((word) => word.trim()).filter((word) => word.length >= 3).slice(0, 8);
  if (!words.length) return [];
  const rows = await prisma.actionKnowledgeEntry.findMany({
    where: {
      AND: words.map((word) => ({ content: { contains: word, mode: "insensitive" as const } })),
      ...(input.filters?.plantId ? { plantId: input.filters.plantId } : {}),
      ...(input.filters?.sourceType ? { sourceType: input.filters.sourceType } : {}),
      ...(input.filters?.status ? { status: input.filters.status } : {}),
      ...(input.excludeActionIds?.length ? { actionId: { notIn: input.excludeActionIds } } : {}),
    },
    orderBy: [{ actionClosedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    take: input.limit,
    select: { actionId: true },
  });
  return rows.map((row) => row.actionId);
}

export type AppliedMeasure = {
  actionId: string;
  plantId: string;
  plantCode: string;
  plantName: string;
  actionCode: string | null;
  sourceType: ActionSourceType;
  status: ActionStatus;
  originLabel: string;
  measureText: string;
  closureText: string | null;
  contextText: string | null;
  areaName: string | null;
  workstationName: string | null;
  actionCreatedAt: Date;
  actionClosedAt: Date | null;
};

export async function loadAppliedMeasures(actionIds: string[]): Promise<AppliedMeasure[]> {
  if (!actionIds.length) return [];
  const rows = await prisma.actionKnowledgeEntry.findMany({
    where: { actionId: { in: actionIds } },
    select: {
      actionId: true, plantId: true, actionCode: true, sourceType: true, status: true, originLabel: true,
      measureText: true, closureText: true, contextText: true, areaName: true, workstationName: true,
      actionCreatedAt: true, actionClosedAt: true,
      plant: { select: { code: true, name: true } },
    },
  });
  const byId = new Map(rows.map((row) => [row.actionId, row]));
  return actionIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { plant, ...rest } = row;
    return [{ ...rest, plantCode: plant.code, plantName: plant.name }];
  });
}
```

`lib/action-suggestion-scoring.ts`:
- acrescentar `export const APPLIED_MEASURE_STATUS_WEIGHT = { CLOSED: 1, ONGOING: 0.8 } as const;`
- em `MeasureCandidate`, mudar `recordId` para `string | null` (comentário: `IncidentKnowledgeRecord.id; null for applied measures`) e acrescentar `sourceActionId?: string | null;` e `sourceActionStatus?: ActionStatus | null;`. Importar `ActionStatus` como tipo de `@prisma/client`.

`lib/services/action-suggestion-service.ts`:
- `CaseContext` ganha `caseActionIds: string[]`.
- Em `loadCaseContext`:
  - para um S-EWO: `prisma.action.findMany({ where: { OR: [{ sewoId: sewo.id }, { sewoLinks: { some: { sewoId: sewo.id } } }] }, select: { id: true } })`. Confirmar no schema o nome do campo em `SEWOActionLink`;
  - para uma comunicação: `prisma.action.findMany({ where: { communicationId: communication.id }, select: { id: true } })`.
- Em `collectCandidates`, depois dos candidatos da base de conhecimento:

```ts
let appliedHits: Array<{ actionId: string; similarity: number }> = [];
try {
  appliedHits = await findSimilarActionKnowledge({ text: context.summary, excludeActionIds: context.caseActionIds, limit: RETRIEVAL_LIMIT });
} catch (error) {
  logger.warn({ err: error }, "action_suggestion_applied_measure_search_failed");
  notice = "SEMANTIC_UNAVAILABLE";
}
const appliedSimilarity = new Map(appliedHits.map((hit) => [hit.actionId, hit.similarity]));
const appliedMeasures = await loadAppliedMeasures(appliedHits.map((hit) => hit.actionId));
const appliedCandidates: MeasureCandidate[] = appliedMeasures.map((measure) => {
  const similarity = appliedSimilarity.get(measure.actionId) ?? 0;
  const weight = measure.status === "CLOSED" ? APPLIED_MEASURE_STATUS_WEIGHT.CLOSED : APPLIED_MEASURE_STATUS_WEIGHT.ONGOING;
  return {
    id: `applied-${measure.actionId}`,
    recordId: null,
    measure: measure.measureText,
    actionType: null,
    sourcePlantId: measure.plantId,
    sourcePlantName: measure.plantName,
    sourceCode: measure.actionCode,
    similarity,
    matchedCauseCode: null,
    score: Number((scoreCandidate({ similarity, causeMatch: false }) * weight).toFixed(4)),
    sourceActionId: measure.actionId,
    sourceActionStatus: measure.status,
  };
});
return { ranked: rankMeasureCandidates([...candidates, ...appliedCandidates], MAX_CANDIDATES_FOR_DRAFT), notice };
```

- Na criação das fontes:
  - `incidentKnowledgeRecordId: source.recordId`;
  - `incidentKnowledgeActionId: source.sourceActionId ? null : source.id`;
  - `sourceActionId: source.sourceActionId ?? null`;
  - `sourceActionStatus: source.sourceActionStatus ?? null`.
- `SUGGESTION_SELECT.sources` seleciona também `sourceActionStatus`, e `toView` devolve `appliedStatus: source.sourceActionStatus ?? null`. Acrescentar `appliedStatus: ActionStatus | null` ao tipo `ActionSuggestionView`.
- Se o redator (`action-suggestion-drafter.ts`) recebe os candidatos, confirmar que um `recordId` nulo não parte nada.

`lib/action-suggestions-ui.ts`: em cada língua presente no ficheiro, acrescentar:
- `appliedMeasure`: "Medida aplicada" / "Applied measure";
- `appliedStatus: { ONGOING, CLOSED }`: "em curso" / "fechada" e "ongoing" / "closed";
- outras línguas usam o inglês, se o ficheiro tiver um mecanismo de recurso; senão, traduzir.

`components/feature/action-suggestions-panel.tsx` (linha ~113): quando `source.appliedStatus` existe, o prefixo passa a ser `` `${ui.appliedMeasure} (${ui.appliedStatus[source.appliedStatus]})` `` antes de fábrica e código:

```tsx
{ui.basedOn}: {[
  source.appliedStatus ? `${ui.appliedMeasure} (${ui.appliedStatus[source.appliedStatus]})` : null,
  source.sourcePlantName || (source.appliedStatus ? null : ui.historicalReport),
  source.sourceCode,
].filter(Boolean).join(" · ")}
```

`appliedStatus` aqui só pode ser `ONGOING` ou `CLOSED`. Tipar `appliedStatus` no mapa de UI como `Record<"ONGOING" | "CLOSED", string>` e fazer o cast necessário.

- [ ] **Passo 4: Correr os testes**

`npx vitest run tests/unit/action-knowledge-retrieval.test.ts tests/unit/action-suggestion-service.test.ts tests/unit/action-suggestions-panel.test.ts tests/unit/action-suggestion-scoring.test.ts tests/unit/action-suggestions-routes.test.ts tests/unit/action-suggestion-drafter.test.ts` — Esperado: PASS.

- [ ] **Passo 5: tsc e eslint** — 0 erros nos ficheiros tocados.

---

### Tarefa 6: Ferramenta do assistente `find_applied_measures`

**Ficheiros:**
- Criar: `lib/agent/tools/applied-measures.ts`
- Modificar: `lib/agent/agent.ts`
- Teste: `tests/unit/agent-applied-measures-tool.test.ts`

**Interfaces:**
- Consome: `findSimilarActionKnowledge`, `searchActionKnowledgeText`, `loadAppliedMeasures`, `AppliedMeasureFilters` (Tarefa 5); `runAgentTool`, `AgentToolUserError`, `type AgentToolContext` de `@/lib/agent/permissions`; `isStandalonePersonName`, `sanitizeIncidentKnowledgeEmbeddingText` de `@/lib/services/incident-knowledge-privacy`.
- Produz: `createAppliedMeasureTools(ctx: AgentToolContext)`, que devolve um array com a ferramenta `find_applied_measures`.

- [ ] **Passo 1: Testes que falham** — `tests/unit/agent-applied-measures-tool.test.ts`

Seguir o padrão de `tests/unit/agent-incident-knowledge-tools.test.ts` (ler primeiro: como constrói o `ctx`, como invoca uma ferramenta e como trata `runAgentTool`). Mockar `@/lib/services/action-knowledge-retrieval` e `@/lib/prisma` (`plant.findUnique`). Casos:
1. N0, N1 e N3 obtêm resultados; N2, N4 e N5 são recusados (como `runAgentTool` recusa nos outros testes).
2. A pesquisa semântica é usada primeiro. Se lançar erro, usa `searchActionKnowledgeText` e devolve `semanticUnavailable: true`.
3. Os filtros `plantCode` (convertido em `plantId`; um código desconhecido dá erro de utilizador "Unknown plant code."), `origin` e `status` chegam às funções de pesquisa.
4. `limit` acima de 10 é rejeitado pelo schema; por defeito é 5.
5. Uma pesquisa que é só um nome de pessoa ("Maria Lopes") não pesquisa e devolve o aviso de privacidade.
6. `actionUrl`:
   - é `/app/<plantCode>/actions/<actionId>` para N0 e N1;
   - para N3, aparece só para as fábricas em `ctx.session.user.plantRoles`;
   - nos restantes casos é `null`.
7. O resultado inclui `disclaimer` a dizer que são medidas aplicadas, sem causas-raiz confirmadas.

- [ ] **Passo 2: Correr e confirmar que falham.**

- [ ] **Passo 3: Implementar `lib/agent/tools/applied-measures.ts`**

```ts
import { RoleCode } from "@prisma/client";
import { tool } from "@openai/agents";
import { z } from "zod";
import { AgentToolUserError, type AgentToolContext, runAgentTool } from "@/lib/agent/permissions";
import { prisma } from "@/lib/prisma";
import {
  findSimilarActionKnowledge,
  loadAppliedMeasures,
  searchActionKnowledgeText,
  type AppliedMeasureFilters,
} from "@/lib/services/action-knowledge-retrieval";
import { isStandalonePersonName, sanitizeIncidentKnowledgeEmbeddingText } from "@/lib/services/incident-knowledge-privacy";

const APPLIED_MEASURE_ROLES = [RoleCode.N0_ADMIN, RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY] as const;
const DISCLAIMER = "These are measures already applied in the group (closed or ongoing actions), not investigations: they have no confirmed root causes.";

const appliedMeasuresInput = z.object({
  query: z.string().trim().min(2).max(240),
  plantCode: z.string().trim().min(1).max(40).optional(),
  origin: z.enum(["COMMUNICATION", "SMAT", "MANUAL"]).optional(),
  status: z.enum(["ONGOING", "CLOSED"]).optional(),
  limit: z.number().int().min(1).max(10).optional(),
});

function canOpenPlant(ctx: AgentToolContext, plantCode: string) {
  if (ctx.role === RoleCode.N0_ADMIN || ctx.role === RoleCode.N1_CORPORATE) return true;
  return ctx.session.user.plantRoles.some((entry) => entry.plantCode === plantCode);
}

export function createAppliedMeasureTools(ctx: AgentToolContext) {
  return [
    tool({
      name: "find_applied_measures",
      description: "Find measures already applied anywhere in the group (ongoing or closed actions from safety communications, SMAT audits and manual actions) that are similar to a problem. These are not investigations and have no confirmed root causes; always include the source plant and status.",
      parameters: appliedMeasuresInput,
      execute: async (input) => runAgentTool({
        ctx,
        toolName: "find_applied_measures",
        toolInput: { queryLength: input.query.length, plantCode: input.plantCode ?? null, origin: input.origin ?? null, status: input.status ?? null, limit: input.limit ?? null },
        allowedRoles: APPLIED_MEASURE_ROLES,
        run: async () => {
          if (isStandalonePersonName(input.query)) {
            return { results: [], semanticUnavailable: false, notice: "Search by a standalone personal name was skipped for privacy. Describe the problem instead.", disclaimer: DISCLAIMER };
          }
          const filters: AppliedMeasureFilters = { sourceType: input.origin, status: input.status };
          if (input.plantCode) {
            const plant = await prisma.plant.findUnique({ where: { code: input.plantCode }, select: { id: true } });
            if (!plant) throw new AgentToolUserError("Unknown plant code.");
            filters.plantId = plant.id;
          }
          const limit = input.limit ?? 5;
          const query = sanitizeIncidentKnowledgeEmbeddingText(input.query) ?? "";
          let semanticUnavailable = false;
          let actionIds: string[] = [];
          try {
            actionIds = (await findSimilarActionKnowledge({ text: query, filters, limit })).map((hit) => hit.actionId);
          } catch {
            semanticUnavailable = true;
            actionIds = await searchActionKnowledgeText({ query, filters, limit });
          }
          const measures = await loadAppliedMeasures(actionIds);
          return {
            results: measures.map((measure) => ({
              measure: measure.measureText,
              closure: measure.closureText,
              origin: measure.originLabel,
              context: measure.contextText,
              area: measure.areaName,
              workstation: measure.workstationName,
              plantCode: measure.plantCode,
              plantName: measure.plantName,
              status: measure.status,
              actionCode: measure.actionCode,
              createdAt: measure.actionCreatedAt.toISOString().slice(0, 10),
              closedAt: measure.actionClosedAt?.toISOString().slice(0, 10) ?? null,
              actionUrl: canOpenPlant(ctx, measure.plantCode) ? `/app/${measure.plantCode}/actions/${measure.actionId}` : null,
            })),
            semanticUnavailable,
            notice: null,
            disclaimer: DISCLAIMER,
          };
        },
      }),
    }),
  ];
}
```

Confirmar a assinatura real de `runAgentTool` e de `allowedRoles` em `lib/agent/permissions.ts`, e o nome do campo `plantCode` em `SessionPlantRole`. Ajustar se for diferente.

`lib/agent/agent.ts` (linha ~52): `...(INCIDENT_KNOWLEDGE_AGENT_ROLES.has(ctx.role) ? [...createIncidentKnowledgeTools(ctx), ...createAppliedMeasureTools(ctx)] : [])`. Confirmar que `INCIDENT_KNOWLEDGE_AGENT_ROLES` inclui o N3. Se não incluir, registar a nova ferramenta com a sua própria condição N0/N1/N3.

Se existir uma lista de ferramentas ou intents usada pelo assistente simulado da demo (`lib/agent/intents.ts`, mock agent), não é obrigatório mexer. Registar no relatório se houver um sítio óbvio.

- [ ] **Passo 4: Correr os testes**

`npx vitest run tests/unit/agent-applied-measures-tool.test.ts tests/unit/agent-incident-knowledge-tools.test.ts` e os testes do agente existentes (`npx vitest run tests/unit/agent-*`). Esperado: PASS. As 2 falhas de `agent-mock-agent.test.ts` já existiam na baseline e mantêm-se iguais.

- [ ] **Passo 5: tsc e eslint** — 0 erros nos ficheiros tocados.

---

## Verificação final (controlador)

- Suite completa: `npx vitest run`. As falhas devem ser as mesmas 23 da baseline, nenhuma nova.
- tsc gate: 0 erros em ficheiros não-teste.
- eslint em todos os ficheiros tocados: 0 erros.
- Modo de teste do backfill na BD local, com as contagens anotadas no relatório final.
