import { RoleCode, IncidentKnowledgeExtractionStatus as Extraction } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  canManageIncidentKnowledge,
  canReadIncidentKnowledge,
  canViewIncidentKnowledgeOriginal,
  canViewUnapprovedIncidentKnowledge,
} from "@/lib/incident-knowledge-access";
import { summarizeIncidentKnowledgeBatch } from "@/lib/services/incident-knowledge-import-batch-service";

describe("incident knowledge access and import progress", () => {
  it("limits Knowledge Base management to N0 admins across plants", () => {
    expect(canManageIncidentKnowledge([{ role: RoleCode.N3_SAFETY, plantCode: "MAAP" }], "MAAP")).toBe(false);
    expect(canManageIncidentKnowledge([{ role: RoleCode.N3_SAFETY, plantCode: "MAAP" }], "OTHER")).toBe(false);
    expect(canManageIncidentKnowledge([{ role: RoleCode.N2_PLANT_MANAGER, plantCode: "MAAP" }], "MAAP")).toBe(false);
    expect(canManageIncidentKnowledge([{ role: RoleCode.N1_CORPORATE, plantCode: null }], "OTHER")).toBe(false);
    expect(canManageIncidentKnowledge([{ role: RoleCode.N0_ADMIN, plantCode: null }], "OTHER")).toBe(true);
  });

  it("allows group-wide read-only Knowledge Base consultation to N0, N1 and N3", () => {
    expect(canReadIncidentKnowledge([{ role: RoleCode.N0_ADMIN, plantCode: null }])).toBe(true);
    expect(canReadIncidentKnowledge([{ role: RoleCode.N1_CORPORATE, plantCode: null }])).toBe(true);
    // An N3 of one plant reads the approved knowledge of the whole group.
    expect(canReadIncidentKnowledge([{ role: RoleCode.N3_SAFETY, plantCode: "MAAP" }])).toBe(true);
    expect(canReadIncidentKnowledge([{ role: RoleCode.N2_PLANT_MANAGER, plantCode: "MAAP" }])).toBe(false);
    expect(canReadIncidentKnowledge([{ role: RoleCode.N4_SUPERVISOR, plantCode: "MAAP" }])).toBe(false);
    expect(canReadIncidentKnowledge([{ role: RoleCode.N5_OPERATOR, plantCode: "MAAP" }])).toBe(false);
    expect(canReadIncidentKnowledge([{ role: RoleCode.N6_HR, plantCode: "MAAP" }])).toBe(false);
    expect(canReadIncidentKnowledge([])).toBe(false);
  });

  it("keeps unapproved documents N0-only", () => {
    expect(canViewUnapprovedIncidentKnowledge([{ role: RoleCode.N0_ADMIN, plantCode: null }], "MAAP")).toBe(true);
    expect(canViewUnapprovedIncidentKnowledge([{ role: RoleCode.N1_CORPORATE, plantCode: null }], "MAAP")).toBe(false);
    expect(canViewUnapprovedIncidentKnowledge([{ role: RoleCode.N3_SAFETY, plantCode: "MAAP" }], "MAAP")).toBe(false);
  });

  it("limits original PDFs to N0 and N1", () => {
    expect(canViewIncidentKnowledgeOriginal([{ role: RoleCode.N0_ADMIN, plantCode: null }])).toBe(true);
    expect(canViewIncidentKnowledgeOriginal([{ role: RoleCode.N1_CORPORATE, plantCode: null }])).toBe(true);
    expect(canViewIncidentKnowledgeOriginal([{ role: RoleCode.N3_SAFETY, plantCode: "MAAP" }])).toBe(false);
    expect(canViewIncidentKnowledgeOriginal([{ role: RoleCode.N4_SUPERVISOR, plantCode: "MAAP" }])).toBe(false);
  });

  it("recomputes progress from document states so retries do not double-count", () => {
    const progress = summarizeIncidentKnowledgeBatch([
      Extraction.PENDING_REVIEW,
      Extraction.FAILED,
      Extraction.EXTRACTING,
    ], 3);
    expect(progress).toEqual({ processedCount: 1, failedCount: 1, status: "PROCESSING", finishedAt: false });

    const finished = summarizeIncidentKnowledgeBatch([
      Extraction.PENDING_REVIEW,
      Extraction.FAILED,
    ], 2);
    expect(finished).toEqual({ processedCount: 1, failedCount: 1, status: "COMPLETED_WITH_ERRORS", finishedAt: true });

    const indexing = summarizeIncidentKnowledgeBatch([Extraction.INDEXING], 1);
    expect(indexing).toEqual({ processedCount: 1, failedCount: 0, status: "COMPLETED", finishedAt: true });
  });
});
