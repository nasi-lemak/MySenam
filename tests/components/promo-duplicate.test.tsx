// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { PromosPanel } from "../../src/components/admin/CreditTab";
import type { Court } from "../../src/lib/types";
import type { ManagedVenue } from "../../src/components/admin/shared";

/**
 * Promo codes on the staff screen (brief 9a–9c): *Duplicate* fills the form from a code for checking before it is
 * created (never its uses, nor a date already past; a new name); the code itself stays as issued. A first-time code and
 * a code for other branches are made from the same form and listed so.
 */

const COURTS = [{ id: 11, venueId: 3, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 30, capacity: 1, activities: [] }] as unknown as Court[];
const VENUES = [{ id: 3, name: "Club", courts: COURTS }] as unknown as ManagedVenue[];
const RAYA = {
  id: 1,
  code: "RAYA20",
  venueId: 3,
  venueName: "Club",
  sport: "badminton",
  description: "20% off for Raya",
  kind: "percent",
  value: 20,
  minHours: 2,
  validFrom: "2020-04-01",
  validTo: "2020-04-30",
  maxUses: 100,
  maxPerCustomer: 1,
  used: 87,
  status: "active",
  combinable: false,
  days: [6, 0],
  fromMin: null,
  untilMin: null,
  firstTime: true,
  branches: [{ id: 4, name: "South" }],
  unusableReason: "Ran out on 2020-04-30",
};
const FROM_SOUTH = { ...RAYA, id: 2, code: "SOUTH5", venueId: 4, venueName: "South", firstTime: false, branches: [{ id: 3, name: "Club" }], unusableReason: undefined, validTo: "2099-01-01" };

let sent: { url: string; body: Record<string, unknown> }[];
const json = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });

beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return json({ promos: [RAYA, FROM_SOUTH], stacking: "never", branches: [{ id: 4, name: "South" }] });
      sent.push({ url, body: JSON.parse(String(init!.body)) });
      return json({ promo: { code: "RAYA20-2" } }, 201);
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("duplicating a promo code", () => {
  it("fills the form from it, without its uses or its past dates, under a new name, and sends nothing until created", async () => {
    render(<PromosPanel venues={VENUES} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Duplicate RAYA20 as a new code" }));
    });
    expect(sent).toHaveLength(0);
    expect(screen.getByTestId("promo-copy-note").textContent).toContain("A new code from RAYA20's terms");
    expect((screen.getByPlaceholderText("RAYA20") as HTMLInputElement).value).toBe("RAYA20-2");
    expect((screen.getByPlaceholderText("20% off for Raya") as HTMLInputElement).value).toBe("20% off for Raya");
    // Ran out: the end is left for staff, so the form cannot be sent until it is chosen.
    expect((screen.getByLabelText("Until", { selector: "input[type=date]" }) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("First booking only") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("South") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: "Sat" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.change(screen.getByLabelText("Until", { selector: "input[type=date]" }), { target: { value: "2099-05-31" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create code" }));
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({
      code: "RAYA20-2",
      kind: "percent",
      value: 20,
      sport: "badminton",
      minHours: 2,
      maxUses: 100,
      maxPerCustomer: 1,
      validTo: "2099-05-31",
      days: [6, 0],
      firstTime: true,
      branchIds: [4],
      copiedFrom: "RAYA20",
    });
    expect(sent[0].body.used).toBeUndefined();
    // The original has no way to be changed: withdrawn or copied only.
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
  });

  it("lists a first-time code, the branches it covers, and another branch's code without a withdraw button here", async () => {
    render(<PromosPanel venues={VENUES} />);
    await act(async () => {});
    expect(screen.getByText(/first booking only · also at South/)).toBeTruthy();
    expect(screen.getByText(/made at South/)).toBeTruthy();
    // SOUTH5 is usable but South's own: withdrawn there, not here.
    expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
  });
});
