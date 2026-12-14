import { beforeEach, describe, expect, it, vi } from "vitest";

const translateBatch = vi.fn(async ({ texts }: { texts: string[] }) => texts.map((text) => `pt:${text}`));
vi.mock("@/lib/services/translation-provider", () => ({ getTranslationProvider: () => ({ translateBatch }) }));

async function loadService() {
  vi.resetModules();
  globalThis.__viewerTranslationCache = undefined;
  return import("@/lib/services/viewer-translation-service");
}

function sentTexts() {
  return translateBatch.mock.calls.flatMap(([input]) => input.texts);
}

describe("translateForViewer cache", () => {
  beforeEach(() => {
    translateBatch.mockClear();
  });

  it("asks the provider once per text and locale", async () => {
    const { translateForViewer } = await loadService();

    expect(await translateForViewer("pt", ["Open actions"])).toEqual(["pt:Open actions"]);
    expect(await translateForViewer("pt", ["Open actions"])).toEqual(["pt:Open actions"]);

    expect(sentTexts()).toEqual(["Open actions"]);
  });

  it("keeps a bounded number of entries and drops the least recently used first", async () => {
    const { translateForViewer, VIEWER_TRANSLATION_CACHE_LIMIT } = await loadService();
    const texts = Array.from({ length: VIEWER_TRANSLATION_CACHE_LIMIT }, (_, index) => `text ${index}`);

    await translateForViewer("pt", texts);
    await translateForViewer("pt", ["text 0"]); // used again: now the most recent
    await translateForViewer("pt", ["one more"]); // over the limit: "text 1" is the oldest

    expect(globalThis.__viewerTranslationCache?.size).toBe(VIEWER_TRANSLATION_CACHE_LIMIT);

    translateBatch.mockClear();
    expect(await translateForViewer("pt", ["text 0", "text 1"])).toEqual(["pt:text 0", "pt:text 1"]);
    expect(sentTexts()).toEqual(["text 1"]);
  });
});
