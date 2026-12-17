import { describe, expect, it } from "vitest";
import { planReplacementRefund, type ReplacementRefundFacts } from "../src/lib/game-replacement-refunds";

const facts: ReplacementRefundFacts = {
  sameGameAndBooking: true, distinctReservations: true, voluntaryLateDeparture: true,
  termsAgreed: true, bookingConfirmed: true, courtPaid: false, beforeStart: true,
  replacementPaymentVerified: true, replacementAlreadyAllocated: false,
  bookingPrice: 10000, countedBeforeReplacement: 6000,
  originalPaid: 2000, originalRefundDue: 0, originalCounted: 2000,
  replacementPaid: 2000,
};

describe("proposed replacement-funded share refund planner (not activated)", () => {
  it("replaces an equally priced retained share without increasing host liability", () => {
    expect(planReplacementRefund(facts)).toEqual({
      ok: true, additionalRefund: 2000, nextOriginalRefundDue: 2000,
      netBookingIncrease: 0, countedAfterReplacement: 6000, hostOutstandingAfter: 4000,
    });
  });

  it("uses only the unrefunded portion and counts only the surplus towards the booking", () => {
    expect(planReplacementRefund({ ...facts, originalRefundDue: 500, originalCounted: 1500 })).toEqual({
      ok: true, additionalRefund: 1500, nextOriginalRefundDue: 2000,
      netBookingIncrease: 500, countedAfterReplacement: 6500, hostOutstandingAfter: 3500,
    });
  });

  it("does not promise a full refund from a cheaper replacement", () => {
    expect(planReplacementRefund({ ...facts, replacementPaid: 1500 })).toEqual({ ok: false, reason: "insufficient_replacement" });
  });

  it("does not permit a net overcollection or any replacement collection against a fully paid court", () => {
    expect(planReplacementRefund({ ...facts, countedBeforeReplacement: 9000, replacementPaid: 3001 })).toEqual({ ok: false, reason: "overcollection" });
    expect(planReplacementRefund({ ...facts, courtPaid: true })).toEqual({ ok: false, reason: "ineligible" });
    expect(planReplacementRefund({ ...facts, countedBeforeReplacement: 10000 })).toEqual({ ok: false, reason: "overcollection" });
    expect(planReplacementRefund({ ...facts, countedBeforeReplacement: 9000, replacementPaid: 3000 })).toMatchObject({ ok: true, hostOutstandingAfter: 0 });
  });

  it("rejects unrelated, unconsented, non-voluntary, reused and unverified replacement facts", () => {
    for (const overrides of [
      { sameGameAndBooking: false }, { distinctReservations: false }, { voluntaryLateDeparture: false },
      { termsAgreed: false }, { bookingConfirmed: false }, { beforeStart: false },
      { replacementPaymentVerified: false }, { replacementAlreadyAllocated: true },
    ]) expect(planReplacementRefund({ ...facts, ...overrides })).toEqual({ ok: false, reason: "ineligible" });
  });

  it("rejects malformed or inconsistent ledger balances", () => {
    for (const overrides of [
      { bookingPrice: NaN }, { replacementPaid: 2000.5 }, { originalRefundDue: -1 },
      { originalCounted: 1500 }, { originalRefundDue: 2500 }, { countedBeforeReplacement: 1000 },
      { originalRefundDue: 2000, originalCounted: 0 }, { replacementPaid: Number.MAX_SAFE_INTEGER + 1 },
    ]) expect(planReplacementRefund({ ...facts, ...overrides })).toEqual({ ok: false, reason: "invalid_ledger" });
  });
});
