import { RoleCode } from "@prisma/client";

type PlantRoleScope = {
  role: RoleCode;
  plantCode: string | null;
};

// Roles allowed through requirePlantAccess on the write routes (upload, edit,
// decision, retry, reindex, sync). Reads use canReadIncidentKnowledge instead.
export const INCIDENT_KNOWLEDGE_VIEW_ROLES: RoleCode[] = [
  RoleCode.N0_ADMIN,
];

// Read-only consultation of approved knowledge. Group-wide: a role held on any
// plant grants reading of every plant, so the plant in the URL never grants access.
export const INCIDENT_KNOWLEDGE_READ_ROLES: RoleCode[] = [
  RoleCode.N0_ADMIN,
  RoleCode.N1_CORPORATE,
  RoleCode.N3_SAFETY,
];

// Original PDFs can contain personal/health data; N3 sees only the sanitized record.
const INCIDENT_KNOWLEDGE_ORIGINAL_ROLES: RoleCode[] = [
  RoleCode.N0_ADMIN,
  RoleCode.N1_CORPORATE,
];

export function canManageIncidentKnowledge(roles: PlantRoleScope[], plantCode: string) {
  void plantCode;
  return roles.some((entry) => entry.role === RoleCode.N0_ADMIN);
}

export function canViewUnapprovedIncidentKnowledge(roles: PlantRoleScope[], plantCode: string) {
  return canManageIncidentKnowledge(roles, plantCode);
}

export function canReadIncidentKnowledge(roles: PlantRoleScope[]) {
  return roles.some((entry) => INCIDENT_KNOWLEDGE_READ_ROLES.includes(entry.role));
}

export function canViewIncidentKnowledgeOriginal(roles: PlantRoleScope[]) {
  return roles.some((entry) => INCIDENT_KNOWLEDGE_ORIGINAL_ROLES.includes(entry.role));
}
