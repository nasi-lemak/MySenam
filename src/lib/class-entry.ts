import { getDb } from "./db";
import { refuse } from "./entitlements";
import { hasBeenLive } from "./listing";
import { linkIn } from "./link-locale";
import { cleanText, contactDetail } from "./messages";
import { enqueue } from "./outbox";
import { CUSTOMER_TAKES_PART, PARTICIPANT_TAKES_PART } from "./participants";
import { shortDate } from "./region";
import { venueBaseUrl } from "./storefront";
import { getVenue } from "./store";
import { addDays, isValidDateString, todayISO } from "./time";
import { ageOn } from "./tournaments";
import { isLocale, type Locale } from "./i18n";
import {
  agesFigure,
  CLASS_AGE_MAX,
  CLASS_DESCRIPTION_MAX,
  CLASS_EQUIPMENT,
  CLASS_LEVELS,
  EQUIPMENT_NOTE_MAX,
  PRIORITY_DAYS_MAX,
  type ClassDetails,
  type ClassEquipment,
  type ClassLevel,
} from "./class-details-shared";
import type { ClassSession, Refusal } from "./types";

/**
 * Who may take a place in a class, besides its places and the venue's policies (docs/features/programmes.md): the class's ages,
 * by what each entrant declares, and a next term's own students first. Both are asked by every path that takes a place
 * (lib/store.ts `enrolPeopleOnce`, which a term, a family and a claimed waiting-list offer go through, and `joinClassWaitlist`),
 * under the class's row lock. Also: reading what a class says about itself, and telling a term's students their next term is open.
 *
 * - **Ages** are the entrant's word, as a tournament's (lib/tournaments.ts `ageOn`, the same helper): a child (somebody an adult
 *   manages) by the date of birth the adult declares for them, worked out in whole years on the session's date; an adult taking
 *   their own place by their declared date of birth where they give one, else their word that they are within the ages. Staff at
 *   the counter may enrol outside the ages with a reason (the route logs it). What is kept is the age worked out and how
 *   (`class_age_checks`), never the date of birth, and never as verified.
 * - **Current students first**: a series made by "Repeat for next term" with a window takes places, until the end of its last day
 *   (the venue's date), only from people enrolled in the term it repeats: the same participant, or the customer by the account or the
 *   number the booking records. Nothing is held or charged; after the window it is open to everyone.
 */

/** What an entrant declares for a class with an age range. */
export interface ClassAgeAnswers {
  /** Declared dates of birth (YYYY-MM-DD), by whose place: "self" for the customer's own, or a participant's id. */
  birthDates?: Record<string, string>;
  /** The adult, giving no date of birth, says they are within the class's ages on its date. */
  selfInRange?: boolean;
  /** At the counter: the age (whole years on the session's date) the customer says they are, entered by staff for their own place. */
  selfAge?: number;
  /** Staff at the counter enrolling outside the class's ages, with the reason. */
  override?: { reason: string; adminId: number };
}

/** How one place met the class's ages, as kept. */
export interface AgeVerdict {
  how: "birth_date" | "age" | "confirmed" | "staff_override";
  declaredAge: number | null;
  reason?: string;
  adminId?: number;
}

type Person = { id: number; name: string } | null;
type AgedSession = Pick<ClassSession, "id" | "date" | "ageMin" | "ageMax">;

const keyOf = (person: Person) => (person ? String(person.id) : "self");

