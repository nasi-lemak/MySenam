import { NextRequest, NextResponse } from "next/server";
import { readMinute } from "@/lib/api";
import { formatMinute, isMinute } from "@/lib/interval";
import { denyVenue, isOwner, requireAdmin } from "@/lib/admin-auth";
import { logAction } from "@/lib/activity";
import { ALERT_EVERY, crossed, upcomingClassSessions, VENUE_CAPS } from "@/lib/limits";
import { tellOwnersEach } from "@/lib/owner-alerts";
import { classCoachConflicts, coachMatching } from "@/lib/class-coaches";
import { windowOverrideFromBody, windowRefused } from "@/lib/counter-policy";
import { isWindowCode } from "@/lib/restriction-strength";
import { createClassSessions, getCourt, getVenue, listClasses, listClassWaitlist, venueHours } from "@/lib/store";
import { isValidDateString, todayISO } from "@/lib/time";
import { MAX_CLASS_WEEKS } from "@/lib/types";
import { classDates, weekdaysRefusal } from "@/lib/class-schedule";
import { termsToRepeat } from "@/lib/class-terms-to-repeat";
import { WEEKDAYS } from "@/lib/week-hours";
import { money, isAmount } from "@/lib/region";
import { coachById } from "@/lib/coaching";
import { notifyNextTermPriority, readClassDetails, readPriority } from "@/lib/class-entry";
import { refusal } from "@/lib/api";
import { tickOutbox } from "@/lib/notify";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  const venueParam = req.nextUrl.searchParams.get("venueId");
  const venueId = venueParam ? Number(venueParam) : undefined;
  if (venueId !== undefined) {
    const denied = denyVenue(admin, venueId);
    if (denied) return denied;
  }
  // No venue named: every venue this admin manages (all of them, for the owner).
  const classes = await listClasses({
    venueId,
    venueIds: venueId === undefined ? (admin.venueIds ?? undefined) : undefined,
    includeCancelled: true,
  });
  // Queue length per class, so the list can flag demand at a glance.
  const waiting: Record<number, number> = {};
  for (const session of classes) {
    const queue = (await listClassWaitlist(session.id)).length;
    if (queue > 0) waiting[session.id] = queue;
  }
  // A class with a typed instructor whose name is one of the venue's coaches: the one-click link (lib/class-coaches.ts).
  const coachMatches: Record<number, { id: number; name: string }> = {};
  for (const session of classes) {
    if (session.status !== "scheduled" || session.coachId) continue;
    const match = await coachMatching(session.venueId, session.instructor);
    if (match) coachMatches[session.id] = match;
  }
  // Sessions whose coach can no longer teach them as set: the worklist's (also on the dashboard's attention list).
  const venueIds = venueId !== undefined ? [venueId] : (admin.venueIds ?? null);
  // Each series running or ended lately, with the term after it, for "Repeat for next term" (lib/class-schedule.ts): one venue's only.
  const terms = venueId !== undefined ? await termsToRepeat(venueId, todayISO((await venueHours(venueId)).zone)) : [];
  return NextResponse.json({ classes, waiting, coachMatches, coachConflicts: await classCoachConflicts(venueIds), terms });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { courtId, name, instructor, date, capacity, price, weeks, weekdays, who, termOffPercent, coachId, details, repeatOf, priorityDays } = (body ?? {}) as Record<
    string,
    unknown
  >;
  // Its time: start and end in minutes of the day or HH:MM (startHour and endHour, the older form).
  const start = readMinute((body ?? {}) as Record<string, unknown>, "start", "startHour");
  const end = readMinute((body ?? {}) as Record<string, unknown>, "end", "endHour");

  if (!Number.isInteger(courtId) || (courtId as number) <= 0)
    return NextResponse.json({ error: "courtId is required." }, { status: 400 });
  const court = await getCourt(courtId as number);
  if (!court) return NextResponse.json({ error: "Court not found." }, { status: 404 });
  const denied = denyVenue(admin, court.venueId);
  if (denied) return denied;

  // A manager's override of an advisory launch or tide window, with its reason (lib/window-overrides.ts): a manager of this venue.
  const windowAsk = await windowOverrideFromBody((body ?? {}) as Record<string, unknown>, admin, court.venueId);
  if (windowAsk.refuse) return windowAsk.refuse;

  if (typeof name !== "string" || name.trim().length < 2)
    return NextResponse.json({ error: "Class name is required." }, { status: 400 });
  if (coachId !== undefined && coachId !== null && (!Number.isInteger(coachId) || (coachId as number) <= 0))
    return NextResponse.json({ error: "Choose one of the venue's coaches." }, { status: 400 });
  // A coach's own name is the instructor's; a typed name is for a class with no coach.
  const coach = typeof coachId === "number" ? await coachById(coachId) : null;
  if (typeof coachId === "number" && (!coach || coach.venueId !== court.venueId))
    return NextResponse.json({ error: "Coach not found." }, { status: 404 });
  const instructorName = coach ? coach.name : instructor;
  if (typeof instructorName !== "string" || instructorName.trim().length < 2)
    return NextResponse.json({ error: "Instructor name is required." }, { status: 400 });
  if (typeof date !== "string" || !isValidDateString(date))
    return NextResponse.json({ error: "Invalid date. Use YYYY-MM-DD." }, { status: 400 });
  if (!isMinute(start) || !isMinute(end) || end <= start)
    return NextResponse.json({ error: "start and end must be minutes of the day or HH:MM, the end after the start." }, { status: 400 });
  if (!Number.isInteger(capacity) || (capacity as number) < 1)
    return NextResponse.json({ error: "Capacity must be at least 1." }, { status: 400 });
  if (!isAmount(price))
    return NextResponse.json({ error: `Price must be ${money(0)} or more.` }, { status: 400 });
  if (weeks !== undefined &&
      (!Number.isInteger(weeks) || (weeks as number) < 1 || (weeks as number) > MAX_CLASS_WEEKS))
    return NextResponse.json(
      { error: `weeks must be between 1 and ${MAX_CLASS_WEEKS}.` },
      { status: 400 }
    );

  // Several weekdays a week, the first date's among them (lib/class-schedule.ts).
  const weekdaysWrong = weekdaysRefusal(date, weekdays);
  if (weekdaysWrong) return NextResponse.json({ error: weekdaysWrong }, { status: 400 });
  const days = Array.isArray(weekdays) ? (weekdays as number[]) : null;

  // What the class says about itself (lib/class-entry.ts), and, repeating a term, its students first for a few days.
  const read = details === undefined || details === null ? null : readClassDetails(details);
  if (read && !read.ok) return refusal(read, 400);
  const priority = await readPriority(court.venueId, repeatOf, priorityDays, todayISO((await venueHours(court.venueId)).zone));
  if (priority && "ok" in priority) return refusal(priority, 400);

  // A venue's own staff can keep so many sessions in the diary; past that,
  // the platform owner adds them.
  const before = await upcomingClassSessions(court.venueId);
  const adding = classDates(date, (weeks as number) ?? 1, days).length;
  if (!isOwner(admin) && before + adding > VENUE_CAPS.upcomingClassSessions)
    return NextResponse.json(
      {
        error: `A venue can have up to ${VENUE_CAPS.upcomingClassSessions} upcoming class sessions; it has ${before}. Ask the platform for more.`,
      },
      { status: 409 }
    );

  const result = await createClassSessions({
    courtId: courtId as number,
    name: name as string,
    instructor: instructorName,
    coachId: coach?.id ?? null,
    date,
    start,
    end,
    capacity: capacity as number,
    price: price as number,
    weeks: (weeks as number) ?? 1,
    weekdays: days,
    who: who === "women" || who === "men" ? who : "anyone",
    termOffPercent: termOffPercent === undefined || termOffPercent === null || termOffPercent === "" ? null : Number(termOffPercent),
    ...(windowAsk.record ? { windowOverride: windowAsk.record } : {}),
    ...(read ? { details: read.details } : {}),
    ...(priority ? { priority } : {}),
  });
  if (!result.ok && isWindowCode(result.code)) return windowRefused(result, { staff: admin, venueId: court.venueId });
  if (!result.ok) return NextResponse.json({ error: result.error, code: result.code, vars: result.vars }, { status: 409 });
  await logAction(admin, {
    venueId: court.venueId,
    action: "class.scheduled",
    detail: `${(name as string).trim()} with ${instructorName.trim()}${coach ? " (the venue's coach)" : ""}, ${court.name}, ${date} ${formatMinute(start)}–${formatMinute(end)}, ${capacity as number} places at ${money(price as number)}${
      !result.seriesCode
        ? ""
        : days && days.length > 1
          ? `, on ${days.map((d) => WEEKDAYS[d].slice(0, 3)).join(", ")} for ${(weeks as number) ?? 1} weeks: ${result.classes.length} sessions (${result.seriesCode})`
          : `, weekly for ${result.classes.length} weeks (${result.seriesCode})`
    }${priority ? `; the next term of ${priority.series}, its students first until ${priority.endsOn}` : ""}`,
  });
  // Its last term's students, told once that the places are theirs first (lib/class-entry.ts).
  if (priority && result.classes[0] && (await notifyNextTermPriority(result.classes[0].id)) > 0) await tickOutbox();
  const after = before + result.classes.length;
  if (!isOwner(admin) && crossed(before, after, ALERT_EVERY.upcomingClassSessions)) {
    const venue = await getVenue(court.venueId);
    await tellOwnersEach((t) => ({
      subject: t("r9d.classes.s", { venue: venue?.name ?? t("r9d.aVenue"), n: after }),
      body: t("r9d.classes.b", { email: admin.email, venue: venue?.name ?? t("r9d.venueNo", { id: court.venueId }), n: after }),
    }));
  }
  return NextResponse.json(
    { classes: result.classes, seriesCode: result.seriesCode },
    { status: 201 }
  );
}
