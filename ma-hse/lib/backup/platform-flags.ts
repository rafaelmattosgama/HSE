import type { Prisma } from "@prisma/client";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export const SESSIONS_VALID_AFTER_KEY = "auth.sessionsValidAfter";
export const EMAIL_OUTBOUND_DISABLED_KEY = "email.outboundDisabled";
const CACHE_MS = 5_000;

export type OutboundEmailBlock = { reason: "restore"; at: string };

async function readGlobal(key: string) {
  const row = await prisma.systemParameter.findFirst({ where: { plantId: null, key }, select: { valueJson: true } });
  return row?.valueJson ?? null;
}

async function writeGlobal(key: string, value: Prisma.InputJsonValue) {
  const row = await prisma.systemParameter.findFirst({ where: { plantId: null, key }, select: { id: true } });
  if (row) await prisma.systemParameter.update({ where: { id: row.id }, data: { valueJson: value } });
  else await prisma.systemParameter.create({ data: { plantId: null, key, valueJson: value } });
}

let sessionsCache: { value: number | null; at: number } | null = null;

export async function invalidateAllSessions(at = new Date()) {
  await writeGlobal(SESSIONS_VALID_AFTER_KEY, { at: at.toISOString() });
  sessionsCache = null;
}

/** Epoch ms before which JWTs are no longer accepted (cached 5 s; null on error). */
export async function getSessionsValidAfter(now = Date.now()): Promise<number | null> {
  if (sessionsCache && now - sessionsCache.at < CACHE_MS) return sessionsCache.value;
  let value: number | null = null;
  try {
    const raw = (await readGlobal(SESSIONS_VALID_AFTER_KEY)) as { at?: unknown } | null;
    const parsed = typeof raw?.at === "string" ? Date.parse(raw.at) : Number.NaN;
    value = Number.isFinite(parsed) ? parsed : null;
  } catch (error) {
    logger.warn({ err: error }, "sessions_valid_after_read_failed");
    value = null;
  }
  sessionsCache = { value, at: now };
  return value;
}

export function resetPlatformFlagCache() {
  sessionsCache = null;
}

export async function disableOutboundEmail(reason: OutboundEmailBlock["reason"], at = new Date()) {
  await writeGlobal(EMAIL_OUTBOUND_DISABLED_KEY, { reason, at: at.toISOString() });
}

export async function enableOutboundEmail() {
  await prisma.systemParameter.deleteMany({ where: { plantId: null, key: EMAIL_OUTBOUND_DISABLED_KEY } });
}

export async function getOutboundEmailBlock(): Promise<OutboundEmailBlock | null> {
  const raw = (await readGlobal(EMAIL_OUTBOUND_DISABLED_KEY)) as Partial<OutboundEmailBlock> | null;
  return raw && typeof raw.at === "string" ? { reason: "restore", at: raw.at } : null;
}
