import { describe, expect, it } from "vitest";
import { translator } from "../src/lib/i18n";
import { bookingPaidWords, bookingWhat, bookingWho } from "../src/lib/booking-words";

/**
 * Who a booking is for, what it is and how it is paid (FAM-10, DSC-12): the account page and My Booking's list say all
 * three of every booking, so a child's class or a lesson never reads as a bare court.
 */

const t = translator("en", "MySenam");
const base = {
  totalPrice: 20,
  paymentStatus: "unpaid" as const,
  paidVia: null,
  paidOnline: false,
  holdUntil: null,
  accountId: null,
  sharesPaid: 0,
  status: "confirmed" as const,
  participantName: null,
  courtName: "Court 2",
};

describe("what a booking is", () => {
  it("names a class with its room, a lesson with its coach, and a court alone", () => {
    expect(bookingWhat(t, { ...base, classTitle: "Junior swim", courtName: "Pool 1" })).toBe("Junior swim · Pool 1");
    expect(bookingWhat(t, { ...base, coachName: "Ravi" })).toBe("Lesson with Ravi · Court 2");
    expect(bookingWhat(t, base)).toBe("Court 2");
    expect(bookingWhat(translator("ms", "MySenam"), { ...base, coachName: "Ravi" })).toContain("Ravi");
  });
});

describe("who it is for", () => {
  it("names somebody the account books for, and nothing for the account's own", () => {
    expect(bookingWho(t, { participantName: "Arjun" })).toBe("For Arjun");
    expect(bookingWho(t, { participantName: null })).toBeNull();
  });
});

describe("how it is paid", () => {
  it("says free, paid by each way, held, on an account, or what is left to pay at the counter", () => {
    expect(bookingPaidWords(t, { ...base, totalPrice: 0 })).toBe("Free");
    expect(bookingPaidWords(t, { ...base, paymentStatus: "paid", paidVia: "pass" })).toBe("Paid with a pass");
    expect(bookingPaidWords(t, { ...base, paymentStatus: "paid", paidVia: "credit" })).toBe("Paid with credit");
    expect(bookingPaidWords(t, { ...base, paymentStatus: "paid", paidVia: "online" })).toBe("Paid online");
    expect(bookingPaidWords(t, { ...base, paymentStatus: "paid", paidVia: "cash" })).toBe("Paid at the counter");
    expect(bookingPaidWords(t, { ...base, paymentStatus: "paid", accountId: 3 })).toBe("On your company or school account");
    expect(bookingPaidWords(t, { ...base, holdUntil: "2030-01-01 10:00:00" })).toBe("RM20: pay online to keep it");
    expect(bookingPaidWords(t, { ...base, sharesPaid: 5 })).toBe("RM15 to pay at the counter");
  });
});
