// @vitest-environment jsdom

import { createElement } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UiLanguageRuntime } from "@/components/layout/ui-language-runtime";

// The DOM translator sends visible text to /api/ui/translations, which hands it to an external
// translation provider. Only interface text may leave: names, descriptions, notes, form contents,
// chart data and timestamps stay in the page.
const PAGE = `
  <h1>Interface title</h1>
  <input placeholder="Search actions" />
  <select aria-label="Owner filter"><option>Carla Exemplo Rocha</option></select>
  <table>
    <thead><tr><th>Owner</th></tr></thead>
    <tbody><tr><td>Ana Demo Silva</td><td><button title="Edit Ana Demo Silva">Edit</button></td></tr></tbody>
  </table>
  <dl><dt>Submitted by</dt><dd>Supervisor Demo Lisbon</dd></dl>
  <textarea placeholder="Describe what happened">Oil spilled on the walkway next to press 2</textarea>
  <p>Reported <time datetime="2026-12-11T10:00:00.000Z">11 Dec 2026, 10:00</time></p>
  <svg role="img" aria-label="Monthly trend"><title>Demo Lisbon · Jan 2026: 8</title><text>January peak</text></svg>
  <p data-no-translate>Worker note from the supervisor</p>
  <p>2026-12-11T10:00:00.000Z</p>
`;

const posted: string[][] = [];

function stubFetch(translate: (text: string) => string = (text) => text) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url !== "/api/ui/translations") return new Response("{}", { status: 200 });
      const { texts } = JSON.parse(String(init?.body)) as { texts: string[] };
      posted.push(texts);
      const translations = Object.fromEntries(texts.map((text) => [text, translate(text)]));
      return new Response(JSON.stringify({ ok: true, data: { locale: "pt", translations } }), { status: 200 });
    }),
  );
}

async function runTranslator() {
  render(createElement(UiLanguageRuntime, { locale: "pt" }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(200);
  });
}

describe("UiLanguageRuntime (DOM translator)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.cookie = "ehs_locale=pt";
    posted.length = 0;
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends interface text and keeps people's data, form contents, charts and timestamps in the page", async () => {
    stubFetch();
    document.body.innerHTML = PAGE;

    await runTranslator();

    expect(posted.flat().sort()).toEqual([
      "Describe what happened",
      "Interface title",
      "Monthly trend",
      "Owner",
      "Owner filter",
      "Reported",
      "Search actions",
      "Submitted by",
    ]);
  });

  it("replaces interface text with its translation and leaves the rest untouched", async () => {
    stubFetch((text) => (text === "Interface title" ? "Título da interface" : text === "Owner" ? "Responsável" : text));
    document.body.innerHTML = PAGE;

    await runTranslator();

    expect(document.querySelector("h1")?.textContent).toBe("Título da interface");
    expect(document.querySelector("th")?.textContent).toBe("Responsável");
    expect(document.querySelector("td")?.textContent).toBe("Ana Demo Silva");
    expect(document.querySelector("textarea")?.value).toBe("Oil spilled on the walkway next to press 2");
  });

  it("goes quiet once the page is translated instead of rescanning it", async () => {
    stubFetch((text) => `PT ${text}`);
    document.body.innerHTML = PAGE;
    await runTranslator();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    const setAttribute = vi.spyOn(Element.prototype, "setAttribute");
    const walker = vi.spyOn(document, "createTreeWalker");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(document.querySelector("input")?.getAttribute("placeholder")).toBe("PT Search actions");
    expect(setAttribute).not.toHaveBeenCalled();
    expect(walker.mock.calls.some(([root]) => root === document.body)).toBe(false);
  });

  it("scans only the nodes that changed and sends only their new text", async () => {
    stubFetch((text) => `PT ${text}`);
    document.body.innerHTML = PAGE;
    await runTranslator();
    posted.length = 0;
    const walker = vi.spyOn(document, "createTreeWalker");

    const section = document.createElement("section");
    section.innerHTML = "<h2>Added section</h2><button title=\"Close panel\">Interface title</button>";
    await act(async () => {
      document.body.append(section);
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(posted.flat().sort()).toEqual(["Added section", "Close panel"]);
    expect(section.querySelector("h2")?.textContent).toBe("PT Added section");
    expect(section.querySelector("button")?.textContent).toBe("PT Interface title");
    expect(walker.mock.calls.every(([root]) => root !== document.body)).toBe(true);
  });

  it("keeps changes made while a request is in flight and translates them afterwards", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url !== "/api/ui/translations") return new Response("{}", { status: 200 });
        const { texts } = JSON.parse(String(init?.body)) as { texts: string[] };
        posted.push(texts);
        if (posted.length === 1) await gate;
        const translations = Object.fromEntries(texts.map((text) => [text, `PT ${text}`]));
        return new Response(JSON.stringify({ ok: true, data: { locale: "pt", translations } }), { status: 200 });
      }),
    );
    document.body.innerHTML = "<h1>Interface title</h1>";
    await runTranslator();

    const late = document.createElement("p");
    late.textContent = "Arrived during the request";
    await act(async () => {
      document.body.append(late);
      await vi.advanceTimersByTimeAsync(200);
      release();
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(document.querySelector("h1")?.textContent).toBe("PT Interface title");
    expect(late.textContent).toBe("PT Arrived during the request");
  });
});
