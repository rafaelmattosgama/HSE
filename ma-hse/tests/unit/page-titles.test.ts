import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const uiLanguageMock = vi.hoisted(() => ({
  getServerUiLocale: vi.fn(async () => "pt" as const),
}));

vi.mock("@/lib/server-ui-language", () => uiLanguageMock);

import { pageMetadata, plantPageMetadata, rootMetadata } from "@/lib/page-metadata";
import { getUiDictionary } from "@/lib/ui-language";

const root = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

function pagesUnder(dir: string): string[] {
  return readdirSync(path.join(root, dir)).flatMap((entry) => {
    const relative = path.join(dir, entry);
    if (statSync(path.join(root, relative)).isDirectory()) return pagesUnder(relative);
    return entry === "page.tsx" ? [relative] : [];
  });
}

describe("page titles", () => {
  const pt = getUiDictionary("pt");

  it("titles plant pages with the translated module and the plant code", async () => {
    const generateMetadata = plantPageMetadata("communications");
    await expect(generateMetadata({ params: Promise.resolve({ plant: "demo-lis" }) })).resolves.toEqual({
      title: `${pt.modules.communications} · DEMO-LIS`,
    });
    await expect(generateMetadata({ params: Promise.resolve({ plant: "all" }) })).resolves.toEqual({
      title: `${pt.modules.communications} · Todas as plantas`,
    });
  });

  it("titles pages outside the plant scope from the dictionary", async () => {
    await expect(pageMetadata((ui) => ui.modules.settings)()).resolves.toEqual({ title: pt.modules.settings });
  });

  it("appends the product name through the root layout template", () => {
    expect(rootMetadata(false).title).toEqual({ default: "MAx Safety", template: "%s · MAx Safety" });
    expect(read("app/layout.tsx")).toMatch(/rootMetadata\(env\.DEMO_MODE\)/);
    expect(read("app/maintenance/page.tsx")).toMatch(/title:\s*\{\s*absolute:/);
  });

  it("gives every secure page its own title, except the fire equipment pages (SCIE: report only) and the /app redirect", () => {
    const pages = pagesUnder("app/(secure)");
    expect(pages.length).toBeGreaterThan(20);
    const untitled = pages.filter((page) => !/export (const generateMetadata|const metadata|async function generateMetadata)/.test(read(page)));
    expect(untitled.map((page) => page.replaceAll("\\", "/")).sort()).toEqual([
      "app/(secure)/app/[plant]/fire-equipment/[equipmentId]/page.tsx",
      "app/(secure)/app/[plant]/fire-equipment/page.tsx",
      // Only redirects to the user's home: it never renders.
      "app/(secure)/app/page.tsx",
    ]);
  });
});
