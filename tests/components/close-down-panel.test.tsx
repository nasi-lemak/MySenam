// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { CloseDownPanel } from "../../src/components/admin/CloseDownPanel";
import { LanguageProvider } from "../../src/components/Language";

/**
 * A venue's close-down screen (components/admin/CloseDownPanel.tsx; lib/venue-closedown.ts, ADR 0093): the platform owner starts it,
 * sees what the venue owes by type with counts and amounts and settles each line; a manager reads the same list and asks for one.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null }[];
type Route = (url: string, method: string) => unknown;
let route: Route = () => undefined;
const json = (body: unknown, ok = true, status = ok ? 200 : 409) => ({ ok, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  calls = [];
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(url), method, body: init?.body ? JSON.parse(init.body) : null });
      return route(String(url), method) ?? json({});
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const show = async (node: React.ReactNode, locale: "en" | "ms" = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await settle();
};

const state = (over: Record<string, unknown> = {}) => ({
  venueId: 4,
  venueName: "Dewan Tutup",
  draft: false,
  closedAt: null,
  closingSince: null,
  closingBy: null,
  closingReason: null,
  closedMarkedAt: null,
  closedMarkedBy: null,
  request: null,
  today: "2026-12-01",
  afterClosingDate: false,
  ...over,
});
const closing = {
  state: state({ closedAt: "2026-12-10", closingSince: "2026-12-01 09:00:00", closingBy: "Owner", closingReason: "The lease ends" }),
  lines: [
    { line: "bookings", count: 3, amount: 54, settled: null, done: false },
    { line: "credit", count: 2, amount: 80, credit: "owed", settled: null, done: false },
    { line: "passes", count: 1, amount: 100, settled: null, done: false },
    { line: "memberships", count: 1, amount: 40, settled: null, done: false },
    { line: "entries", count: 0, amount: 0, settled: null, done: true },
    { line: "refunds", count: 1, amount: 18, settled: { reason: "Handed back at the counter", by: "Owner", at: "2026-12-02" }, done: true },
    { line: "invoices", count: 0, amount: 0, settled: null, done: true },
  ],
  holders: [{ userId: 9, name: "Aminah", email: "aminah@example.my", balance: 50 }],
  mayClose: false,
};

describe("a venue's close-down", () => {
  it("shows the owner every liability by type with counts and amounts, and settles a line by its existing path", async () => {
    route = (u, m) => {
      if (u === "/api/admin/close-down?venueId=4") return json(closing);
      if (u === "/api/admin/close-down" && m === "POST") return json({ ok: true, settled: 3, left: [] });
      return undefined;
    };
    await show(<CloseDownPanel venueId={4} venueName="Dewan Tutup" isOwner onChanged={() => undefined} />);
    expect(screen.getByText("Bookings after the closing date")).toBeTruthy();
    expect(screen.getByText("Customers' stored credit")).toBeTruthy();
    expect(screen.getByText("Unused pass entries")).toBeTruthy();
    expect(screen.getByText("Memberships running past the closing date")).toBeTruthy();
    expect(screen.getByText("Tournament and league fees for events after the closing date")).toBeTruthy();
    expect(screen.getByText("Marked settled: Handed back at the counter")).toBeTruthy();
    expect(screen.getByText(/Aminah \(aminah@example\.my\)/)).toBeTruthy();
    // Memberships and passes wait for the day after the closing date.
    expect((screen.getByText("Stop and give back unused months") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText("Mark the venue closed") as HTMLButtonElement).disabled).toBe(true);
    await act(async () => void fireEvent.click(screen.getByText("Cancel and refund in full")));
    await settle();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ venueId: 4, action: "settle", line: "bookings" });
    expect(screen.getByText("Done: 3 settled.")).toBeTruthy();
  });

  it("is read-only for a manager, in their language, and lets them ask the owner for a close-down", async () => {
    route = (u) => (u === "/api/admin/close-down?venueId=4" ? json({ ...closing, holders: [] }) : undefined);
    await show(<CloseDownPanel venueId={4} venueName="Dewan Tutup" isOwner={false} onChanged={() => undefined} />, "ms");
    expect(screen.getByText("Tempahan selepas tarikh penutupan")).toBeTruthy();
    expect(screen.queryByText("Batalkan dan bayar balik sepenuhnya")).toBeNull();
    expect(screen.queryByText("Tandakan selesai")).toBeNull();
  });

  it("sends a manager's request to the owner", async () => {
    route = (u, m) => {
      if (u === "/api/admin/close-down?venueId=4") return json({ state: state(), lines: [], holders: [], mayClose: false });
      if (u === "/api/admin/close-down/request" && m === "POST") return json({ ok: true }, true, 201);
      return undefined;
    };
    await show(<CloseDownPanel venueId={4} venueName="Dewan Tutup" isOwner={false} onChanged={() => undefined} />);
    fireEvent.change(screen.getByLabelText("What should the platform owner know?"), { target: { value: "We are retiring" } });
    await act(async () => void fireEvent.click(screen.getByText("Ask the platform owner to close this venue")));
    await settle();
    expect(calls.find((c) => c.method === "POST")).toMatchObject({ url: "/api/admin/close-down/request", body: { venueId: 4, note: "We are retiring" } });
    expect(screen.getByText("Your request has been sent to the platform owner.")).toBeTruthy();
  });

  it("lets the owner call it off while nothing is settled, with a reason, and names the renewals not restarted", async () => {
    route = (u, m) => {
      if (u === "/api/admin/close-down?venueId=4") return json({ ...closing, state: { ...closing.state, mayCallOff: true } });
      if (u === "/api/admin/close-down" && m === "POST") return json({ ok: true, told: 4, renewalsNotRestarted: [{ membershipId: 2, code: "MB-1", holderName: "Wei" }] });
      return undefined;
    };
    await show(<CloseDownPanel venueId={4} venueName="Dewan Tutup" isOwner onChanged={() => undefined} />);
    await act(async () => void fireEvent.click(screen.getByText("Call it off")));
    // The reason is asked in the page's own dialog; it is required, and cancelling sends nothing.
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Call off the close-down of Dewan Tutup?");
    expect(dialog.textContent).toContain("customers who were told it was closing are told it is staying open");
    expect((within(dialog).getByRole("button", { name: "Call it off" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Never mind" })));
    expect(calls.find((c) => c.method === "POST")).toBeUndefined();
    await act(async () => void fireEvent.click(screen.getByText("Call it off")));
    dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Started by mistake" } });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Call it off" })));
    await settle();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ venueId: 4, action: "callOff", reason: "Started by mistake" });
    expect(screen.getByText(/Dewan Tutup is staying open; 4 customer\(s\) told\. Renewals stopped at the gateway are not restarted; ask these members to renew: MB-1 \(Wei\)/)).toBeTruthy();
  });

  it("offers no call-off once something is settled", async () => {
    route = (u) => (u === "/api/admin/close-down?venueId=4" ? json({ ...closing, state: { ...closing.state, mayCallOff: false } }) : undefined);
    await show(<CloseDownPanel venueId={4} venueName="Dewan Tutup" isOwner onChanged={() => undefined} />);
    expect(screen.queryByText("Call it off")).toBeNull();
  });

  it("lets a manager take back their request", async () => {
    route = (u, m) => {
      if (u === "/api/admin/close-down?venueId=4") return json({ state: state({ request: { at: "2026-12-01 10:00:00", by: "Kay", note: null } }), lines: [], holders: [], mayClose: false });
      if (u === "/api/admin/close-down/request?venueId=4" && m === "DELETE") return json({ ok: true });
      return undefined;
    };
    await show(<CloseDownPanel venueId={4} venueName="Dewan Tutup" isOwner={false} onChanged={() => undefined} />);
    await act(async () => void fireEvent.click(screen.getByText("Take back the request")));
    await settle();
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe("/api/admin/close-down/request?venueId=4");
    expect(screen.getByText("Your request has been taken back.")).toBeTruthy();
  });
});
