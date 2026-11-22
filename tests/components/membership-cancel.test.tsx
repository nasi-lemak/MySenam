// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { MembershipCancel } from "../../src/components/admin/MembershipCancel";
import { LanguageProvider } from "../../src/components/Language";

/**
 * A manager cancelling a membership (components/admin/MembershipCancel.tsx; lib/membership-refunds.ts): the three choices,
 * nothing by default, the amount and how it is worked out shown before confirming, the choice sent, and what went back said.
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
const quote = (over: Record<string, unknown> = {}) => ({
  quote: { membershipId: 7, code: "MB-PR01", paid: 300, refunded: 0, refundable: 300, months: 6, unusedMonths: 4, amounts: { nothing: 0, unused: 200, all: 300 }, way: "counter", ...over },
});
const membership = { id: 7, code: "MB-PR01", holderName: "Siti" };

describe("cancelling a membership", () => {
  it("offers nothing, the unused months or all of it, shows the amount first, and sends the choice", async () => {
    route = (u, m) => {
      if (u === "/api/admin/memberships/7/void" && m === "GET") return json(quote());
      if (u === "/api/admin/memberships/7/void" && m === "POST") return json({ membership: { status: "void" }, refunded: 200 });
      return undefined;
    };
    const done = vi.fn();
    await show(<MembershipCancel membership={membership} onDone={done} onClose={() => undefined} />);
    expect(screen.getByText("Cancel Siti's membership (MB-PR01)? Member rates stop for them at once.")).toBeTruthy();
    expect((screen.getByLabelText("Nothing") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("Nothing goes back: the sale stays sold, with no credit note.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("The unused whole months"));
    expect(screen.getByText("4 of 6 months unused: RM200 of RM300")).toBeTruthy();
    expect(screen.getByText("Paid at the counter: a credit note, and owed back at the counter until somebody hands it over.")).toBeTruthy();
    expect(screen.getByText("What it already gave (member prices on bookings already made, classes included) is not taken back.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("All of it"));
    expect(screen.getByText("All of it: RM300 of RM300")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("The unused whole months"));
    fireEvent.click(screen.getByText("Cancel the membership"));
    await settle();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ giveBack: "unused" });
    expect(done).toHaveBeenCalledWith("MB-PR01 cancelled. Bookings already made keep the price they were given. RM200 given back, with a credit note.");
  });

  it("says what was refunded before, the online way, and a term too short for months, in Malay too", async () => {
    route = (u, m) => (u === "/api/admin/memberships/7/void" && m === "GET" ? json(quote({ refunded: 250, refundable: 50, amounts: { nothing: 0, unused: 50, all: 50 }, way: "online" })) : undefined);
    await show(<MembershipCancel membership={membership} onDone={() => undefined} onClose={() => undefined} />);
    fireEvent.click(screen.getByLabelText("The unused whole months"));
    expect(screen.getByText("4 of 6 months unused: RM50 of RM300")).toBeTruthy();
    expect(screen.getByText("RM250 of it was given back before; no more than the rest can go back.")).toBeTruthy();
    expect(screen.getByText("Paid online: owed back on its payment, refunded from Refunds owed.")).toBeTruthy();

    document.body.innerHTML = "";
    route = (u, m) => (u === "/api/admin/memberships/7/void" && m === "GET" ? json(quote({ months: 0, unusedMonths: 0, amounts: { nothing: 0, unused: 0, all: 300 } })) : undefined);
    await show(<MembershipCancel membership={membership} onDone={() => undefined} onClose={() => undefined} />, "ms");
    fireEvent.click(screen.getByLabelText("Bulan penuh yang belum digunakan"));
    expect(screen.getByText("Ia dijual untuk kurang daripada sebulan penuh, jadi tiada bulan yang belum digunakan.")).toBeTruthy();
  });

  it("says the server's refusal and keeps the panel open", async () => {
    route = (u, m) => {
      if (u === "/api/admin/memberships/7/void" && m === "GET") return json(quote());
      if (m === "POST") return json({ error: "This membership is already cancelled." }, false);
      return undefined;
    };
    const done = vi.fn();
    await show(<MembershipCancel membership={membership} onDone={done} onClose={() => undefined} />);
    fireEvent.click(screen.getByText("Cancel the membership"));
    await settle();
    expect(done).not.toHaveBeenCalled();
    expect(screen.getByText("This membership is already cancelled.")).toBeTruthy();
  });
});
