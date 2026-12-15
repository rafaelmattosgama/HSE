import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { TRANSLATION_PROVIDER: "openai" },
  warn: vi.fn(),
}));
const translateBatch = vi.fn(async ({ texts }: { texts: string[] }) => texts.map((text) => `pt:${text}`));
vi.mock("@/lib/services/translation-provider", () => ({ getTranslationProvider: () => ({ translateBatch }) }));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.warn } }));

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

describe("translateForViewer provider failures", () => {
  beforeEach(() => {
    translateBatch.mockClear();
    mocks.warn.mockClear();
    mocks.env.TRANSLATION_PROVIDER = "openai";
  });

  it("shows the original and asks again next time instead of caching a failed translation", async () => {
    const { translateForViewer } = await loadService();
    translateBatch.mockRejectedValueOnce(new Error("Translation provider returned HTTP 401"));

    expect(await translateForViewer("pl", ["Open actions"])).toEqual(["Open actions"]);
    expect(await translateForViewer("pl", ["Open actions"])).toEqual(["pt:Open actions"]);

    expect(sentTexts()).toEqual(["Open actions", "Open actions"]);
  });

  it("logs the failure with the reason but without the texts", async () => {
    const { translateForViewer } = await loadService();
    translateBatch.mockRejectedValueOnce(new Error("OPENAI_API_KEY is not configured"));

    await translateForViewer("pl", ["Trabalhador circulava no corredor azul.", "Posto transformação"]);

    expect(mocks.warn).toHaveBeenCalledTimes(1);
    const [context] = mocks.warn.mock.calls[0];
    expect(context).toMatchObject({ locale: "pl", texts: 2 });
    expect(context.err.message).toBe("OPENAI_API_KEY is not configured");
    expect(JSON.stringify(mocks.warn.mock.calls)).not.toContain("corredor");
  });

  it("neither asks the provider nor logs when translation is disabled", async () => {
    mocks.env.TRANSLATION_PROVIDER = "disabled";
    const { translateForViewer } = await loadService();

    expect(await translateForViewer("pl", ["Open actions"])).toEqual(["Open actions"]);

    expect(translateBatch).not.toHaveBeenCalled();
    expect(mocks.warn).not.toHaveBeenCalled();
  });
});
