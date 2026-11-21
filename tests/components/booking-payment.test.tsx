// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { BookingPayment } from "../../src/components/BookingPayment";
import type { Booking } from "../../src/lib/types";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Paying for a booking, on My Booking and the account page (components/BookingPayment.tsx): an open game's court is
 * never offered *Split the cost*, which the server refuses for it (lib/splits.ts), but the game, where each player pays
 * their own share.
 */

const booking = {
  id: 5,
  code: "MS-PAY001",
  courtId: 1,
  date: addDays(todayISO(), 3),
  startHour: 20,
  endHour: 22,
  totalPrice: 40,
  status: "confirmed",
  paymentStatus: "unpaid",
  classId: null,
  holdUntil: null,
} as unknown as Booking;

describe("paying for a booking", () => {
  it("offers splitting the cost of a court that is not a game", () => {
    render(<BookingPayment booking={booking} phone="0123456789" payOnline venueName="Arena" />);
    expect(screen.getByText("Split the cost")).toBeTruthy();
    expect(screen.queryByTestId("split-on-game")).toBeNull();
  });

  it("sends an open game's court to the game, where each player pays their own share", () => {
    render(<BookingPayment booking={booking} phone="0123456789" payOnline venueName="Arena" openGameId={12} />);
    expect(screen.queryByText("Split the cost")).toBeNull();
    expect(screen.getByRole("link", { name: "This court is an open game: each player pays their own share on the game." }).getAttribute("href")).toBe("/games?game=12");
  });
});