/** One person's verdict, or why they cannot take a place; null when the class has no ages. Pure. */
export function ageVerdict(session: AgedSession, person: Person, answers: ClassAgeAnswers | undefined): AgeVerdict | Refusal | null {
  const min = session.ageMin ?? null;
  const max = session.ageMax ?? null;
  if (min === null && max === null) return null;
  const ages = agesFigure(session);
  const born = answers?.birthDates?.[keyOf(person)];
  if (typeof born === "string" && isValidDateString(born) && born < session.date) {
    const age = ageOn(born, session.date);
    if ((min === null || age >= min) && (max === null || age <= max)) return { how: "birth_date", declaredAge: age };
    if (answers?.override) return { how: "staff_override", declaredAge: age, reason: answers.override.reason, adminId: answers.override.adminId };
    return person
      ? refuse("CLASS_AGE_OUTSIDE", { name: person.name, age, date: session.date, ages })
      : refuse("CLASS_AGE_YOU_OUTSIDE", { age, date: session.date, ages });
  }
  // At the counter, the age the customer says, as staff enter it, for their own place.
  const said = !person ? answers?.selfAge : undefined;
  if (said !== undefined) {
    if ((min === null || said >= min) && (max === null || said <= max)) return { how: "age", declaredAge: said };
    if (answers?.override) return { how: "staff_override", declaredAge: said, reason: answers.override.reason, adminId: answers.override.adminId };
    return refuse("CLASS_AGE_YOU_OUTSIDE", { age: said, date: session.date, ages });
  }
  if (answers?.override) return { how: "staff_override", declaredAge: null, reason: answers.override.reason, adminId: answers.override.adminId };
  if (!person && answers?.selfInRange === true) return { how: "confirmed", declaredAge: null };
  return person ? refuse("CLASS_AGE_NEEDED", { name: person.name, date: session.date, ages }) : refuse("CLASS_AGE_CONFIRM", { date: session.date, ages });
}

/**
 * Every person's verdict, in the order given, or the first refusal. A claimed waiting-list offer (`waitlistId`) uses what was
 * declared when joining it, for the same session; anybody it lacks is asked as on enrolling.
 */
export async function ageVerdicts(
  session: AgedSession,
  people: Person[],
  answers: ClassAgeAnswers | undefined,
  waitlistId?: number
): Promise<{ ok: true; verdicts: (AgeVerdict | null)[] } | Refusal> {
  if ((session.ageMin ?? null) === null && (session.ageMax ?? null) === null) return { ok: true, verdicts: people.map(() => null) };
  const kept = new Map<string, AgeVerdict>();
  if (waitlistId !== undefined) {
    const rows = (await getDb()
      .prepare("SELECT participant_id, declared_age, how, reason, by_admin_id FROM class_age_checks WHERE waitlist_id = ? AND class_id = ?")
      .all(waitlistId, session.id)) as { participant_id: number | null; declared_age: number | null; how: AgeVerdict["how"]; reason: string | null; by_admin_id: number | null }[];
    for (const r of rows)
      kept.set(r.participant_id === null ? "self" : String(r.participant_id), {
        how: r.how,
        declaredAge: r.declared_age,
        ...(r.reason ? { reason: r.reason } : {}),
        ...(r.by_admin_id ? { adminId: r.by_admin_id } : {}),
      });
  }
  const verdicts: (AgeVerdict | null)[] = [];
  for (const person of people) {
    const verdict = kept.get(keyOf(person)) ?? ageVerdict(session, person, answers);
    if (verdict && "ok" in verdict) return verdict;
    verdicts.push(verdict);
  }
  return { ok: true, verdicts };
}

/** Keep how a place met the class's ages, on its enrolment or its waiting-list entry (in the caller's transaction). */
export async function recordAgeCheckTx(
  session: Pick<ClassSession, "id" | "date">,
  on: { bookingId: number } | { waitlistId: number },
  participantId: number | null,
  verdict: AgeVerdict
): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO class_age_checks (class_id, session_date, booking_id, waitlist_id, participant_id, declared_age, how, reason, by_admin_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      session.id,
      session.date,
      "bookingId" in on ? on.bookingId : null,
      "waitlistId" in on ? on.waitlistId : null,
      participantId,
      verdict.declaredAge,
      verdict.how,
      verdict.reason ?? null,
      verdict.adminId ?? null
    );
}

/** Which of these enrolments staff made outside the class's ages. */
export async function overriddenAmong(bookingIds: number[]): Promise<Set<number>> {
  if (bookingIds.length === 0) return new Set();
  const rows = (await getDb()
    .prepare(`SELECT booking_id FROM class_age_checks WHERE how = 'staff_override' AND booking_id IN (${bookingIds.map(() => "?").join(",")})`)
    .all(...bookingIds)) as { booking_id: number }[];
  return new Set(rows.map((r) => r.booking_id));
}

