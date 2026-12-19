// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import EntryCheckInPage from "../../src/app/checkin/entry/[courtId]/page";

/**
 * Letting yourself in at the door where no booking is needed (lib/entries.ts): the venue's waiver is the same box, with the
 * waiver a tap away, as everywhere else it is asked (components/WaiverTick.tsx); every way in waits for it, saying why; and
 * with nothing on the account that lets them in, the venue's passes are a tap away.
 */

let calls: { url: string; method: string; body: unknown }[];
let info: unknown;

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.startsWith("/api/entries?")) return { ok: true, status: 200, json: async () => info };
      if (url === "/api/entries" && method === "POST")
        return { ok: true, status: 200, json: async () => ({ admission: { name: "Bala Raj", stayUntil: "2030-05-01T12:00:00Z" } }) };
      return { ok: false, status: 404, json: async () => ({}) };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const params = Object.assign(Promise.resolve({ courtId: "4" }), { status: "fulfilled", value: { courtId: "4" } });
const show = async () => {
  await act(async () => void render(<EntryCheckInPage params={params} />));
  await act(async () => {});
};
const base = {
  resource: { courtId: 4, name: "Gym", selfCheckIn: true },
  venue: { id: 9, name: "Arena PJ", area: "PJ" },
  level: "quiet",
  signedIn: true,
};

describe("checking yourself in at the door", () => {
  it("waits for the waiver box, saying why, then checks in with it agreed", async () => {
    info = { ...base, mine: { membership: { code: "MB-1", plan: "Monthly" }, travel: null, passes: [], alreadyIn: false, waiverNeeded: true } };
    await show();
    const use = screen.getByRole("button", { name: /Monthly/ }) as HTMLButtonElement;
    expect(use.disabled).toBe(true);
    expect(screen.getByTestId("entry-tick-first").textContent).toBe("Tick the box to agree to the waiver first: then check in.");
    expect(use.getAttribute("aria-describedby")).toBe("entry-tick-first");
    // The same box as the booking form's, with the waiver to read.
    expect(screen.getByRole("link", { name: "Read it" }).getAttribute("href")).toBe("/venue/9/waiver");
    // Shown at once, as the check said it is needed: the venue is not asked again.
    expect(calls.some((c) => c.url.startsWith("/api/venues/9/waiver"))).toBe(false);
    fireEvent.click(screen.getByRole("checkbox", { name: /I have read and agree to Arena PJ's waiver/ }));
    expect(use.disabled).toBe(false);
    expect(screen.queryByTestId("entry-tick-first")).toBeNull();
    await act(async () => void fireEvent.click(use));
    expect(calls.find((c) => c.url === "/api/entries" && c.method === "POST")?.body).toEqual({ courtId: 4, agreeWaiver: true, by: "membership" });
    expect(screen.getByRole("status").textContent).toContain("Bala");
  });

  it("with no waiver to agree to, checks in at once", async () => {
    info = { ...base, mine: { membership: null, travel: null, passes: [{ id: 3, name: "10 visits", code: "PS-3", remaining: 4, dayPass: false, usedToday: false }], alreadyIn: false, waiverNeeded: false } };
    await show();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByTestId("entry-tick-first")).toBeNull();
    expect((screen.getByRole("button", { name: /10 visits/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("with nothing that lets them in, links to the venue's passes", async () => {
    info = { ...base, mine: { membership: null, travel: null, passes: [], alreadyIn: false, waiverNeeded: false } };
    await show();
    expect(screen.getByText(/Nothing on your account lets you in here today/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "See Arena PJ's passes" }).getAttribute("href")).toBe("/venue/9#passes");
  });
});
