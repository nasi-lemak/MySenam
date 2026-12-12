// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { MarketingPanel } from "../../src/components/admin/MarketingPanel";
import type { ManagedVenue } from "../../src/components/admin/shared";
import { goAhead } from "./site-dialog";

/**
 * *News to customers* narrowed to a group (docs/integrations/messaging.md#news-from-venues-marketing-email): the
 * groups offered, the venue's own activities for regulars, the count asked for the group chosen (a number, never who),
 * what it costs and how an offer goes in, the send confirmed for that count with the group named, and each campaign
 * listed with the group it went to.
 */

let posts: { url: string; body: Record<string, unknown> }[];
let asked: string[];
const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const AUDIENCE = {
  subscribed: 12,
  waiting: 0,
  withdrawn: 0,
  left: 3,
  activities: ["badminton", "futsal"],
  campaigns: [{ id: 1, subject: "Raya hours", body: "x", recipients: 4, sentAt: "2026-12-01 02:00:00", sentBy: null, segment: "regulars:futsal" }],
};

beforeEach(() => {
  posts = [];
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push({ url: String(url), body: JSON.parse(init.body ?? "{}") });
        return json({ recipients: 3, ...AUDIENCE });
      }
      asked.push(String(url));
      const segment = new URL(String(url), "http://localhost").searchParams.get("segment");
      return json(segment ? { ...AUDIENCE, segment, segmentCount: segment === "lapsed:60" ? 3 : 0 } : AUDIENCE);
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const venues = [{ id: 3, name: "News Hall", courts: [] }] as unknown as ManagedVenue[];
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("sending to a group of those who agreed", () => {
  it("offers the groups, counts the one chosen, and sends to it once confirmed", async () => {
    render(<MarketingPanel venues={venues} />);
    await settle();
    const to = screen.getByTestId("mkt-segment") as HTMLSelectElement;
    expect([...to.options].map((o) => o.textContent)).toEqual([
      "Everybody who agreed",
      "Not back for 30 days",
      "Not back for 60 days",
      "Not back for 90 days",
      "Membership ends within 14 days",
      "Membership ends within 30 days",
      "Regulars of Badminton",
      "Regulars of Futsal",
    ]);
    expect(screen.getByRole("button", { name: "Send to 12" })).toBeTruthy();
    expect(screen.getByText(/none of your message credit is spent/)).toBeTruthy();
    expect(screen.getByText(/quote one of your promo codes/)).toBeTruthy();
    // The campaigns sent say which group they went to.
    expect(screen.getByText(/to 4 · Regulars of Futsal/)).toBeTruthy();

    await act(async () => void fireEvent.change(to, { target: { value: "lapsed:60" } }));
    await settle();
    expect(asked.some((u) => u.includes("segment=lapsed%3A60"))).toBe(true);
    expect(screen.getByTestId("mkt-segment-count").textContent).toContain("Came here before, and nothing since 60 days ago");
    expect(screen.getByTestId("mkt-segment-count").textContent).toContain("3 of those who agreed are in this group now.");
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "We miss you" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Mornings are quiet this month." } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Send to 3" })));
    const said = await goAhead();
    expect(said).toContain("Email this to 3 customers?");
    expect(said).toContain("Not back for 60 days.");
    expect(posts).toEqual([
      { url: "/api/admin/marketing", body: { venueId: 3, action: "send", subject: "We miss you", body: "Mornings are quiet this month.", segment: "lapsed:60" } },
    ]);
  });

  it("cannot send to a group nobody who agreed is in", async () => {
    render(<MarketingPanel venues={venues} />);
    await settle();
    await act(async () => void fireEvent.change(screen.getByTestId("mkt-segment"), { target: { value: "expiring:14" } }));
    await settle();
    expect(screen.getByTestId("mkt-segment-count").textContent).toContain("0 of those who agreed");
    expect((screen.getByRole("button", { name: "Send to 0" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
