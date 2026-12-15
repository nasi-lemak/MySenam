import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { audience, readSegment, recordConsent, segmentCount, sendCampaign, type Segment } from "../src/lib/marketing";
import { createResources } from "../src/lib/resources";
import { createBooking, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { GET as staffGet, POST as staffPost } from "../src/app/api/admin/marketing/route";

/**
 * A venue's news to some of those who agreed to hear from it (lib/marketing.ts `Segment`): not back for a while, a
 * membership ending soon, regulars of an activity. Always narrowed from those who agreed (confirmed, not stopped),
 * worked out from the venue's own bookings and memberships, counted before sending (a number, never who), sent once
 * per address under the monthly limit, the same words never twice in a day; managers only.
 */

const REAL_TODAY = todayISO();
let n = 0;

async function venue(name: string) {
  const v = await createVenue({ name, area: "Ipoh", address: `1 ${name}`, phone: "0512340000", openMin: 7 * 60, closeMin: 23 * 60 });
  if (!v.ok) throw new Error(v.error);
  const courts: Record<string, number> = {};
  for (const sport of ["badminton", "futsal"]) {
    const made = await createResources({ venueId: v.venue.id, sport, count: 1, offPeakRate: 20, peakRate: 20 });
    if (!made.ok) throw new Error(made.error);
    courts[sport] = made.courts[0].id;
  }
  return { venueId: v.venue.id, courts };
}

/** A booking by email (a guest) or by account, on a day from today. */
async function book(courtId: number, date: string, who: { email?: string; userId?: number }) {
  const made = await createBooking({ courtId, date, hours: [8 + (++n % 12)], name: "Customer", phone: `01733${String(10000 + n)}`, ...who });
  if (!made.ok) throw new Error(made.error);
  return made.booking.id;
}

const agree = (venueId: number, email: string, confirmed = true) =>
  recordConsent({ venueId, email, locale: "en", source: "booking", confirmed });

async function account(email: string) {
  const made = await registerUser({ name: "Member", email, phone: `01744${String(10000 + ++n)}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  return made.user.id;
}

const campaignRecipients = async (venueId: number) =>
  ((await getDb().prepare("SELECT recipient FROM messages WHERE kind = 'campaign' AND venue_id = ? ORDER BY recipient").all(venueId)) as { recipient: string }[]).map(
    (r) => r.recipient
  );

const seg = (raw: string) => readSegment(raw) as Segment;

afterEach(() => {
  vi.useRealTimers();
});

describe("a segment as written", () => {
  it("is one of the groups offered, or nothing", () => {
    expect(readSegment(undefined)).toEqual({ kind: "all" });
    expect(readSegment("lapsed:60")).toEqual({ kind: "lapsed", days: 60 });
    expect(readSegment("expiring:14")).toEqual({ kind: "expiring", days: 14 });
    expect(readSegment("regulars:badminton")).toEqual({ kind: "regulars", sport: "badminton" });
    for (const bad of ["lapsed:45", "expiring:", "regulars:", "regulars:DROP TABLE", "everyone", 7]) expect(readSegment(bad)).toBeNull();
  });
});

describe("not back for a while", () => {
  let venueId: number;
  // Forty days on from bookings made in the next fortnight.
  const LATER = addDays(REAL_TODAY, 40);

  beforeAll(async () => {
    const v = await venue("Lapsed Hall");
    venueId = v.venueId;
    const court = v.courts.badminton;
    await book(court, addDays(REAL_TODAY, 1), { email: "ali@example.my" }); // 39 days before LATER
    await book(court, addDays(REAL_TODAY, 1), { email: "ben@example.my" });
    await book(court, addDays(REAL_TODAY, 14), { email: "ben@example.my" }); // 26 days before: back recently
    await book(court, addDays(REAL_TODAY, 1), { email: "cat@example.my" }); // and booked ahead, below
    const dee = await book(court, addDays(REAL_TODAY, 1), { email: "dee@example.my" });
    await getDb().prepare("UPDATE bookings SET no_show = 1 WHERE id = ?").run(dee); // never came
    await book(court, addDays(REAL_TODAY, 1), { email: "eve@example.my" }); // stopped hearing from the venue
    await book(court, addDays(REAL_TODAY, 1), { email: "fay@example.my" }); // never confirmed
    const gus = await account("gus@example.my");
    await book(court, addDays(REAL_TODAY, 2), { userId: gus }); // by account, no email on the booking
    const hal = await book(court, addDays(REAL_TODAY, 1), { email: "hal@example.my" });
    await getDb().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(hal); // cancelled: no visit
    for (const e of ["ali", "ben", "cat", "dee", "eve", "gus", "hal"]) await agree(venueId, `${e}@example.my`);
    await agree(venueId, "fay@example.my", false);
    await getDb().prepare("UPDATE marketing_consents SET withdrawn_at = datetime('now') WHERE email_key = 'eve@example.my'").run();
    // Somebody who agreed and never booked here is in no segment, only in everybody.
    await agree(venueId, "new@example.my");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${LATER}T04:00:00Z`));
    await book(court, addDays(LATER, 3), { email: "cat@example.my" });
  });

  it("counts those whose last visit was that long ago with nothing since or ahead, matched by address or account", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${LATER}T04:00:00Z`));
    expect(await segmentCount(venueId, seg("lapsed:30"))).toBe(2); // Ali, Gus
    expect(await segmentCount(venueId, seg("lapsed:60"))).toBe(0);
    expect(await segmentCount(venueId, seg("all"))).toBe((await audience(venueId)).subscribed);
  });

  it("sends to them alone, once each, and keeps the group's name with the campaign, never who", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${LATER}T04:00:00Z`));
    const sent = await sendCampaign(venueId, null, { subject: "We miss you", body: "Courts are free most mornings this month." }, seg("lapsed:30"));
    expect(sent).toMatchObject({ ok: true, recipients: 2, campaign: { segment: "lapsed:30", recipients: 2 } });
    expect(await campaignRecipients(venueId)).toEqual(["ali@example.my", "gus@example.my"]);
    const row = (await getDb().prepare("SELECT segment FROM marketing_campaigns WHERE venue_id = ?").get(venueId)) as { segment: string };
    expect(row.segment).toBe("lapsed:30");
  });

  it("does not send the same words twice in a day, even pressed twice at once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${LATER}T04:00:00Z`));
    expect(await sendCampaign(venueId, null, { subject: "We miss you", body: "Courts are free most mornings this month." }, seg("lapsed:30"))).toEqual({
      ok: false,
      error: "These words were sent already today.",
    });
    const words = { subject: "Morning offer", body: "Quote MORNING10 at the counter." };
    const both = await Promise.all([sendCampaign(venueId, null, words, seg("all")), sendCampaign(venueId, null, words, seg("all"))]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(((await getDb().prepare("SELECT COUNT(*) AS n FROM marketing_campaigns WHERE venue_id = ? AND subject = 'Morning offer'").get(venueId)) as { n: number }).n).toBe(1);
  });

  it("says so when nobody who agreed is in the group", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${LATER}T04:00:00Z`));
    expect(await sendCampaign(venueId, null, { subject: "Long gone", body: "Something worth saying." }, seg("lapsed:90"))).toEqual({
      ok: false,
      error: "Nobody who agreed to hear from this venue is in that group.",
    });
  });
});

describe("regulars of an activity", () => {
  let venueId: number;
  const LATER = addDays(REAL_TODAY, 20);

  beforeAll(async () => {
    const v = await venue("Regulars Arena");
    venueId = v.venueId;
    for (const d of [1, 2, 3]) await book(v.courts.badminton, addDays(REAL_TODAY, d), { email: "hana@example.my" });
    for (const d of [1, 2]) await book(v.courts.badminton, addDays(REAL_TODAY, d), { email: "ivan@example.my" });
    await book(v.courts.futsal, addDays(REAL_TODAY, 3), { email: "ivan@example.my" }); // another activity
    for (const d of [1, 2]) await book(v.courts.badminton, addDays(REAL_TODAY, d), { email: "jay@example.my" });
    const third = await book(v.courts.badminton, addDays(REAL_TODAY, 3), { email: "jay@example.my" });
    await getDb().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(third);
    for (const e of ["hana", "ivan", "jay"]) await agree(venueId, `${e}@example.my`);
  });

  it("are those with three visits for it in the last 90 days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${LATER}T04:00:00Z`));
    expect(await segmentCount(venueId, seg("regulars:badminton"))).toBe(1); // Hana
    expect(await segmentCount(venueId, seg("regulars:futsal"))).toBe(0);
    // A booking still ahead is not a visit yet.
    vi.setSystemTime(new Date(`${addDays(REAL_TODAY, 2)}T04:00:00Z`));
    expect(await segmentCount(venueId, seg("regulars:badminton"))).toBe(0);
  });

  it("are asked only for an activity the venue offers", async () => {
    expect(await sendCampaign(venueId, null, { subject: "Pool party", body: "Something worth saying." }, seg("regulars:swimming"))).toEqual({
      ok: false,
      error: "This venue does not offer that activity.",
    });
  });
});

