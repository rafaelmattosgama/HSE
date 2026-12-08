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
