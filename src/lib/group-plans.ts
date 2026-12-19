import { createHash, randomBytes } from "node:crypto";
import { DURATIONS, MOST_PEOPLE, groupSearchPath, type SearchChoices } from "@/app/search/search-address";
import { isActiveActivity } from "./activity-registry";
import { getDb, withTransaction } from "./db";
import { addDays, isBookableDate, isPastSlot, isValidDateString, slotStartsAt } from "./time";
import { CLOSE_HOUR, MAX_VENUE_AHEAD_DAYS, OPEN_HOUR } from "./types";
import { cleanTitle } from "./game-details";
import { PLAN_NAME_MAX } from "./plan-name";
import { contactDetail } from "./messages";

export const PLAN_VOTER_COOKIE = "mysenam_plan_voter";
/** The browser's ballot id outlives any plan it votes in: the furthest date a plan may hold, the day after, and a week. */
export const PLAN_VOTER_COOKIE_DAYS = MAX_VENUE_AHEAD_DAYS + 9;
/** Ballots one plan takes: far more than a casual group, few enough that a script cannot fill the table. */
export const MAX_PLAN_BALLOTS = 50;

/** Casual: anyone with the link, one ballot per browser. Verified: one per signed-in account with a confirmed email. */
export const PLAN_VOTING = ["casual", "verified"] as const;
export type PlanVoting = (typeof PLAN_VOTING)[number];

/**
 * When a plan stops opening and the retention step deletes it with everything hanging off it (ballots, poll history,
 * pre-booking interest, payment-share consent, followers and their notice emails, its link to a booking): the end of the day after its last
 * date (owner decision D9), so the link still works on the day played and the morning after.
 */
export function planExpiry(dates: string[]): Date {
  const last = [...dates].sort().at(-1)!;
  return slotStartsAt(addDays(last, 2), 0);
}

type SharedChoices = Pick<SearchChoices, "sport" | "area" | "fromHour" | "toHour" | "minutes" | "people">;
interface PlanInput { choices: SharedChoices; dates: string[]; name?: string }
interface PlanRow { owner_id: number; choices: string; dates: string; closed: boolean; selected_option: number | null; linked: boolean; recovery_revision: number; poll_revision: number; voting: PlanVoting; name: string | null }

export { PLAN_NAME_MAX };

/**
 * Why a plan's name cannot be kept, or null: optional, one line of plain text (lib/game-details.ts cleanTitle), at most
 * PLAN_NAME_MAX characters, and, since anybody with the link reads it, no phone number or email address (B300).
 */
export function planNameRefusal(raw: unknown): "PLAN_NAME_LONG" | "PLAN_NAME_CONTACT" | null {
  if (raw === undefined || raw === null) return null;
  const name = cleanTitle(raw);
  if (typeof raw !== "string" || (name ?? "").length > PLAN_NAME_MAX) return "PLAN_NAME_LONG";
  return name && contactDetail(name) ? "PLAN_NAME_CONTACT" : null;
}

/** Whether this viewer may vote now: a casual poll takes anybody; a verified one a signed-in account with a confirmed email. */
export type PlanVoteAccess = "yes" | "signIn" | "confirmEmail";

export interface GroupPlanView {
  id: string;
  /** The organiser's own name for it, if they gave one (B300). */
  name?: string | null;
  choices: SharedChoices;
  options: { date: string; votes: number; path: string; past: boolean }[];
  closed: boolean;
  selected: number | null;
  linked: boolean;
  revision: number;
  pollRevision: number;
  owner: boolean;
  voted: number | null;
  voting: PlanVoting;
  canVote: PlanVoteAccess;
}

export function validPlanToken(value: string | undefined): value is string {
  return typeof value === "string" && /^[a-f0-9]{36}$/.test(value);
}

export function newPlanToken() {
  return randomBytes(18).toString("hex");
}

function voterKey(id: string, voter: string) {
  return createHash("sha256").update(id + ":" + voter).digest("hex");
}

/** A verified ballot's key: the same for the account on any browser or device, and different on every plan. */
function accountKey(id: string, userId: number) {
  return voterKey(id, `account:${userId}`);
}

function integer(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
}

export function readPlanInput(body: Record<string, unknown>): PlanInput | null {
  const { sport, area, fromHour, toHour, minutes, people, dates, name } = body;
  if (planNameRefusal(name)) return null;
  if (!isActiveActivity(sport) || typeof area !== "string" || area.trim().length > 80 ||
    !integer(fromHour, OPEN_HOUR, CLOSE_HOUR - 2) || !integer(toHour, fromHour, CLOSE_HOUR - 1) ||
    typeof minutes !== "number" || !DURATIONS.includes(minutes) || !integer(people, 1, MOST_PEOPLE) ||
    !Array.isArray(dates) || dates.length < 2 || dates.length > 3 || new Set(dates).size !== dates.length ||
    !dates.every((date): date is string => typeof date === "string" && isValidDateString(date) &&
      addDays(date, 0) === date && isBookableDate(date, undefined, MAX_VENUE_AHEAD_DAYS) && !isPastSlot(date, toHour))) return null;
  const named = cleanTitle(name);
  return { choices: { sport, area: area.trim(), fromHour, toHour, minutes, people }, dates: [...dates].sort(), ...(named ? { name: named } : {}) };
}

