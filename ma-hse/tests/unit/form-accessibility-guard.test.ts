import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCANNED_DIRS = ["components", "app"];
// Fire equipment (SCIE) files are report-only by project rule.
const EXCLUDED = [/components[\\/]feature[\\/]fire-/, /fire-equipment/];
const UNNAMED_INPUT_TYPES = new Set(["hidden", "submit", "button", "reset", "image"]);

function listTsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return listTsxFiles(full);
    return full.endsWith(".tsx") ? [full] : [];
  });
}

const files = SCANNED_DIRS.flatMap((dir) => listTsxFiles(path.join(ROOT, dir)))
  .filter((file) => !EXCLUDED.some((pattern) => pattern.test(file)));

type Attributes = ts.JsxAttributes;

function findAttribute(attributes: Attributes, name: string) {
  return attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText() === name) as
    | ts.JsxAttribute
    | undefined;
}

function attributeText(attributes: Attributes, name: string, source: ts.SourceFile) {
  const found = findAttribute(attributes, name);
  if (!found) return null;
  return found.initializer ? found.initializer.getText(source).replace(/^["'{]|["'}]$/g, "") : "true";
}

function unnamedControls(file: string) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const htmlFors = new Set<string>();
  const problems: string[] = [];

  const collectHtmlFor = (node: ts.Node) => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(source) === "label") {
      const value = attributeText(node.attributes, "htmlFor", source);
      if (value) htmlFors.add(value);
    }
    ts.forEachChild(node, collectHtmlFor);
  };
  collectHtmlFor(source);

  const visit = (node: ts.Node, insideLabel: boolean) => {
    let labelled = insideLabel;
    if (ts.isJsxElement(node) && ["label", "FormField"].includes(node.openingElement.tagName.getText(source))) labelled = true;
    if (ts.isCallExpression(node) && node.expression.getText(source) === "field") labelled = true;

    const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
    if (opening && ["input", "select", "textarea"].includes(opening.tagName.getText(source))) {
      const attributes = opening.attributes;
      const type = attributeText(attributes, "type", source) ?? "";
      const className = attributeText(attributes, "className", source) ?? "";
      const id = attributeText(attributes, "id", source);
      const named = labelled
        || findAttribute(attributes, "aria-label")
        || findAttribute(attributes, "aria-labelledby")
        || findAttribute(attributes, "title")
        || (id !== null && htmlFors.has(id));
      // A display:none file input is outside the accessibility tree; a visible button opens it.
      const hiddenFileInput = type === "file" && (findAttribute(attributes, "hidden") || /(^|\s)hidden(\s|$)/.test(className));
      if (!named && !UNNAMED_INPUT_TYPES.has(type) && !hiddenFileInput) {
        const { line } = source.getLineAndCharacterOfPosition(opening.getStart(source));
        problems.push(`${path.relative(ROOT, file).replaceAll("\\", "/")}:${line + 1} <${opening.tagName.getText(source)}>`);
      }
    }
    ts.forEachChild(node, (child) => visit(child, labelled));
  };
  visit(source, false);
  return problems;
}

const MESSAGE_RENDER = /\{\s*[a-zA-Z]*(?:[mM]essage|[eE]rror|[nN]otice)\s*(?:\?|&&)\s*\(?\s*<(?:p|div|span)\b[^>]*>/g;

function silentMessages(file: string) {
  const text = readFileSync(file, "utf8");
  const problems: string[] = [];
  for (const match of text.matchAll(MESSAGE_RENDER)) {
    if (/\brole=/.test(match[0])) continue;
    const line = text.slice(0, match.index).split("\n").length;
    problems.push(`${path.relative(ROOT, file).replaceAll("\\", "/")}:${line}`);
  }
  return problems;
}

// Full-screen overlays go through components/ui/dialog.tsx (role, focus, Escape).
// plant-training-manager uses the native <dialog> element, which does the same.
const OVERLAY_ALLOWED = [/components[\\/]ui[\\/]dialog\.tsx$/, /plant-training-manager\.tsx$/];

function overlaysOutsideDialog(file: string) {
  if (OVERLAY_ALLOWED.some((pattern) => pattern.test(file))) return [];
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/fixed inset-0/g)].map((match) => {
    const line = text.slice(0, match.index).split("\n").length;
    return `${path.relative(ROOT, file).replaceAll("\\", "/")}:${line}`;
  });
}

// Parsing every component takes a few seconds, more under a parallel run.
describe("form accessibility guard", { timeout: 60_000 }, () => {
  it("gives every form control an accessible name", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.flatMap(unnamedControls)).toEqual([]);
  });

  it("renders form status and error messages in a live region", () => {
    expect(files.flatMap(silentMessages)).toEqual([]);
  });

  it("renders full-screen overlays only through the shared Dialog", () => {
    expect(files.flatMap(overlaysOutsideDialog)).toEqual([]);
  });
});
