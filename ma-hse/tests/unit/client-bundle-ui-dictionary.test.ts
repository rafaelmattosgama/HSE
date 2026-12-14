import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// lib/ui-language.ts holds every language's UI dictionary (~54 KB gzip). Client
// components must get their labels from the server or from the small modules
// (lib/ui-locale.ts, lib/ui-module-names.ts, lib/group-safety-ui.ts). This test
// follows value imports from every app route entry and fails if the dictionary
// is reachable after a "use client" boundary.

const ROOT = process.cwd();
const TARGET = path.join(ROOT, "lib", "ui-language.ts");
const ENTRY_NAMES = new Set(["page", "layout", "template", "error", "loading", "not-found", "global-error", "default"]);
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];

type ParsedModule = { directive: "use client" | "use server" | null; imports: string[] };
const cache = new Map<string, ParsedModule>();

function parse(file: string): ParsedModule {
  const cached = cache.get(file);
  if (cached) return cached;
  const text = fs.readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  let directive: ParsedModule["directive"] = null;
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    if (statement.expression.text === "use client" || statement.expression.text === "use server") directive = statement.expression.text;
  }
  const imports: string[] = [];
  // Static imports and re-exports are top-level statements.
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const typeOnly = clause?.isTypeOnly
        || (clause && !clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings)
          && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((element) => element.isTypeOnly));
      if (!typeOnly) imports.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const typeOnly = node.isTypeOnly
        || (node.exportClause && ts.isNamedExports(node.exportClause)
          && node.exportClause.elements.length > 0 && node.exportClause.elements.every((element) => element.isTypeOnly));
      if (!typeOnly) imports.push(node.moduleSpecifier.text);
    }
  }
  // Dynamic import() can sit anywhere; walk the tree only when the text has one.
  if (text.includes("import(")) {
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const [specifier] = node.arguments;
        if (specifier && ts.isStringLiteral(specifier)) imports.push(specifier.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  const parsed = { directive, imports };
  cache.set(file, parsed);
  return parsed;
}

function resolve(fromFile: string, specifier: string) {
  const base = specifier.startsWith("@/") ? path.join(ROOT, specifier.slice(2))
    : specifier.startsWith(".") ? path.resolve(path.dirname(fromFile), specifier)
      : null;
  if (!base) return null;
  const candidates = [base, ...EXTENSIONS.map((extension) => base + extension), ...EXTENSIONS.map((extension) => path.join(base, `index${extension}`))];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null;
}

function routeEntries(directory: string, found: string[] = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) routeEntries(full, found);
    else if (ENTRY_NAMES.has(entry.name.replace(/\.(tsx?|jsx?)$/, "")) && /\.(tsx?|jsx?)$/.test(entry.name)) found.push(full);
  }
  return found;
}

/** Import chains (route entry → … → target) that cross into client code. */
function clientChainsTo(target: string) {
  const relative = (file: string) => path.relative(ROOT, file).replaceAll("\\", "/");
  const parent = new Map<string, string | null>();
  const queue: Array<{ file: string; client: boolean }> = [];
  for (const entry of routeEntries(path.join(ROOT, "app"))) {
    const client = parse(entry).directive === "use client";
    const key = `${entry}|${client}`;
    if (!parent.has(key)) { parent.set(key, null); queue.push({ file: entry, client }); }
  }
  const chains: string[] = [];
  while (queue.length) {
    const { file, client } = queue.shift()!;
    for (const specifier of parse(file).imports) {
      const resolved = resolve(file, specifier);
      if (!resolved) continue;
      const { directive } = parse(resolved);
      // A server action imported by client code ships only a reference to it.
      if (client && directive === "use server") continue;
      const nextClient = client || directive === "use client";
      const key = `${resolved}|${nextClient}`;
      if (parent.has(key)) continue;
      parent.set(key, `${file}|${client}`);
      if (resolved === target && nextClient) {
        const chain = [relative(resolved)];
        for (let current = parent.get(key); current; current = parent.get(current)) chain.unshift(relative(current.split("|")[0]));
        chains.push(chain.join(" -> "));
        continue;
      }
      queue.push({ file: resolved, client: nextClient });
    }
  }
  return chains;
}

describe("client bundle", () => {
  it("does not ship the full UI dictionary to the browser", () => {
    expect(clientChainsTo(TARGET)).toEqual([]);
  }, 30_000);

  it("follows imports into client code", () => {
    // Guard against a walker that silently finds nothing: the language selector
    // and the onboarding tour use the small locale module in the browser.
    expect(clientChainsTo(path.join(ROOT, "lib", "ui-locale.ts")).length).toBeGreaterThan(0);
  }, 30_000);
});
