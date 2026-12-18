// @vitest-environment jsdom

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MAIN_CONTENT_ID, SkipLink } from "@/components/layout/skip-link";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

function pagesUnder(dir: string): string[] {
  return readdirSync(path.join(root, dir)).flatMap((entry) => {
    const relative = path.join(dir, entry);
    if (statSync(path.join(root, relative)).isDirectory()) return entry === "[plant]" ? [] : pagesUnder(relative);
    return entry === "page.tsx" ? [relative] : [];
  });
}

describe("main landmark and skip link", () => {
  afterEach(() => cleanup());

  it("renders a skip link that targets the main content", () => {
    render(createElement(SkipLink, { label: "Skip to main content" }));
    expect(screen.getByRole("link", { name: "Skip to main content" }).getAttribute("href")).toBe(`#${MAIN_CONTENT_ID}`);
  });

  it("puts the skip link in the secure app shell and the main landmark after the plant sidebar", () => {
    expect(read("app/(secure)/app/layout.tsx")).toContain("<SkipLink label={ui.shell.skipToContent} />");
    const plantLayout = read("app/(secure)/app/[plant]/layout.tsx");
    expect(plantLayout).toMatch(/<main id=\{MAIN_CONTENT_ID\}/);
    expect(plantLayout.indexOf("<main id={MAIN_CONTENT_ID}")).toBeGreaterThan(plantLayout.indexOf("<PlantNav"));
  });

  it("gives every secure page outside the plant layout exactly one main landmark with the skip target", () => {
    // app/(secure)/app/page.tsx only redirects to the user's home: it never renders.
    const pages = pagesUnder("app/(secure)/app").filter((page) => page.replaceAll("\\", "/") !== "app/(secure)/app/page.tsx");
    expect(pages.length).toBeGreaterThan(5);
    for (const page of pages) {
      const source = read(page);
      expect({ page, mains: source.match(/<main\b/g)?.length ?? 0 }).toEqual({ page, mains: 1 });
      expect({ page, target: source.includes("<main id={MAIN_CONTENT_ID}") }).toEqual({ page, target: true });
    }
  });

  it("keeps main out of shared components so plant pages never nest it", () => {
    expect(read("components/feature/incident-knowledge-workspace.tsx")).not.toMatch(/<main\b/);
  });
});
