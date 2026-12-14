import { RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  plants: vi.fn(),
  storagePlant: vi.fn(),
  documentLookup: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/options", () => ({ authOptions: {} }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
vi.mock("@/lib/server-ui-language", () => ({ getServerUiLocale: vi.fn(async () => "pt") }));
vi.mock("@/components/feature/incident-knowledge-workspace", () => ({ IncidentKnowledgeWorkspace: () => null }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    plant: { findMany: mocks.plants, findFirst: mocks.storagePlant },
    incidentKnowledgeDocument: { findFirst: mocks.documentLookup },
  },
}));

import CorporateIncidentKnowledgePage from "@/app/(secure)/app/corporate/knowledge-base/page";

function signIn(role: RoleCode) {
  const global = role === RoleCode.N0_ADMIN || role === RoleCode.N1_CORPORATE;
  mocks.session.mockResolvedValue({
    user: { language: "pt", plantRoles: [{ role, plantId: global ? null : "plant-1", plantCode: global ? null : "pl01" }] },
  });
}

async function renderPage(documentId?: string) {
  const element = await CorporateIncidentKnowledgePage({ searchParams: Promise.resolve(documentId ? { documentId } : {}) });
  // The page wraps the workspace in its <main> landmark.
  expect(element.type).toBe("main");
  return element.props.children.props as { canManage: boolean; canViewOriginal: boolean; plants: unknown[]; initialDocumentPlantCode: string };
}

describe("Knowledge Base page access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.plants.mockResolvedValue([{ code: "pl01", name: "Plant One" }, { code: "pl02", name: "Plant Two" }]);
    mocks.storagePlant.mockResolvedValue({ code: "pl01" });
    mocks.documentLookup.mockResolvedValue({ plant: { code: "pl02" } });
  });

  it("keeps the full workspace for N0", async () => {
    signIn(RoleCode.N0_ADMIN);
    const props = await renderPage("doc-1");

    expect(props).toMatchObject({ canManage: true, canViewOriginal: true, initialDocumentPlantCode: "pl02" });
    expect(mocks.documentLookup).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "doc-1" } }));
  });

  it("opens a read-only workspace with original PDFs for N1", async () => {
    signIn(RoleCode.N1_CORPORATE);
    const props = await renderPage();

    expect(props).toMatchObject({ canManage: false, canViewOriginal: true });
    expect(props.plants).toHaveLength(2);
  });

  it("opens a group-wide read-only workspace without original PDFs for N3", async () => {
    signIn(RoleCode.N3_SAFETY);
    const props = await renderPage("doc-1");

    expect(props).toMatchObject({ canManage: false, canViewOriginal: false });
    // N3 sees the list of every plant in the group, not only its own.
    expect(props.plants).toHaveLength(2);
    expect(mocks.documentLookup).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "doc-1", archivedAt: null, reviewStatus: "APPROVED" },
    }));
  });

  it.each([RoleCode.N2_PLANT_MANAGER, RoleCode.N4_SUPERVISOR, RoleCode.N5_OPERATOR, RoleCode.N6_HR])("redirects %s away from the Knowledge Base", async (role) => {
    signIn(role);
    await expect(renderPage()).rejects.toThrow("redirect:/app/corporate");
    expect(mocks.plants).not.toHaveBeenCalled();
  });
});