describe("B173: anonymous visits on a currently verified number", () => {
  it("matches normalized phone-only bookings without widening consent or overriding identity", async () => {
    const v = await venue("Verified Phone Hall");
    const elsewhere = await venue("Other Phone Hall");
    const email = "verified-segment@example.my";
    const uid = await account(email);
    const other = await account("other-phone-segment@example.my");
    const db = getDb();
    const phone = "0123456789";
    await db.prepare("UPDATE users SET phone = ? WHERE id = ?").run(phone, uid);
    await agree(v.venueId, email);
    await book(v.courts.badminton, addDays(REAL_TODAY, 1), { email });
    const counter = await book(v.courts.badminton, addDays(REAL_TODAY, 10), {});
    const third = await book(v.courts.badminton, addDays(REAL_TODAY, 11), {});
    const foreign = await book(elsewhere.courts.badminton, addDays(REAL_TODAY, 12), {});
    const linked = await book(v.courts.badminton, addDays(REAL_TODAY, 13), { userId: other });
    const addressed = await book(v.courts.badminton, addDays(REAL_TODAY, 14), { email: "another-address@example.my" });
    for (const id of [counter, third, foreign, linked, addressed])
      await db.prepare("UPDATE bookings SET phone = ? WHERE id = ?").run("+60 12 345 6789", id);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${addDays(REAL_TODAY, 38)}T04:00:00Z`));
    const lapsed = seg("lapsed:30"), regular = seg("regulars:badminton");
    expect(await segmentCount(v.venueId, lapsed)).toBe(1);
    expect(await segmentCount(v.venueId, regular)).toBe(0);
    await db.prepare("UPDATE users SET verified_phone = ?, phone_verified_at = datetime('now') WHERE id = ?").run("60123456789", uid);
    expect(await segmentCount(v.venueId, lapsed)).toBe(0);
    expect(await segmentCount(v.venueId, regular)).toBe(1);
    expect(await segmentCount(elsewhere.venueId, regular)).toBe(0);
    await db.prepare("UPDATE bookings SET no_show = 1 WHERE id = ?").run(third);
    expect(await segmentCount(v.venueId, regular)).toBe(0);
    await db.prepare("UPDATE bookings SET no_show = 1 WHERE id = ?").run(counter);
    expect(await segmentCount(v.venueId, lapsed)).toBe(1);
    await db.prepare("UPDATE bookings SET no_show = 0 WHERE id IN (?, ?)").run(counter, third);
    await db.prepare("UPDATE users SET phone = ? WHERE id = ?").run("0191112222", uid);
    expect(await segmentCount(v.venueId, lapsed)).toBe(1);
    await db.prepare("UPDATE users SET phone = ? WHERE id = ?").run(phone, uid);
    await db.prepare("UPDATE users SET verified_phone = ?, phone_verified_at = datetime('now') WHERE id = ?").run("60123456789", other);
    expect(await segmentCount(v.venueId, lapsed)).toBe(1);
    await db.prepare("UPDATE users SET verified_phone = NULL, phone_verified_at = NULL WHERE id = ?").run(other);
    expect(await segmentCount(v.venueId, regular)).toBe(1);
    await db.prepare("UPDATE marketing_consents SET withdrawn_at = datetime('now') WHERE venue_id = ?").run(v.venueId);
    expect(await segmentCount(v.venueId, regular)).toBe(0);
    expect(await segmentCount(v.venueId, seg("all"))).toBe(0);
  });
});

describe("members whose membership ends soon", () => {
  let venueId: number;

  const membership = async (userId: number | null, expiresIn: number, status = "active") =>
    (
      (await getDb()
        .prepare(
          `INSERT INTO memberships (code, venue_id, holder_name, holder_phone, user_id, starts_on, expires_on, price, status)
           VALUES (?, ?, 'Member', '0123456789', ?, ?, ?, 100, ?) RETURNING id`
        )
        .get(`SEG${++n}`, venueId, userId, addDays(REAL_TODAY, -300), addDays(REAL_TODAY, expiresIn), status)) as { id: number }
    ).id;

  beforeAll(async () => {
    const v = await venue("Members Club");
    venueId = v.venueId;
    const kim = await account("kim@example.my");
    await membership(kim, 10);
    const lee = await account("lee@example.my");
    const leeMembership = await membership(lee, 10);
    await getDb()
      .prepare("INSERT INTO membership_subscriptions (venue_id, user_id, provider, subscription_id, membership_id, status) VALUES (?, ?, 'stripe', ?, ?, 'active')")
      .run(venueId, lee, `sub_seg_${n}`, leeMembership); // renews by itself
    const may = await account("may@example.my");
    await membership(may, 10);
    await membership(may, 40); // renewed already
    const ned = await account("ned@example.my");
    await membership(ned, 20);
    const oli = await account("oli@example.my");
    await membership(oli, 10, "void");
    const pat = await account("pat@example.my");
    await membership(pat, -2); // ended already
    for (const e of ["kim", "lee", "may", "ned", "oli", "pat"]) await agree(venueId, `${e}@example.my`);
  });

  it("are those whose membership here ends within the days asked and does not carry on", async () => {
    expect(await segmentCount(venueId, seg("expiring:14"))).toBe(1); // Kim
    expect(await segmentCount(venueId, seg("expiring:30"))).toBe(2); // Kim, Ned
  });
});

describe("the dashboard's route", () => {
  let venueId: number;
  let manager: string;
  let desk: string;

  beforeAll(async () => {
    const v = await venue("Route Hall");
    venueId = v.venueId;
    await book(v.courts.badminton, addDays(REAL_TODAY, 1), { email: "quinn@example.my" });
    await agree(venueId, "quinn@example.my");
    const m = await createAdmin({ name: "Manager", email: "seg-manager@venue.my", password: "manager-password-1", venueId });
    const d = await createAdmin({ name: "Desk", email: "seg-desk@venue.my", password: "desk-password-1", venueId, role: "desk" });
    if (!m.ok || !d.ok) throw new Error("staff");
    manager = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(m.admin.id)).token}`;
    desk = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(d.admin.id)).token}`;
  });

  const get = (q: string, cookie: string) => staffGet(new NextRequest(`http://localhost/api/admin/marketing?venueId=${venueId}${q}`, { headers: { cookie } }));

  it("previews a group's count for a manager, with the activities to choose regulars from", async () => {
    const res = await get("&segment=lapsed:30", manager);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ segment: "lapsed:30", segmentCount: 0, subscribed: 1, activities: ["badminton", "futsal"] });
    // A count only: no address, name or token of anybody in it.
    expect(JSON.stringify(body)).not.toContain("quinn");
    expect((await get("&segment=lapsed:45", manager)).status).toBe(400);
    expect((await get("&segment=regulars:swimming", manager)).status).toBe(400);
  });

  it("is a manager's: the desk is turned away from the count and from sending", async () => {
    expect((await get("&segment=lapsed:30", desk)).status).toBe(403);
    const res = await staffPost(
      new NextRequest("http://localhost/api/admin/marketing", {
        method: "POST",
        headers: { cookie: desk, "content-type": "application/json" },
        body: JSON.stringify({ venueId, action: "send", subject: "Hello there", body: "Something worth saying.", segment: "all" }),
      })
    );
    expect(res.status).toBe(403);
  });

  it("sends to the group asked for, and refuses a group it does not know", async () => {
    const post = (segment: unknown) =>
      staffPost(
        new NextRequest("http://localhost/api/admin/marketing", {
          method: "POST",
          headers: { cookie: manager, "content-type": "application/json" },
          body: JSON.stringify({ venueId, action: "send", subject: "Regulars night", body: "Something worth saying.", segment }),
        })
      );
    expect((await post("lapsed:45")).status).toBe(400);
    const ok = await post("regulars:badminton");
    // Quinn's one booking is still ahead: nobody is a regular yet.
    expect(ok.status).toBe(409);
    expect((await ok.json()).error).toBe("Nobody who agreed to hear from this venue is in that group.");
    const all = await post("all");
    expect(all.status).toBe(200);
    expect((await all.json()).recipients).toBe(1);
  });
});
