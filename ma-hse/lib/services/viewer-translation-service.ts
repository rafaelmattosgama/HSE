import crypto from "node:crypto";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { getTranslationProvider } from "@/lib/services/translation-provider";

const SUPPORTED_LOCALES = new Set(["pt", "it", "en", "pl", "de", "ro", "fr"]);
const TRANSLATION_BATCH_SIZE = 20;
// The server-side callers also cache user content (action titles, S-EWO locations), so the cache is
// bounded: the least recently used entry goes first. 20,000 entries are a few MB.
export const VIEWER_TRANSLATION_CACHE_LIMIT = 20_000;

declare global {
  var __viewerTranslationCache: Map<string, string> | undefined;
}

const translationCache = globalThis.__viewerTranslationCache ?? new Map<string, string>();
if (!globalThis.__viewerTranslationCache) {
  globalThis.__viewerTranslationCache = translationCache;
}

function normalizeLocale(locale: string) {
  return SUPPORTED_LOCALES.has(locale) ? locale : "en";
}

function cacheKey(locale: string, text: string) {
  return `${locale}:${crypto.createHash("sha256").update(text).digest("hex")}`;
}

function shouldTranslate(text: string) {
  return text.trim().length >= 2;
}

function readCache(key: string) {
  const value = translationCache.get(key);
  if (value !== undefined) {
    translationCache.delete(key);
    translationCache.set(key, value);
  }
  return value;
}

function writeCache(key: string, value: string) {
  translationCache.delete(key);
  translationCache.set(key, value);
  for (const oldest of translationCache.keys()) {
    if (translationCache.size <= VIEWER_TRANSLATION_CACHE_LIMIT) break;
    translationCache.delete(oldest);
  }
}

export async function translateForViewer(locale: string, texts: Array<string | null | undefined>) {
  const normalizedLocale = normalizeLocale(locale);
  const input = texts.map((value) => value ?? "");
  // Switched off on purpose (demo mode): the stored text, without asking the provider or logging.
  if (env.TRANSLATION_PROVIDER === "disabled") return input;
  const uniqueToTranslate: string[] = [];
  const pendingKeys = new Set<string>();
  // This call's own results, so a call larger than the cache still returns every translation.
  const fresh = new Map<string, string>();

  for (const text of input) {
    if (!shouldTranslate(text)) continue;
    const key = cacheKey(normalizedLocale, text);
    if (!translationCache.has(key) && !pendingKeys.has(key)) {
      pendingKeys.add(key);
      uniqueToTranslate.push(text);
    }
  }

  for (let index = 0; index < uniqueToTranslate.length; index += TRANSLATION_BATCH_SIZE) {
    const batch = uniqueToTranslate.slice(index, index + TRANSLATION_BATCH_SIZE);
    let translations: string[];

    try {
      translations = await getTranslationProvider().translateBatch({
        targetLocale: normalizedLocale,
        texts: batch,
        purpose: "viewer",
      });
    } catch (error) {
      // UI rendering must remain available while the provider is unavailable: the batch shows its
      // original text. It is not cached, so the next view asks again, and the texts are not
      // logged (they can hold personal data).
      logger.warn({ err: error, locale: normalizedLocale, texts: batch.length }, "viewer translation failed; showing the original text");
      continue;
    }

    batch.forEach((text, batchIndex) => {
      const key = cacheKey(normalizedLocale, text);
      const translated = translations[batchIndex] ?? text;
      fresh.set(key, translated);
      writeCache(key, translated);
    });
  }

  return input.map((text) => {
    if (!shouldTranslate(text)) return text;
    const key = cacheKey(normalizedLocale, text);
    return fresh.get(key) ?? readCache(key) ?? text;
  });
}
