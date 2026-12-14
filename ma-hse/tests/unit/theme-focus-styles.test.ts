import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buttonVariants } from "@/components/ui/button";

// jsdom does not compute Tailwind styles, so these guards read the sources the rules live in.
const root = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("app/globals.css");

describe("theme and focus styles", () => {
  it("applies the light-on-dark status text colours only to the black theme", () => {
    for (const tone of ["red", "amber", "rose"]) {
      expect(css).not.toMatch(new RegExp(`html\\[data-theme\\]\\s+\\.text-${tone}-700\\s*\\{`));
      expect(css).toMatch(new RegExp(`html\\[data-theme="black"\\]\\s+\\.text-${tone}-700\\s*\\{`));
    }
  });

  it("keeps a visible focus outline on form fields that component utilities can still override", () => {
    const fieldReset = css.match(/\ninput,\s*textarea,\s*select\s*\{([^}]*)\}/);
    expect(fieldReset?.[1]).toBeDefined();
    expect(fieldReset?.[1]).not.toContain("outline: none");

    const baseLayer = css.match(/@layer base\s*\{([\s\S]*?)\n\}/);
    expect(baseLayer?.[1]).toMatch(/input:focus-visible,\s*textarea:focus-visible,\s*select:focus-visible\s*\{[^}]*outline: 2px solid var\(--primary\)/);
  });

  it("gives the base button a focus outline in the primary colour", () => {
    const classes = buttonVariants();
    expect(classes).toContain("focus-visible:outline-[var(--primary)]");
    expect(classes).toContain("focus-visible:outline-offset-2");
    expect(classes).not.toContain("focus-visible:outline-none");
  });

  it("keeps the login card light in the black theme", () => {
    expect(css).toMatch(/html\[data-theme="black"\]\s+\.theme-light\s*\{[^}]*--surface: #ffffff;[^}]*--text-strong: #0f172a;/);
    expect(read("app/(auth)/login/page.tsx")).toMatch(/className="theme-light [^"]*bg-white/);
  });

  it("grows the shared icon, toolbar and chip controls to 44px on touch screens", () => {
    const coarse = css.match(/@media \(pointer: coarse\)\s*\{([\s\S]*?)\n  \}/);
    expect(coarse?.[1]).toMatch(/\.app-icon-button\s*\{[^}]*height: 2\.75rem;[^}]*width: 2\.75rem;/);
    expect(coarse?.[1]).toMatch(/\.app-toolbar,\s*\.app-chip\s*\{[^}]*min-height: 2\.75rem;/);
  });

  it("does not lint the demo build output", () => {
    expect(read("eslint.config.mjs")).toContain('".next-demo/**"');
  });
  it("draws native controls dark in the black theme", () => {
    expect(css).toMatch(/html\[data-theme="black"\]\s*\{[^}]*color-scheme: dark;/);
  });

  it("lightens dark amber and blue text in the black theme, except on the bright amber fills", () => {
    expect(css).toMatch(/html\[data-theme="black"\] \.text-amber-800,\s*html\[data-theme="black"\] \.text-amber-950:not\(\.bg-amber-300, \.bg-amber-400\)\s*\{\s*color: var\(--warning\)/);
    expect(css).toMatch(/html\[data-theme="black"\] \.text-blue-900,\s*html\[data-theme="black"\] \.text-blue-800\s*\{\s*color: var\(--info\)/);
    expect(css).toMatch(/html\[data-theme="black"\]\s+\.theme-light\s*\{[^}]*--info: #0369a1;[^}]*--warning: #b45309;/);
  });

  it("remaps the hover and disabled variants used on light fills", () => {
    for (const variant of ["hover\\\\:bg-slate-50:hover", "disabled\\\\:bg-slate-50:disabled", "hover\\\\:bg-white:hover", "hover\\\\:text-slate-900:hover"]) {
      expect(css).toMatch(new RegExp(`html\\[data-theme\\] \\.${variant}`));
    }
  });

  it("puts light text on brand fills only through the primary token pair", () => {
    // In the black theme the brand fills turn light blue, so white text on them fails contrast.
    // fire-equipment-urgent-alert.tsx is SCIE code that is only reported on, never edited here.
    const lightFillWithWhiteText = /(bg-slate-900|bg-teal-700|bg-\[var\(--brand-(700|800)\)\])[^"`]*\btext-white\b/;
    const files = ["app", "components"].flatMap((dir) =>
      readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".tsx") && !file.endsWith("fire-equipment-urgent-alert.tsx"))
        .map((file) => path.join(dir, file)),
    );
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => lightFillWithWhiteText.test(read(file)))).toEqual([]);

    // globals.css sets `a { color: inherit }` outside any layer, which beats every Tailwind utility
    // on a link, so a link needs the important form of the text colour.
    const linkOpenings = /<(?:Link|a)\s[^<]{0,600}/g;
    const plainForegroundOnLink = files.filter((file) =>
      (read(file).match(linkOpenings) ?? []).some((opening) => /(^|[\s"`])text-\[var\(--primary-foreground\)\]/.test(opening)),
    );
    expect(plainForegroundOnLink).toEqual([]);
  });
});
