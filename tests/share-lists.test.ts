import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { NextRequest } from "next/server";
import { DELETE as deleteRoute, GET as getRoute, PATCH as patchRoute, PUT as putRoute } from "../src/app/api/my/who-owes/[bookingId]/route";
import { accountBookings } from "../src/lib/account-summary";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { openGame } from "../src/lib/games";
import { eraseCustomer, exportCustomerData, pruneOldData } from "../src/lib/privacy";
import { deleteShareList, markShare, saveShareList, shareListFor, takeNewAmount, type ShareListView } from "../src/lib/share-lists";
import { equalShare, shareSums, splitEqually } from "../src/lib/share-lists-shared";
import { cancelUserBooking, createBooking, listVenues, setPaymentStatus } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * Who owes you (lib/share-lists.ts, `/api/my/who-owes/:bookingId`, docs/features/payments-and-credit.md#who-owes-you-your-own-list):
 * the booker's own private list of friends' shares on a booking they paid in full. Split equally or adjusted, a share
 * marked received and undone, what is still to collect; never for a booking that is not paid, not theirs, an open game
 * or looking for an opponent; nothing received changing silently when the booking is cancelled or its price changes;
 * nothing of the venue's touched; exported with the account and gone with it.
 */

let n = 0;
let courtId: number;
async function account() {
  const made = await registerUser({ name: `Booker ${++n}`, email: `owe${n}@example.my`, phone: `01744${String(10000 + n)}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return { ...made.user, cookie: `${SESSION_COOKIE}=${(await createSession(made.user.id)).token}` };
}
let slot = 0;
async function booking(user: { id: number; name: string; phone: string }, { paid = true } = {}) {
  slot++;
  const made = await createBooking({ courtId, date: addDays(todayISO(), 3 + (slot % 12)), hours: [9 + Math.floor(slot / 12)], name: user.name, phone: user.phone, userId: user.id });
  if (!made.ok) throw new Error(JSON.stringify(made));
  // Priced at RM80 whatever the court charges, so the arithmetic reads as the brief's example.
  await getDb().prepare("UPDATE bookings SET total_price = 80 WHERE id = ?").run(made.booking.id);
  if (paid) {
    const done = await setPaymentStatus(made.booking.code, true, "cash");
    if (!done.ok) throw new Error(done.error);
  }
  return made.booking;
}
const ok = (r: Awaited<ReturnType<typeof saveShareList>>): ShareListView => {
  if (!r.ok) throw new Error(`${r.code}: ${r.error}`);
  return r.list!;
};
const three = [
  { name: "Aina", amount: 20 },
  { name: "Ben", amount: 20 },
  { name: "Chong", amount: 20 },
];

/** What the venue holds about a booking and its money: the booking's row and every record money or messages leave. */
async function venueRecords(bookingId: number): Promise<string> {
  const db = getDb();
  const row = (await db.prepare("SELECT row_to_json(b)::text AS v FROM bookings b WHERE id = ?").get(bookingId)) as { v: string };
  const counts = [];
  for (const table of ["online_payments", "receipts", "wallet_entries", "messages", "booking_splits", "staff_actions", "notices_owed"]) {
    const { n } = (await db.prepare(`SELECT COUNT(*)::int AS n FROM ${table}`).get()) as { n: number };
    counts.push(`${table}:${n}`);
  }
  return `${row.v}\n${counts.join(",")}`;
}

beforeAll(async () => {
  courtId = (await listVenues())[0].courts[0].id;
});

describe("the arithmetic", () => {
  it("splits equally to the cent, the booker taking the remainder, and keeps received lines as they are", () => {
    expect(equalShare(80, 3)).toBe(20);
    expect(equalShare(100, 2)).toBe(33.33);
    expect(shareSums(100, [{ amount: 33.33 }, { amount: 33.33 }])).toEqual({ toCollect: 66.66, received: 0, yours: 33.34 });
    const even = splitEqually(80, [
      { name: "A", amount: 25, received: true },
      { name: "B", amount: 0 },
      { name: "C", amount: 0 },
    ]);
    expect(even.map((l) => l.amount)).toEqual([25, 20, 20]);
    expect(shareSums(80, even)).toEqual({ toCollect: 40, received: 25, yours: 15 });
  });
});

describe("a booker's own list", () => {
  it("RM80, four players, RM20 each: RM60 to collect, RM40 once one has paid, back to RM60 when undone", async () => {
    const me = await account();
    const b = await booking(me);
    expect(await shareListFor(me.id, b.id)).toMatchObject({ list: null, may: true, paid: 80, paidThroughSplit: 0 });
    const list = ok(await saveShareList(me.id, b.id, three));
    expect(list).toMatchObject({ basis: 80, toCollect: 60, received: 0, yours: 20, changed: { cancelled: false, amountNow: null }, aside: null });
    expect(list.entries.map((e) => [e.name, e.amount, e.received])).toEqual([
      ["Aina", 20, false],
      ["Ben", 20, false],
      ["Chong", 20, false],
    ]);
    const marked = ok(await markShare(me.id, b.id, list.entries[0].id, true));
    expect(marked).toMatchObject({ toCollect: 40, received: 20 });
    expect(marked.entries[0].receivedAt).not.toBeNull();
    const undone = ok(await markShare(me.id, b.id, list.entries[0].id, false));
    expect(undone).toMatchObject({ toCollect: 60, received: 0 });
  });

  it("adjusts shares, adds and takes off friends, but a share marked received changes only once the mark is undone", async () => {
    const me = await account();
    const b = await booking(me);
    const list = ok(await saveShareList(me.id, b.id, three));
    const [aina, ben, chong] = list.entries;
    ok(await markShare(me.id, b.id, aina.id, true));
    // Its amount, its name, or taking it off: refused, and nothing changes.
    for (const lines of [
      [{ id: aina.id, name: "Aina", amount: 25 }, { id: ben.id, name: "Ben", amount: 20 }],
      [{ id: aina.id, name: "Aina R", amount: 20 }, { id: ben.id, name: "Ben", amount: 20 }],
      [{ id: ben.id, name: "Ben", amount: 20 }],
    ])
      expect(await saveShareList(me.id, b.id, lines)).toMatchObject({ ok: false, status: 409, code: "SHARE_LIST_RECEIVED" });
    expect((await shareListFor(me.id, b.id))!.list).toMatchObject({ toCollect: 40, received: 20 });
    // Ben pays less, Chong is taken off, Dina added: Aina's received share as it was.
    const changed = ok(
      await saveShareList(me.id, b.id, [
        { id: aina.id, name: "Aina", amount: 20 },
        { id: ben.id, name: "Ben", amount: 15 },
        { name: "Dina", amount: 25 },
      ])
    );
    expect(changed.entries.map((e) => [e.name, e.amount, e.received])).toEqual([
      ["Aina", 20, true],
      ["Ben", 15, false],
      ["Dina", 25, false],
    ]);
    expect(changed).toMatchObject({ toCollect: 40, received: 20, yours: 20 });
    expect(changed.entries.some((e) => e.id === chong.id)).toBe(false);
  });

  it("refuses contact details in a name, shares above what was paid, and a list of nobody", async () => {
    const me = await account();
    const b = await booking(me);
    expect(await saveShareList(me.id, b.id, [{ name: "Aina 012-345 6789", amount: 20 }])).toMatchObject({ ok: false, status: 400, code: "SHARE_LIST_CONTACT" });
    expect(await saveShareList(me.id, b.id, [{ name: "aina@example.my", amount: 20 }])).toMatchObject({ code: "SHARE_LIST_CONTACT" });
    expect(await saveShareList(me.id, b.id, [{ name: "A", amount: 50 }, { name: "B", amount: 31 }])).toMatchObject({ code: "SHARE_LIST_AMOUNTS" });
    expect(await saveShareList(me.id, b.id, [{ name: "A", amount: -1 }])).toMatchObject({ code: "SHARE_LIST_AMOUNTS" });
    expect(await saveShareList(me.id, b.id, [{ name: "A", amount: 10.005 }])).toMatchObject({ code: "SHARE_LIST_AMOUNTS" });
    expect(await saveShareList(me.id, b.id, [])).toMatchObject({ code: "SHARE_LIST_ENTRIES" });
    expect(await saveShareList(me.id, b.id, [{ name: "  ", amount: 10 }])).toMatchObject({ code: "SHARE_LIST_ENTRIES" });
    expect(await saveShareList(me.id, b.id, [{ name: "x".repeat(41), amount: 10 }])).toMatchObject({ code: "SHARE_LIST_ENTRIES" });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM share_lists WHERE user_id = ?").get(me.id)) as { n: number }).toEqual({ n: 0 });
    // A score is not a number to call: 21-19 is a name's nickname here, and cents are fine.
    expect(ok(await saveShareList(me.id, b.id, [{ name: "Lee 21-19", amount: 20.5 }])).entries[0]).toMatchObject({ name: "Lee 21-19", amount: 20.5 });
  });

  it("two first saves at once make one list", async () => {
    const me = await account();
    const b = await booking(me);
    const [x, y] = await Promise.all([saveShareList(me.id, b.id, three), saveShareList(me.id, b.id, three.slice(0, 2))]);
    expect(x.ok || y.ok).toBe(true);
    const { n } = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM share_lists WHERE user_id = ? AND booking_id = ?").get(me.id, b.id)) as { n: number };
    expect(n).toBe(1);
  });
});

describe("where it is not offered", () => {
  it("not before the booking is paid in full, nor for one paid with a pass", async () => {
    const me = await account();
    const unpaid = await booking(me, { paid: false });
    expect((await shareListFor(me.id, unpaid.id))!.may).toBe(false);
    expect(await saveShareList(me.id, unpaid.id, three)).toMatchObject({ ok: false, status: 409, code: "SHARE_LIST_UNPAID" });
    const pass = await booking(me);
    await getDb().prepare("UPDATE bookings SET paid_via = 'pass' WHERE id = ?").run(pass.id);
    expect(await saveShareList(me.id, pass.id, three)).toMatchObject({ ok: false, code: "SHARE_LIST_NOT_OFFERED" });
  });

  it("never on somebody else's booking: not found, and nothing made", async () => {
    const me = await account();
    const them = await account();
    const b = await booking(them);
    expect(await shareListFor(me.id, b.id)).toBeNull();
    expect(await saveShareList(me.id, b.id, three)).toMatchObject({ ok: false, status: 404 });
    expect(await markShare(me.id, b.id, 1, true)).toMatchObject({ ok: false, status: 404 });
    const res = await putRoute(
      new NextRequest(`http://localhost/api/my/who-owes/${b.id}`, { method: "PUT", headers: { cookie: me.cookie, "content-type": "application/json" }, body: JSON.stringify({ entries: three }) }),
      { params: Promise.resolve({ bookingId: String(b.id) }) }
    );
    expect(res.status).toBe(404);
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM share_lists WHERE booking_id = ?").get(b.id)) as { n: number }).toEqual({ n: 0 });
  });

  it("never on an open game (B113), and a list made before is put aside, unchanged, while the game is on", async () => {
    const me = await account();
    const b = await booking(me);
    const list = ok(await saveShareList(me.id, b.id, three));
    // A court paid in full may open only as a game free to join (B113): strangers play there.
    const game = await openGame(me.id, { bookingCode: b.code, spots: 2, level: null, share: 0, autoAccept: false });
    if (!game.ok) throw new Error(game.error);
    const view = (await shareListFor(me.id, b.id))!;
    expect(view.list).toMatchObject({ aside: "game", toCollect: 60 });
    expect(await markShare(me.id, b.id, list.entries[0].id, true)).toMatchObject({ ok: false, status: 409, code: "SHARE_LIST_GAME" });
    expect(await saveShareList(me.id, b.id, three.slice(0, 1))).toMatchObject({ ok: false, code: "SHARE_LIST_GAME" });
    expect((await shareListFor(me.id, b.id))!.list!.entries).toHaveLength(3);
    // A new list on a booking that is a game: not offered, on the account page either.
    const other = await booking(me);
    const second = await openGame(me.id, { bookingCode: other.code, spots: 2, level: null, share: 0, autoAccept: false });
    if (!second.ok) throw new Error(second.error);
    expect(await saveShareList(me.id, other.id, three)).toMatchObject({ ok: false, code: "SHARE_LIST_GAME" });
    const mine = (await accountBookings(me.id)).bookings;
    expect(mine.find((x) => x.id === other.id)!.whoOwes).toBeUndefined();
    expect(mine.find((x) => x.id === b.id)!.whoOwes!.list!.aside).toBe("game");
  });

  it("never on a booking looking for an opponent", async () => {
    const me = await account();
    const b = await booking(me);
    await getDb().prepare("INSERT INTO opponent_listings (booking_id, booker_id, team_name, money) VALUES (?, ?, 'Strangers FC', 'free')").run(b.id, me.id);
    expect((await shareListFor(me.id, b.id))!.may).toBe(false);
    expect(await saveShareList(me.id, b.id, three)).toMatchObject({ ok: false, code: "SHARE_LIST_GAME" });
  });
});