/** How each place in a class met its ages, by booking id: what staff see on the roster. */
export async function ageChecksOfSession(classId: number): Promise<Map<number, { how: AgeVerdict["how"]; declaredAge: number | null; reason: string | null }>> {
  const rows = (await getDb()
    .prepare("SELECT booking_id, how, declared_age, reason FROM class_age_checks WHERE class_id = ? AND booking_id IS NOT NULL")
    .all(classId)) as { booking_id: number; how: AgeVerdict["how"]; declared_age: number | null; reason: string | null }[];
  return new Map(rows.map((r) => [r.booking_id, { how: r.how, declaredAge: r.declared_age, reason: r.reason }]));
}

/** The account's own declared ages for class places (its data export): the class, the session's date, the age and how. */
export async function ageChecksForAccount(userId: number): Promise<{ className: string; date: string; declaredAge: number | null; how: string; forParticipant: boolean }[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT c.name, a.session_date, a.declared_age, a.how, a.participant_id
         FROM class_age_checks a JOIN classes c ON c.id = a.class_id
         LEFT JOIN bookings b ON b.id = a.booking_id
         LEFT JOIN waitlist w ON w.id = a.waitlist_id
        WHERE b.user_id = ? OR w.user_id = ?
        ORDER BY a.session_date, a.id`
    )
    .all(userId, userId)) as { name: string; session_date: string; declared_age: number | null; how: string; participant_id: number | null }[];
  return rows.map((r) => ({ className: r.name, date: r.session_date, declaredAge: r.declared_age, how: r.how, forParticipant: r.participant_id !== null }));
}

/**
 * What a request says the entrant declares (`birthDates`, `ageInRange`, `ageOverrideReason`): the reason only from staff at the
 * counter (`staffId`), 3 to 300 characters.
 */
export function readAgeAnswers(body: Record<string, unknown>, staffId: number | null): ClassAgeAnswers | Refusal {
  const answers: ClassAgeAnswers = {};
  const given = body.birthDates;
  if (given && typeof given === "object" && !Array.isArray(given)) {
    const dates: Record<string, string> = {};
    for (const [key, value] of Object.entries(given as Record<string, unknown>))
      if ((key === "self" || /^\d{1,10}$/.test(key)) && typeof value === "string" && isValidDateString(value)) dates[key] = value;
    answers.birthDates = dates;
  }
  if (body.ageInRange === true) answers.selfInRange = true;
  // The age a customer says at the counter, entered by staff: whole years, staff only.
  const age = body.declaredAge;
  if (age !== undefined && age !== null && age !== "") {
    if (staffId === null) return refuse("CLASS_AGE_STAFF_ONLY");
    const n = Number(age);
    if (!Number.isInteger(n) || n < 0 || n > 130) return refuse("CLASS_AGES_BAD", { max: 130 });
    answers.selfAge = n;
  }
  const reason = body.ageOverrideReason;
  if (reason !== undefined && reason !== null && reason !== "") {
    if (staffId === null) return refuse("CLASS_AGE_STAFF_ONLY");
    const said = typeof reason === "string" ? cleanText(reason) : "";
    if (said.length < 3 || said.length > 300) return refuse("CLASS_AGE_REASON");
    answers.override = { reason: said, adminId: staffId };
  }
  return answers;
}

// ------------------------------------------------------------------ current students first

/** Is this person on a confirmed place in the series: a participant by their id, the customer by their account or number. */
async function inSeries(series: string, person: Person, booker: { phone: string; userId: number | null }): Promise<boolean> {
  const db = getDb();
  if (person)
    return !!(await db
      .prepare(
        `SELECT b.id FROM bookings b JOIN classes c ON c.id = b.class_id
          WHERE c.series_code = ? AND b.status = 'confirmed' AND ${PARTICIPANT_TAKES_PART("b")} LIMIT 1`
      )
      .get(series, person.id));
  const byAccount = booker.userId !== null ? " OR b.user_id = ?" : "";
  return !!(await db
    .prepare(
      `SELECT b.id FROM bookings b JOIN classes c ON c.id = b.class_id
        WHERE c.series_code = ? AND b.status = 'confirmed' AND (b.phone_key = phone_key(?)${byAccount}) AND ${CUSTOMER_TAKES_PART("b")} LIMIT 1`
    )
    .get(series, booker.phone.trim(), ...(booker.userId !== null ? [booker.userId] : [])));
}

/** The window of a class still for its last term's students, at the venue's date `today`, or null when it is open to everyone. */
export async function priorityWindow(classId: number, today: string): Promise<{ series: string; endsOn: string } | null> {
  const row = (await getDb().prepare("SELECT priority_series, priority_ends_on FROM classes WHERE id = ?").get(classId)) as
    | { priority_series: string | null; priority_ends_on: string | null }
    | undefined;
  if (!row?.priority_series || !row.priority_ends_on || today > row.priority_ends_on) return null;
  return { series: row.priority_series, endsOn: row.priority_ends_on };
}

/**
 * A manager's reason to enrol somebody during a next term's window (`priorityOverrideReason`), 3 to 300 characters: a manager or
 * owner of the venue at the counter only, never the front desk (so the window keeps its meaning) nor a customer. Null when none asked.
 */
export function readPriorityOverride(
  body: Record<string, unknown>,
  staff: { id: number; role: string } | null
): { reason: string; adminId: number } | null | (Refusal & { status: number }) {
  const reason = body.priorityOverrideReason;
  if (reason === undefined || reason === null || reason === "") return null;
  if (!staff || staff.role === "desk") return { ...refuse("CLASS_PRIORITY_MANAGERS"), status: 403 };
  const said = typeof reason === "string" ? cleanText(reason) : "";
  if (said.length < 3 || said.length > 300) return { ...refuse("CLASS_PRIORITY_REASON"), status: 400 };
  return { reason: said, adminId: staff.id };
}

/** Why somebody among `people` may not take a place yet: the class is its last term's students' until the window ends. */
export async function priorityRefusal(
  session: Pick<ClassSession, "id">,
  zone: string,
  people: Person[],
  booker: { phone: string; userId: number | null }
): Promise<Refusal | null> {
  const window = await priorityWindow(session.id, todayISO(zone));
  if (!window) return null;
  for (const person of people)
    if (!(await inSeries(window.series, person, booker)))
      return refuse("CLASS_PRIORITY", { until: window.endsOn, opens: addDays(window.endsOn, 1) });
  return null;
}

/**
 * The window a manager asked for when repeating a term (`repeatOf`, `priorityDays`): the series must be this venue's, the days
 * 0 to `PRIORITY_DAYS_MAX` (0, or no series, is none). Its last day is `days - 1` after the venue's today: 7 days from a Monday
 * run to the Sunday, and the class opens to everyone on the Monday after.
 */
export async function readPriority(
  venueId: number,
  repeatOf: unknown,
  priorityDays: unknown,
  today: string
): Promise<{ series: string; endsOn: string } | null | Refusal> {
  if (repeatOf === undefined || repeatOf === null || repeatOf === "") return null;
  if (typeof repeatOf !== "string") return refuse("CLASS_PRIORITY_SERIES");
  const days = priorityDays === undefined || priorityDays === null || priorityDays === "" ? 0 : Number(priorityDays);
  if (!Number.isInteger(days) || days < 0 || days > PRIORITY_DAYS_MAX) return refuse("CLASS_PRIORITY_DAYS", { max: PRIORITY_DAYS_MAX });
  const ours = await getDb()
    .prepare("SELECT cl.id FROM classes cl JOIN courts c ON c.id = cl.court_id WHERE cl.series_code = ? AND c.venue_id = ? LIMIT 1")
    .get(repeatOf, venueId);
  if (!ours) return refuse("CLASS_PRIORITY_SERIES");
  return days === 0 ? null : { series: repeatOf, endsOn: addDays(today, days - 1) };
}

/**
 * Tell the students of the term a new series repeats that its places are theirs first: one email per address, in the language
 * each booked in, "Your place in <class> next term: book by <date>", with a link to its first session (kind `class_next_term`,
 * keyed by that session and the address, so a retry tells nobody twice). By email only, where they gave an address; nobody hears from a
 * venue that has never been live. Returns how many were written.
 */
export async function notifyNextTermPriority(firstClassId: number): Promise<number> {
  const db = getDb();
  const first = (await db
    .prepare(
      `SELECT cl.id, cl.name, cl.date, cl.priority_series, cl.priority_ends_on, c.venue_id
         FROM classes cl JOIN courts c ON c.id = cl.court_id WHERE cl.id = ? AND cl.status = 'scheduled'`
    )
    .get(firstClassId)) as { id: number; name: string; date: string; priority_series: string | null; priority_ends_on: string | null; venue_id: number } | undefined;
  if (!first?.priority_series || !first.priority_ends_on) return 0;
  const venue = await getVenue(first.venue_id);
  if (!venue || !hasBeenLive(venue)) return 0;
  const students = (await db
    .prepare(
      `SELECT b.id, b.name, b.email, b.locale FROM bookings b JOIN classes c ON c.id = b.class_id
        WHERE c.series_code = ? AND b.status = 'confirmed' AND b.email IS NOT NULL AND b.email <> '' ORDER BY b.id`
    )
    .all(first.priority_series)) as { id: number; name: string; email: string; locale: string | null }[];
  const base = await venueBaseUrl(first.venue_id);
  const told = new Set<string>();
  let written = 0;
  for (const s of students) {
    const email = s.email.trim().toLowerCase();
    if (!email || told.has(email)) continue;
    told.add(email);
    const locale: Locale = s.locale && isLocale(s.locale) ? s.locale : "en";
    await enqueue({
      venueId: first.venue_id,
      bookingId: null,
      kind: "class_next_term",
      channel: "email",
      recipient: s.email.trim(),
      locale,
      subject: "cdt.msg.nextTermSubject",
      body: "cdt.msg.nextTerm",
      dedupeKey: `nextterm:${first.id}:${email}`,
      vars: {
        name: s.name.trim().split(/\s+/)[0] || s.name.trim(),
        class: first.name,
        venue: venue.name,
        by: shortDate(first.priority_ends_on, locale, true),
        starts: shortDate(first.date, locale, true),
        link: linkIn(`${base}/classes?class=${first.id}`, locale),
      },
    });
    written++;
  }
  return written;
}

// ------------------------------------------------------------------ what a class says about itself

/**
 * A class's details as a manager gives them (`{ level, ageMin, ageMax, description, equipment, equipmentNote }`, each optional):
 * a level of the app's or "all", ages in whole years 0 to 99 (the first no more than the second), a plain-text description up
 * to 500 characters and an equipment note up to 120, neither with a phone number or email address (the rule messages keep,
 * lib/messages.ts `contactDetail`). An empty value says nothing.
 */
export function readClassDetails(raw: unknown): { ok: true; details: ClassDetails } | Refusal {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return refuse("CLASS_DETAILS_BAD");
  const r = raw as Record<string, unknown>;
  const blank = (v: unknown) => v === undefined || v === null || v === "";
  const level = blank(r.level) ? null : r.level;
  if (level !== null && !CLASS_LEVELS.includes(level as ClassLevel)) return refuse("CLASS_DETAILS_BAD");
  const age = (v: unknown): number | null | undefined => {
    if (blank(v)) return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= CLASS_AGE_MAX ? n : undefined;
  };
  const ageMin = age(r.ageMin);
  const ageMax = age(r.ageMax);
  if (ageMin === undefined || ageMax === undefined || (ageMin !== null && ageMax !== null && ageMin > ageMax))
    return refuse("CLASS_AGES_BAD", { max: CLASS_AGE_MAX });
  const description = cleanText(r.description) || null;
  if (description && description.length > CLASS_DESCRIPTION_MAX) return refuse("CLASS_DESCRIPTION_LONG", { max: CLASS_DESCRIPTION_MAX });
  const equipment = blank(r.equipment) ? null : r.equipment;
  if (equipment !== null && !CLASS_EQUIPMENT.includes(equipment as ClassEquipment)) return refuse("CLASS_DETAILS_BAD");
  const equipmentNote = equipment === null ? null : cleanText(r.equipmentNote).replace(/\s+/g, " ") || null;
  if (equipmentNote && equipmentNote.length > EQUIPMENT_NOTE_MAX) return refuse("CLASS_EQUIPMENT_NOTE_LONG", { max: EQUIPMENT_NOTE_MAX });
  if ((description && contactDetail(description)) || (equipmentNote && contactDetail(equipmentNote))) return refuse("CLASS_DETAILS_CONTACT");
  return {
    ok: true,
    details: { level: level as ClassLevel | null, ageMin, ageMax, description, equipment: equipment as ClassEquipment | null, equipmentNote },
  };
}
