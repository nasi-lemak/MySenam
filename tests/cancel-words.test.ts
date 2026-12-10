import { describe, expect, it } from "vitest";
import { translator } from "../src/lib/i18n";
import { cancelConfirmText, cancelDialogWords, cancelledPaidLine } from "../src/lib/cancel-words";

/**
 * My Booking's words about the money on a cancellation (round 11's follow-ups, found by *First day BE*): the confirm says
 * what comes back and what is kept, from the cancellation's own figures, and a cancelled paid booking no longer reads
 * "✓ paid". The account page and My Booking ask in a dialog whose body says the same, by how it was paid, and the
 * open game it calls off.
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

describe("the cancel dialog's words (FAM-07, PLY-06)", () => {
  const preview = (over: Record<string, unknown>) => ({ refund: 30, kept: 0, late: false, keptPercent: null, how: "online" as const, ...over });

  it("says where the money goes by how it was paid, and that the time is released", () => {
    const words = (p: ReturnType<typeof preview>, venue: string | null = "Arena") => cancelDialogWords(t, { ...base, preview: p, venue }).body;
    expect(words(preview({ how: "credit" }))).toEqual([
      "The RM30 paid from your credit goes back to your Arena credit at once, with a credit note.",
      "Its time is released for somebody else to book.",
    ]);
    expect(words(preview({ how: "credit" }), null)[0]).toBe("The RM30 paid from your credit goes back to your credit at once, with a credit note.");
    expect(words(preview({ how: "pass" }))[0]).toBe("The pass entry it used goes back on your pass. No money changes hands.");
    expect(words(preview({ how: "counter" }))[0]).toBe("You paid RM30 at the counter: the venue gives it back to you there.");
    expect(words(preview({ how: "online" }))[0]).toContain("The RM30 you paid online goes back the way you paid");
    expect(words(preview({ how: "none", refund: 0 }))[0]).toBe("Nothing has been paid on it, so nothing comes back.");
    // Late with a share kept: what is kept, then what comes back.
    expect(words(preview({ how: "counter", late: true, kept: 10, refund: 20, keptPercent: 25 }))).toEqual([
      "It is past the free-cancellation time: by the venue's terms it keeps RM10 of what you paid.",
      "You paid RM20 at the counter: the venue gives it back to you there.",
      "Its time is released for somebody else to book.",
    ]);
    const plain = cancelDialogWords(t, { ...base, preview: preview({}) });
    expect([plain.title, plain.confirmLabel, plain.cancelLabel]).toEqual(["Cancel this booking?", "Cancel booking", "Keep it"]);
  });

  it("adds the open game it calls off, with how many players are told", () => {
    const game = (told: number) => cancelDialogWords(t, { ...base, preview: preview({ game: { id: 4, told } }) }).body.at(-1);
    expect(game(0)).toBe("This also calls off your open game on it, which nobody has joined yet.");
    expect(game(1)).toContain("the player in it or waiting is told");
    expect(game(3)).toContain("3 players in it or waiting are told");
    expect(cancelDialogWords(t, { ...base, preview: preview({ game: null }) }).body.join(" ")).not.toContain("game");
  });

  it("keeps a strike's and a court given back's own words, and the venue's terms without a preview", () => {
    expect(cancelDialogWords(t, { ...base, strike: true, preview: null }).body[0]).toBe(t("cxl.strike"));
    const giveBack = cancelDialogWords(t, { ...base, askLate: true, giveBack: true, keepPercent: 100, preview: preview({ late: true, kept: 20, refund: 0 }) });
    expect(giveBack).toMatchObject({ title: "Give the court back?", confirmLabel: "Give the court back (no refund)", body: [t("cxl.giveBack")] });
    expect(cancelDialogWords(t, { ...base, askLate: true, keepPercent: 25, preview: null }).body).toEqual([
      "It is past the free-cancellation time: the venue keeps 25% of what you paid.",
      "Its time is released for somebody else to book.",
    ]);
    expect(cancelDialogWords(t, { ...base, preview: preview({ how: "account" }) }).body).toEqual(["Its time is released for somebody else to book."]);
  });

  it("has its words in every customer language", () => {
    for (const locale of ["ms", "zh", "ta"] as const) {
      const words = cancelDialogWords(translator(locale, "MySenam"), { ...base, preview: preview({ how: "credit", game: { id: 1, told: 2 } }), venue: "Arena" });
      for (const line of [words.title, ...words.body, words.confirmLabel, words.cancelLabel]) expect(line).not.toMatch(/cxl\.|mine\./);
      expect(words.body[0]).toContain("RM30");
    }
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
