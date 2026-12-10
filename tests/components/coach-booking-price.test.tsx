// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import CoachBooking from "../../src/components/CoachBooking";
import { shortDate } from "../../src/lib/region";

/**
 * A lesson's price is said before it is booked, the coach's fee and the court's (audit FAM-14): a named coach's fee for
 * the length chosen and the court's price as the booking would get it; at a venue that gives whichever coach is free,
 * the range of its coaches' fees. The confirmation writes the day out and names whom the lesson is for.
 */

let posted: Record<string, unknown> | null;
let quoted: string[];

beforeEach(() => {
  posted = null;
  quoted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (url.startsWith("/api/coaching/slots"))
        return { ok: true, json: async () => ({ starts: [{ minute: 600, maxLength: 120 }], policy: { lengths: [60, 90], minLength: 60, maxLength: 120, lengthStep: 30, defaultLength: 60 } }) };
      if (url.startsWith("/api/quote")) {
        quoted.push(url);
        return { ok: true, json: async () => ({ total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }) };
      }
      if (url === "/api/bookings" && init?.method === "POST") {
        posted = JSON.parse(init.body ?? "{}");
        return {
          ok: true,
          json: async () => ({
            booking: { id: 9, code: "MS-LES123", date: "2026-11-02", startMin: 600, endMin: 660, totalPrice: 95, paymentStatus: "unpaid", phone: "0123456789", name: "Priya Test", participantName: "Arjun", coachId: 7 },
            bookings: [],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pick = async () => {
  await act(async () => {});
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "10:00 AM" })));
  await act(async () => {});
};

describe("a lesson's price", () => {
  it("is said before the button: the coach's fee for the length and the court's", async () => {
    render(<CoachBooking venueId={3} venueName="Court House" coach={{ id: 7, name: "Kumar", sports: ["tennis"], rate: 80 }} dates={["2026-11-02"]} payOnline={false} timeZone="Asia/Kuala_Lumpur" />);
    await pick();
    expect(quoted[0]).toBe("/api/quote?venueId=3&sport=tennis&date=2026-11-02&start=600&minutes=60");
    const price = screen.getByTestId("lesson-price");
    expect(price.textContent).toBe("Price: RM95 (RM80 for the coach and RM15 for the court)");
    const button = screen.getByRole("button", { name: /^Book/ });
    expect(price.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Ninety minutes: the coach's fee for ninety.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "90 min" })));
    await act(async () => {});
    expect(screen.getByTestId("lesson-price").textContent).toBe("Price: RM135 (RM120 for the coach and RM15 for the court)");
  });

  it("where the venue gives the coach, says the range of its coaches' fees", async () => {
    render(
      <CoachBooking
        venueId={3}
        venueName="Court House"
        coach={{ id: null, name: "", sports: ["tennis"], rates: { tennis: { min: 60, max: 80 } } }}
        dates={["2026-11-02"]}
        payOnline={false}
        timeZone="Asia/Kuala_Lumpur"
      />
    );
    await pick();
    expect(screen.getByTestId("lesson-price").textContent).toBe("Price: RM15 for the court and RM60–RM80 for the coach, by who is given");
  });
});

describe("a lesson booked", () => {
  it("writes the day out, names whom it is for, and sent an attempt key", async () => {
    render(<CoachBooking venueId={3} venueName="Court House" coach={{ id: 7, name: "Kumar", sports: ["tennis"], rate: 80 }} dates={["2026-11-02"]} payOnline={false} timeZone="Asia/Kuala_Lumpur" />);
    await pick();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Priya Test" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0123456789" } });
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book/ }).closest("form")!));
    expect(String(posted?.attemptKey)).toMatch(/^[A-Za-z0-9-]{16,100}$/);
    expect(screen.getByTestId("lesson-for").textContent).toBe("For Arjun");
    expect(document.body.textContent).toContain(shortDate("2026-11-02", "en", true));
    expect(document.body.textContent).not.toContain("2026-11-02");
  });
});
