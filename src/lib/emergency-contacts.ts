import { getDb } from "./db";
import { minuteOfDay } from "./interval";
import { guardianshipOf, participantEvent, refused, type ParticipantRefusal } from "./participants";
import { region } from "./region";
import { localDateOf } from "./time";

/**
 * One emergency contact for somebody a guardian manages (the team's decision of 23 November 2026, the owner having left it to the
 * team; docs/features/programmes.md#an-emergency-contact-for-a-child; docs/architecture/privacy.md#participants; migration 0374).
 *
 * - **What.** A second person to call (the guardian's own number already reaches the venue through the booking): a name, a phone
 *   number and how they are related ("Aunt", "Father"). Optional. Nothing else: **no medical or health information is collected**
 *   (sensitive personal data under the PDPA, and the venue's staff are not the right people to hold it), and there is no free-text
 *   field to type it into. The child's page tells the guardian to tell the coach directly about any medical needs.
 * - **Who gives it.** A guardian who manages the participant now (lib/participants.ts `guardianshipOf`: not revoked, not paused for
 *   a review). One per participant: any such guardian may set, change or remove it; removing it deletes it. Never the venue's staff,
 *   a coach, or the participant's own login.
 * - **Who sees it.** The venue's staff and the session's coach, on the register of a session the participant is booked into (a place
 *   not cancelled), from the session's day until it ends (`contactShownAt`); never in lists, reports, spreadsheets, exports for the
 *   venue, the public pages or the venue's API. Not logged when shown.
 * - **How long.** Until the guardian removes it; deleted with the participant's record (ON DELETE CASCADE: erasure, and the
 *   retention of unused participants), and when the account that last gave it is erased (`forgetContactsGivenBy`). In the
 *   guardians' data export, with the rest of the participant's record (lib/participants.ts participantRecord).
 */

export interface EmergencyContact {
  name: string;
  phone: string;
  relationship: string;
}

export interface StoredContact extends EmergencyContact {
  updatedAt: string;
}

export const NAME_MAX = 60;
export const RELATIONSHIP_MAX = 30;
/** Digits a number may have at most (E.164's fifteen). */
export const PHONE_DIGITS_MAX = 15;

/** The only things held; anything else sent (a note, a condition, an allergy) is refused, never stored. */
const FIELDS = new Set(["name", "phone", "relationship"]);

const clean = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

/** A phone number as typed: digits, spaces, dashes and brackets, an optional leading +, and enough digits to be a number here. */
export function readPhone(v: unknown): string | ParticipantRefusal {
  const phone = clean(v);
  const digits = phone.replace(/\D/g, "").length;
  if (!/^\+?[0-9 ()-]+$/.test(phone) || digits < region().phone.minDigits || digits > PHONE_DIGITS_MAX)
    return refused("EMC_PHONE", "Give a phone number to reach them on, as you would dial it.", 400);
  return phone;
}

/** What a guardian sent, checked: a name, a number and a relationship, and nothing else. */
export function readContact(input: Record<string, unknown>): EmergencyContact | ParticipantRefusal {
  const extra = Object.keys(input).filter((k) => !FIELDS.has(k));
  if (extra.length > 0)
    return refused("EMC_EXTRA_FIELD", "Only a name, a phone number and how they are related are kept: no medical or other details.", 400);
  const name = clean(input.name);
  if (name.length < 1 || name.length > NAME_MAX || name.includes("@"))
    return refused("EMC_NAME", `Give the name of the person to call (up to ${NAME_MAX} characters).`, 400);
  const phone = readPhone(input.phone);
  if (typeof phone !== "string") return phone;
  const relationship = clean(input.relationship);
  if (relationship.length < 1 || relationship.length > RELATIONSHIP_MAX || /\d/.test(relationship))
    return refused("EMC_RELATIONSHIP", `Say how they are related, for example Aunt or Father (up to ${RELATIONSHIP_MAX} characters).`, 400);
  return { name, phone, relationship };
}

interface Row {
  contact_name: string;
  phone: string;
  relationship: string;
  updated_at: unknown;
}

const toStored = (r: Row): StoredContact => ({
  name: r.contact_name,
  phone: r.phone,
  relationship: r.relationship,
  updatedAt: new Date(r.updated_at as string).toISOString(),
});

async function stored(participantId: number): Promise<StoredContact | null> {
  const row = (await getDb()
    .prepare("SELECT contact_name, phone, relationship, updated_at FROM participant_emergency_contacts WHERE participant_id = ?")
    .get(participantId)) as Row | undefined;
  return row ? toStored(row) : null;
}

