import fs from "fs";
import path from "path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * No screen outside the staff dashboard asks with the browser's own `confirm()` or `prompt()` (SYS-A6 of the product
 * redesign audit; docs/development/design-system.md#confirming): a destructive or money-moving action is confirmed in
 * the site's `ConfirmDialog` (`useConfirm`), which says the consequence in the reader's language, and a reason or a
 * note is asked with `useAskText` (src/components/ui/ConfirmDialog.tsx). The staff dashboard (`src/components/admin/`)
 * is converted on its own and not checked here.
 *
 * Read from the code's syntax tree, so a comment or a string that names `confirm()` is not a call, and a function of the
 * file's own called `confirm` (a ladder challenge's, say) is not the browser's.
 */

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src");
const SKIPPED = [path.join(SRC, "components", "admin") + path.sep];
const NATIVE = new Set(["confirm", "prompt"]);
const GLOBALS = new Set(["window", "globalThis", "self"]);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.some((s) => (full + path.sep).startsWith(s))) out.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

/** Every name the file declares itself: functions, variables (destructured too), parameters and imports. */
function declaredNames(file: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const bind = (n: ts.BindingName) => {
    if (ts.isIdentifier(n)) names.add(n.text);
    else for (const e of n.elements) if (!ts.isOmittedExpression(e)) bind(e.name);
  };
  const visit = (node: ts.Node) => {
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) && node.name) names.add(node.name.text);
    else if (ts.isVariableDeclaration(node) || ts.isParameter(node)) bind(node.name);
    else if (ts.isImportSpecifier(node) || ts.isImportClause(node) || ts.isNamespaceImport(node)) {
      if (node.name) names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

/** The browser's `confirm()` and `prompt()` called in this source: `window.confirm(…)`, or a bare `confirm(…)` the file does not declare. */
function nativeDialogCalls(fileName: string, text: string): string[] {
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const own = declaredNames(file);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const native =
        (ts.isIdentifier(callee) && NATIVE.has(callee.text) && !own.has(callee.text)) ||
        (ts.isPropertyAccessExpression(callee) && NATIVE.has(callee.name.text) && ts.isIdentifier(callee.expression) && GLOBALS.has(callee.expression.text));
      if (native) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart());
        found.push(`${path.relative(ROOT, fileName)}:${line + 1}: ${callee.getText()}(…)`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("customer screens ask in the site's own dialogs", () => {
  it("finds the browser's confirm and prompt, and not a function of the file's own", () => {
    expect(nativeDialogCalls("x.tsx", 'if (!window.confirm("Sure?")) return;\nconst why = prompt("Why?");')).toHaveLength(2);
    expect(nativeDialogCalls("x.ts", "globalThis.prompt('Why?')")).toHaveLength(1);
    expect(nativeDialogCalls("x.ts", "async function confirm() {}\nvoid confirm();")).toEqual([]);
    expect(nativeDialogCalls("x.ts", 'import { confirm } from "./ladders";\nawait confirm(1, 2);')).toEqual([]);
    expect(nativeDialogCalls("x.tsx", "const [dialog, ask] = useConfirm();\n// not confirm() but ask()\nconst s = \"prompt()\";")).toEqual([]);
  });

  it("has no native confirm() or prompt() anywhere in src/ outside the staff dashboard", () => {
    const files = sourceFiles(SRC);
    expect(files.length).toBeGreaterThan(100);
    const calls = files.flatMap((f) => nativeDialogCalls(f, fs.readFileSync(f, "utf8")));
    expect(calls).toEqual([]);
  });
});
