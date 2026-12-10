import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { mayUse, type McpTool } from "../src/lib/mcp/registry";
import { OAUTH_SCOPES, type PersonCaller } from "../src/lib/mcp/oauth";
import { managerOnly, STAFF_ACTIONS, staffMay } from "../src/lib/roles";

/**
 * Every assistant tool that changes something is held to the dashboard's own
 * role rule (audit OPS-18). For a member of staff signed in through an
 * assistant, `mayUse` (lib/mcp/registry.ts) checks their role only through the
 * tool's `staffAction`, which `staffMay` answers from `MANAGER_ONLY`
 * (lib/roles.ts): a writing tool without one would be a second list, open to
 * every role holding the scope whatever `MANAGER_ONLY` says.
 *
 * So each writing tool names its `staffAction`, or is listed in `DESK_WORK`
 * with the request the dashboard makes for the same thing; this test holds
 * that request open to the front desk, so moving it onto `MANAGER_ONLY`
 * fails here until the tool names a `staffAction` that follows it.
 */
const DESK_WORK: Record<string, string> = {
  // Staff book at the counter through the booking route itself, with their session.
  create_booking: "POST /api/bookings",
  cancel_booking: "POST /api/admin/bookings/cancel",
};

let tools: McpTool[];
beforeAll(async () => {
  tools = (await import("../src/lib/mcp/protocol")).ALL_TOOLS;
});

const writes = (t: McpTool) => t.annotations.readOnlyHint === false || t.authority === "write" || t.authority === "signedIn";

describe("assistant tools that change something follow the dashboard's role rule", () => {
  it("finds the tools, and some that write", () => {
    expect(tools.length).toBeGreaterThan(10);
    expect(tools.filter(writes).length).toBeGreaterThan(5);
  });

  it("no writing tool is public, or says it only reads", () => {
    expect(tools.filter((t) => writes(t) && (t.authority === "public" || t.annotations.readOnlyHint)).map((t) => t.name)).toEqual([]);
  });

  it("each writing tool names its staffAction, or is desk work listed with the request it mirrors", () => {
    const loose = tools.filter((t) => writes(t) && t.staffAction === undefined && !(t.name in DESK_WORK)).map((t) => t.name);
    expect(loose).toEqual([]);
  });

  it("a named staffAction is one the dashboard asks about", () => {
    expect(tools.filter((t) => t.staffAction !== undefined && !(t.staffAction in STAFF_ACTIONS)).map((t) => t.name)).toEqual([]);
  });

  it("the desk work listed is open to the front desk on the dashboard too, and each is a writing tool", () => {
    const byName = new Map(tools.map((t) => [t.name, t]));
    for (const [name, request] of Object.entries(DESK_WORK)) {
      const tool = byName.get(name);
      expect(tool && writes(tool), `${name} is a writing tool`).toBe(true);
      expect(tool?.staffAction, `${name} names a staffAction now: take it off DESK_WORK`).toBeUndefined();
      const [method, path] = request.split(" ");
      expect(managerOnly(method, path), `${request} is manager-only now: give ${name} a staffAction`).toBe(false);
    }
  });

  it("the front desk, even holding every scope, is offered a writing tool only where the dashboard lets it do the same", () => {
    const desk = staffMay("desk");
    const person = (role: PersonCaller["role"]) => ({ caller: null, person: { role, scopes: [...OAUTH_SCOPES] } as unknown as PersonCaller });
    const managers = tools.filter((t) => writes(t) && t.staffAction !== undefined && !desk[t.staffAction]);
    // Changing the venue's settings is a manager's: some writing tools are out of the desk's reach.
    expect(managers.length).toBeGreaterThan(0);
    expect(managers.filter((t) => mayUse(person("desk"), t)).map((t) => t.name)).toEqual([]);
    expect(managers.filter((t) => !mayUse(person("manager"), t)).map((t) => t.name)).toEqual([]);
  });
});