const notYours = () => refused("EMC_NOT_GUARDIAN", "Not one of the people you manage.", 404);

/** The emergency contact of somebody this account manages now, for their page; null where none was given. */
export async function emergencyContactFor(userId: number, participantId: unknown): Promise<{ ok: true; contact: StoredContact | null } | ParticipantRefusal> {
  const found = await guardianshipOf(userId, participantId);
  if (!found) return notYours();
  return { ok: true, contact: await stored(found.participant.id) };
}

/** Give or change the emergency contact of somebody this account manages now. Recorded in their history, without the details. */
export async function setEmergencyContact(
  user: { id: number; name?: string | null },
  participantId: unknown,
  input: Record<string, unknown>
): Promise<{ ok: true; contact: StoredContact } | ParticipantRefusal> {
  const found = await guardianshipOf(user.id, participantId);
  if (!found) return notYours();
  const contact = readContact(input);
  if (!("name" in contact)) return contact;
  const id = found.participant.id;
  const had = await stored(id);
  await getDb()
    .prepare(
      `INSERT INTO participant_emergency_contacts (participant_id, contact_name, phone, relationship, set_by_user_id, updated_at)
       VALUES (?, ?, ?, ?, ?, now())
       ON CONFLICT (participant_id) DO UPDATE SET contact_name = excluded.contact_name, phone = excluded.phone,
         relationship = excluded.relationship, set_by_user_id = excluded.set_by_user_id, updated_at = now()`
    )
    .run(id, contact.name, contact.phone, contact.relationship, user.id);
  await participantEvent(id, had ? "emergency_contact.changed" : "emergency_contact.given", { userId: user.id, name: user.name });
  return { ok: true, contact: (await stored(id))! };
}

/** Remove it: the row is deleted. Removing one there is none of is not an error. */
export async function removeEmergencyContact(user: { id: number; name?: string | null }, participantId: unknown): Promise<{ ok: true; removed: boolean } | ParticipantRefusal> {
  const found = await guardianshipOf(user.id, participantId);
  if (!found) return notYours();
  const gone = (await getDb()
    .prepare("DELETE FROM participant_emergency_contacts WHERE participant_id = ? RETURNING participant_id")
    .all(found.participant.id)) as unknown[];
  if (gone.length > 0) await participantEvent(found.participant.id, "emergency_contact.removed", { userId: user.id, name: user.name });
  return { ok: true, removed: gone.length > 0 };
}

/**
 * Whether a session's register shows emergency contacts now: on the session's own day, until it ends, on the venue's clock; never
 * for a cancelled session. The same day the register opens to the coach and the desk (lib/attendance.ts phaseOf).
 */
export function contactShownAt(session: { date: string; endMin: number; zone: string; cancelled: boolean }, now = new Date()): boolean {
  if (session.cancelled) return false;
  if (localDateOf(now.toISOString(), session.zone) < session.date) return false;
  const minute = minuteOfDay(now, session.date, session.zone);
  return minute >= 0 && minute < session.endMin;
}

/** The emergency contacts of these participants, for a register the caller has checked may show them. */
export async function contactsForRegister(participantIds: number[]): Promise<Map<number, EmergencyContact>> {
  const ids = [...new Set(participantIds)];
  if (ids.length === 0) return new Map();
  const rows = (await getDb()
    .prepare(`SELECT participant_id, contact_name, phone, relationship FROM participant_emergency_contacts WHERE participant_id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids)) as { participant_id: number; contact_name: string; phone: string; relationship: string }[];
  return new Map(rows.map((r) => [r.participant_id, { name: r.contact_name, phone: r.phone, relationship: r.relationship }]));
}

/** For a participant's export: what is held, or null. */
export async function emergencyContactExport(participantId: number): Promise<{ name: string; phone: string; relationship: string; updated_at: string } | null> {
  const c = await stored(participantId);
  return c ? { name: c.name, phone: c.phone, relationship: c.relationship, updated_at: c.updatedAt } : null;
}

/** On an account's erasure (lib/participants.ts eraseGuardian): the contacts it last gave go, being its word about somebody else. */
export async function forgetContactsGivenBy(userId: number): Promise<void> {
  await getDb().prepare("DELETE FROM participant_emergency_contacts WHERE set_by_user_id = ?").run(userId);
}
