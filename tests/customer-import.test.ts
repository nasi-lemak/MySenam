import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";
// Credit owed by the venue that sold it, so the venue's report shows what it owes.
process.env.MYSENAM_CREDIT_SCOPE = "venue";

import { createAdmin } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { knownCustomers } from "../src/lib/counter-lookup";
import { customerNote, setCustomerNote } from "../src/lib/customer-notes";
import { parseTable, readDate, readLength, readTime, readWeekday, runImport, MAX_IMPORT_ROWS, type ImportKind, type ImportResult } from "../src/lib/customer-import";
import { getDb } from "../src/lib/db";
import { createPlan } from "../src/lib/membership-plans";
import { createPassProduct } from "../src/lib/pass-products";
import { overridesFor, venueOverrides } from "../src/lib/policy-overrides";
import { setWaiver } from "../src/lib/waivers";
import { eraseCustomer, exportPhoneData, pruneOldData } from "../src/lib/privacy";
import { venueReport } from "../src/lib/reports";
import { createBooking, createCourt, createVenue, getPassById, getWalletBalance, membershipById } from "../src/lib/store";
import { standingTestBookings } from "../src/lib/test-bookings";
import { addDays, dayOfWeek, todayISO } from "../src/lib/time";

/**
 * Bringing a venue's customers across (docs/features/venue-guide.md#bringing-your-customers-across; lib/customer-import.ts):
 * each kind previewed with every row's problem before anything is written, all or nothing, nothing twice on a second paste,
 * money brought forward and never sold, weekly slots booked as the counter books them with taken weeks skipped, and nobody
 * messaged or signed up for anything.
 */

let venueId: number;
let otherVenue: number;
let courtId: number;
let adminId: number;
const admin = () => ({ id: adminId, name: "Mira Manager" });
const today = todayISO();

const run = async (kind: ImportKind, text: string, commit = false, venue = venueId): Promise<ImportResult> => {
  const r = await runImport({ venueId: venue, kind, text, admin: admin(), commit });
  if ("ok" in r) throw new Error(r.error);
  return r;
};
const count = async (sql: string, ...args: unknown[]) => Number(((await getDb().prepare(sql).get(...args)) as { n: number | string }).n);

beforeAll(async () => {
  const v = await createVenue({ name: "Dewan Pindah", area: "Shah Alam", address: "1 Jalan", phone: "0355550000", openHour: 8, closeHour: 23 });
  const o = await createVenue({ name: "Elsewhere Hall", area: "Ipoh", address: "2 Jalan", phone: "0555550000" });
  if (!v.ok || !o.ok) throw new Error("venue");
  venueId = v.venue.id;
  otherVenue = o.venue.id;
  const c = await createCourt({ venueId, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 30 });
  if (!c.ok) throw new Error("court");
  courtId = c.court.id;
  const m = await createAdmin({ name: "Mira Manager", email: "mira@pindah.my", password: "manager-password-1", venueId, role: "manager" });
  if (!m.ok) throw new Error(m.error);
  adminId = m.admin.id;
  const gold = await createPlan(venueId, { name: "Gold", months: 12, price: 300 });
  const family = await createPlan(venueId, { name: "Family", months: 12, price: 500, offeredFor: "family", familyLimit: 3 });
  if (!gold.ok || !family.ok) throw new Error("plan");
  const pass = await createPassProduct(venueId, { name: "10-entry pass", entries: 10, price: 150, validDays: 180 }, adminId);
  if (!pass.ok) throw new Error(pass.error);
});

