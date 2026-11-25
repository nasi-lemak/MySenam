import { describe, expect, it } from "vitest";
import { translator } from "../src/lib/i18n";
import { cancelConfirmText, cancelledPaidLine } from "../src/lib/cancel-words";

/**
 * My Booking's words about the money on a cancellation (round 11's follow-ups, found by *First day BE*): the confirm says
 * what comes back and what is kept, from the cancellation's own figures, and a cancelled paid booking no longer reads
 * "✓ paid".
 */

const t = translator("en", "MySenam");
const base = { strike: false, giveBack: false, askLate: false, keepPercent: null };

describe("the question before cancelling", () => {
  it("says what comes back in time, what is kept when late, and that nothing was paid", () => {
    expect(cancelConfirmText(t, { ...base, preview: { refund: 30, kept: 0, late: false, keptPercent: null, how: "online" } })).toBe(
      "Cancel this booking? The RM30 you paid comes back the way you paid it, as the venue's terms say. The slots will be released."
    );
    expect(cancelConfirmText(t, { ...base, askLate: true, keepPercent: 25, preview: { refund: 15, kept: 5, late: true, keptPercent: 25, how: "counter" } })).toBe(
      "It is past the free-cancellation time. By the venue's terms it keeps RM5 of what you paid and RM15 comes back the way you paid it. Cancel anyway?"
    );
    expect(cancelConfirmText(t, { ...base, preview: { refund: 0, kept: 0, late: false, keptPercent: null, how: "none" } })).toBe(
      "Cancel this booking? Nothing has been paid on it, so nothing is refunded. The slots will be released."
    );
    expect(cancelConfirmText(translator("ms", "MySenam"), { ...base, preview: { refund: 30, kept: 0, late: false, keptPercent: null, how: "online" } })).toContain("RM30 yang anda bayar akan dipulangkan");
  });

  it("keeps its own words for a strike and a court given back, and the plain question without a preview or on an account", () => {
    expect(cancelConfirmText(t, { ...base, strike: true, preview: null })).toBe(t("mine.lateStrikeConfirm"));
    expect(cancelConfirmText(t, { ...base, askLate: true, giveBack: true, keepPercent: 100, preview: { refund: 0, kept: 20, late: true, keptPercent: 100, how: "online" } })).toBe(t("q8a.giveBackConfirm"));
    expect(cancelConfirmText(t, { ...base, preview: null })).toBe(t("mine.cancelConfirm"));
    expect(cancelConfirmText(t, { ...base, preview: { refund: 20, kept: 0, late: false, keptPercent: null, how: "account" } })).toBe(t("mine.cancelConfirm"));
  });
});

describe("a cancelled paid booking's total", () => {
  it("reads refunded, refund owed, kept or cancelled, never ✓ paid", () => {
    expect(cancelledPaidLine(t, 30, { refunds: [{ owed: 0, refunded: 30 }] })).toBe("RM30 paid, refunded");
    expect(cancelledPaidLine(t, 30, { refunds: [{ owed: 30, refunded: 0 }] })).toBe("RM30 paid, refund owed");
    expect(cancelledPaidLine(t, 30, { justCancelled: [{ how: "staff" }] })).toBe("RM30 paid, refund owed");
    expect(cancelledPaidLine(t, 30, { justCancelled: [{ how: "credit" }] })).toBe("RM30 paid, refunded");
    expect(cancelledPaidLine(t, 20, { kept: 20 })).toBe("RM20 paid, kept by the venue");
    expect(cancelledPaidLine(t, 20, {})).toBe("RM20 paid, booking cancelled");
    for (const line of [cancelledPaidLine(t, 30, { refunds: [{ owed: 0, refunded: 30 }] }), cancelledPaidLine(t, 20, {})]) expect(line).not.toContain("✓");
  });
});
