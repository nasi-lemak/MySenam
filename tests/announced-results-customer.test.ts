import fs from "fs";
import path from "path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * What an action did is said to a screen reader on every customer screen (SYS-A2 of the product redesign audit;
 * docs/development/design-system.md#announcing): a client file under `src/app` or `src/components` (the staff
 * dashboard's own folders aside, checked on their own) that writes, a `fetch` with a method other than GET, either
 * calls `announce()` (src/components/ui/Announcer.tsx), shows its outcomes in live regions of its own (an alert for a
 * refusal, `role="status"` or `aria-live` for what worked), or renders a component of ours that does one of those.
 * The few that do none are listed below, each with why.
 *
 * Read from the code's syntax tree, so a comment or a string that names `fetch` or `announce()` is neither.
 */

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src");
const SCOPE = [path.join(SRC, "app"), path.join(SRC, "components")];
const SKIPPED = [path.join(SRC, "app", "admin"), path.join(SRC, "app", "api"), path.join(SRC, "components", "admin")].map((d) => d + path.sep);

/** Writers that say nothing themselves, and why that is right. Keep it short: a new screen announces instead. */
const ALLOWED: Record<string, string> = {
  // The outcome is handed to the caller, which shows and says it (a refusal here is an alert).
  "src/components/CantCome.tsx": "what it did goes to the caller's `onDone`, which shows and says it; a refusal is an alert here",
  "src/components/MakeupChooser.tsx": "what it did goes to the caller's `onDone`, which shows and says it; a refusal is an alert here",
  "src/components/PlaceMover.tsx": "what it did goes to the caller's `onDone`, which shows and says it; a refusal is an alert here",
  "src/components/PlaceRelease.tsx": "what it did goes to the caller's `onDone`, which shows and says it; a refusal is an alert here",
  "src/components/DeclineOffer.tsx": "declined, the claim page says so in a status region (`onDeclined`); a refusal is an alert here",
  // Success leaves for another page, which the screen reader reads as it loads; a refusal is an alert.
  "src/app/games/groups/page.tsx": "a group made opens its own page; a refusal is an alert",
  "src/components/BuyPass.tsx": "buying goes on to the payment page; a refusal is an alert",
  "src/components/Language.tsx": "choosing a language reloads the page in it",
  "src/app/account/about/page.tsx": "saved, it goes on to the page that asked; a refusal is an alert",
  // Writes with no outcome for the person to hear.
  "src/components/BookingTermsNotice.tsx": "folding the terms away records, in the background, that they were read",
  "src/components/ClassIncluded.tsx": "a POST that only reads which places a pass or membership covers",
  "src/components/HoldAgreement.tsx": "a POST that only previews a court hold; a refusal is an alert, and the action itself is the caller's",
  "src/components/VenueDiscovery.tsx": "a POST that only searches Google listings for a venue signing up; its results, or none, are in an aria-live region",
  "src/components/GoogleListingPreview.tsx": "a POST that only reads a Google listing's name and address to show, never stored",
  "src/components/ReverseVenueAddress.tsx": "a POST that only looks up a suggested address for a pin; applying it is the form's own, local step",
  "src/components/ErrorReporter.tsx": "reports a crash to the server in the background; the error page says what the person needs",
};

const WRITE_METHOD = /method:\s*"(POST|PUT|PATCH|DELETE)"/;
const ALERT = /role="alert"|<FormError\b/;
const STATUS = /role="status"|role=\{[^}]*"status"|aria-live=/;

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

