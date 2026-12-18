import { describe, expect, it } from "vitest";
import { assessReplacementReversal, type ReplacementReversalFacts } from "../src/lib/game-replacement-refund-reversals";

const facts: ReplacementReversalFacts = {
  originalPaid: 2000, originalRefundDue: 2000, originalRefunded: 0,
  replacementPaid: 2000, replacementRefundDue: 0, replacementRefunded: 0,
  bookingPrice: 10000, countedBookingAmount: 6000, bookingConfirmed: true,
  bookingPaid: false, disputeOpen: false,
};

describe("replacement funding reversal review", () => {
  it("keeps the original refund entitlement even if the replacement withdraws", () => {
    expect(assessReplacementReversal({ ...facts, replacementRefundDue: 2000, countedBookingAmount: 4000 })).toEqual({
      ok: true, originalProtectedRefund: 2000, originalRecordedRefundDue: 2000,
      originalUnrecordedObligation: 0, originalRecordedOutstanding: 2000,
      replacementLostContribution: 2000, replacementRecordedOutstanding: 2000,
      hostOutstanding: 6000, requiresReview: true,
    });
  });

  it("does not add an already counted partial loss to the current host balance", () => {
    expect(assessReplacementReversal({ ...facts, originalRefunded: 2000, replacementRefundDue: 500, replacementRefunded: 500, countedBookingAmount: 5500 })).toMatchObject({
      ok: true, originalProtectedRefund: 2000, originalRecordedOutstanding: 0,
      replacementLostContribution: 500, hostOutstanding: 4500,
    });
  });

  it("flags an open dispute without assuming a financial loss", () => {
    expect(assessReplacementReversal({ ...facts, disputeOpen: true })).toMatchObject({
      ok: true, replacementLostContribution: 0, hostOutstanding: 4000, requiresReview: true,
    });
  });

  it("flags a missing original obligation rather than reducing its entitlement", () => {
    expect(assessReplacementReversal({ ...facts, originalRefundDue: 500 })).toMatchObject({
      ok: true, originalProtectedRefund: 2000, originalUnrecordedObligation: 1500, requiresReview: true,
    });
  });

  it("leaves the balance unchanged without a financial reversal, including a no-show", () => {
    expect(assessReplacementReversal(facts)).toMatchObject({
      ok: true, replacementLostContribution: 0, hostOutstanding: 4000, requiresReview: false,
    });
    expect(assessReplacementReversal({ ...facts, bookingConfirmed: false })).toMatchObject({ ok: true, hostOutstanding: null });
    expect(assessReplacementReversal({ ...facts, bookingPaid: true })).toMatchObject({ ok: true, hostOutstanding: 0 });
  });

  it("refuses inconsistent monetary records", () => {
    for (const overrides of [
      { originalRefunded: 2001 }, { replacementRefundDue: 2001 },
      { replacementRefunded: 1 }, { countedBookingAmount: 10001 },
      { replacementPaid: 1.5 }, { bookingPrice: NaN },
    ]) expect(assessReplacementReversal({ ...facts, ...overrides })).toEqual({ ok: false, reason: "invalid_ledger" });
  });
});
