import { RoleCode } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Real RBAC (guards + access helpers) runs here; only the session and I/O are mocked.
const sessionMock = vi.hoisted(() => ({ getServerAuthSession: vi.fn() }));
const prismaMock = vi.hoisted(() => ({
  incidentKnowledgeDocument: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  incidentKnowledgeImportBatch: { create: vi.fn(), update: vi.fn() },
  incidentKnowledgeRecord: { updateMany: vi.fn() },
  incidentKnowledgeAudit: { create: vi.fn(), createMany: vi.fn() },
  sEWO: { findMany: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
}));
const plantMock = vi.hoisted(() => ({ getPlantByCode: vi.fn(), findPlantByCode: vi.fn() }));
const storageMock = vi.hoisted(() => ({ StorageService: { getObjectBuffer: vi.fn(), uploadObject: vi.fn(), deleteObject: vi.fn() } }));
const translationMock = vi.hoisted(() => ({ translateForViewer: vi.fn() }));
const queuesMock = vi.hoisted(() => ({
  incidentKnowledgeExtractionQueue: { add: vi.fn() },
  incidentKnowledgeIndexQueue: { add: vi.fn(), addBulk: vi.fn() },
  incidentKnowledgeSewoSyncQueue: { add: vi.fn(), addBulk: vi.fn() },
}));

vi.mock("@/lib/auth/session", () => sessionMock);
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/plant", () => plantMock);
vi.mock("@/lib/services/storage-service", () => storageMock);
vi.mock("@/jobs/queues", () => queuesMock);
vi.mock("@/lib/services/viewer-translation-service", () => translationMock);
vi.mock("@/lib/services/incident-knowledge-import-batch-service", () => ({ refreshIncidentKnowledgeImportBatch: vi.fn() }));
vi.mock("@/lib/services/incident-knowledge-index-service", () => ({ createIncidentKnowledgeEmbeddings: vi.fn(async () => { throw new Error("offline"); }) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

import { GET as listDocumentsRoute, POST as uploadDocumentsRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/route";
import { GET as searchDocumentsRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/search/route";
import { GET as getDocumentRoute, PATCH as patchDocumentRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/[documentId]/route";
import { GET as getOriginalFileRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/[documentId]/file/route";
import { POST as decideDocumentRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/[documentId]/decision/route";
import { POST as reindexDocumentRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/[documentId]/reindex/route";
import { POST as retryDocumentRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/[documentId]/retry/route";
import { POST as reindexPlantRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/reindex/route";
import { POST as syncSewoRoute } from "@/app/api/plants/[plantCode]/incident-knowledge/sync-sewo/route";

// Route handlers are typed as possibly returning undefined; every path here returns a response.
function settled<Args extends unknown[]>(handler: (...args: Args) => Promise<Response | undefined>) {
  return async (...args: Args) => {
    const response = await handler(...args);
    if (!response) throw new Error("Expected a route response.");
    return response;
  };
}
const listDocuments = settled(listDocumentsRoute);
const uploadDocuments = settled(uploadDocumentsRoute);
const searchDocuments = settled(searchDocumentsRoute);
const getDocument = settled(getDocumentRoute);
const patchDocument = settled(patchDocumentRoute);
const getOriginalFile = settled(getOriginalFileRoute);
const decideDocument = settled(decideDocumentRoute);
const reindexDocument = settled(reindexDocumentRoute);
const retryDocument = settled(retryDocumentRoute);
const reindexPlant = settled(reindexPlantRoute);
const syncSewo = settled(syncSewoRoute);

// The reader is assigned to plant "pl01" but reads plant "pl02".
const OTHER_PLANT = "pl02";
const ROLE_PLANT: Record<RoleCode, { plantId: string | null; plantCode: string | null }> = {
  N0_ADMIN: { plantId: null, plantCode: null },
  N1_CORPORATE: { plantId: null, plantCode: null },
  N2_PLANT_MANAGER: { plantId: "plant-1", plantCode: "pl01" },
  N3_SAFETY: { plantId: "plant-1", plantCode: "pl01" },
  N4_SUPERVISOR: { plantId: "plant-1", plantCode: "pl01" },
  N5_OPERATOR: { plantId: "plant-1", plantCode: "pl01" },
  N6_HR: { plantId: "plant-1", plantCode: "pl01" },
};

function signIn(role: RoleCode, language = "en") {
  sessionMock.getServerAuthSession.mockResolvedValue({
    user: { id: `user-${role}`, language, plantRoles: [{ role, ...ROLE_PLANT[role] }] },
  });
}

// Stand-in provider: prefixes every non-empty text with the target language.
function translateWithPrefix() {
  translationMock.translateForViewer.mockImplementation(async (locale: string, texts: Array<string | null | undefined>) =>
    texts.map((text) => (text ? `${locale.toUpperCase()}:${text}` : text ?? "")));
}

const plantParams = { params: Promise.resolve({ plantCode: OTHER_PLANT }) };
const documentParams = { params: Promise.resolve({ plantCode: OTHER_PLANT, documentId: "doc-1" }) };

function request(path: string, init?: RequestInit) {
  return new Request(`http://localhost/api/plants/${OTHER_PLANT}/incident-knowledge${path}`, init);
}

const detailDocument = {
  id: "doc-1",
  sourceType: "HISTORICAL_PDF",
  sourceReference: "S-EWO-05.pdf",
  originalFilename: "S-EWO-05.pdf",
  incidentDate: new Date("2026-03-12T00:00:00.000Z"),
  incidentType: "Near miss",
  extractionStatus: "INDEXED",
  reviewStatus: "APPROVED",
  documentVersion: 1,
  lastError: "Local structured extraction timed out at /srv/worker.",
  reviewComment: "Reviewed with Ana Costa (ana.costa@example.com).",
  createdAt: new Date("2026-03-13T00:00:00.000Z"),
  reviewedAt: new Date("2026-03-14T00:00:00.000Z"),
  record: {
    id: "record-1",
    documentId: "doc-1",
    plantId: "plant-2",
    incidentCode: "S-EWO-05",
    incidentDate: new Date("2026-03-12T00:00:00.000Z"),
    department: "Logistics - contact ops@example.com",
    workstation: "Warehouse",
    equipment: "Forklift",
    shift: "B",
    operationType: "Handling",
    occurrenceDescription: "The worker named John Smith slipped beside the forklift.",
    occurrenceMechanism: "Slip on wet floor.",
    injuryType: "Bruise",
    bodyPart: "Hand",
    consequence: "Call +351 912 345 678 for details.",
    immediateCorrectiveAction: "Clean the floor.",
    lessonsLearned: "Inspect the floor.",
    previousRelatedOccurrences: null,
    sifPsifClassification: "PSIF",
    extractionConfidence: 0.9,
    reviewedAt: null,
    createdAt: new Date("2026-03-13T00:00:00.000Z"),
    updatedAt: new Date("2026-03-13T00:00:00.000Z"),
    causes: [{ id: "cause-1", originalCauseCode: "6.5", originalCauseLabel: "Failure", normalizedCategory: null, description: "The operator Maria Lopes ignored the sign.", assessmentStatus: "CONFIRMED", sourcePage: 4 }],
    actions: [{ id: "action-1", description: "Retrain employee number: 12345.", actionType: "Training", responsible: "Joana Pereira", status: "PLANNED", sourcePage: 6 }],
    evidences: [{ id: "evidence-1", fieldName: "occurrenceDescription", sourcePage: 2, supportingExcerpt: "John Smith slipped." }],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  plantMock.getPlantByCode.mockResolvedValue({ id: "plant-2", code: OTHER_PLANT });
  plantMock.findPlantByCode.mockResolvedValue({ id: "plant-2", code: OTHER_PLANT });
  prismaMock.incidentKnowledgeAudit.create.mockResolvedValue({});
  prismaMock.incidentKnowledgeDocument.findMany.mockResolvedValue([]);
  prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue(null);
  storageMock.StorageService.getObjectBuffer.mockResolvedValue(Buffer.from("%PDF-1.7"));
  // Default: the provider is unavailable, so every text comes back unchanged.
  translationMock.translateForViewer.mockImplementation(async (_locale: string, texts: Array<string | null | undefined>) => texts.map((text) => text ?? ""));
});

describe("incident knowledge read access for N1 and N3", () => {
  it.each([RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY])("lets %s list only approved, unarchived documents of another plant", async (role) => {
    signIn(role);
    prismaMock.incidentKnowledgeDocument.findMany.mockResolvedValue([{
      id: "doc-1", sourceType: "HISTORICAL_PDF", sourceReference: "s-ewo-05 ana silva.pdf", originalFilename: "s-ewo-05 ana silva.pdf",
      incidentDate: null, incidentType: "Near miss", extractionStatus: "INDEXED", reviewStatus: "APPROVED",
      lastError: "worker failure", reviewComment: "internal note", createdAt: new Date("2026-03-13T00:00:00.000Z"),
      record: { incidentCode: "S-EWO-05 ops@example.com", department: "Logistics ops@example.com", occurrenceDescription: "Slip." },
    }]);

    const response = await listDocuments(request(""), plantParams);
    const payload = await response.json();

    expect(response.status).toBe(200);
    const where = prismaMock.incidentKnowledgeDocument.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ plantId: "plant-2", archivedAt: null, reviewStatus: "APPROVED" });
    expect(payload.data.canManage).toBe(false);
    expect(payload.data.documents[0].lastError).toBeNull();
    expect(payload.data.documents[0].reviewComment).toBeNull();
    expect(payload.data.documents[0].record.department).toContain("[REDACTED_EMAIL]");
    expect(payload.data.documents[0].record.incidentCode).toBe("S-EWO-05 [REDACTED_EMAIL]");
  });

  it("hides uploaded file names from N3 in the list but keeps them for N1", async () => {
    const historical = {
      id: "doc-1", sourceType: "HISTORICAL_PDF", sourceReference: "s-ewo-05 ana silva.pdf", originalFilename: "s-ewo-05 ana silva.pdf",
      incidentDate: null, incidentType: null, extractionStatus: "INDEXED", reviewStatus: "APPROVED", lastError: null, reviewComment: null,
      createdAt: new Date("2026-03-13T00:00:00.000Z"), record: null,
    };
    const current = { ...historical, id: "doc-2", sourceType: "CURRENT_SEWO", sourceReference: "MAAP-SEWO-2026-001", originalFilename: null };

    signIn(RoleCode.N3_SAFETY);
    prismaMock.incidentKnowledgeDocument.findMany.mockResolvedValue([historical, current]);
    const n3 = await (await listDocuments(request(""), plantParams)).json();
    expect(n3.data.documents[0]).toMatchObject({ originalFilename: null, sourceReference: null });
    expect(n3.data.documents[1]).toMatchObject({ originalFilename: null, sourceReference: "MAAP-SEWO-2026-001" });
    expect(JSON.stringify(n3)).not.toContain("ana silva");

    signIn(RoleCode.N1_CORPORATE);
    prismaMock.incidentKnowledgeDocument.findMany.mockResolvedValue([historical]);
    const n1 = await (await listDocuments(request(""), plantParams)).json();
    expect(n1.data.documents[0]).toMatchObject({ originalFilename: "s-ewo-05 ana silva.pdf", sourceReference: "s-ewo-05 ana silva.pdf" });
  });

  it("sanitizes incident codes in search results", async () => {
    signIn(RoleCode.N3_SAFETY);
    prismaMock.incidentKnowledgeDocument.findMany.mockResolvedValue([{
      id: "doc-1", sourceType: "CURRENT_SEWO", plant: { code: OTHER_PLANT, name: "Plant Two" }, incidentType: null, incidentDate: null,
      sourceReference: "S-EWO-05", record: {
        incidentCode: "S-EWO-05 ops@example.com", incidentDate: null, department: null, workstation: null, equipment: null,
        operationType: null, occurrenceDescription: "Slip.", occurrenceMechanism: null, immediateCorrectiveAction: null,
        lessonsLearned: null, evidences: [], causes: [], actions: [],
      },
    }]);

    const payload = await (await searchDocuments(request("/search?q=forklift"), plantParams)).json();

    expect(payload.data.results[0].incidentCode).toBe("S-EWO-05 [REDACTED_EMAIL]");
  });

  it.each([
    [RoleCode.N1_CORPORATE, "s-ewo-05 ana silva.pdf"],
    [RoleCode.N3_SAFETY, null],
  ])("gives %s the historical PDF reference in search results only with original access", async (role, expected) => {
    signIn(role);
    const searchRecord = {
      incidentCode: null, incidentDate: null, department: null, workstation: null, equipment: null, operationType: null,
      occurrenceDescription: "Slip.", occurrenceMechanism: null, immediateCorrectiveAction: null, lessonsLearned: null,
      evidences: [], causes: [], actions: [],
    };
    prismaMock.incidentKnowledgeDocument.findMany.mockResolvedValue([
      { id: "doc-1", sourceType: "HISTORICAL_PDF", plant: { code: OTHER_PLANT, name: "Plant Two" }, incidentType: null, incidentDate: null, sourceReference: "s-ewo-05 ana silva.pdf", record: searchRecord },
      { id: "doc-2", sourceType: "CURRENT_SEWO", plant: { code: OTHER_PLANT, name: "Plant Two" }, incidentType: null, incidentDate: null, sourceReference: "MAAP-SEWO-2026-001", record: searchRecord },
    ]);

    const payload = await (await searchDocuments(request("/search?q=slip"), plantParams)).json();
    const byId = Object.fromEntries(payload.data.results.map((result: { documentId: string; source: { reference: string | null } }) => [result.documentId, result.source.reference]));

    expect(byId).toEqual({ "doc-1": expected, "doc-2": "MAAP-SEWO-2026-001" });
  });

  it.each([RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY])("returns 404 to %s for an unknown plant on every read", async (role) => {
    signIn(role);
    plantMock.findPlantByCode.mockResolvedValue(null);
    const responses = await Promise.all([
      listDocuments(request(""), plantParams),
      searchDocuments(request("/search?q=forklift"), plantParams),
      getDocument(request("/doc-1"), documentParams),
      getOriginalFile(request("/doc-1/file"), documentParams),
    ]);

    // N3 is refused the original PDF before the plant lookup.
    const expected = role === RoleCode.N3_SAFETY ? [404, 404, 404, 403] : [404, 404, 404, 404];
    expect(responses.map((response) => response.status)).toEqual(expected);
    const bodies = await Promise.all(responses.slice(0, 3).map((response) => response.json()));
    for (const body of bodies) expect(body).toEqual({ ok: false, errorCode: "PLANT_NOT_FOUND", message: "Plant not found" });
    expect(prismaMock.incidentKnowledgeDocument.findMany).not.toHaveBeenCalled();
    expect(prismaMock.incidentKnowledgeDocument.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.incidentKnowledgeAudit.create).not.toHaveBeenCalled();
  });

  it.each([RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY])("keeps the approved filter for %s even with a status filter", async (role) => {
    signIn(role);
    await listDocuments(request("?status=FAILED"), plantParams);
    const where = prismaMock.incidentKnowledgeDocument.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ reviewStatus: "APPROVED", archivedAt: null, extractionStatus: "FAILED" });
  });

  it.each([RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY])("lets %s search approved knowledge and audits the search", async (role) => {
    signIn(role);
    const response = await searchDocuments(request("/search?q=forklift"), plantParams);

    expect(response.status).toBe(200);
    const where = prismaMock.incidentKnowledgeDocument.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ archivedAt: null, reviewStatus: "APPROVED" });
    expect(prismaMock.incidentKnowledgeAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ actorUserId: `user-${role}`, operation: "KNOWLEDGE_SEARCH_EXECUTED" }),
    }));
  });

  it.each([RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY])("lets %s open an approved document of another plant with privacy filtering", async (role) => {
    signIn(role);
    prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue(structuredClone(detailDocument));

    const response = await getDocument(request("/doc-1"), documentParams);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(prismaMock.incidentKnowledgeDocument.findFirst.mock.calls[0][0].where).toMatchObject({
      id: "doc-1", plantId: "plant-2", archivedAt: null, reviewStatus: "APPROVED",
    });
    const document = payload.data.document;
    expect(payload.data.canManage).toBe(false);
    expect(document.lastError).toBeNull();
    expect(document.reviewComment).toBeNull();
    expect(document.originalFilename).toBe(role === RoleCode.N1_CORPORATE ? "S-EWO-05.pdf" : null);
    expect(document.sourceReference).toBe(role === RoleCode.N1_CORPORATE ? "S-EWO-05.pdf" : null);
    expect(document.record.evidences).toEqual([]);
    expect(document.record.department).toContain("[REDACTED_EMAIL]");
    expect(document.record.consequence).toContain("[REDACTED_PHONE]");
    expect(document.record.occurrenceDescription).not.toContain("John Smith");
    expect(document.record.causes[0].description).not.toContain("Maria Lopes");
    expect(document.record.actions[0].description).toContain("[REDACTED_WORKER_ID]");
    expect(document.record.actions[0].responsible).toBeNull();
    expect(JSON.stringify(payload)).not.toContain("Joana Pereira");
  });

  it.each([RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY])("gives %s the privacy-filtered text translated into the reader's language", async (role) => {
    signIn(role, "ro");
    translateWithPrefix();
    prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue(structuredClone(detailDocument));

    const payload = await (await getDocument(request("/doc-1"), documentParams)).json();

    expect(translationMock.translateForViewer).toHaveBeenCalledWith("ro", expect.any(Array));
    const translation = payload.data.translation;
    expect(translation.locale).toBe("ro");
    expect(translation.record.occurrenceMechanism).toBe("RO:Slip on wet floor.");
    expect(translation.record.department).toContain("[REDACTED_EMAIL]");
    expect(translation.actions[0].description).toContain("[REDACTED_WORKER_ID]");
    // Sanitizing happens before translation, so personal data never reaches the provider.
    const sent = JSON.stringify(translationMock.translateForViewer.mock.calls[0][1]);
    expect(sent).not.toContain("John Smith");
    expect(sent).not.toContain("Maria Lopes");
    expect(sent).not.toContain("ops@example.com");
    expect(JSON.stringify(payload)).not.toContain("Joana Pereira");
  });

  it("sends no translation when the provider returns every text unchanged", async () => {
    signIn(RoleCode.N3_SAFETY, "pt");
    prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue(structuredClone(detailDocument));

    const payload = await (await getDocument(request("/doc-1"), documentParams)).json();

    expect(translationMock.translateForViewer).toHaveBeenCalledWith("pt", expect.any(Array));
    expect(payload.data.translation).toBeNull();
    expect(payload.data.document.record.occurrenceMechanism).toBe("Slip on wet floor.");
  });

  it("returns 404 to a reader when the document is not approved", async () => {
    signIn(RoleCode.N3_SAFETY);
    const response = await getDocument(request("/doc-1"), documentParams);
    expect(response.status).toBe(404);
  });

  it("lets N1 open the original PDF of an approved document", async () => {
    signIn(RoleCode.N1_CORPORATE);
    prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue({ originalFileKey: "pl02/doc-1.pdf", originalFilename: "doc-1.pdf", reviewStatus: "APPROVED" });

    const response = await getOriginalFile(request("/doc-1/file"), documentParams);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(prismaMock.incidentKnowledgeDocument.findFirst.mock.calls[0][0].where).toMatchObject({
      id: "doc-1", plantId: "plant-2", archivedAt: null, reviewStatus: "APPROVED",
    });
    expect(prismaMock.incidentKnowledgeAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ operation: "ORIGINAL_PDF_OPENED", actorUserId: "user-N1_CORPORATE" }),
    }));
  });

  it("refuses the original PDF to N3", async () => {
    signIn(RoleCode.N3_SAFETY);
    const response = await getOriginalFile(request("/doc-1/file"), documentParams);

    expect(response.status).toBe(403);
    expect(prismaMock.incidentKnowledgeDocument.findFirst).not.toHaveBeenCalled();
    expect(storageMock.StorageService.getObjectBuffer).not.toHaveBeenCalled();
  });

  it.each([RoleCode.N2_PLANT_MANAGER, RoleCode.N4_SUPERVISOR, RoleCode.N5_OPERATOR, RoleCode.N6_HR])("refuses every read to %s", async (role) => {
    signIn(role);
    const responses = await Promise.all([
      listDocuments(request(""), plantParams),
      searchDocuments(request("/search?q=forklift"), plantParams),
      getDocument(request("/doc-1"), documentParams),
      getOriginalFile(request("/doc-1/file"), documentParams),
    ]);

    expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403]);
    expect(await responses[0].json()).toEqual({ ok: false, errorCode: "FORBIDDEN", message: "Insufficient role for the knowledge base" });
    expect(prismaMock.incidentKnowledgeDocument.findMany).not.toHaveBeenCalled();
    expect(prismaMock.incidentKnowledgeDocument.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.incidentKnowledgeAudit.create).not.toHaveBeenCalled();
  });

  it("refuses every read to an unauthenticated request", async () => {
    sessionMock.getServerAuthSession.mockResolvedValue(null);
    const response = await listDocuments(request(""), plantParams);
    expect(response.status).toBe(401);
  });

  it.each([RoleCode.N1_CORPORATE, RoleCode.N3_SAFETY])("keeps every write N0-only for %s", async (role) => {
    signIn(role);
    const form = new FormData();
    form.append("files", new File(["%PDF-1.7"], "a.pdf", { type: "application/pdf" }));
    const json = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const responses = await Promise.all([
      uploadDocuments(request("", { method: "POST", body: form }), plantParams),
      patchDocument(request("/doc-1", { ...json({}), method: "PATCH" }), documentParams),
      decideDocument(request("/doc-1/decision", json({ decision: "APPROVE" })), documentParams),
      reindexDocument(request("/doc-1/reindex", { method: "POST" }), documentParams),
      retryDocument(request("/doc-1/retry", { method: "POST" }), documentParams),
      reindexPlant(request("/reindex", { method: "POST" }), plantParams),
      syncSewo(request("/sync-sewo", { method: "POST" }), plantParams),
    ]);

    expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403, 403, 403, 403]);
    expect(prismaMock.incidentKnowledgeDocument.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.incidentKnowledgeDocument.findMany).not.toHaveBeenCalled();
    expect(prismaMock.incidentKnowledgeImportBatch.create).not.toHaveBeenCalled();
    expect(prismaMock.sEWO.findMany).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("incident knowledge access for N0 is unchanged", () => {
  it("lists every review state of the requested plant with raw fields", async () => {
    signIn(RoleCode.N0_ADMIN);
    const raw = {
      id: "doc-1", sourceType: "HISTORICAL_PDF", sourceReference: "S-EWO-05.pdf", originalFilename: "S-EWO-05.pdf",
      incidentDate: null, incidentType: "Near miss", extractionStatus: "FAILED", reviewStatus: "PENDING",
      lastError: "worker failure", reviewComment: "internal note", createdAt: "2026-03-13T00:00:00.000Z",
      record: { incidentCode: "S-EWO-05", department: "Logistics ops@example.com", occurrenceDescription: "Slip." },
    };
    prismaMock.incidentKnowledgeDocument.findMany.mockResolvedValue([raw]);

    const response = await listDocuments(request(""), plantParams);
    const payload = await response.json();

    expect(response.status).toBe(200);
    const where = prismaMock.incidentKnowledgeDocument.findMany.mock.calls[0][0].where;
    expect(where).toEqual({ plantId: "plant-2", archivedAt: null });
    expect(payload.data).toMatchObject({ canManage: true, documents: [raw] });
  });

  it("opens a pending document with raw fields and evidences", async () => {
    signIn(RoleCode.N0_ADMIN);
    prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue({ ...structuredClone(detailDocument), reviewStatus: "PENDING" });

    const response = await getDocument(request("/doc-1"), documentParams);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(prismaMock.incidentKnowledgeDocument.findFirst.mock.calls[0][0].where).toEqual({ id: "doc-1", plantId: "plant-2", archivedAt: null });
    expect(payload.data.canManage).toBe(true);
    expect(payload.data.document.reviewComment).toBe(detailDocument.reviewComment);
    expect(payload.data.document.record.actions[0].responsible).toBe("Joana Pereira");
    expect(payload.data.document.record.evidences).toHaveLength(1);
  });

  it("opens original PDFs of pending, approved and rejected documents", async () => {
    signIn(RoleCode.N0_ADMIN);
    prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue({ originalFileKey: "pl02/doc-1.pdf", originalFilename: "doc-1.pdf", reviewStatus: "PENDING" });

    const response = await getOriginalFile(request("/doc-1/file"), documentParams);

    expect(response.status).toBe(200);
    expect(prismaMock.incidentKnowledgeDocument.findFirst.mock.calls[0][0].where).toEqual({
      id: "doc-1", plantId: "plant-2", archivedAt: null, reviewStatus: { in: ["PENDING", "APPROVED", "REJECTED"] },
    });
  });

  it("returns 404 for an unknown plant instead of failing", async () => {
    signIn(RoleCode.N0_ADMIN);
    plantMock.findPlantByCode.mockResolvedValue(null);
    const response = await listDocuments(request(""), plantParams);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ ok: false, errorCode: "PLANT_NOT_FOUND" });
  });

  it("translates the free-text fields of an approved document into the N0's language", async () => {
    signIn(RoleCode.N0_ADMIN, "pl");
    translateWithPrefix();
    prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue(structuredClone(detailDocument));

    const payload = await (await getDocument(request("/doc-1"), documentParams)).json();

    expect(translationMock.translateForViewer).toHaveBeenCalledWith("pl", expect.any(Array));
    // The stored record is untouched; the copy travels beside it.
    expect(payload.data.document.record.occurrenceMechanism).toBe("Slip on wet floor.");
    expect(payload.data.translation).toMatchObject({
      locale: "pl",
      incidentType: "PL:Near miss",
      record: { occurrenceMechanism: "PL:Slip on wet floor.", department: "PL:Logistics - contact ops@example.com", previousRelatedOccurrences: null },
      causes: [{ originalCauseLabel: "PL:Failure", normalizedCategory: null, description: "PL:The operator Maria Lopes ignored the sign." }],
      actions: [{ description: "PL:Retrain employee number: 12345.", actionType: "PL:Training" }],
    });
    // Codes, dates, the SIF/PSIF class and names are never sent for translation.
    const sent = translationMock.translateForViewer.mock.calls[0][1];
    expect(sent).not.toContain("S-EWO-05");
    expect(sent).not.toContain("PSIF");
    expect(sent).not.toContain("6.5");
    expect(sent).not.toContain("Joana Pereira");
  });

  it("keeps the stored text for a document the N0 is still reviewing", async () => {
    signIn(RoleCode.N0_ADMIN, "pl");
    translateWithPrefix();
    prismaMock.incidentKnowledgeDocument.findFirst.mockResolvedValue({ ...structuredClone(detailDocument), reviewStatus: "PENDING", extractionStatus: "PENDING_REVIEW" });

    const payload = await (await getDocument(request("/doc-1"), documentParams)).json();

    expect(payload.data.translation).toBeNull();
    expect(translationMock.translateForViewer).not.toHaveBeenCalled();
  });

  it("still reaches the write handlers", async () => {
    signIn(RoleCode.N0_ADMIN);
    const response = await retryDocument(request("/doc-1/retry", { method: "POST" }), documentParams);
    // Past the role check: the document lookup runs and reports a missing document.
    expect(prismaMock.incidentKnowledgeDocument.findFirst).toHaveBeenCalled();
    expect(response.status).not.toBe(403);
  });
});