function parse(fileName: string, text: string): ts.SourceFile {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/** A `fetch` whose method is not GET: an options object naming one, or options passed in a variable where the file names a write method. */
function writes(fileName: string, text: string): boolean {
  const file = parse(fileName, text);
  let found = false;
  const visit = (node: ts.Node) => {
    if (found) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "fetch" && node.arguments[1]) {
      const options = node.arguments[1];
      if (ts.isObjectLiteralExpression(options)) {
        found = options.properties.some((p) => {
          if (!p.name || p.name.getText() !== "method") return false;
          const value = ts.isPropertyAssignment(p) ? p.initializer : null;
          return !(value && ts.isStringLiteral(value) && value.text === "GET");
        });
      } else found = WRITE_METHOD.test(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Calls `announce(…)`. */
function announces(fileName: string, text: string): boolean {
  const file = parse(fileName, text);
  let found = false;
  const visit = (node: ts.Node) => {
    if (found) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "announce") found = true;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Says both outcomes in regions of its own: an alert for a refusal, a status region for what worked. */
function liveRegions(text: string): boolean {
  return ALERT.test(text) && STATUS.test(text);
}

/** The files of ours this one imports (`@/components/…` or relative), as paths on disk. */
function ownImports(fileName: string, text: string): string[] {
  const out: string[] = [];
  for (const statement of parse(fileName, text).statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const spec = statement.moduleSpecifier.text;
    const base = spec.startsWith("@/") ? path.join(SRC, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(fileName), spec) : null;
    if (!base) continue;
    const found = [".tsx", ".ts", "/index.tsx", "/index.ts"].map((x) => base + x).find((f) => fs.existsSync(f));
    if (found) out.push(found);
  }
  return out;
}

function saysItself(fileName: string, text: string): boolean {
  return announces(fileName, text) || liveRegions(text);
}

/** Says it, or renders a component of ours that does (a register, a message box). */
function says(fileName: string, text: string): boolean {
  if (saysItself(fileName, text)) return true;
  return ownImports(fileName, text).some((f) => !f.includes(`${path.sep}ui${path.sep}`) && saysItself(f, fs.readFileSync(f, "utf8")));
}

const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join("/");

describe("customer screens say what an action did", () => {
  it("finds a write, an announcement and live regions, and not their names in a comment or a string", () => {
    expect(writes("x.tsx", 'await fetch("/api/x", { method: "POST", body });')).toBe(true);
    expect(writes("x.tsx", 'await fetch(url, { method, body });')).toBe(true);
    expect(writes("x.tsx", 'const init = { method: "DELETE" };\nawait fetch(url, init);')).toBe(true);
    expect(writes("x.tsx", 'await fetch("/api/x", { cache: "no-store" });\nawait fetch("/api/y", { method: "GET" });')).toBe(false);
    expect(writes("x.tsx", '// fetch("/api/x", { method: "POST" })\nconst s = \'fetch(u, { method: "POST" })\';')).toBe(false);
    expect(announces("x.tsx", 'announce(t("ann.done"));')).toBe(true);
    expect(announces("x.tsx", "// announce() it\nconst s = \"announce(x)\";")).toBe(false);
    expect(liveRegions('<p role="alert">{error}</p><p role="status">{done}</p>')).toBe(true);
    expect(liveRegions('<FormError id="e" message={error} /><div role={x ? "alert" : "status"} />')).toBe(true);
    expect(liveRegions('<p role="alert">{error}</p><p>{done}</p>')).toBe(false);
  });

  it("every customer client file that writes says what it did, or is listed with why", () => {
    const clients = SCOPE.flatMap(sourceFiles).filter((f) => /^\s*["']use client["']/m.test(fs.readFileSync(f, "utf8")));
    expect(clients.length).toBeGreaterThan(100);
    const writers = clients.filter((f) => writes(f, fs.readFileSync(f, "utf8")));
    expect(writers.length).toBeGreaterThan(60);
    const silent = writers.filter((f) => !says(f, fs.readFileSync(f, "utf8"))).map(rel);
    expect(silent.filter((f) => !(f in ALLOWED))).toEqual([]);
    // The list holds only silent writers that exist: one that now announces, or is gone, comes off it.
    expect(Object.keys(ALLOWED).filter((f) => !silent.includes(f))).toEqual([]);
    for (const reason of Object.values(ALLOWED)) expect(reason.length).toBeGreaterThan(20);
  });
});