describe("the venue's records", () => {
  it("are as they were after a list is made, marked, undone, changed and deleted", async () => {
    const me = await account();
    const b = await booking(me);
    const before = await venueRecords(b.id);
    const list = ok(await saveShareList(me.id, b.id, three));
    ok(await markShare(me.id, b.id, list.entries[1].id, true));
    ok(await markShare(me.id, b.id, list.entries[1].id, false));
    ok(await saveShareList(me.id, b.id, three.slice(0, 2)));
    await deleteShareList(me.id, b.id);
    expect(await venueRecords(b.id)).toBe(before);
    expect(await shareListFor(me.id, b.id)).toMatchObject({ list: null, may: true });
  });
});

describe("when the booking changes", () => {
  it("cancelled: the list says it may need updating, and what was marked received is unchanged", async () => {
    const me = await account();
    const b = await booking(me);
    const list = ok(await saveShareList(me.id, b.id, three));
    ok(await markShare(me.id, b.id, list.entries[0].id, true));
    const cancelled = await cancelUserBooking(me.id, b.id);
    expect(cancelled.ok).toBe(true);
    const view = (await shareListFor(me.id, b.id))!.list!;
    expect(view).toMatchObject({ basis: 80, toCollect: 40, received: 20, changed: { cancelled: true, amountNow: null } });
    expect(view.entries[0]).toMatchObject({ name: "Aina", amount: 20, received: true });
    // Its account page still has it, among the past bookings.
    expect((await accountBookings(me.id)).bookings.find((x) => x.id === b.id)!.whoOwes!.list!.changed.cancelled).toBe(true);
  });

  it("a new price: said with the new amount, taken only when the booker takes it, and the shares left as they were", async () => {
    const me = await account();
    const b = await booking(me);
    const list = ok(await saveShareList(me.id, b.id, three));
    ok(await markShare(me.id, b.id, list.entries[0].id, true));
    await getDb().prepare("UPDATE bookings SET total_price = 100 WHERE id = ?").run(b.id);
    const view = (await shareListFor(me.id, b.id))!.list!;
    expect(view).toMatchObject({ basis: 80, toCollect: 40, received: 20, yours: 20, changed: { cancelled: false, amountNow: 100 } });
    // What it said before is not what it is now: refused, nothing changed.
    expect(await takeNewAmount(me.id, b.id, 90)).toMatchObject({ ok: false, status: 409, code: "SHARE_LIST_MOVED" });
    const taken = ok(await takeNewAmount(me.id, b.id, 100));
    expect(taken).toMatchObject({ basis: 100, toCollect: 40, received: 20, yours: 40, changed: { amountNow: null } });
    expect(taken.entries.map((e) => [e.name, e.amount, e.received])).toEqual([
      ["Aina", 20, true],
      ["Ben", 20, false],
      ["Chong", 20, false],
    ]);
  });

  it("friends who paid through Split the cost are said apart, and the list shares out only what the booker paid", async () => {
    const me = await account();
    const b = await booking(me);
    await getDb().prepare("UPDATE bookings SET shares_paid = 20 WHERE id = ?").run(b.id);
    expect(await shareListFor(me.id, b.id)).toMatchObject({ may: true, paid: 60, paidThroughSplit: 20 });
    expect(ok(await saveShareList(me.id, b.id, three.slice(0, 2)))).toMatchObject({ basis: 60, toCollect: 40, yours: 20, paidThroughSplit: 20 });
  });
});