export async function createGroupPlan(ownerId: number, { choices, dates, name }: PlanInput) {
  const id = newPlanToken();
  await getDb().prepare(
    "INSERT INTO group_plans (id, owner_id, choices, dates, expires_at, name) VALUES (?, ?, ?, ?, ?::timestamptz, ?)"
  ).run(id, ownerId, JSON.stringify(choices), JSON.stringify(dates), planExpiry(dates).toISOString(), name ?? null);
  return id;
}

/** The plans this account organises and that have not expired, newest first: how an organiser finds a link they lost. */
export async function ownedPlans(userId: number): Promise<GroupPlanView[]> {
  const rows = await getDb().prepare(
    "SELECT id FROM group_plans WHERE owner_id = ? AND expires_at > now() ORDER BY expires_at DESC, id LIMIT 20"
  ).all(userId) as { id: string }[];
  const plans = await Promise.all(rows.map(r => groupPlan(r.id, userId)));
  return plans.filter((p): p is GroupPlanView => p !== null);
}

export async function groupPlan(id: string, userId: number | null, voter?: string): Promise<GroupPlanView | null> {
  if (!validPlanToken(id)) return null;
  // The ballot count and the caller's choice come from the same snapshot; the caller's ballot is looked for by the
  // key of the plan's own mode, so a browser's casual key never reads as an account's verified one or the reverse.
  const db = getDb();
  const rows = await db.prepare(`SELECT p.owner_id, p.choices, p.dates, p.closed_at IS NOT NULL AS closed, p.selected_option, p.booking_linked_at IS NOT NULL AS linked, p.recovery_revision, p.poll_revision, p.voting, p.name,
      v.option_index, COUNT(v.option_index)::int AS n,
      COALESCE(bool_or(v.voter_key = CASE WHEN p.voting = 'verified' THEN ? ELSE ? END), false) AS mine,
      EXISTS (SELECT 1 FROM users u WHERE u.id = ? AND u.email_confirmed_at IS NOT NULL) AS confirmed
    FROM group_plans p LEFT JOIN group_plan_votes v ON v.plan_id = p.id
    WHERE p.id = ? AND p.expires_at > now() GROUP BY p.id, v.option_index`)
    .all(userId === null ? "" : accountKey(id, userId), validPlanToken(voter) ? voterKey(id, voter) : "", userId ?? 0, id) as
    (PlanRow & { option_index: number | null; n: number; mine: boolean; confirmed: boolean })[];
  if (!rows.length) return null;
  const row = rows[0];
  const choices = JSON.parse(row.choices) as SharedChoices;
  const dates = JSON.parse(row.dates) as string[];
  const canVote: PlanVoteAccess = row.voting === "casual" ? "yes" : userId === null ? "signIn" : row.confirmed ? "yes" : "confirmEmail";
  return {
    id, name: row.name ?? null, choices, closed: row.closed, selected: row.selected_option, linked: row.linked, revision: row.recovery_revision, pollRevision: row.poll_revision, owner: userId === row.owner_id,
    voted: rows.find(r => r.mine)?.option_index ?? null, voting: row.voting, canVote,
    options: dates.map((date, index) => ({
      date, votes: rows.find(r => r.option_index === index)?.n ?? 0, past: isPastSlot(date, choices.toHour),
      path: groupSearchPath({ ...choices, date, near: null, has: [], sort: "soonest", way: "times" }),
    })),
  };
}

/** The plan's voting mode, for the vote route to know whether it needs the session before it votes; null if gone. */
export async function planVoting(id: string): Promise<PlanVoting | null> {
  if (!validPlanToken(id)) return null;
  const row = await getDb().prepare("SELECT voting FROM group_plans WHERE id = ? AND expires_at > now()").get(id) as { voting: PlanVoting } | undefined;
  return row?.voting ?? null;
}

export type PlanVoteResult = "ok" | "closed" | "full" | "signIn" | "confirmEmail";

/**
 * One ballot, under the plan's lock. A casual poll counts the browser (`voter`, the cookie's random id); a verified one
 * the signed-in account (`accountId`), which must have a confirmed email, so the account has one ballot whatever browser
 * or device it votes from. The mode is read under the lock: a vote racing a change of mode follows the mode it finds.
 * Either way a ballot already cast can be changed, and a plan takes at most MAX_PLAN_BALLOTS.
 */
