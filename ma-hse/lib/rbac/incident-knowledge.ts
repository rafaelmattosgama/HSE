import { NextResponse } from "next/server";
import { fail } from "@/lib/api";
import { canReadIncidentKnowledge } from "@/lib/incident-knowledge-access";
import { requireAuth } from "@/lib/rbac/guards";

/**
 * Guard for the read-only Knowledge Base routes (list, search, detail, file).
 * Unlike requirePlantAccess it is group-wide: an N3 of one plant may read the
 * approved knowledge of every plant. Callers must still restrict non-N0
 * readers to approved, unarchived documents; writes keep requirePlantAccess
 * with INCIDENT_KNOWLEDGE_VIEW_ROLES (N0 only).
 */
export async function requireIncidentKnowledgeReadAccess() {
  const auth = await requireAuth();
  if ("error" in auth) return auth;
  if (!canReadIncidentKnowledge(auth.session.user.plantRoles)) {
    return { error: fail("FORBIDDEN", "Insufficient role for the knowledge base", 403) as NextResponse };
  }
  return auth;
}
