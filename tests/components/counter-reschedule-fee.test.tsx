// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { CounterRescheduleFee } from "../../src/components/admin/CounterRescheduleFee";
import type { Booking } from "../../src/lib/types";

/**
 * A customer-requested paid change taken at the counter (docs/features/booking.md, the separately receipted fee):
 * how the fee was paid is asked each time, never assumed (X1-2), so the change is not confirmed until staff say it.
 */

const source = { expectedCents: 500, expectedDate: "2026-12-20", expectedStart: 600, expectedCourtId: 1, expectedChanges: 0 };
const booking = { code: "MS-FEE001", date: "2099-12-20" } as unknown as Booking;
let posts: Record<string, unknown>[];

beforeEach(() => {
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        posts.push(body);
        return body.preview
          ? reply({ preview: { money: { oldPrice: 20, newPrice: 20, difference: 0, settles: "none", rescheduleFee: 5 } }, expectedMoney: { feeCents: 500 } })
          : reply({ money: { rescheduleFeeReceipt: { number: "R-0007" } } });
      }
      return reply(String(url).includes("&date=") ? { source, options: [{ courtId: 1, startMin: 660, courtName: "Court 1", price: 20 }] } : { source });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a paid change's fee at the counter", () => {
  it("starts with no method chosen and confirms nothing until staff say how the fee was paid", async () => {
    const done = vi.fn();
    render(<CounterRescheduleFee booking={booking} onDone={done} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Load fee and available times" })));
    fireEvent.change(screen.getByRole("combobox", { name: "Replacement time" }), { target: { value: "1:660" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Preview change and fee" })));
    const method = screen.getByRole("combobox", { name: "Fee payment method" }) as HTMLSelectElement;
    expect(method.value).toBe("");
    fireEvent.click(screen.getByRole("checkbox"));
    const confirm = screen.getByRole("button", { name: "Confirm paid change" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(method, { target: { value: "qr" } });
    // Changing the method asks for the receipt to be confirmed again.
    fireEvent.click(screen.getByRole("checkbox"));
    expect(confirm.disabled).toBe(false);
    await act(async () => fireEvent.click(confirm));
    expect(posts.at(-1)).toMatchObject({ code: "MS-FEE001", preview: false, via: "qr", received: true });
    expect(done).toHaveBeenCalledWith("Booking changed; fee receipt R-0007.");
  });
});
