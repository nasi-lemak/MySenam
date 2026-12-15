import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { readTime, refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { getActingStaff, canAccessVenue } from "@/lib/admin-auth";
import { counterPromoUse } from "@/lib/counter-promo";
import { mayShowVenue } from "@/lib/listing";
import { rateLimit } from "@/lib/rate-limit";
import { courtsForAnyBooking, getCourt, quotePromo, quotePromoWeeks, quoteFor } from "@/lib/store";
import { MAX_GROUP_COURTS, MAX_SERIES_WEEKS, type Sport } from "@/lib/types";
import { addDays, isValidDateString } from "@/lib/time";
import { MAX_NAMED, selectionForAccount } from "@/lib/participant-bookings";
import { isRefusal } from "@/lib/participants";
import { memberCover, refuse, renewPath, takesPlaces, type MemberLapse } from "@/lib/entitlements";

export const dynamic = "force-dynamic";

/**
 * `?courtId&date&start&end` (or `minutes` for `end`; minutes of the day or
 * HH:MM) `[&players][&also=2,3]` → what that booking would cost now, before
 * it is made. `venueId&sport` in place of `courtId` prices the court a
 * booking on any court would get: the cheapest free for that time. `also`
 * prices other courts for the same time, to book with it (`others`). The answer:
 * `total`, the court time and any setup or cleanup `fees` apart, the minutes
 * billed, and each part's rate (`lines`). Member rates for a signed-in
 * member, unless `forOthers=1`: a booking only for people the member books
 * for is at the public rate (docs/features/pricing.md#memberships-and-member-rates).
 * `participantIds=1,2[&customerTakesPart=1]` (people the signed-in account
 * acts for) prices it as the booking naming them will be: each person's own
 * membership, or a family one naming them, by the scope of its benefit.
 * `allowed` says whether the court's booking rules take that time;
 * when not, `error` says why. Whether it is free is found by booking it.
 * `promoCode` checks a code against it as the booking will (lib/store.ts
 * `quotePromo`): `promo` is `{ ok: true, code, kind, value, combinable,
 * discount }` (the discount on this court's time before any concession), or
 * `{ ok: false, error, code? }` with the reason (`firstTime` says a code is for a
 * first booking, checked for the signed-in customer). Advisory: the booking checks
 * it again, with its use limits, when it is made. With `weeks`, each week of
 * `series` carries its own `promo`, every week checked in turn for its uses
 * (`quotePromoWeeks`), null for a week not booked. `weeks=N` (2 to the most a
 * weekly booking may run) prices the same court and time on each of the N
 * weekly dates from `date`, as a weekly booking prices each week on its own
 * date (`series`: each week's `date`, `total`, `court`, `fees`, `lights` and
 * whether its rules take it, `allowed`); the first is this quote's own.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const date = q.get("date") ?? "";
  if (!isValidDateString(date)) return NextResponse.json({ error: "Invalid date. Use YYYY-MM-DD." }, { status: 400 });
  const raw = Object.fromEntries(
    (["start", "end", "minutes", "games"] as const)
      .filter((k) => q.get(k) !== null)
      .map((k) => [k, /^\d+$/.test(q.get(k)!) ? Number(q.get(k)) : q.get(k)])
  );
  // By the game: a start and `games` (lib/booking-rules.ts `soldByGame`).
  const time = readTime(raw, { games: true });
  if (!time.ok || time.when.start === undefined) return NextResponse.json({ error: "Give start, and end or minutes (or games)." }, { status: 400 });
  const limited = await rateLimit(req, "quote");
  if (limited) return limited;

  // The court named, or the one "any court" would be given.
  let courtId = Number(q.get("courtId"));
  if (q.get("courtId") === null) {
    const venueId = Number(q.get("venueId"));
    const sport = q.get("sport") as Sport;
    if (!Number.isInteger(venueId) || venueId <= 0 || !(await isActivity(sport)))
      return NextResponse.json({ error: "Give a courtId, or a venueId and sport." }, { status: 400 });
    if (!(await mayShowVenue(venueId, req)).show) return NextResponse.json({ error: "Venue not found." }, { status: 404 });
    const asked = q.get("players") !== null ? Number(q.get("players")) : undefined;
    const free = await courtsForAnyBooking({ venueId, sport, date, ...time.when, ...(asked !== undefined && Number.isInteger(asked) ? { players: asked } : {}) });
    if (free.length === 0) return refusal({ ok: false, error: "No court is free for that whole time. Please pick another time.", code: "NO_COURT_FREE" });
    courtId = free[0].id;
  }
  if (!Number.isInteger(courtId) || courtId <= 0) return NextResponse.json({ error: "courtId is required." }, { status: 400 });
  const court = await getCourt(courtId);
  if (!court || !(await mayShowVenue(court.venueId, req)).show) return NextResponse.json({ error: "Court not found." }, { status: 404 });
  const user = await getSessionUser(req);
  const players = q.get("players") !== null ? Number(q.get("players")) : undefined;
  // On a court that offers several activities, which one (its main one if not said).
  const activity = q.get("sport") ? (q.get("sport") as Sport) : undefined;
  // A membership prices only a booking its holder takes part in.
  const memberPhone = q.get("forOthers") === "1" ? null : (user?.phone ?? null);
  // The people the booking would name, from those this account acts for: priced as the booking will be,
  // each membership by its scope (a member's own place at the member's price; lib/entitlements.ts).
  const ids = (q.get("participantIds") ?? "").split(",").filter((s) => /^\d+$/.test(s)).map(Number);
  const customerTakesPart = q.get("customerTakesPart") === "1";
  const chosen = user && ids.length > 0 ? await selectionForAccount(user.id, ids.slice(0, MAX_NAMED), customerTakesPart) : null;
  if (chosen && isRefusal(chosen)) return NextResponse.json({ error: chosen.error, code: chosen.code }, { status: chosen.status });
  const people = chosen ? { participants: chosen.participants, customerTakesPart: chosen.customerTakesPart } : undefined;
  // Priced as the booking prices it, on a date: the first, or a later week of a weekly booking (B125).
  const priceOn = (on: string) =>
    quoteFor({
      courtId,
      date: on,
      ...time.when,
      phone: people ? (user?.phone ?? null) : memberPhone,
      userId: user?.id ?? null,
      by: "customer",
      players,
      ...(activity ? { sport: activity } : {}),
      ...(people ? { people } : {}),
    });
  const priced = await priceOn(date);
  if (!priced.ok) return refusal(priced, 400);

  // A weekly booking: each week on its own date, the same court and time, as the booking will charge it. A week whose
  // rules do not take it (`allowed: false`) is not booked, so not charged: skipped where the customer said so, or the
  // whole booking refused; one that cannot be priced at all is said so, at nothing.
  const weeksAsked = q.get("weeks") !== null ? Number(q.get("weeks")) : 1;
  if (!Number.isInteger(weeksAsked) || weeksAsked < 1 || weeksAsked > MAX_SERIES_WEEKS)
    return NextResponse.json({ error: `weeks must be between 1 and ${MAX_SERIES_WEEKS}.` }, { status: 400 });
  let series: { date: string; total: number; court: number; fees: number; lights: number; allowed: boolean; promo?: Record<string, unknown> | null }[] | undefined;
  if (weeksAsked > 1) {
    series = [{ date, total: priced.quote.total, court: priced.quote.court, fees: priced.quote.fees, lights: priced.quote.lights, allowed: priced.allowed }];
    for (let week = 1; week < weeksAsked; week++) {
      const on = addDays(date, 7 * week);
      const that = await priceOn(on);
      series.push(
        that.ok
          ? { date: on, total: that.quote.total, court: that.quote.court, fees: that.quote.fees, lights: that.quote.lights, allowed: that.allowed }
          : { date: on, total: 0, court: 0, fees: 0, lights: 0, allowed: false }
      );
    }
  }

  // Other courts at the same venue, for the same time.
  // Each `id`, or `id:places` for that many places on a shared resource (a kind of kit of its own).
  const also = (q.get("also") ?? "")
    .split(",")
    .map((item) => item.split(":").map(Number))
    .filter(([id, n]) => Number.isInteger(id) && id > 0 && id !== courtId && (n === undefined || (Number.isInteger(n) && n > 0)))
    .slice(0, MAX_GROUP_COURTS);
  const others: { courtId: number; total: number; court: number; allowed: boolean }[] = [];
  for (const [id, places] of also) {
    const other = await getCourt(id);
    if (!other || other.venueId !== court.venueId) continue;
    const quote = await quoteFor({
      courtId: id,
      date,
      start: priced.span.start,
      end: priced.span.end,
      phone: memberPhone,
      userId: user?.id ?? null,
      by: "customer",
      players: places ?? players,
      ...(activity ? { sport: activity } : {}),
    });
    if (quote.ok) others.push({ courtId: id, total: quote.quote.total, court: quote.quote.court, allowed: quote.allowed });
  }

  // A place on a members' session (a members-only venue's shared session): whether each person taking
  // one is covered on this date, not today, with why not and where to renew (lib/entitlements.ts).
  // The booking asks the same; this says it before booking.
  let members: { participantId: number | null; name: string; covered: boolean; lapse?: MemberLapse; renew: string }[] | undefined;
  if (user && takesPlaces(court)) {
    const { accessSettings } = await import("@/lib/access");
    if ((await accessSettings(court.venueId)).access === "members") {
      const persons = [
        ...(!people || people.customerTakesPart ? [{ participantId: null, name: user.name }] : []),
        ...(people?.participants ?? []).map((p) => ({ participantId: p.id as number | null, name: p.name })),
      ];
      members = [];
      for (const who of persons) {
        const cover = await memberCover(court.venueId, who, who.participantId === null ? { phone: user.phone, userId: user.id, by: "customer" } : null, date);
        members.push({
          participantId: who.participantId,
          name: who.name,
          covered: cover.covered,
          ...(cover.lapse ? { lapse: cover.lapse } : {}),
          renew: cover.covered ? "" : await renewPath(court.venueId, who.participantId !== null),
        });
      }
    }
  }

  // A code typed in the form, checked before booking as the booking checks it, on this court's time: for the signed-in
  // customer (a first-time code, their own uses), as the booking will be.
  const asked = (q.get("promoCode") ?? "").trim().slice(0, 40);
  let promo: Record<string, unknown> | undefined;
  if (asked) {
    const staff = await getActingStaff(req);
    const atCounter = staff !== null && canAccessVenue(staff, court.venueId);
    // The customer's permission at the counter, as this member of staff looked it up (lib/counter-promo.ts): read only
    // here, so pricing a booking with it never uses it up.
    const permission = req.headers.get("x-counter-promo-permission");
    const phone = req.headers.get("x-counter-promo-phone") ?? "";
    const use = atCounter && staff && permission && !series && !q.get("also") && !q.get("participantIds") && q.get("forOthers") !== "1"
      ? await counterPromoUse({ permissionId: permission, adminId: staff.id, venueId: court.venueId, promoCode: asked, phone })
      : null;
    const proved = use?.ok ? use.userId : null;
    const customer = atCounter ? proved !== null ? { userId: proved, phone } : null : user ? { userId: user.id, phone: user.phone } : null;
    const said = (checked: Awaited<ReturnType<typeof quotePromo>>) =>
      checked.ok
        ? { ok: true, code: checked.promo.code, kind: checked.promo.kind, value: checked.promo.value, combinable: checked.promo.combinable === true, firstTime: checked.promo.firstTime === true, discount: checked.discount }
        : { ok: false, error: checked.error, ...(checked.code ? { code: checked.code } : {}), ...(checked.vars ? { vars: checked.vars } : {}) };
    const hours = (priced.span.end - priced.span.start) / 60;
    const where = { venueId: court.venueId, code: asked, sport: activity ?? court.sport, hours, startMin: priced.span.start, endMin: priced.span.end, courtId };
    const checked = await quotePromo({ ...where, date, price: priced.quote.court, customer });
    promo = permission && (proved === null || (checked.ok && !checked.promo.firstTime))
      ? use && !use.ok ? said(use) : { ok: false, code: "PROMO_COUNTER_PROOF", error: refuse("PROMO_COUNTER_PROOF").error }
      : said(checked);
    // A weekly booking: the code on every week, each on its own date and price and in turn for its uses, as the
    // booking will claim it (a week it would not cover is said, with why); a week not booked, nothing.
    if (series) {
      const weeks = await quotePromoWeeks({
        ...where,
        customer,
        weeks: series.map((w, i) => ({ date: w.date, hours, startMin: priced.span.start, endMin: priced.span.end, price: w.court, booked: i === 0 || w.allowed })),
      });
      series = series.map((w, i) => ({ ...w, promo: weeks[i] ? said(weeks[i]!) : null }));
    }
  }

  return NextResponse.json({
    ...(members ? { members } : {}),
    ...(promo ? { promo } : {}),
    courtId,
    date,
    start: priced.span.start,
    end: priced.span.end,
    total: priced.quote.total,
    court: priced.quote.court,
    fees: priced.quote.fees,
    lights: priced.quote.lights,
    billedMinutes: priced.quote.billedMinutes,
    lines: priced.quote.lines,
    allowed: priced.allowed,
    ...(priced.allowed ? {} : { error: priced.refusal.error, code: priced.refusal.code, vars: priced.refusal.vars }),
    others,
    ...(series ? { series } : {}),
  });
}