describe("reading what was pasted", () => {
  it("takes tabs, commas or semicolons, quoted cells, a header, and the region's own ways of writing dates, days, times and lengths", () => {
    expect(parseTable("Phone\tName\n012-345 6789\tSiti\n\n013 222 3333\tLee")).toEqual([
      { line: 2, cells: ["012-345 6789", "Siti"] },
      { line: 4, cells: ["013 222 3333", "Lee"] },
    ]);
    expect(parseTable('0123456789,"Tan, Ah Kow",tan@example.com')[0].cells).toEqual(["0123456789", "Tan, Ah Kow", "tan@example.com"]);
    expect(parseTable("0123456789;Siti;siti@example.com")[0].cells).toEqual(["0123456789", "Siti", "siti@example.com"]);
    expect(readDate("31/12/2026")).toBe("2026-12-31");
    expect(readDate("2026-02-30")).toBeNull();
    expect(readWeekday("Selasa")).toBe(2);
    expect(readWeekday("tue")).toBe(2);
    expect(readTime("6pm")).toBe(18 * 60);
    expect(readTime("20:30")).toBe(20 * 60 + 30);
    expect(readLength("1.5h")).toBe(90);
    expect(readLength("90")).toBe(90);
    expect(readLength("2")).toBeNull();
  });

  it("refuses an empty paste, and more than the most rows at once", async () => {
    expect(await runImport({ venueId, kind: "customers", text: " \n", admin: admin(), commit: false })).toMatchObject({ ok: false });
    const many = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `0120000${String(i).padStart(4, "0")}, Person ${i}`).join("\n");
    expect(await runImport({ venueId, kind: "customers", text: many, admin: admin(), commit: false })).toMatchObject({ ok: false, error: `Up to ${MAX_IMPORT_ROWS} rows at a time: split the list.` });
  });
});

