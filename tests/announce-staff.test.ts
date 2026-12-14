import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * What a staff action did is said to a screen reader as well as shown (docs/development/design-system.md#announcing;
 * audit SYS-A2). Every client file of the staff screens (`src/components/admin/`, `src/app/admin/`) that writes (a
 * request with POST, PUT, PATCH or DELETE, or the guide's `writeGuide`) calls `announce()` or `useAnnounce()`, or is
 * in the list below with the reason its outcome is read already, which the test checks still holds.
 */
const ROOTS = ["src/components/admin", "src/app/admin"];
const METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
/** Helpers that write for the screens that call them. */
const WRITERS = new Set(["writeGuide"]);
const SAYERS = new Set(["announce", "useAnnounce"]);

/** Files whose outcome is read without `announce()`: each with why, and the mark in the file that shows it still is. */
const READ_ALREADY: Record<string, { why: string; holds: RegExp }> = {
  "src/components/admin/CashUpPanel.tsx": { why: "the count's outcome, saved or refused, is a role=status line", holds: /role="status"/ },
  "src/components/admin/ClassMakeupSetting.tsx": { why: "saved in a role=status line, refused in a role=alert line", holds: /role="status"[\s\S]*role="alert"/ },
  "src/components/admin/ClassPlaceMoveSetting.tsx": { why: "saved in a role=status line, refused in a role=alert line", holds: /role="status"[\s\S]*role="alert"/ },
  "src/components/admin/ContactMySenam.tsx": { why: "sent in a role=status line, refused in a role=alert line", holds: /role="status"[\s\S]*role="alert"/ },
  "src/components/admin/QrCheckIn.tsx": { why: "every scan's and payment's outcome is in an aria-live region", holds: /aria-live="assertive"/ },
  "src/components/admin/WalkInSheet.tsx": {
    why: "refused in a FormError or a role=alert line; what it booked is said by its caller (BookingsTab walkInBooked)",
    holds: /onBooked\([\s\S]*<FormError/,
  },
  "src/components/admin/FacilitiesEditor.tsx": { why: "saves through VenuesTab's onSave, which says the outcome", holds: /onSave\(/ },
  "src/components/admin/VenueArrivalEditor.tsx": {
    why: "saves through VenuesTab's onSave, which says the outcome; a draft it refuses before sending is a role=alert line",
    holds: /onSave\([\s\S]*role="alert"/,
  },
  "src/components/admin/OwedRefunds.tsx": { why: "says the outcome through BookingsTab's onDone and onError, which are read", holds: /onDone\([\s\S]*onError\(/ },
  "src/components/admin/HistoricalRefunds.tsx": { why: "says the outcome through BookingsTab's onDone and onError, which are read", holds: /onDone\([\s\S]*onError\(/ },
  "src/components/admin/SessionMessages.tsx": { why: "sends through the shared SessionMessageBox, whose outcome is role=status or role=alert", holds: /<SessionMessageBox/ },
  "src/components/admin/guide/setup/actions.tsx": { why: "every action shows its outcome in its Message, role=alert or role=status", holds: /function Message[\s\S]*role="alert"[\s\S]*role="status"/ },
  "src/components/admin/guide/SetupDiscovery.tsx": {
    why: "a saved answer moves the focus to the next question's heading, which is read; a refusal is a role=alert line",
    holds: /focus[\s\S]*role="alert"/,
  },
  "src/app/admin/page.tsx": { why: "signing in: refused in a FormError; done, the screen changes (the code field takes the focus, or the dashboard opens)", holds: /autoFocus[\s\S]*<FormError/ },
};

function staffFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) out.push(p.split(path.sep).join("/"));
    }
  };
  ROOTS.forEach(walk);
  return out.sort();
}

/** Whether a client file writes, and whether it says what happened. */
function scan(file: string, source = fs.readFileSync(file, "utf8")): { client: boolean; writes: boolean; says: boolean } {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const first = sf.statements[0];
  const client = !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use client";
  let writes = false;
  let says = false;
  const visit = (node: ts.Node) => {
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && METHODS.has(node.text) && !ts.isImportDeclaration(node.parent)) writes = true;
    if (ts.isImportSpecifier(node) && WRITERS.has(node.name.text)) writes = true;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && SAYERS.has(node.expression.text)) says = true;
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { client, writes, says };
}

describe("staff screens say what an action did", () => {
  const files = staffFiles();

  it("finds the staff screens where this test looks for them", () => {
    expect(files.length).toBeGreaterThan(150);
    for (const file of Object.keys(READ_ALREADY)) expect(fs.existsSync(file), file).toBe(true);
  });

  it("every staff client file that writes calls announce() or useAnnounce(), or is listed with why it is read already", () => {
    const silent = files.filter((file) => {
      const { client, writes, says } = scan(file);
      return client && writes && !says && !(file in READ_ALREADY);
    });
    expect(silent).toEqual([]);
  });

  it("each listed file still writes, still says nothing itself, and still has what makes it read", () => {
    for (const [file, { why, holds }] of Object.entries(READ_ALREADY)) {
      const source = fs.readFileSync(file, "utf8");
      const { writes, says } = scan(file, source);
      expect(why.length, file).toBeGreaterThan(10);
      expect(writes, `${file} writes no more: take it off the list`).toBe(true);
      expect(says, `${file} announces now: take it off the list`).toBe(false);
      expect(holds.test(source), `${file}: ${why}`).toBe(true);
    }
  });

  it("the shared hook says through the site's one live region", () => {
    const { says } = scan("src/components/admin/useAnnounce.ts");
    expect(says).toBe(true);
    expect(fs.readFileSync("src/components/admin/useAnnounce.ts", "utf8")).toContain('from "@/components/ui/Announcer"');
  });

  it("would notice a file that writes and says nothing", () => {
    const silent = '"use client";\nexport async function save() { await fetch("/api/x", { method: "PATCH" }); }\n';
    expect(scan("Example.tsx", silent)).toEqual({ client: true, writes: true, says: false });
    const said = '"use client";\nimport { announce } from "@/components/ui/Announcer";\nexport async function save() { await fetch("/api/x", { method: "DELETE" }); announce("Done"); }\n';
    expect(scan("Example.tsx", said)).toEqual({ client: true, writes: true, says: true });
    const guide = '"use client";\nimport { writeGuide } from "./setup/api";\nexport const f = writeGuide;\n';
    expect(scan("Example.tsx", guide).writes).toBe(true);
    expect(scan("Example.tsx", 'export const read = () => fetch("/api/x");\n').writes).toBe(false);
  });
});
