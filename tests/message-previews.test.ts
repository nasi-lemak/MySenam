import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { getDb } from "../src/lib/db";
import { translator } from "../src/lib/i18n";
import { messagePreviews, notifyBookingConfirmed } from "../src/lib/notify";
import { hourRange } from "../src/lib/outbox";
import { shortDate } from "../src/lib/region";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { templateText, whatsappText } from "../src/lib/transports";
import { setWhatsappMode } from "../src/lib/whatsapp-credit";
import { addDays, todayISO } from "../src/lib/time";

/**
 * What customers receive, previewed (docs/features/venue-operations.md#previewing-what-customers-receive): the
 * confirmation, reminder and cancellation for a sample booking, in a language chosen, by the same functions as the real
 * messages. Nothing is written to the outbox, and a preview is not a check that a message arrives.
 */

let venueId: number;
let courtId: number;
const messages = async () => Number(((await getDb().prepare("SELECT COUNT(*) AS n FROM messages").get()) as { n: number | string }).n);

beforeAll(async () => {
  const made = await createVenue({ name: "Dewan Pratonton", area: "Kuantan", address: "x", phone: "0955551111", openHour: 8, closeHour: 22 });
  if (!made.ok) throw new Error("venue");
  venueId = made.venue.id;
  const court = await createCourt({ venueId, name: "Gelanggang 3", sport: "badminton", offPeakRate: 20, peakRate: 35 });
  if (!court.ok) throw new Error(court.error);
  courtId = court.court.id;
  await getDb().prepare("UPDATE venues SET published_at = NULL WHERE id = ?").run(venueId);
});

describe("previewing the messages customers receive", () => {
  it("writes the three messages for a plainly fake booking, and sends nothing", async () => {
    const before = await messages();
    const shown = (await messagePreviews(venueId, "en"))!;
    expect(await messages()).toBe(before);
    expect(shown.live).toBe(false);
    expect(shown.previews.map((p) => p.kind)).toEqual(["booking_confirmed", "booking_reminder", "booking_cancelled"]);

    const t = translator("en");
    const date = addDays(todayISO(), 7);
    const where = t("msg.where", { court: "Gelanggang 3", venue: "Dewan Pratonton" });
    const when = t("msg.when", { date: shortDate(date, "en", true), ...hourRange(20, 21, "en") });
    const [confirmed, reminder, cancelled] = shown.previews;
    expect(confirmed.email.subject).toBe(t("msg.confirmedSubject", { code: "SAMPLE", venue: "Dewan Pratonton" }));
    expect(confirmed.email.body).toBe(
      t("msg.confirmedLink", {
        name: "Sample",
        code: "SAMPLE",
        where,
        when,
        total: t("msg.total", { amount: 35, payment: t("msg.payAtCounter") }),
        link: "a private link",
      })
    );
    expect(reminder.email.subject).toBe(t("msg.reminderSubject", { where, when }));
    expect(cancelled.email.body).toContain(t("msg.owedNothing"));
    // No real customer, booking or link in any of it.
    for (const p of shown.previews) {
      expect(p.email.body).not.toMatch(/https?:\/\//);
      expect(p.whatsapp.text).not.toMatch(/\{\{\d+\}\}/);
    }
  });

  it("gives the WhatsApp text as its approved template reads, filled in", async () => {
    const shown = (await messagePreviews(venueId, "en"))!;
    const confirmed = shown.previews[0];
    // The template keeps the wording Meta approved, the email says its link opens the booking: the same up to that sentence.
    expect(templateText("booking_confirmed", "en").params).toContain("code");
    expect(confirmed.whatsapp.text).toBe(confirmed.email.body.replace("This link opens the booking, to see, pay or cancel it:\na private link\n\nKeep this message: its link is what opens the booking. With the code and your phone number, My Booking only finds it, and can email this link again to the address on the booking.", "To see, pay or cancel it, open a private link and enter the code."));
    expect(whatsappText("booking_reminder", "en", { name: "A\nB", code: "X", where: "w", when: "n", link: "" })).toContain("A · B");
  });

  it("is in the language chosen", async () => {
    const shown = (await messagePreviews(venueId, "ms"))!;
    const t = translator("ms");
    expect(shown.previews[0].email.body.startsWith("Hai Contoh,")).toBe(true);
    expect(shown.previews[0].email.body).toContain("pautan peribadi");
    expect(shown.previews[2].email.subject).toBe(t("msg.cancelledSubject", { code: "SAMPLE", venue: "Dewan Pratonton" }));
    expect((await messagePreviews(venueId, "zh"))!.previews[0].email.body).toContain("示例");
    expect((await messagePreviews(venueId, "ta"))!.previews[0].email.body).toContain("மாதிரி");
  });

  it("says whether this venue sends each on WhatsApp now", async () => {
    await setWhatsappMode(venueId, "off");
    expect((await messagePreviews(venueId, "en"))!.previews.every((p) => !p.whatsapp.sent)).toBe(true);
  });

  it("reads as the real confirmation does: the same function writes both", async () => {
    await getDb().prepare("UPDATE venues SET published_at = datetime('now') WHERE id = ?").run(venueId);
    const made = await createBooking({ by: "staff", courtId, date: addDays(todayISO(), 7), hours: [20], name: "Nurul Hana", phone: "0123334444", email: "nurul@example.test" });
    if (!made.ok) throw new Error(made.error);
    const real = (await notifyBookingConfirmed([made.booking], "en", null))!;
    const preview = (await messagePreviews(venueId, "en"))!;
    expect(preview.live).toBe(true);
    // Everything but the person, the code and the link is the same, word for word.
    const same = (text: string, code: string, link: string, name: string) => text.replace(code, "CODE").replace(link, "LINK").replace(name, "NAME");
    const link = /to see, pay or cancel it:\n(\S+)\n/.exec(real.body)![1];
    // The email says its link opens the booking and the code and number only find it (S38, ADR 0109); WhatsApp keeps
    // the template Meta approved, word for word (round 11's follow-ups).
    expect(real.body).toContain("Keep this message: its link is what opens the booking. With the code and your phone number, My Booking only finds it");
    expect(real.body).not.toContain("view or cancel");
    expect(real.body).not.toContain("and enter the code");
    expect(whatsappText("booking_confirmed", "en", { name: "Nurul", code: "C", where: "W", when: "T", total: "RM", link: "L" })).toContain("open L and enter the code.");
    expect(same(preview.previews[0].email.body, "SAMPLE", "a private link", "Sample")).toBe(same(real.body, made.booking.code, link, "Nurul"));
    expect(same(preview.previews[0].email.subject, "SAMPLE", "", "")).toBe(same(real.subject!, made.booking.code, "", ""));
  });

  it("is nothing for a venue that does not exist", async () => {
    expect(await messagePreviews(999_999, "en")).toBeNull();
  });
});
