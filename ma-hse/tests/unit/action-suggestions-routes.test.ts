import { RoleCode } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const guardsMock = vi.hoisted(() => ({ requirePlantAccess: vi.fn() }));
const plantMock = vi.hoisted(() => ({ findPlantByCode: vi.fn() }));
const localeMock = vi.hoisted(() => ({ getServerUiLocale: vi.fn() }));
const serviceMock = vi.hoisted(() => ({
  generateActionSuggestions: vi.fn(),
  listActionSuggestions: vi.fn(),
  decideActionSuggestion: vi.fn(),
}));

vi.mock("@/lib/rbac/guards", () => guardsMock);
vi.mock("@/lib/plant", () => plantMock);
vi.mock("@/lib/server-ui-language", () => localeMock);
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/lib/services/action-suggestion-service", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/services/action-suggestion-service")>();
  return { ...original, ...serviceMock };
});

import { GET, POST } from "@/app/api/plants/[plantCode]/action-suggestions/route";
import { POST as DECIDE } from "@/app/api/plants/[plantCode]/action-suggestions/[id]/decision/route";
import { ActionSuggestionError } from "@/lib/services/action-suggestion-service";

const SEWO_ID = "33333333-3333-4333-8333-333333333333";
const params = { params: Promise.resolve({ plantCode: "pl01" }) };

beforeEach(() => {
  guardsMock.requirePlantAccess.mockResolvedValue({ session: { user: { id: "user-1", language: "en" } }, role: RoleCode.N3_SAFETY });
  plantMock.findPlantByCode.mockResolvedValue({ id: "plant-1", defaultLanguage: "pt" });
  localeMock.getServerUiLocale.mockResolvedValue("en");
});
afterEach(() => vi.clearAllMocks());

describe("action suggestion routes", () => {
  it("restricts access to N1–N4", async () => {
    serviceMock.listActionSuggestions.mockResolvedValue([]);
    await GET(new Request(`http://x/api/plants/pl01/action-suggestions?sewoId=${SEWO_ID}`), params);
    expect(guardsMock.requirePlantAccess).toHaveBeenCalledWith("pl01", [
      RoleCode.N1_CORPORATE, RoleCode.N2_PLANT_MANAGER, RoleCode.N3_SAFETY, RoleCode.N4_SUPERVISOR,
    ]);
  });

  it("lists suggestions for exactly one target", async () => {
    serviceMock.listActionSuggestions.mockResolvedValue([{ id: "sug-1" }]);
    const response = await GET(new Request(`http://x/api/plants/pl01/action-suggestions?sewoId=${SEWO_ID}`), params);
    expect(await response.json()).toEqual({ ok: true, data: [{ id: "sug-1" }] });
    expect(serviceMock.listActionSuggestions).toHaveBeenCalledWith({ plantId: "plant-1", target: { sewoId: SEWO_ID } });

    const invalid = await GET(new Request("http://x/api/plants/pl01/action-suggestions"), params);
    expect(invalid.status).toBe(422);
  });

  it("returns a generic 500 and logs when listing fails", async () => {
    const { logger } = await import("@/lib/logger");
    serviceMock.listActionSuggestions.mockRejectedValue(new Error("db down"));
    const response = await GET(new Request(`http://x/api/plants/pl01/action-suggestions?sewoId=${SEWO_ID}`), params);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ ok: false, errorCode: "ACTION_SUGGESTIONS_FAILED" });
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ plantCode: "pl01" }), "action_suggestions_list_failed");
  });

  it("generates in the viewer's language", async () => {
    serviceMock.generateActionSuggestions.mockResolvedValue({ suggestions: [], notice: "NO_SIMILAR_CASES" });
    const response = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ sewoId: SEWO_ID }) }), params);
    expect(response.status).toBe(200);
    expect(serviceMock.generateActionSuggestions).toHaveBeenCalledWith(expect.objectContaining({
      plantId: "plant-1", actorUserId: "user-1", locale: "en", target: { sewoId: SEWO_ID },
    }));
  });

  it("maps service errors to HTTP statuses", async () => {
    serviceMock.decideActionSuggestion.mockRejectedValue(new ActionSuggestionError("NOT_PENDING", "decided"));
    const response = await DECIDE(
      new Request("http://x", { method: "POST", body: JSON.stringify({ decision: "REJECT", reason: "Already done" }) }),
      { params: Promise.resolve({ plantCode: "pl01", id: "sug-1" }) },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false, errorCode: "NOT_PENDING" });
  });
});
