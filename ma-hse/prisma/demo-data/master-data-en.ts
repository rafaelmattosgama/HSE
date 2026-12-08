// English overrides for the demo plants' master data that the shared production seed
// (prisma/seed-helpers.ts) still creates in Portuguese (competence types). Risk themes and
// injury types are already English at the source. Matched by the stable code, so the
// production seed output is untouched. Fire equipment catalogs are intentionally excluded.
import { prisma } from "../seed-helpers";

/** Competence types by code (the shared seed names them in Portuguese). */
export const COMPETENCE_TYPE_EN: Readonly<Record<string, string>> = {
  FORKLIFT: "Forklift",
  MEWP: "Mobile elevating work platform",
  OVERHEAD_CRANE: "Overhead crane",
  WORK_AT_HEIGHT: "Work at height",
};

/** Run after upsertMasterData / upsertCompetenceTypes, for demo plants only. */
export async function applyDemoEnglishMasterData(plantId: string) {
  for (const [code, name] of Object.entries(COMPETENCE_TYPE_EN)) {
    await prisma.competenceType.updateMany({ where: { plantId, code }, data: { name, sourceLanguage: "en" } });
  }
}