describe("the routes", () => {
  const req = (id: number, method: string, cookie?: string, body?: unknown) =>
    new NextRequest(`http://localhost/api/my/who-owes/${id}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const params = (id: number) => ({ params: Promise.resolve({ bookingId: String(id) }) });

  it("answer the signed-in booker only, privately, and never cached", async () => {
    const me = await account();
    const b = await booking(me);
    expect((await getRoute(req(b.id, "GET"), params(b.id))).status).toBe(401);
    const made = await putRoute(req(b.id, "PUT", me.cookie, { entries: three }), params(b.id));
    expect(made.status).toBe(200);
    expect(made.headers.get("cache-control")).toBe("private, no-store");
    const { list } = (await made.json()) as { list: ShareListView };
    const marked = await patchRoute(req(b.id, "PATCH", me.cookie, { entryId: list.entries[2].id, received: true }), params(b.id));
    expect(((await marked.json()) as { list: ShareListView }).list.toCollect).toBe(40);
    const refused = await putRoute(req(b.id, "PUT", me.cookie, { entries: [{ name: "Aina", amount: 20 }] }), params(b.id));
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "SHARE_LIST_RECEIVED" });
    const got = await getRoute(req(b.id, "GET", me.cookie), params(b.id));
    expect(await got.json()).toMatchObject({ may: false, list: { toCollect: 40 } });
    expect((await deleteRoute(req(b.id, "DELETE", me.cookie), params(b.id))).status).toBe(200);
    expect(await (await getRoute(req(b.id, "GET", me.cookie), params(b.id))).json()).toMatchObject({ list: null, may: true });
  });
});

describe("the account's data", () => {
  it("exports every list, deletes them with the account, and keeps them no longer than the booking's names", async () => {
    const me = await account();
    const b = await booking(me);
    const list = ok(await saveShareList(me.id, b.id, three));
    ok(await markShare(me.id, b.id, list.entries[0].id, true));
    const { id: listId } = (await getDb().prepare("SELECT id FROM share_lists WHERE user_id = ? AND booking_id = ?").get(me.id, b.id)) as { id: number };
    const data = await exportCustomerData(me.id);
    expect(data!.whoOwesYou).toEqual([
      expect.objectContaining({
        booking: b.code,
        amount: 80,
        friends: [
          { name: "Aina", amount: 20, received_at: expect.any(String) },
          { name: "Ben", amount: 20, received_at: null },
          { name: "Chong", amount: 20, received_at: null },
        ],
      }),
    ]);
    // Retention: a list on a booking more than 730 days old goes, every line with it.
    const old = await account();
    const played = await booking(old);
    ok(await saveShareList(old.id, played.id, three));
    await getDb().prepare("UPDATE bookings SET date = ? WHERE id = ?").run(addDays(todayISO(), -731), played.id);
    await pruneOldData();
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM share_lists WHERE user_id = ?").get(old.id)) as { n: number }).toEqual({ n: 0 });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM share_list_entries WHERE list_id = ?").get(listId)) as { n: number }).toEqual({ n: 3 });
    // Erasure: the account's lists go with it.
    expect(await eraseCustomer(me.id)).toMatchObject({ ok: true });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM share_lists WHERE id = ?").get(listId)) as { n: number }).toEqual({ n: 0 });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM share_list_entries WHERE list_id = ?").get(listId)) as { n: number }).toEqual({ n: 0 });
  });
});
