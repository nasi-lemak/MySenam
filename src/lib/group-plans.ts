import { createHash, randomBytes } from "node:crypto";
import { DURATIONS, MOST_PEOPLE, groupSearchPath, type SearchChoices } from "@/app/search/search-address";
import { isActiveActivity } from "./activity-registry";
import { getDb, withTransaction } from "./db";
import { addDays, isBookableDate, isPastSlot, isValidDateString } from "./time";
import { CLOSE_HOUR, MAX_VENUE_AHEAD_DAYS, OPEN_HOUR } from "./types";

export const PLAN_TTL_DAYS = 7;
export const PLAN_VOTER_COOKIE = "mysenam_plan_voter";

type SharedChoices = Pick<SearchChoices, "sport" | "area" | "fromHour" | "toHour" | "minutes" | "people">;
interface PlanInput { choices: SharedChoices; dates: string[] }
interface PlanRow { owner_id: number; choices: string; dates: string; closed: boolean; selected_option: number | null; linked: boolean; recovery_revision: number; poll_revision: number }

export interface GroupPlanView {
  id: string;
  choices: SharedChoices;
  options: { date: string; votes: number; path: string; past: boolean }[];
  closed: boolean;
  selected: number | null;
  linked: boolean;
  revision: number;
  pollRevision: number;
  owner: boolean;
  voted: number | null;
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

function integer(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
}

export function readPlanInput(body: Record<string, unknown>): PlanInput | null {
  const { sport, area, fromHour, toHour, minutes, people, dates } = body;
  if (!isActiveActivity(sport) || typeof area !== "string" || area.trim().length > 80 ||
    !integer(fromHour, OPEN_HOUR, CLOSE_HOUR - 2) || !integer(toHour, fromHour, CLOSE_HOUR - 1) ||
    typeof minutes !== "number" || !DURATIONS.includes(minutes) || !integer(people, 1, MOST_PEOPLE) ||
    !Array.isArray(dates) || dates.length < 2 || dates.length > 3 || new Set(dates).size !== dates.length ||
    !dates.every((date): date is string => typeof date === "string" && isValidDateString(date) &&
      addDays(date, 0) === date && isBookableDate(date, undefined, MAX_VENUE_AHEAD_DAYS) && !isPastSlot(date, toHour))) return null;
  return { choices: { sport, area: area.trim(), fromHour, toHour, minutes, people }, dates: [...dates].sort() };
}

export async function createGroupPlan(ownerId: number, { choices, dates }: PlanInput) {
  const id = newPlanToken();
  await getDb().prepare(
    "INSERT INTO group_plans (id, owner_id, choices, dates, expires_at) VALUES (?, ?, ?, ?, now() + (?::int * INTERVAL '1 day'))"
  ).run(id, ownerId, JSON.stringify(choices), JSON.stringify(dates), PLAN_TTL_DAYS);
  return id;
}

export async function groupPlan(id: string, userId: number | null, voter?: string): Promise<GroupPlanView | null> {
  if (!validPlanToken(id)) return null;
  // The ballot count and the caller's choice come from the same snapshot.
  const db = getDb();
  const rows = await db.prepare(`SELECT p.owner_id, p.choices, p.dates, p.closed_at IS NOT NULL AS closed, p.selected_option, p.booking_linked_at IS NOT NULL AS linked, p.recovery_revision, p.poll_revision,
      v.option_index, COUNT(v.option_index)::int AS n,
      COALESCE(bool_or(v.voter_key = ?), false) AS mine
    FROM group_plans p LEFT JOIN group_plan_votes v ON v.plan_id = p.id
    WHERE p.id = ? AND p.expires_at > now() GROUP BY p.id, v.option_index`)
    .all(validPlanToken(voter) ? voterKey(id, voter) : "", id) as (PlanRow & { option_index: number | null; n: number; mine: boolean })[];
  if (!rows.length) return null;
  const row = rows[0];
  const choices = JSON.parse(row.choices) as SharedChoices;
  const dates = JSON.parse(row.dates) as string[];
  return {
    id, choices, closed: row.closed, selected: row.selected_option, linked: row.linked, revision: row.recovery_revision, pollRevision: row.poll_revision, owner: userId === row.owner_id,
    voted: rows.find(r => r.mine)?.option_index ?? null,
    options: dates.map((date, index) => ({
      date, votes: rows.find(r => r.option_index === index)?.n ?? 0, past: isPastSlot(date, choices.toHour),
      path: groupSearchPath({ ...choices, date, near: null, has: [], sort: "soonest", way: "times" }),
    })),
  };
}

export async function voteOnPlan(id: string, voter: string, option: number, revision = 0): Promise<boolean> {
  if (!validPlanToken(id) || !validPlanToken(voter) || !integer(option, 0, 2) || !integer(revision, 0, 2147483647)) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(
      "SELECT choices, dates FROM group_plans WHERE id = ? AND expires_at > now() AND closed_at IS NULL AND recovery_revision = ? FOR UPDATE"
    ).get(id, revision) as Pick<PlanRow, "choices" | "dates"> | undefined;
    if (!plan) return false;
    const date = (JSON.parse(plan.dates) as string[])[option];
    const { toHour } = JSON.parse(plan.choices) as SharedChoices;
    if (!date || isPastSlot(date, toHour)) return false;
    await db.prepare(`INSERT INTO group_plan_votes (plan_id, voter_key, option_index) VALUES (?, ?, ?)
      ON CONFLICT (plan_id, voter_key) DO UPDATE SET option_index = excluded.option_index`).run(id, voterKey(id, voter), option);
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
    // A retry is safe, but a closed poll cannot be silently changed.
    if (plan.closed) return plan.selected_option === option;
    if (option !== null) {
      const date = (JSON.parse(plan.dates) as string[])[option];
      const { toHour } = JSON.parse(plan.choices) as SharedChoices;
      if (!date || isPastSlot(date, toHour)) return false;
    }
    await db.prepare("UPDATE group_plans SET closed_at = now(), selected_option = ? WHERE id = ?").run(option, id);
    return true;
  });
}

export async function pruneGroupPlans() {
  await getDb().prepare("DELETE FROM group_plans WHERE expires_at <= now()").run();
}
