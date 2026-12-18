import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { POST as deactivate } from "@/app/api/demo-mode/deactivate/route";
import { DEMO_EXIT_PATH, DEMO_HOME_PATH } from "@/lib/demo-mode";
import { DEMO_UNAVAILABLE_PATH } from "@/lib/demo-routing";

const appDir = path.resolve(__dirname, "../../app");

/** The App Router page that serves a URL path: route groups are transparent, [param] matches one segment. */
function pageFor(urlPath: string) {
  const segments = urlPath.split("?")[0].split("/").filter(Boolean);
  const walk = (dir: string, rest: string[]): string | null => {
    const folders = readdirSync(dir).filter((entry) => statSync(path.join(dir, entry)).isDirectory());
    if (!rest.length && existsSync(path.join(dir, "page.tsx"))) return path.join(dir, "page.tsx");
    for (const group of folders.filter((entry) => /^\(.+\)$/.test(entry))) {
      const found = walk(path.join(dir, group), rest);
      if (found) return found;
    }
    if (!rest.length) return null;
    const [head, ...tail] = rest;
    const candidates = [...folders.filter((entry) => entry === head), ...folders.filter((entry) => /^\[[^.[\]]+\]$/.test(entry))];
    for (const folder of candidates) {
      const found = walk(path.join(dir, folder), tail);
      if (found) return found;
    }
    return null;
  };
  const page = walk(appDir, segments);
  return page && path.relative(path.resolve(appDir, ".."), page).replaceAll("\\", "/");
}

describe("demo mode redirect targets", () => {
  it("are real pages", async () => {
    const exit = await deactivate(new NextRequest("http://localhost/api/demo-mode/deactivate", {
      method: "POST",
      headers: { origin: "http://localhost", host: "localhost" },
    }));
    const { data } = (await exit.json()) as { data: { redirectTo: string } };
    expect(data.redirectTo).toBe(DEMO_EXIT_PATH);

    expect(pageFor(data.redirectTo)).toBe("app/(secure)/app/page.tsx");
    expect(pageFor(DEMO_HOME_PATH)).toBe("app/(secure)/app/[plant]/dashboards/page.tsx");
    expect(pageFor(DEMO_UNAVAILABLE_PATH)).toBe("app/demo-mode/indisponivel/page.tsx");
  });

  it("finds no page for a path that does not exist", () => {
    expect(pageFor("/app/demo-lis/nope")).toBeNull();
  });
});
