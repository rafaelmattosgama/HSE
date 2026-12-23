import { RoleCode } from "@prisma/client";
import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getStaticN0MasterDataUi } from "@/lib/master-data-ui";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  recipients: vi.fn(),
  qrState: vi.fn(),
  ensureDefaults: vi.fn(async () => {}),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  db: Object.fromEntries([
    "alertRule", "area", "workstation", "equipment", "employeeDirectory", "unsafeActType", "unsafeConditionType", "nearMissType", "injuryType", "competenceType", "plantTrainingTopic", "userPlantRole", "reportRecipientList",
  ].map(name => [name, { findMany: vi.fn(async () => []) }])),
}));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), redirect: mocks.redirect }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth/options", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { ...mocks.db, systemParameter: { findUnique: async () => null } } }));
vi.mock("@/lib/plant", () => ({ findPlantByCode: async (code: string) => ({ id: `id-${code}`, code, defaultLanguage: "pt" }) }));
vi.mock("@/lib/server-ui-language", () => ({ getServerUiLocale: async () => "pt" }));
vi.mock("@/lib/services/master-data-ui-localization", () => ({ getLocalizedN0MasterDataUi: async () => getStaticN0MasterDataUi("pt") }));
vi.mock("@/lib/services/master-data-translation-service", () => ({ localizeMasterDataRows: async (_type: unknown, rows: unknown[]) => rows }));
vi.mock("@/lib/services/near-miss-type-service", () => ({ ensureDefaultNearMissTypes: mocks.ensureDefaults }));
vi.mock("@/lib/services/unsafe-act-type-service", () => ({ ensureDefaultUnsafeActTypes: mocks.ensureDefaults }));
vi.mock("@/lib/services/unsafe-condition-type-service", () => ({ ensureDefaultUnsafeConditionTypes: mocks.ensureDefaults }));
vi.mock("@/lib/services/parameter-service", () => ({ getPlantRepeatabilityAlertConfig: async () => ({}), getPlantSafetyDaysConfig: async () => ({}) }));
vi.mock("@/lib/services/role-module-service", () => ({ getPlantRoleModuleSettings: async () => ({ authorized: {}, roles: {} }) }));
vi.mock("@/lib/services/safety-communication-alert-service", () => ({ SafetyCommunicationAlertService: { listRecipients: async () => [], listRecipientOptions: async () => ({ users: [], departments: [] }) } }));
vi.mock("@/lib/services/sewo-recipient-service", () => ({ listSewoReportRecipients: mocks.recipients, SEWO_REPORT_RECIPIENT_LANGUAGE_OPTIONS: ["pt", "en"] }));
vi.mock("@/lib/services/plant-qr-service", () => ({ getPlantQrState: mocks.qrState }));

import AdminPage from "@/app/(secure)/app/[plant]/admin/page";
import { SewoRecipientListManager } from "@/components/feature/sewo-recipient-list-manager";
import { RoleModuleManager } from "@/components/feature/role-module-manager";
import { QrTokenManager } from "@/components/feature/qr-token-manager";

const NO_QR_STATE = { REPORT: { type: "REPORT", active: false, createdAt: null, token: null, replacementAllowed: false }, KIOSK: { type: "KIOSK", active: false, createdAt: null, token: null, replacementAllowed: false } };

function recipientEditors(node: ReactNode): Array<{ plantCode: string; initialRecipients: unknown[] }> {
  if (Array.isArray(node)) return node.flatMap(recipientEditors);
  if (!isValidElement<{ children?: ReactNode; plantCode: string; initialRecipients: unknown[] }>(node)) return [];
  return node.type === SewoRecipientListManager ? [node.props] : recipientEditors(node.props.children);
}

function roleModuleEditors(node: ReactNode): Array<{ plantCode: string }> {
  if (Array.isArray(node)) return node.flatMap(roleModuleEditors);
  if (!isValidElement<{ children?: ReactNode; plantCode: string }>(node)) return [];
  return node.type === RoleModuleManager ? [node.props] : roleModuleEditors(node.props.children);
}

function qrCards(node: ReactNode): Array<{ initialState: unknown }> {
  if (Array.isArray(node)) return node.flatMap(qrCards);
  if (!isValidElement<{ children?: ReactNode; initialState: unknown }>(node)) return [];
  return node.type === QrTokenManager ? [node.props] : qrCards(node.props.children);
}