export async function voteOnPlan(id: string, voter: string | null, option: number, revision = 0, accountId: number | null = null): Promise<PlanVoteResult> {
  if (!validPlanToken(id) || !integer(option, 0, 2) || !integer(revision, 0, 2147483647)) return "closed";
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(
      "SELECT choices, dates, voting FROM group_plans WHERE id = ? AND expires_at > now() AND closed_at IS NULL AND recovery_revision = ? FOR UPDATE"
    ).get(id, revision) as Pick<PlanRow, "choices" | "dates" | "voting"> | undefined;
    if (!plan) return "closed";
    const date = (JSON.parse(plan.dates) as string[])[option];
    const { toHour } = JSON.parse(plan.choices) as SharedChoices;
    if (!date || isPastSlot(date, toHour)) return "closed";
    let key: string;
    let account: number | null = null;
    if (plan.voting === "verified") {
      if (accountId === null) return "signIn";
      const user = await db.prepare("SELECT id FROM users WHERE id = ? AND email_confirmed_at IS NOT NULL").get(accountId);
      if (!user) return "confirmEmail";
      key = accountKey(id, accountId);
      account = accountId;
    } else {
      if (!validPlanToken(voter ?? undefined)) return "closed";
      key = voterKey(id, voter!);
    }
    // Counted under the plan's lock, so two new voters at once cannot both take the last ballot.
    const ballots = await db.prepare(
      "SELECT COUNT(*)::int AS n, COALESCE(bool_or(voter_key = ?), false) AS mine FROM group_plan_votes WHERE plan_id = ?"
    ).get(key, id) as { n: number; mine: boolean };
    if (!ballots.mine && ballots.n >= MAX_PLAN_BALLOTS) return "full";
    await db.prepare(`INSERT INTO group_plan_votes (plan_id, voter_key, option_index, user_id) VALUES (?, ?, ?, ?)
      ON CONFLICT (plan_id, voter_key) DO UPDATE SET option_index = excluded.option_index`).run(id, key, option, account);
    return "ok";
  });
}

/**
 * The organiser chooses how the poll counts, only while the current round has no ballot: so no ballot is ever counted
 * under a mode it was not cast in, none is dropped, and none is counted twice. A fresh poll (recovery) deletes the
 * round's ballots, so the mode may be chosen again then. Setting the mode it already has is a harmless retry.
 */
export async function setPlanVoting(id: string, ownerId: number, mode: PlanVoting, revision = 0): Promise<boolean> {
  if (!validPlanToken(id) || !PLAN_VOTING.includes(mode) || !integer(revision, 0, 2147483647)) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(
      "SELECT voting FROM group_plans WHERE id = ? AND owner_id = ? AND expires_at > now() AND closed_at IS NULL AND recovery_revision = ? FOR UPDATE"
    ).get(id, ownerId, revision) as { voting: PlanVoting } | undefined;
    if (!plan) return false;
    if (plan.voting === mode) return true;
    if (await db.prepare("SELECT 1 FROM group_plan_votes WHERE plan_id = ? LIMIT 1").get(id)) return false;
    await db.prepare("UPDATE group_plans SET voting = ? WHERE id = ?").run(mode, id);
    return true;
  });
}

export async function closeGroupPlan(id: string, ownerId: number, option: number | null = null, revision = 0): Promise<boolean> {
  if (!validPlanToken(id) || (option !== null && !integer(option, 0, 2)) || !integer(revision, 0, 2147483647)) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(
      "SELECT choices, dates, closed_at IS NOT NULL AS closed, selected_option FROM group_plans WHERE id = ? AND owner_id = ? AND expires_at > now() AND recovery_revision = ? FOR UPDATE"
    ).get(id, ownerId, revision) as Pick<PlanRow, "choices" | "dates" | "closed" | "selected_option"> | undefined;
    if (!plan) return false;
    // A retry is safe, and a poll closed with no date may still be given one; a chosen date is never silently changed.
    if (plan.closed && (plan.selected_option !== null || option === null)) return plan.selected_option === option;
    if (option !== null) {
      const date = (JSON.parse(plan.dates) as string[])[option];
      const { toHour } = JSON.parse(plan.choices) as SharedChoices;
      if (!date || isPastSlot(date, toHour)) return false;
    }
    await db.prepare("UPDATE group_plans SET closed_at = COALESCE(closed_at, now()), selected_option = ? WHERE id = ?").run(option, id);
    return true;
  });
}

/**
 * The retention step for plans (D9, docs/architecture/privacy.md#date-polls), run by the scheduler's retention pass: a
 * plan past its expiry goes with its ballots, poll history, pre-booking interest, payment-share consent, followers and link to a booking (all
 * by cascade), and first the change notices its followers were emailed, which would otherwise stay the outbox's 90 days.
 * The notices are found by their exact keys (follower id and version), so nothing else in the outbox is read or touched.
 */
export async function pruneGroupPlans() {
  const db = getDb();
  const followers = await db.prepare(`SELECT f.id, f.notice_version FROM group_plan_followers f JOIN group_plans p ON p.id = f.plan_id
    WHERE p.expires_at <= now() AND f.notice_version > 0`).all() as { id: string; notice_version: number }[];
  const keys = followers.flatMap(f => Array.from({ length: f.notice_version }, (_, i) => `groupplan-notice:${f.id}:${i + 1}`));
  for (let i = 0; i < keys.length; i += 500) {
    const chunk = keys.slice(i, i + 500);
    await db.prepare(`DELETE FROM messages WHERE dedupe_key IN (${chunk.map(() => "?").join(",")})`).run(...chunk);
  }
  await db.prepare("DELETE FROM group_plans WHERE expires_at <= now()").run();
}
