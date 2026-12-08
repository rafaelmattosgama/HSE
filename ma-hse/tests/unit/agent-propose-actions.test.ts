import { RoleCode } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentToolContext } from "@/lib/agent/permissions";

const prismaMock = vi.hoisted(() => ({ prisma: { sEWO: { findFirst: vi.fn() }, communication: { findFirst: vi.fn() } } }));
const serviceMock = vi.hoisted(() => ({ generateActionSuggestions: vi.fn() }));

vi.mock("@/lib/prisma", () => prismaMock);
vi.mock("@/lib/audit", () => ({ writeAuditLog: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/services/action-suggestion-service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/services/action-suggestion-service")>();
  return { ...original, ...serviceMock };
});

import { createActionSuggestionTools } from "@/lib/agent/tools/action-suggestions";

function ctx(role: RoleCode = RoleCode.N3_SAFETY): AgentToolContext {
  return {
    session: { user: { id: "user-1", name: "U", email: "u@x", image: null, language: "pt", mustChangePassword: false, plantRoles: [{ plantId: "plant-1", plantCode: "pl01", role }] }, expires: "2099-01-01T00:00:00.000Z" },
    userId: "user-1", plantId: "plant-1", plantCode: "pl01", role,
  } as AgentToolContext;
}

function tool(context: AgentToolContext) {
  return createActionSuggestionTools(context)[0] as unknown as { name: string; invoke: (d: unknown, i: string) => Promise<{ ok: boolean; data?: Record<string, unknown> }> };
}

afterEach(() => vi.clearAllMocks());

describe("propose_actions agent tool", () => {
  it("resolves an S-EWO by code in the current plant and returns sourced proposals with the page link", async () => {
    prismaMock.prisma.sEWO.findFirst.mockResolvedValue({ id: "sewo-1" });
    serviceMock.generateActionSuggestions.mockResolvedValue({
      notice: null,
      suggestions: [{ id: "sug-1", title: "Install guard", description: "Fit a guard.", category: "CORRECTIVE", rationale: "Worked.", status: "PENDING", sources: [{ sourceCode: "S-9", sourcePlantName: "Plant 2", measureText: "Guard", similarity: 0.8, matchedCause: true, appliedStatus: "ONGOING" }] }],
    });

    const result = await tool(ctx()).invoke(null, JSON.stringify({ sewoId: "S-2026-1" }));

    expect(tool(ctx()).name).toBe("propose_actions");
    expect(prismaMock.prisma.sEWO.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ plantId: "plant-1", OR: [{ id: "S-2026-1" }, { codigoSewo: "S-2026-1" }] }),
    }));
    expect(serviceMock.generateActionSuggestions).toHaveBeenCalledWith(expect.objectContaining({
      plantId: "plant-1", actorUserId: "user-1", target: { sewoId: "sewo-1" }, trigger: "AGENT",
    }));
    expect(result).toMatchObject({ ok: true, data: { pageUrl: "/app/pl01/sewo?sewoId=sewo-1", suggestions: [{ title: "Install guard", sources: [{ code: "S-9", plant: "Plant 2", sameCause: true, appliedStatus: "ONGOING" }] }] } });
  });

  it("is not available to N5", async () => {
    const result = await tool(ctx(RoleCode.N5_OPERATOR)).invoke(null, JSON.stringify({ sewoId: "S-2026-1" }));
    expect(result).toMatchObject({ ok: false });
    expect(serviceMock.generateActionSuggestions).not.toHaveBeenCalled();
  });
});