describe("customers", () => {
  const rows = ["Phone, Name, Email, Note", "012-700 1111, Siti Aminah, siti@example.test, Prefers court 2", "+60 12 700 2222, Lee Wei,,", "0127003333, Raj"].join("\n");

  it("previews every row and its problem, and writes nothing", async () => {
    const bad = `${rows}\n12, Too Short\n0127001111, Siti Again\n0127004444, X\n0127005555, Bad Email, not-an-email`;
    const preview = await run("customers", bad);
    expect(preview.committed).toBe(false);
    expect(preview.counts).toEqual({ create: 3, skip: 0, error: 4 });
    expect(preview.rows.map((r) => [r.line, r.status])).toEqual([
      [2, "create"],
      [3, "create"],
      [4, "create"],
      [5, "error"],
      [6, "error"],
      [7, "error"],
      [8, "error"],
    ]);
    expect(preview.rows[3].text).toBe("Give a phone number of at least 9 digits.");
    expect(preview.rows[4].text).toBe("The same is on line 2.");
    expect(preview.rows[0].text).toBe("New customer: Siti Aminah.");
    expect(await count("SELECT COUNT(*) AS n FROM venue_customers")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM customer_imports")).toBe(0);
    // All or nothing: an import with a problem row writes none of the good ones either.
    const refused = await run("customers", bad, true);
    expect(refused.committed).toBe(false);
    expect(await count("SELECT COUNT(*) AS n FROM venue_customers")).toBe(0);
  });

  it("imports, is found at the counter by number, keeps the note, and adds nothing twice on a second paste", async () => {
    const messages = await count("SELECT COUNT(*) AS n FROM messages");
    const done = await run("customers", rows, true);
    expect(done).toMatchObject({ committed: true, counts: { create: 3, skip: 0, error: 0 } });
    const found = await knownCustomers(venueId, "0127001111");
    expect(found).toEqual([expect.objectContaining({ name: "Siti Aminah", phone: "012-700 1111", email: "siti@example.test", lastDate: null, broughtAcross: true, note: "Prefers court 2" })]);
    expect(await knownCustomers(otherVenue, "0127001111")).toEqual([]);
    expect((await customerNote(venueId, "0127001111"))?.updatedBy).toBe("Mira Manager");
    // Who brought them across and when, on the row and in the activity log; nobody messaged, no account, no consent.
    const rec = (await getDb()
      .prepare("SELECT i.admin_name, i.kind, i.created_rows FROM venue_customers vc JOIN customer_imports i ON i.id = vc.import_id WHERE vc.phone_key = '0127002222'")
      .get()) as { admin_name: string; kind: string; created_rows: number };
    expect(rec).toEqual({ admin_name: "Mira Manager", kind: "customers", created_rows: 3 });
    expect(await count("SELECT COUNT(*) AS n FROM staff_actions WHERE action = 'customers.imported' AND venue_id = ?", venueId)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM messages")).toBe(messages);
    expect(await count("SELECT COUNT(*) AS n FROM users WHERE email = 'siti@example.test'")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM marketing_consents")).toBe(0);

    const again = await run("customers", rows, true);
    expect(again.counts).toEqual({ create: 0, skip: 3, error: 0 });
    expect(again.rows[0].text).toBe("Already brought across: left as it is.");
    expect(await count("SELECT COUNT(*) AS n FROM venue_customers WHERE venue_id = ?", venueId)).toBe(3);
  });

  it("keeps a note the venue already has on a number, and goes out with the venue's data and away with an account's", async () => {
    await setCustomerNote(venueId, "0127006666", "Pays by transfer", adminId);
    const r = await run("customers", "0127006666, Nora, nora@example.test, Something else", true);
    expect(r.rows[0].text).toBe("New customer: Nora. The venue's note on this number is kept as it is.");
    expect((await customerNote(venueId, "0127006666"))?.note).toBe("Pays by transfer");
    expect((await exportPhoneData([venueId], "012-700 6666")).broughtAcross).toEqual([expect.objectContaining({ name: "Nora", brought_across_by: "Mira Manager" })]);
    const u = await registerUser({ name: "Nora", email: "nora.account@example.test", phone: "0127006666", password: "password-123" });
    if (!u.ok) throw new Error(u.error);
    await eraseCustomer(u.user.id);
    expect(await count("SELECT COUNT(*) AS n FROM venue_customers WHERE phone_key = '0127006666'")).toBe(0);
  });

  it("is deleted two years after it was brought across", async () => {
    await run("customers", "0127007777, Old Timer", true);
    await getDb().prepare("UPDATE venue_customers SET created_at = now() - interval '731 days' WHERE phone_key = '0127007777'").run();
    await pruneOldData();
    expect(await count("SELECT COUNT(*) AS n FROM venue_customers WHERE phone_key = '0127007777'")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM venue_customers WHERE phone_key = '0127001111'")).toBe(1);
  });
});

describe("members", () => {
  const end = addDays(today, 200);
  it("checks the number is known, the plan, the dates and whom a plan covers, and writes nothing in a preview", async () => {
    await run("customers", ["0128001001, Ana", "0128001002, Ben", "0128001003, Chen", "0128001004, Dina", "0128001005, Eli"].join("\n"), true);
    const preview = await run(
      "members",
      [
        `0127001111, Gold, ${today}, ${end}`,
        `0129999999, Gold, ${today}, ${end}`,
        `0127002222, Platinum, ${today}, ${end}`,
        `0128001001, Gold, ${addDays(today, -400)}, ${addDays(today, -10)}`,
        `0128001002, Gold, ${end}, ${today}`,
        `0128001003, Gold, ${today}, ${end}, Alya`,
        `0128001004, Family, ${today}, ${end}, Alya`,
        `0128001005, Gold, 31/12/2026x, ${end}`,
      ].join("\n")
    );
    expect(preview.rows.map((r) => r.status)).toEqual(["create", "error", "error", "error", "error", "error", "error", "error"]);
    expect(preview.rows[1].text).toBe("Nobody on this number is known here: bring them across under Customers first.");
    expect(preview.rows[2].text).toBe('No membership plan here is called "Platinum".');
    expect(preview.rows[3].text).toBe(`It ended on ${addDays(today, -10)}: only what is still running is brought across.`);
    expect(preview.rows[5].text).toBe("Gold is not a family plan: only a family plan covers other people.");
    expect(preview.rows[6].text).toBe("Alya is not known here with a guardian on this number. Add them through their guardian first.");
    expect(await count("SELECT COUNT(*) AS n FROM memberships")).toBe(0);
  });

  it("brings a membership across, not sold: no price, no receipt, no takings, marked imported; again, nothing twice", async () => {
    const receipts = await count("SELECT COUNT(*) AS n FROM receipts");
    const before = await venueReport(venueId, addDays(today, -30), today);
    const done = await run("members", `0127001111, gold, ${today}, ${end}`, true);
    expect(done.rows[0].text).toBe(`Gold for Siti Aminah, ${today} to ${end}: brought across, nothing sold.`);
    const m = (await getDb().prepare("SELECT holder_name, price::float AS price, import_id, plan_id, admin_id FROM memberships WHERE phone_key(holder_phone) = '0127001111'").get()) as Record<string, unknown>;
    expect(m).toMatchObject({ holder_name: "Siti Aminah", price: 0, admin_id: adminId });
    expect(m.import_id).not.toBeNull();
    // Marked in the list staff read: brought across, not sold here.
    const mid = (await getDb().prepare("SELECT id FROM memberships WHERE phone_key(holder_phone) = '0127001111'").get()) as { id: number };
    expect((await membershipById(mid.id))?.broughtAcross).toBe(true);
    expect(await count("SELECT COUNT(*) AS n FROM receipts")).toBe(receipts);
    const after = await venueReport(venueId, addDays(today, -30), today);
    expect(after!.revenue).toEqual(before!.revenue);
    expect(after!.counterSales).toEqual(before!.counterSales);
    expect(after!.liabilities.membershipsActive).toBe(before!.liabilities.membershipsActive + 1);

    expect((await run("members", `0127001111, Gold, ${today}, ${end}`, true)).counts).toEqual({ create: 0, skip: 1, error: 0 });
    // Another membership overlapping it is a problem, as at the counter.
    expect((await run("members", `0127001111, Family, ${today}, ${end}`)).rows[0].text).toBe(`That number already has a membership until ${end}.`);
  });
});

describe("pass and credit balances", () => {
  let accountId: number;
  beforeAll(async () => {
    const u = await registerUser({ name: "Lee Wei", email: "lee.wei@example.test", phone: "0198887777", password: "password-123" });
    if (!u.ok) throw new Error(u.error);
    accountId = u.user.id;
  });

  it("checks the pass, the entries left, the end and the account credit is held on", async () => {
    const preview = await run(
      "balances",
      [
        "0127001111, 10-entry pass, 4",
        "0127002222, 10-entry pass, 11",
        "0127002222, Yoga pass, 3",
        "0127002222, credit, 50",
        "0127003333, credit, 50, , nobody@example.test",
        "0127001111, credit, -5, , lee.wei@example.test",
      ].join("\n")
    );
    expect(preview.rows.map((r) => r.status)).toEqual(["create", "error", "error", "error", "error", "error"]);
    expect(preview.rows[1].text).toBe("Entries left: a whole number from 1 to 10.");
    expect(preview.rows[2].text).toBe('No pass here is called "Yoga pass": write a pass\'s name, or credit.');
    expect(preview.rows[3].text).toBe("Stored credit is held on a customer's account: give the email of their account.");
    expect(preview.rows[4].text).toBe("No account has nobody@example.test. Stored credit is held on an account: once they have signed up, import their balance again.");
    expect(await count("SELECT COUNT(*) AS n FROM passes")).toBe(0);
  });

  it("brings balances forward, not sold: no receipt, nothing in the takings, credit in what the venue owes; again, nothing twice", async () => {
    const receipts = await count("SELECT COUNT(*) AS n FROM receipts");
    const before = await venueReport(venueId, addDays(today, -30), today);
    const text = ["0127001111, 10-entry pass, 4", "0127002222, Credit, RM 75.50, , lee.wei@example.test"].join("\n");
    const done = await run("balances", text, true);
    expect(done.counts).toEqual({ create: 2, skip: 0, error: 0 });
    expect(done.rows[1].text).toBe("RM75.50 credit for L. W. (lee.wei@example.test): brought forward and owed by the venue, nothing sold.");
    const pass = (await getDb().prepare("SELECT entries, price::float AS price, holder_name, import_id FROM passes WHERE phone_key(holder_phone) = '0127001111'").get()) as Record<string, unknown>;
    expect(pass).toMatchObject({ entries: 4, price: 0, holder_name: "Siti Aminah" });
    expect(pass.import_id).not.toBeNull();
    const pid = (await getDb().prepare("SELECT id FROM passes WHERE phone_key(holder_phone) = '0127001111'").get()) as { id: number };
    expect((await getPassById(pid.id))?.broughtAcross).toBe(true);
    expect(await getWalletBalance(accountId, venueId)).toBe(75.5);
    expect(await count("SELECT COUNT(*) AS n FROM receipts")).toBe(receipts);
    const after = await venueReport(venueId, addDays(today, -30), today);
    expect(after!.revenue).toEqual(before!.revenue);
    expect(after!.counterSales).toEqual(before!.counterSales);
    expect(after!.liabilities.owed.storedCredit).toBe((before!.liabilities.owed.storedCredit ?? 0) + 75.5);
    expect(after!.liabilities.passEntriesUnspent).toBe(before!.liabilities.passEntriesUnspent + 4);

    const again = await run("balances", text, true);
    expect(again.counts).toEqual({ create: 0, skip: 2, error: 0 });
    expect(await getWalletBalance(accountId, venueId)).toBe(75.5);
  });

  it("does not look an account up from a venue that may not link one yet", async () => {
    const r = await runImport({ venueId, kind: "balances", text: "0127003333, credit, 10, , lee.wei@example.test", admin: admin(), commit: false, mayLinkAccounts: false });
    expect(r).toMatchObject({ rows: [{ status: "error", text: "Credit is brought across once the venue is live: it is held on an account found by its email." }] });
  });
});

describe("regulars' weekly slots", () => {
  // The first Tuesday after today, and a week of it already booked by somebody else.
  let first = addDays(today, 1);
  while (dayOfWeek(first) !== 2) first = addDays(first, 1);
  const slot = `0127003333, Raj Kumar, Court 1, Tuesday, 20:00, 60, ${today}, 4`;

  it("books each week unpaid at today's prices, skips and says the weeks already taken, sends nothing; again, nothing twice", async () => {
    const taken = await createBooking({ courtId, date: addDays(first, 7), start: 20 * 60, end: 21 * 60, name: "Someone Else", phone: "0161112222" });
    if (!taken.ok) throw new Error(taken.error);
    const messages = await count("SELECT COUNT(*) AS n FROM messages");
    const owed = await count("SELECT COUNT(*) AS n FROM notices_owed");
    const bad = `${slot}\n0127001111, Siti Aminah, Court 9, Tuesday, 20:00, 60, ${today}, 4\n0127001111, Siti Aminah, Court 1, Someday, 20:00, 60, ${today}, 4\n0127001111, Siti Aminah, Court 1, Wed, 20:00, 60, ${today}, 40`;
    const preview = await run("weekly", bad);
    expect(preview.rows.map((r) => r.status)).toEqual(["create", "error", "error", "error"]);
    expect(preview.rows[1].text).toBe('No court here is called "Court 9".');
    expect(preview.rows[3].text).toBe("Weeks: a whole number from 1 to 8, the venue's longest weekly booking.");
    expect(preview.rows[0].skippedWeeks).toEqual([{ date: addDays(first, 7), reason: "already booked" }]);
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE phone_key = '0127003333'")).toBe(0);

    const done = await run("weekly", slot, true);
    expect(done.rows[0].text).toBe(`Court 1, Tuesdays at 8:00 PM for 60 minutes, from ${first}: 3 weeks booked, unpaid (pay at the counter). 1 already taken and skipped: ${addDays(first, 7)}.`);
    const made = (await getDb()
      .prepare("SELECT date, payment_status, total_price::float AS price, made_on, series_code FROM bookings WHERE phone_key = '0127003333' ORDER BY date")
      .all()) as { date: string; payment_status: string; price: number; made_on: string; series_code: string | null }[];
    expect(made.map((b) => b.date)).toEqual([first, addDays(first, 14), addDays(first, 21)]);
    expect(made.every((b) => b.payment_status === "unpaid" && b.made_on === "staff" && b.series_code !== null && b.price > 0)).toBe(true);
    expect(await count("SELECT COUNT(*) AS n FROM messages")).toBe(messages);
    expect(await count("SELECT COUNT(*) AS n FROM notices_owed")).toBe(owed);

    const again = await run("weekly", slot, true);
    expect(again.counts).toEqual({ create: 0, skip: 1, error: 0 });
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE phone_key = '0127003333'")).toBe(3);
    // The regular now books here: the counter knows them from their bookings.
    expect((await knownCustomers(venueId, "0127003333"))[0]).toMatchObject({ lastDate: addDays(first, 21), broughtAcross: false });
  });

  it("is made for a customer without an account without the venue's override, as the manager's assisted booking with the import as its reason", async () => {
    // The venue lets its managers override nothing at the counter: the import is the manager's own deliberate act.
    expect(await venueOverrides(venueId)).toEqual([]);
    const done = await run("weekly", `0127002222, Lee Wei, Court 1, Thursday, 19:00, 60, ${today}, 2`, true);
    expect(done.counts).toEqual({ create: 1, skip: 0, error: 0 });
    const ids = ((await getDb().prepare("SELECT id, import_id FROM bookings WHERE phone_key = '0127002222' ORDER BY date").all()) as { id: number; import_id: number }[]);
    expect(ids).toHaveLength(2);
    // Listed wherever overrides are: an assisted booking, its reason the import, by the manager.
    const listed = await overridesFor(ids.map((b) => b.id));
    for (const b of ids)
      expect(listed.get(b.id)).toEqual([
        expect.objectContaining({ policy: "assisted", code: "SERIES_NEEDS_ACCOUNT", reason: `Brought across from the venue's records by Mira Manager, import #${b.import_id}`, adminName: "Mira Manager" }),
      ]);
  });

  it("is refused where the number has not agreed to the venue's waiver: safety agreements are never brought across", async () => {
    const w = await setWaiver(venueId, "I take part at my own risk and follow the staff's safety instructions.");
    if (!w.ok) throw new Error(w.error);
    const r = await run("weekly", `0127008001, Ana, Court 1, Friday, 18:00, 60, ${today}, 2`, true);
    expect(r).toMatchObject({ committed: false, counts: { create: 0, error: 1 } });
    expect(r.rows[0].text).toBe("Ana has not agreed to the venue's waiver: they must agree at the desk first. Safety agreements are never brought across.");
    expect(await count("SELECT COUNT(*) AS n FROM bookings WHERE phone_key = '0128008001'")).toBe(0);
    await setWaiver(venueId, "");
  });

  it("made before the venue goes live, are test bookings marked as brought across, for the go-live screen to keep as real", async () => {
    const draft = await createVenue({ name: "Draft Hall", area: "KL", address: "3", phone: "0355551111", openHour: 8, closeHour: 23, draft: true });
    if (!draft.ok) throw new Error("venue");
    const c = await createCourt({ venueId: draft.venue.id, name: "Court A", sport: "badminton", offPeakRate: 20, peakRate: 20 });
    if (!c.ok) throw new Error("court");
    const r = await runImport({ venueId: draft.venue.id, kind: "weekly", text: `0127009009, Wan, Court A, Monday, 10:00, 60, ${today}, 2`, admin: admin(), commit: true });
    expect(r).toMatchObject({ committed: true, counts: { create: 1 } });
    const tests = await standingTestBookings(draft.venue.id);
    expect(tests.bookings).toHaveLength(2);
    expect(tests.bookings.every((b) => b.broughtAcross)).toBe(true);
  });
});
