import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Staff screens ask in the site's own dialogs (docs/development/design-system.md#confirming): `useConfirm` and
 * `useAskText`, never the browser's `confirm()` or `prompt()`. This file covers the first half of the staff
 * components, alphabetically AccessEditor to LeaguesTab; any call to the browser's own, bare or through
 * `window`/`globalThis`/`self`, fails it.
 */
const FILES = [
  "AccessEditor",
  "AccountingPanel",
  "AccountsPanel",
  "ApplicationsPanel",
  "ApprovalRetention",
  "ApprovalsPanel",
  "AssistantsPanel",
  "AttentionPanel",
  "BillingPanel",
  "BookingLinkCard",
  "BookingsTab",
  "BusinessPanels",
  "CalendarFeedEditor",
  "ClassesTab",
  "CloseDownPanel",
  "CoachesPanel",
  "ConcessionsEditor",
  "CountedGrid",
  "CourtRetirement",
  "CounterSalesPanel",
  "CourtsTab",
  "CreditTab",
  "DatedChanges",
  "EInvoicePanel",
  "GoLiveBanner",
  "IntegrationsPanel",
  "LaddersPanel",
  "LaunchWindowsPanel",
  "LeaguesTab",
].map((name) => path.join("src/components/admin", `${name}.tsx`));

const NATIVE = new Set(["confirm", "prompt"]);
const GLOBALS = new Set(["window", "globalThis", "self"]);

function nativeDialogs(file: string, source = fs.readFileSync(file, "utf8")): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const bare = ts.isIdentifier(callee) && NATIVE.has(callee.text);
      const global = ts.isPropertyAccessExpression(callee) && NATIVE.has(callee.name.text) && ts.isIdentifier(callee.expression) && GLOBALS.has(callee.expression.text);
      if (bare || global) found.push(`${file}:${ts.getLineAndCharacterOfPosition(sf, node.getStart(sf)).line + 1}: ${callee.getText(sf)}()`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

describe("staff components AccessEditor to LeaguesTab", () => {
  it("exist where this test looks for them", () => {
    for (const file of FILES) expect(fs.existsSync(file), file).toBe(true);
  });

  it("never call the browser's confirm() or prompt()", () => {
    expect(FILES.flatMap((file) => nativeDialogs(file))).toEqual([]);
  });

  it("would notice one if it came back", () => {
    const source = 'export function A() { if (window.confirm("Sure?")) prompt("Why?"); const ask = (o: object) => o; ask({}); }\n';
    expect(nativeDialogs("Example.tsx", source).map((line) => line.replace(/^.*: /, ""))).toEqual(["window.confirm()", "prompt()"]);
  });
});