function expectUniqueSiblingKeys(node: ReactNode) {
  if (Array.isArray(node)) {
    const keys = node.filter(isValidElement).map(element => element.key).filter(key => key !== null);
    expect(new Set(keys).size).toBe(keys.length);
    node.forEach(expectUniqueSiblingKeys);
  } else if (isValidElement<{ children?: ReactNode }>(node)) {
    expectUniqueSiblingKeys(node.props.children);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.qrState.mockResolvedValue(NO_QR_STATE);
  mocks.recipients.mockResolvedValue([{ id: "recipient-1", email: "person@example.com", name: "Person", language: "pt" }]);
});

describe("plant admin recipient visibility", () => {
  it.each([RoleCode.N4_SUPERVISOR, RoleCode.N5_OPERATOR, RoleCode.N6_HR])("sends %s to the plant safety dashboard before loading anything", async role => {
    mocks.session.mockResolvedValue({ user: { language: "pt", plantRoles: [{ plantCode: "maap", role }] } });
    await expect(AdminPage({ params: Promise.resolve({ plant: "maap" }) })).rejects.toThrow("REDIRECT:/app/maap/dashboards");
    expect(mocks.ensureDefaults).not.toHaveBeenCalled();
    expect(mocks.qrState).not.toHaveBeenCalled();
    expect(mocks.recipients).not.toHaveBeenCalled();
    expect(mocks.db.area.findMany).not.toHaveBeenCalled();
  });

  it("sends a safety manager of another plant to this plant's safety dashboard", async () => {
    mocks.session.mockResolvedValue({ user: { language: "pt", plantRoles: [{ plantCode: "pl01", role: RoleCode.N3_SAFETY }] } });
    await expect(AdminPage({ params: Promise.resolve({ plant: "maap" }) })).rejects.toThrow("REDIRECT:/app/maap/dashboards");
    expect(mocks.ensureDefaults).not.toHaveBeenCalled();
  });

  it.each([RoleCode.N1_CORPORATE, RoleCode.N2_PLANT_MANAGER, RoleCode.N3_SAFETY])("does not render or load recipient lists for %s", async role => {
    mocks.session.mockResolvedValue({ user: { language: "pt", plantRoles: [{ plantCode: "maap", role }] } });
    const page = await AdminPage({ params: Promise.resolve({ plant: "maap" }) });
    expectUniqueSiblingKeys(page);
    expect(recipientEditors(page)).toEqual([]);
    expect(mocks.recipients).not.toHaveBeenCalled();
    expect(mocks.db.reportRecipientList.findMany).not.toHaveBeenCalled();
    if (role === RoleCode.N3_SAFETY) {
      expect(roleModuleEditors(page)).toEqual([expect.objectContaining({ plantCode: "maap" })]);
    } else {
      expect(roleModuleEditors(page)).toEqual([]);
    }
  });

  it.each(["maap", "pl01"])("renders the editable list for N0 in plant %s", async plant => {
    mocks.session.mockResolvedValue({ user: { language: "pt", plantRoles: [{ plantCode: null, role: RoleCode.N0_ADMIN }] } });
    const page = await AdminPage({ params: Promise.resolve({ plant }) });
    expectUniqueSiblingKeys(page);
    expect(recipientEditors(page)).toEqual([expect.objectContaining({ plantCode: plant, initialRecipients: [expect.objectContaining({ email: "person@example.com" })] })]);
    expect(mocks.recipients).toHaveBeenCalledWith(`id-${plant}`);
    expect(mocks.db.reportRecipientList.findMany).not.toHaveBeenCalled();
  });

  it.each([RoleCode.N0_ADMIN, RoleCode.N1_CORPORATE, RoleCode.N2_PLANT_MANAGER, RoleCode.N3_SAFETY])("loads and renders the QR card for %s", async role => {
    const plantCode = role === RoleCode.N0_ADMIN ? null : "maap";
    mocks.session.mockResolvedValue({ user: { language: "pt", plantRoles: [{ plantCode, role }] } });
    const page = await AdminPage({ params: Promise.resolve({ plant: "maap" }) });
    expect(mocks.qrState).toHaveBeenCalledWith("id-maap");
    expect(qrCards(page)).toEqual([expect.objectContaining({ initialState: NO_QR_STATE })]);
  });
});
