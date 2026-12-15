import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * The OpenAPI description of the public API (docs/integrations/openapi.yaml) names every route under src/app/api/v1 with each method
 * it answers, and nothing else, and every operation says which key scope it needs. Read line by line: the file keeps the indentation
 * these patterns expect (paths at two spaces, methods at four).
 */

const root = path.join(__dirname, "..");
const spec = fs.readFileSync(path.join(root, "docs/integrations/openapi.yaml"), "utf8");
// As `ApiScope` in src/lib/api-keys.ts; health is a gateway's own key (ADR 0106).
const SCOPES = ["availability", "occupancy", "read", "write", "entry", "health"];

/** `/bookings/{code}` → its methods, as the description lists them, each with the scope its `security` names. */
const ALTERNATIVES: string[] = [];

function described(): Map<string, Map<string, string | null>> {
  const out = new Map<string, Map<string, string | null>>();
  const lines = spec.split("\n");
  const start = lines.indexOf("paths:");
  const end = lines.findIndex((l, i) => i > start && /^\S/.test(l));
  let route: string | null = null;
  let method: string | null = null;
  for (const line of lines.slice(start + 1, end)) {
    const p = /^ {2}(\/\S*):$/.exec(line);
    if (p) {
      route = p[1];
      out.set(route, new Map());
      continue;
    }
    const m = /^ {4}(get|post|put|patch|delete):$/.exec(line);
    if (m && route) {
      method = m[1].toUpperCase();
      out.get(route)!.set(method, null);
      continue;
    }
    // An operation may list alternatives (a gateway's health key, or an older venue-wide occupancy key): the first is
    // the scope the route asks for, and every one is collected so each is checked to be a real scope.
    const s = /^ {8}- apiKey: \[(\w+)\]$/.exec(line);
    if (s && route && method) {
      ALTERNATIVES.push(`${method} ${route} ${s[1]}`);
      if (out.get(route)!.get(method) == null) out.get(route)!.set(method, s[1]);
    }
  }
  return out;
}

/** Each route.ts under src/app/api/v1 → the methods it exports. */
function routes(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const base = path.join(root, "src/app/api/v1");
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "route.ts") {
        const route = `/${path.relative(base, dir).split(path.sep).map((s) => s.replace(/^\[(\w+)\]$/, "{$1}")).join("/")}`;
        const source = fs.readFileSync(full, "utf8");
        out.set(route, new Set([...source.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1])));
      }
    }
  };
  walk(base);
  return out;
}

describe("the OpenAPI description", () => {
  it("is OpenAPI 3.1", () => {
    expect(spec).toMatch(/^openapi: 3\.1\.\d+$/m);
  });

  it("describes every /api/v1 route with each method it answers", () => {
    const doc = described();
    for (const [route, methods] of routes()) {
      expect(doc.has(route), `${route} is not in openapi.yaml`).toBe(true);
      expect([...doc.get(route)!.keys()].sort(), route).toEqual([...methods].sort());
    }
  });

  it("describes no route or method that is not there", () => {
    const real = routes();
    for (const [route, methods] of described()) {
      expect(real.has(route), `${route} has no route.ts`).toBe(true);
      for (const method of methods.keys()) expect(real.get(route)!.has(method), `${method} ${route}`).toBe(true);
    }
  });

  it("names the key scope each operation needs", () => {
    for (const [route, methods] of described())
      for (const [method, scope] of methods) expect(SCOPES, `${method} ${route}`).toContain(scope);
    for (const listed of ALTERNATIVES) expect(SCOPES, listed).toContain(listed.split(" ")[2]);
  });

  it("names the scope the route itself asks for", () => {
    const real = path.join(root, "src/app/api/v1");
    for (const [route, methods] of described()) {
      const file = path.join(real, ...route.slice(1).split("/").map((s) => s.replace(/^\{(\w+)\}$/, "[$1]")), "route.ts");
      const source = fs.readFileSync(file, "utf8");
      for (const [method, scope] of methods) {
        const body = source.slice(source.indexOf(`export async function ${method}`));
        // The options after the scope (`{ courtScoped: true }`, ADR 0106) narrow what a key sees, never its scope.
        const asked = /apiCaller\(req(?:, "(\w+)")?(?:, \{[^}]*\})?\)/.exec(body)?.[1] ?? "read";
        expect(asked, `${method} ${route}`).toBe(scope);
      }
    }
  });
});
