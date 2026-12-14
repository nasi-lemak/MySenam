import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { POST as create } from "../src/app/api/plans/route";
import { PATCH as close, POST as vote } from "../src/app/api/plans/[id]/route";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { groupPlan, PLAN_VOTER_COOKIE, pruneGroupPlans, readPlanInput } from "../src/lib/group-plans";
import { addDays, todayISO } from "../src/lib/time";

function input() {
  return {
    sport: "badminton", area: "Petaling Jaya", fromHour: 18, toHour: 21, minutes: 60, people: 4,
    dates: [addDays(todayISO(), 1), addDays(todayISO(), 2)],
  };
}

function request(path: string, method: string, body?: unknown, cookie?: string) {
  return new NextRequest(`http://localhost${path}`, {
    method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function user(n: number) {
  const made = await registerUser({ name: `Organiser ${n}`, email: `group-planner-${n}@example.my`, phone: `017555000${n}`, password: "an example password" });
  if (!made.ok) throw new Error(made.error);
  const session = await createSession(made.user.id);
  return { id: made.user.id, cookie: `${SESSION_COOKIE}=${session.token}` };
}

describe("group date polls", () => {
  it("validates distinct dates and omits precise location and identity from the saved choices", () => {
    const values = input();
    expect(readPlanInput({ ...values, dates: [values.dates[0], values.dates[0]] })).toBeNull();
    expect(readPlanInput({ ...values, dates: ["2027-02-30", values.dates[1]] })).toBeNull();
    expect(readPlanInput({ ...values, fromHour: 22 })).toBeNull();
    expect(readPlanInput({ ...values, near: "3.1,101.6", taking: "12" })).toEqual({
      choices: { sport: values.sport, area: values.area, fromHour: 18, toHour: 21, minutes: 60, people: 4 },
      dates: values.dates,
    });
  });

  it("creates for an organiser, changes an anonymous ballot, and closes only for the owner", async () => {
    const organiser = await user(1);
    const other = await user(2);
    const values = input();
    expect((await create(request("/api/plans", "POST", values))).status).toBe(401);
    const created = await create(request("/api/plans", "POST", values, organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}`;
    const first = await vote(request(path, "POST", { option: 0 }), context);
    expect(first.status).toBe(200);
    const browser = first.cookies.get(PLAN_VOTER_COOKIE)!;
    expect(browser.httpOnly).toBe(true);
    expect((await groupPlan(id, organiser.id, browser.value))?.voted).toBe(0);
    expect((await vote(request(path, "POST", { option: 1 }, `${browser.name}=${browser.value}`), context)).status).toBe(200);
    const view = await groupPlan(id, null);
    expect(view?.options.map(o => o.votes)).toEqual([0, 1]);
    expect(view).toMatchObject({ owner: false, voted: null });
    expect(view?.options[0].path).toContain("people=4");
    expect(view).not.toHaveProperty("owner_id");
    expect((await close(request(path, "PATCH", undefined, other.cookie), context)).status).toBe(404);
    expect((await close(request(path, "PATCH", undefined, organiser.cookie), context)).status).toBe(200);
    expect((await vote(request(path, "POST", { option: 0 }), context)).status).toBe(409);
    expect((await groupPlan(id, organiser.id))?.closed).toBe(true);
    await getDb().prepare("UPDATE group_plans SET expires_at = now() - INTERVAL '1 day' WHERE id = ?").run(id);
    expect(await groupPlan(id, organiser.id)).toBeNull();
    await pruneGroupPlans();
    expect(await getDb().prepare("SELECT plan_id FROM group_plan_votes WHERE plan_id = ?").get(id)).toBeUndefined();
  });
  it("only lets the organiser finalise a valid future date, and never changes a closed selection", async () => {
    const organiser = await user(3);
    const other = await user(4);
    const created = await create(request("/api/plans", "POST", input(), organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    const context = { params: Promise.resolve({ id }) };
    const path = `/api/plans/${id}`;
    expect((await close(request(path, "PATCH", { option: 1 }), context)).status).toBe(401);
    expect((await close(request(path, "PATCH", { option: 1 }, other.cookie), context)).status).toBe(404);
    expect((await close(request(path, "PATCH", { option: "1" }, organiser.cookie), context)).status).toBe(400);
    expect((await close(request(path, "PATCH", { option: 2 }, organiser.cookie), context)).status).toBe(404);
    expect((await groupPlan(id, null))?.selected).toBeNull();
    expect((await close(request(path, "PATCH", { option: 1 }, organiser.cookie), context)).status).toBe(200);
    expect(await groupPlan(id, null)).toMatchObject({ closed: true, selected: 1, owner: false });
    expect((await close(request(path, "PATCH", { option: 1 }, organiser.cookie), context)).status).toBe(200);
    expect((await close(request(path, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(404);
    expect((await vote(request(path, "POST", { option: 0 }), context)).status).toBe(409);
    expect((await groupPlan(id, null))?.selected).toBe(1);
  });

  it("refuses to select a date that has passed since poll creation", async () => {
    const organiser = await user(5);
    const created = await create(request("/api/plans", "POST", input(), organiser.cookie));
    expect(created.status).toBe(201);
    const id = (await created.json()).path.split("/").at(-1) as string;
    await getDb().prepare("UPDATE group_plans SET dates = ? WHERE id = ?").run(JSON.stringify([addDays(todayISO(), -1), addDays(todayISO(), 2)]), id);
    const context = { params: Promise.resolve({ id }) };
    expect((await close(request(`/api/plans/${id}`, "PATCH", { option: 0 }, organiser.cookie), context)).status).toBe(404);
    expect(await groupPlan(id, null)).toMatchObject({ closed: false, selected: null });
  });
});
