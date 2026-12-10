import fs from "fs";
import path from "path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Every admin handler checks the member of staff's session itself (audit
 * OPS-16): it calls `requireAdmin` (`src/lib/admin-auth.ts`), which is also
 * where the front desk is turned away from `MANAGER_ONLY`, or `requireOwner`
 * after it, either in the handler, in a function of the same file it calls, or
 * in a library guard listed in `GUARDS`, whose own source is checked here too.
 *
 * `tests/routes.test.ts` calls each handler once without a session and expects
 * 401; this one reads the code, so the check is there whatever the request,
 * not only for the one that sweep sends. The few that must answer before
 * anybody is signed in are in `NO_SESSION`, each with why.
 */

const ROOT = path.join(__dirname, "..");
const ADMIN = path.join(ROOT, "src", "app", "api", "admin");
const CHECKS = new Set(["requireAdmin", "requireOwner"]);

/**
 * Handlers that answer without `requireAdmin`, and why: signing in, out, and
 * one's own password, all under `/api/admin/auth/`.
 */
const NO_SESSION: Record<string, string> = {
  "POST /api/admin/auth/login": "Signing in: before there is a session; password, two-factor and rate limit (lib/two-factor.ts, lib/rate-limit.ts)",
  "POST /api/admin/auth/forgot": "Asking for a password reset by email: before there is a session; rate limited, the same answer for any address",
  "POST /api/admin/auth/reset": "Setting a new password from the emailed reset token; rate limited",
  "POST /api/admin/auth/invitation": "Accepting a staff invitation from its emailed token, counted against the sign-in limit",
  "POST /api/admin/auth/logout": "Signing out: ends whatever session the cookie names, and changes nothing else",
  "GET /api/admin/auth/me": "Says who is signed in (getSessionAdmin), or nobody; shows no venue data without a session",
  "GET /api/admin/auth/password": "The member of staff's own password status: its own session check, 401 without one (lib/password-routes.ts)",
  "POST /api/admin/auth/password": "Changing one's own password: its own session check, 401 without one (lib/password-routes.ts)",
};

/** Library functions a handler may call instead, each checked below to call `requireAdmin` itself. */
const GUARDS: Record<string, string> = {
  venueScope: "src/lib/dated-changes-routes.ts",
  courtScope: "src/lib/dated-changes-routes.ts",
  staffLadder: "src/lib/ladder-access.ts",
  staffLeague: "src/lib/league-access.ts",
  staffTeamLeague: "src/lib/team-league-access.ts",
  staffTournament: "src/lib/tournament-access.ts",
};

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? routeFiles(p) : e.name === "route.ts" ? [p] : [];
  });
}

/** The functions a file defines at its top level, by name, and the names of what each calls. */
function localFunctions(source: ts.SourceFile): Map<string, ts.Node> {
  const out = new Map<string, ts.Node>();
  for (const st of source.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) out.set(st.name.text, st);
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer) out.set(d.name.text, d.initializer);
  }
  return out;
}

function calledNames(node: ts.Node): Set<string> {
  const names = new Set<string>();
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n)) {
      const e = n.expression;
      if (ts.isIdentifier(e)) names.add(e.text);
      // A function passed along (`withVenue(req, handler)`) is called too.
      for (const a of n.arguments) if (ts.isIdentifier(a)) names.add(a.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return names;
}

/** Whether `start` calls one of `targets`, following the functions of the same file it calls. */
function reaches(source: ts.SourceFile, start: ts.Node, targets: Set<string>): string | null {
  const local = localFunctions(source);
  const seen = new Set<ts.Node>();
  const queue: ts.Node[] = [start];
  while (queue.length > 0) {
    const n = queue.shift()!;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const name of calledNames(n)) {
      if (targets.has(name)) return name;
      const next = local.get(name);
      if (next) queue.push(next);
    }
  }
  return null;
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
}

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

/** Every handler an admin route file exports: `METHOD /api/admin/...`, with its node. */
function handlers(): { key: string; source: ts.SourceFile; node: ts.Node }[] {
  const out: { key: string; source: ts.SourceFile; node: ts.Node }[] = [];
  for (const file of routeFiles(ADMIN)) {
    const rel = path.relative(ADMIN, path.dirname(file)).split(path.sep).join("/");
    const route = "/api/admin" + (rel ? `/${rel}` : "");
    const source = parse(file);
    const exported = (st: ts.Statement) => ts.canHaveModifiers(st) && (ts.getModifiers(st) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    for (const st of source.statements) {
      if (!exported(st)) continue;
      if (ts.isFunctionDeclaration(st) && st.name && METHODS.has(st.name.text)) out.push({ key: `${st.name.text} ${route}`, source, node: st });
      if (ts.isVariableStatement(st))
        for (const d of st.declarationList.declarations)
          if (ts.isIdentifier(d.name) && METHODS.has(d.name.text) && d.initializer) out.push({ key: `${d.name.text} ${route}`, source, node: d.initializer });
    }
    // `export { GET, POST } from "..."` or `export { handler as GET }`: say so here rather than guess.
    for (const st of source.statements)
      if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause))
        for (const el of st.exportClause.elements) if (METHODS.has(el.name.text)) out.push({ key: `${el.name.text} ${route}`, source, node: st });
  }
  return out;
}

describe("every admin handler checks the staff session itself", () => {
  const found = handlers();

  it("finds the admin handlers", () => {
    expect(found.length).toBeGreaterThan(300);
  });

  it("each calls requireAdmin or requireOwner, in the handler, a function of its file, or a listed guard", () => {
    const targets = new Set([...CHECKS, ...Object.keys(GUARDS)]);
    const unchecked = found.filter((h) => !(h.key in NO_SESSION) && !reaches(h.source, h.node, targets)).map((h) => h.key);
    expect(unchecked.sort()).toEqual([]);
  });

  it("each listed guard calls requireAdmin itself", () => {
    const wrong = Object.entries(GUARDS).filter(([name, file]) => {
      const source = parse(path.join(ROOT, file));
      const fn = localFunctions(source).get(name);
      return !fn || reaches(source, fn, new Set(["requireAdmin"])) === null;
    });
    expect(wrong.map(([name, file]) => `${name} in ${file}`)).toEqual([]);
  });

  it("the handlers answering without a session are the sign-in ones, and exist", () => {
    const keys = new Set(found.map((h) => h.key));
    expect(Object.keys(NO_SESSION).filter((k) => !keys.has(k) || !k.includes("/api/admin/auth/"))).toEqual([]);
  });

  it("password routes read the session themselves", () => {
    const source = parse(path.join(ROOT, "src/lib/password-routes.ts"));
    const local = localFunctions(source);
    for (const name of ["passwordStatusRoute", "changeRoute"]) expect(reaches(source, local.get(name)!, new Set(["getSessionAdmin"])), name).toBe("getSessionAdmin");
  });
});
