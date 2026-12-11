// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

import { GoLiveBanner } from "../../src/components/admin/GoLiveBanner";
import type { VenueOffer } from "../../src/lib/venue-offer";

/**
 * COM-14: a draft venue asking to go live on the marketplace is told, beside the button, what it is offered as the
 * pricing page states it (`venueOffer`: free while launching, or the least a month and the free months) and that the
 * platform owner approves each venue by hand, with no time promised; once sent, only that it waits for a person.
 */

let status: Record<string, unknown>;
const json = (body: unknown) => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (url.startsWith("/api/admin/test-bookings") ? json({ bookings: [] }) : json(status)))
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const base = { state: "draft", suspension: null, missing: [] };
const offer = (over: Partial<VenueOffer>): VenueOffer => ({ pricing: { kind: "free" }, fromFee: null, freeMonths: 1, gateway: "billplz", whatsapp: false, pack: null, ...over });

async function show(s: Record<string, unknown>) {
  status = s;
  render(<GoLiveBanner venueId={7} refreshKey="x" onChange={() => {}} />);
  await act(async () => {});
}

describe("asking to go live on the marketplace", () => {
  it("states the offer as /pricing does when nothing is charged, and that the platform owner approves by hand with no time promised", async () => {
    await show({ ...base, request: { status: "draft", reason: null }, offer: offer({}), approvalByHand: true });
    const box = screen.getByTestId("golive-offer");
    expect(box.textContent).toContain("What going live means");
    expect(box.textContent).toContain("Nothing to pay: listing is free while we launch.");
    expect(box.textContent).toContain("takes no cut of what your customers pay you");
    expect(box.textContent).not.toMatch(/invoice|a month/);
    expect(box.textContent).toContain("The platform owner checks each venue by hand before it goes live. No time is set for the check.");
    expect(screen.getByRole("link", { name: /Prices and terms/ }).getAttribute("href")).toBe("/pricing");
    expect(screen.getByRole("button", { name: "Ask to go live" })).toBeTruthy();
  });

  it("states the least a month and the free months when plans by size are set", async () => {
    const tiers = { kind: "tiers" as const, tiers: [{ name: "Starter", from: 1, upTo: 5, monthlyFee: 19.9 }], extraEach: 0 };
    await show({ ...base, request: { status: "draft", reason: null }, offer: offer({ pricing: tiers, fromFee: 19.9, freeMonths: 3 }), approvalByHand: true });
    expect(screen.getByTestId("golive-offer").textContent).toContain(
      "From RM19.90 a month, by how many courts and rooms you have. Nothing while you set up; once you are live, the rest of that month and 3 more months free."
    );
  });

  it("states one fee for every venue as such, in the site's one money format (B135)", async () => {
    await show({ ...base, request: { status: "draft", reason: null }, offer: offer({ pricing: { kind: "flat", fee: 30 }, fromFee: 30, freeMonths: 0 }), approvalByHand: true });
    expect(screen.getByTestId("golive-offer").textContent).toContain("RM30 a month, the same for every venue. Nothing while you set up; once you are live, the rest of that month free.");
  });

  it("once sent, says only that a person approves it, with no time promised", async () => {
    await show({ ...base, request: { status: "pending", reason: null }, offer: offer({}), approvalByHand: true });
    const box = screen.getByTestId("golive-offer");
    expect(box.textContent).not.toContain("What going live means");
    expect(box.textContent).toContain("by hand");
  });

  it("says how a branch goes live where branches are approved on their own", async () => {
    await show({ ...base, request: { status: "draft", reason: null }, offer: offer({}), approvalByHand: false });
    expect(screen.getByTestId("golive-offer").textContent).toContain("a branch whose location checks flag nothing goes live on its own");
  });

  it("says nothing of an offer off the marketplace, where the route sends none", async () => {
    await show({ ...base, request: { status: "draft", reason: null } });
    expect(screen.queryByTestId("golive-offer")).toBeNull();
  });
});
