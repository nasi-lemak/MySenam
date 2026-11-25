import { getDb, withTransaction } from "./db";
import { logAction } from "./activity";
import { inSameBusiness } from "./branches";
import { lockCourts } from "./claims";
import { emailRefusal, nameRefusal, NAME_MAX } from "./contact-fields";
import { maskedName } from "./customer-lookup";
import { customerNote, MAX_NOTE, setCustomerNote } from "./customer-notes";
import { seriesWeeks } from "./house-rules";
import { policyCheck, saidOn } from "./limits";
import { venueIsOpen } from "./listing";
import { benefitsOf, listPlans, type MembershipPlan } from "./membership-plans";
import { listPassProducts, productExpiry, type PassProduct } from "./pass-products";
import { longEnough, phoneKey } from "./phone";
import type { OverriddenPolicy } from "./policy-overrides";
import { isAmount, money, region } from "./region";
import { clockValue, said, englishOf, withPhrase, type StaffText } from "./staff-text";
import { createBookingSeries, findAccountByEmail, getVenue, randomCode } from "./store";
import { addDays, dayOfWeek, isValidDateString, todayISO } from "./time";
import { MAX_MEMBERSHIP_COVERS, MAX_MEMBERSHIP_MONTHS, MAX_PASS_MONTHS, MAX_TOP_UP } from "./types";
import { waiverSigned } from "./waivers";

/**
 * Bringing a venue's business across from WhatsApp and a paper book, or another app
 * (docs/features/venue-guide.md#bringing-your-customers-across; the team's decisions of 22 November 2026).
 *
 * A manager pastes rows (or a CSV file's) of one kind for one venue: customers, members, pass and credit balances, or
 * regulars' weekly slots. Each kind is run the same way: every row is checked and, where it is good, made, all in one
 * transaction under the venue's import lock; a preview runs exactly that and rolls it back, so what it shows is what an
 * import would write. An import writes nothing while any row has a problem (all or nothing per paste). A row already
 * brought across (the same number, the same membership, balance or slot) is left as it is, so pasting the same rows again
 * adds nothing twice. Customers are matched by number as the app matches them everywhere (lib/phone.ts `phoneKey`).
 *
 * What an import never does: make an account, message anybody (a booking made here owes no confirmation, lib/notices-owed.ts),
 * record marketing consent, take or record money, issue a receipt or tax. Memberships, passes and credit are brought
 * across, not sold: no receipt, nothing in the cash-up or the takings. Credit is a liability the venue already owed, so it
 * is written to the credit ledger and counts in what the venue owes. Children, ages and guardians are not brought across.
 * Every row it makes names the import (`import_id`, migration 0369), which names who did it and when; the activity log
 * has one line per import with its counts.
 */

export const IMPORT_KINDS = ["customers", "members", "balances", "weekly"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
export const isImportKind = (v: unknown): v is ImportKind => typeof v === "string" && (IMPORT_KINDS as readonly string[]).includes(v);

/** The most rows one paste of one kind may have. */
export const MAX_IMPORT_ROWS = 2000;
/** The most characters one paste may have: 2,000 long rows, with room to spare. */
export const MAX_IMPORT_CHARS = 1_000_000;
/** The largest opening credit balance one row may bring forward. */
export const MAX_OPENING_CREDIT = MAX_TOP_UP * 10;

/** Why nothing was read: no rows, or too many. */
export interface ImportRefused {
  ok: false;
  error: string;
  phrase?: StaffText;
}

export type RowStatus = "create" | "skip" | "error";

/** What one row will do (a preview), or did (an import): its line in the paste, and what it says, in English and as a phrase. */
export interface ImportRow {
  line: number;
  status: RowStatus;
  text: string;
  phrase: StaffText;
  /** A refusal from the booking engine or the venue's policies, as the counter is told it (weekly slots). */
  refusal?: { error: string; code?: string; vars?: Record<string, string | number> };
  /** Weeks of a weekly slot already taken, and skipped. */
  skippedWeeks?: { date: string; reason: string }[];
}

export interface ImportResult {
  kind: ImportKind;
  rows: ImportRow[];
  counts: { create: number; skip: number; error: number };
  /** True once written; false for a preview, or an import refused for its problems. */
  committed: boolean;
}

// ------------------------------------------------------------------ reading the paste

/**
 * Lines pasted from a spreadsheet or read from a CSV file: cells between tabs, commas or semicolons (whichever the first
 * line uses), a cell in double quotes may hold any of them, `""` inside is a quote. Blank lines are left out; a first line
 * whose first cell has no digit is a header and is left out too. Each keeps its line number in the paste.
 */
export function parseTable(text: string): { line: number; cells: string[] }[] {
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  const first = lines.find((l) => l.trim() !== "") ?? "";
  const outside = first.replace(/"[^"]*"/g, "");
  const delimiter = outside.includes("\t") ? "\t" : (outside.match(/;/g)?.length ?? 0) > (outside.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: { line: number; cells: string[] }[] = [];
  let i = 0;
  while (i < lines.length) {
    const start = i;
    let raw = lines[i];
    // A quoted cell may run over lines: join them until its quotes are closed.
    while ((raw.match(/"/g)?.length ?? 0) % 2 === 1 && i + 1 < lines.length) raw += `\n${lines[++i]}`;
    i++;
    if (raw.trim() === "") continue;
    rows.push({ line: start + 1, cells: splitCells(raw, delimiter) });
  }
  if (rows.length > 0 && !/[0-9]/.test(rows[0].cells[0] ?? "")) rows.shift();
  return rows;
}

function splitCells(raw: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let k = 0; k < raw.length; k++) {
    const c = raw[k];
    if (quoted) {
      if (c === '"' && raw[k + 1] === '"') {
        cell += '"';
        k++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (c === delimiter) {
      cells.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

/** A date as 2026-12-31, or as the region writes it, day first: 31/12/2026, 31-12-2026 or 31.12.2026. Null when it is not one. */
export function readDate(value: string): string | null {
  const v = value.trim();
  if (isValidDateString(v)) return new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v ? v : null;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isValidDateString(iso) && new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}

const WEEKDAYS: Record<string, number> = {};
[
  ["sunday", "sun", "ahad", "minggu", "7", "周日", "星期日", "星期天"],
  ["monday", "mon", "isnin", "1", "周一", "星期一"],
  ["tuesday", "tue", "tues", "selasa", "2", "周二", "星期二"],
  ["wednesday", "wed", "rabu", "3", "周三", "星期三"],
  ["thursday", "thu", "thur", "thurs", "khamis", "4", "周四", "星期四"],
  ["friday", "fri", "jumaat", "jumat", "5", "周五", "星期五"],
  ["saturday", "sat", "sabtu", "6", "周六", "星期六"],
].forEach((names, day) => names.forEach((n) => (WEEKDAYS[n] = day)));

/** A weekday (0 Sunday … 6 Saturday) from its name in English or Malay, its first letters, 1–7 from Monday, or 周一…周日. */
export function readWeekday(value: string): number | null {
  const v = value.trim().toLowerCase().replace(/\.$/, "");
  return v in WEEKDAYS ? WEEKDAYS[v] : null;
}

/** A time of day as minutes after midnight: 18:00, 18.00, 6:00 pm, 6pm. */
export function readTime(value: string): number | null {
  const v = value.trim().toLowerCase().replace(/\s+/g, "");
  const m = /^(\d{1,2})(?:[:.](\d{2}))?(am|pm|pagi|ptg|petang|malam)?$/.exec(v);
  if (!m || (m[2] === undefined && m[3] === undefined)) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    const pm = m[3] === "pm" || m[3] === "ptg" || m[3] === "petang" || m[3] === "malam";
    h = (h % 12) + (pm ? 12 : 0);
  }
  if (h > 23) return null;
  return h * 60 + min;
}

/** A length in minutes: 90, 90m, 90 min, 1.5h, 2 hours, 1:30. A bare number under 10 is not read (hours or minutes?). */
export function readLength(value: string): number | null {
  const v = value.trim().toLowerCase().replace(/\s+/g, "");
  let minutes: number | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d+)(m|min|mins|minit|minutes?)?$/.exec(v))) minutes = Number(m[1]) < 10 && !m[2] ? null : Number(m[1]);
  else if ((m = /^(\d+(?:\.\d+)?)(h|hr|hrs|hours?|jam)$/.exec(v))) minutes = Math.round(Number(m[1]) * 60);
  else if ((m = /^(\d{1,2}):(\d{2})$/.exec(v))) minutes = Number(m[1]) * 60 + Number(m[2]);
  return minutes !== null && minutes > 0 && minutes <= 24 * 60 ? minutes : null;
}

/** An amount of money: 50, 50.00, RM50, RM 1,200.50. */
export function readAmount(value: string): number | null {
  const symbol = region().currency.symbol.toLowerCase();
  const v = value.trim().toLowerCase().split(symbol).join("").replace(/[\s,]/g, "");
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  return Number(v);
}

const SIGN_OFF_CODES = new Set(["SIGN_OFF_NEEDED", "SIGN_OFF_NEEDED_FOR", "CERTIFICATION_NEEDED", "CERTIFICATION_NEEDED_FOR", "SIGN_OFF_EACH"]);

const DAY_PHRASES = ["srv.imp.day.0", "srv.imp.day.1", "srv.imp.day.2", "srv.imp.day.3", "srv.imp.day.4", "srv.imp.day.5", "srv.imp.day.6"] as const;

const PHONE_SHAPE = /^\+?[0-9 ()-]{7,20}$/;
const phoneOk = (v: string) => PHONE_SHAPE.test(v.trim()) && longEnough(v);
const CREDIT_WORDS = new Set(["credit", "kredit", "stored credit", "kredit tersimpan", "储值", "余额", "积分"]);

// ------------------------------------------------------------------ running an import

interface Context {
  venueId: number;
  importId: number;
  admin: { id: number | null; name: string };
  today: string;
  mayLinkAccounts: boolean;
}

const row = (line: number, status: RowStatus, phrase: StaffText, extra: Partial<ImportRow> = {}): ImportRow => ({
  line,
  status,
  text: englishOf(phrase),
  phrase,
  ...extra,
});
const problem = (line: number, phrase: StaffText) => row(line, "error", phrase);
const already = (line: number) => row(line, "skip", said("srv.imp.already"));

/** Undoes the preview's writes, carrying what it found out of the transaction. */
class Preview extends Error {
  constructor(readonly result: ImportResult) {
    super("IMPORT_PREVIEW");
  }
}

/**
 * Check every row of one kind and make what they say, in one transaction: kept with `commit` when no row has a problem,
 * rolled back otherwise (a preview, or an import refused for its problems). The caller checked the venue is the manager's.
 */
export async function runImport(input: {
  venueId: number;
  kind: ImportKind;
  text: string;
  admin: { id: number | null; name: string };
  commit: boolean;
  /** Credit rows may find their account by email (lib/customer-lookup.ts `linkingNotYetOpen`); true where not said. */
  mayLinkAccounts?: boolean;
}): Promise<ImportResult | ImportRefused> {
  const refused = (phrase: StaffText): ImportRefused => ({ ok: false, error: englishOf(phrase), phrase });
  if (typeof input.text !== "string" || input.text.trim() === "") return refused(said("srv.imp.empty"));
  if (input.text.length > MAX_IMPORT_CHARS) return refused(said("srv.imp.tooMany", { max: MAX_IMPORT_ROWS }));
  const table = parseTable(input.text);
  if (table.length === 0) return refused(said("srv.imp.empty"));
  if (table.length > MAX_IMPORT_ROWS) return refused(said("srv.imp.tooMany", { max: MAX_IMPORT_ROWS }));
  if (!(await getVenue(input.venueId))) return { ok: false, error: "Venue not found." };

  try {
    return await withTransaction(async () => {
      const db = getDb();
      // One import at a time at a venue, so two managers pasting the same list do not both find it new.
      await db.prepare("SELECT pg_advisory_xact_lock(hashtext(?))").get(`customer-import:${input.venueId}`);
      const made = (await db
        .prepare("INSERT INTO customer_imports (venue_id, kind, admin_id, admin_name) VALUES (?, ?, ?, ?) RETURNING id")
        .get(input.venueId, input.kind, input.admin.id, input.admin.name)) as { id: number };
      const ctx: Context = { venueId: input.venueId, importId: made.id, admin: input.admin, today: todayISO(), mayLinkAccounts: input.mayLinkAccounts !== false };
      const handle = { customers: customerRows, members: memberRows, balances: balanceRows, weekly: weeklyRows }[input.kind];
      const rows = await handle(ctx, table);
      const counts = { create: 0, skip: 0, error: 0 };
      for (const r of rows) counts[r.status]++;
      const result: ImportResult = { kind: input.kind, rows, counts, committed: false };
      if (!input.commit || counts.error > 0) throw new Preview(result);
      await db.prepare("UPDATE customer_imports SET created_rows = ?, skipped_rows = ? WHERE id = ?").run(counts.create, counts.skip, made.id);
      await logAction(input.admin, {
        venueId: input.venueId,
        action: "customers.imported",
        detail: englishOf(said("srv.imp.logged", { kind: said(`srv.imp.kind.${input.kind}`), create: counts.create, skip: counts.skip })),
      });
      return { ...result, committed: true };
    });
  } catch (err) {
    if (err instanceof Preview) return err.result;
    throw err;
  }
}

/** Somebody the venue knows on this number: brought across, or booked here. Their name and email as last given. */
async function knownHere(venueId: number, key: string): Promise<{ name: string; email: string | null } | null> {
  const db = getDb();
  const brought = (await db.prepare("SELECT name, email FROM venue_customers WHERE venue_id = ? AND phone_key = ?").get(venueId, key)) as
    | { name: string; email: string | null }
    | undefined;
  if (brought) return brought;
  const booked = (await db
    .prepare(
      `SELECT b.name, b.email FROM bookings b JOIN courts c ON c.id = b.court_id
        WHERE c.venue_id = ? AND b.phone_key = ? ORDER BY b.date DESC, b.id DESC LIMIT 1`
    )
    .get(venueId, key)) as { name: string; email: string | null } | undefined;
  return booked ?? null;
}

const cell = (cells: string[], i: number) => (cells[i] ?? "").trim();

/**
 * The number on a row, or the problem with it; the same number (with `also`, the same thing for it) twice in one paste is
 * a problem on the second. Without `seen`, a number may be on several rows (a member's two terms, each checked against
 * what the rows before it made).
 */
function phoneOf(cells: string[], line: number, seen: Map<string, number> | null, also = ""): { phone: string; key: string } | ImportRow {
  const phone = cell(cells, 0);
  if (!phoneOk(phone)) return problem(line, said("srv.imp.phone", { min: region().phone.minDigits }));
  const key = phoneKey(phone);
  if (seen === null) return { phone, key };
  const twice = seen.get(`${key}${also}`);
  if (twice !== undefined) return problem(line, said("srv.imp.dupLine", { line: twice }));
  seen.set(`${key}${also}`, line);
  return { phone, key };
}
const isRow = (v: unknown): v is ImportRow => typeof v === "object" && v !== null && "status" in v;

// ------------------------------------------------------------------ customers

/** `phone, name, email?, note?`: the venue's own record of a customer, found at the counter by number. */
async function customerRows(ctx: Context, table: { line: number; cells: string[] }[]): Promise<ImportRow[]> {
  const db = getDb();
  const seen = new Map<string, number>();
  const out: ImportRow[] = [];
  for (const { line, cells } of table) {
    const who = phoneOf(cells, line, seen);
    if (isRow(who)) {
      out.push(who);
      continue;
    }
    const name = cell(cells, 1);
    const email = cell(cells, 2);
    const note = cell(cells, 3);
    if (nameRefusal(name)) {
      out.push(problem(line, said("srv.imp.name", { max: NAME_MAX })));
      continue;
    }
    if (emailRefusal(email)) {
      out.push(problem(line, said("srv.imp.email")));
      continue;
    }
    if (note.length > MAX_NOTE) {
      out.push(problem(line, said("srv.imp.noteLong", { max: MAX_NOTE })));
      continue;
    }
    if (await db.prepare("SELECT 1 FROM venue_customers WHERE venue_id = ? AND phone_key = ?").get(ctx.venueId, who.key)) {
      out.push(already(line));
      continue;
    }
    const booksHere = (await knownHere(ctx.venueId, who.key)) !== null;
    await db
      .prepare("INSERT INTO venue_customers (venue_id, phone, phone_key, name, email, import_id) VALUES (?, ?, ?, ?, ?, ?)")
      .run(ctx.venueId, who.phone, who.key, name, email === "" ? null : email, ctx.importId);
    // The venue's note on the number, where it has none yet (lib/customer-notes.ts, with its history): one it has is kept.
    let noteKept = false;
    if (note !== "") {
      if (await customerNote(ctx.venueId, who.phone)) noteKept = true;
      else {
        const written = await setCustomerNote(ctx.venueId, who.phone, note, ctx.admin.id);
        if (!written.ok) throw new Error(written.error);
      }
    }
    out.push(
      row(line, "create", said(booksHere ? "srv.imp.customerBooks" : "srv.imp.customer", { name, note: noteKept ? said("srv.imp.noteKept") : "" }))
    );
  }
  return out;
}

// ------------------------------------------------------------------ members

/** `phone, plan, start, end, covers?`: a membership brought across, not sold: no price, no receipt. */
async function memberRows(ctx: Context, table: { line: number; cells: string[] }[]): Promise<ImportRow[]> {
  const db = getDb();
  const plans = await listPlans(ctx.venueId);
  const byName = (name: string): MembershipPlan | undefined => plans.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
  const out: ImportRow[] = [];
  const latest = addDays(ctx.today, MAX_MEMBERSHIP_MONTHS * 31);
  for (const { line, cells } of table) {
    const who = phoneOf(cells, line, null);
    if (isRow(who)) {
      out.push(who);
      continue;
    }
    const holder = await knownHere(ctx.venueId, who.key);
    if (!holder) {
      out.push(problem(line, said("srv.imp.unknown")));
      continue;
    }
    const plan = byName(cell(cells, 1));
    if (!plan) {
      out.push(problem(line, said("srv.imp.plan", { name: cell(cells, 1) })));
      continue;
    }
    // Children are not brought across: a plan only for somebody a guardian acts for has nobody here to hold it.
    if (plan.offeredFor === "participant") {
      out.push(problem(line, said("srv.imp.planForChild", { plan: plan.name })));
      continue;
    }
    const from = readDate(cell(cells, 2));
    const to = readDate(cell(cells, 3));
    if (!from || !to) {
      out.push(problem(line, said("srv.imp.date", { value: !from ? cell(cells, 2) : cell(cells, 3) })));
      continue;
    }
    if (to < from) {
      out.push(problem(line, said("srv.imp.endBeforeStart")));
      continue;
    }
    if (to < ctx.today) {
      out.push(problem(line, said("srv.imp.ended", { date: to })));
      continue;
    }
    if (to > latest) {
      out.push(problem(line, said("srv.imp.memberTooLong", { months: MAX_MEMBERSHIP_MONTHS })));
      continue;
    }
    // Whom a family plan covers besides its holder: people the venue already knows with a guardian on this number.
    const coverNames = cell(cells, 4).split("+").map((s) => s.trim()).filter(Boolean);
    if (coverNames.length > 0 && plan.offeredFor !== "family") {
      out.push(problem(line, said("srv.imp.coversNotFamily", { plan: plan.name })));
      continue;
    }
    const most = plan.familyLimit ?? MAX_MEMBERSHIP_COVERS;
    if (coverNames.length > most) {
      out.push(problem(line, said("srv.imp.coversTooMany", { plan: plan.name, n: most })));
      continue;
    }
    const covers: { id: number; name: string }[] = [];
    let coverProblem: ImportRow | null = null;
    for (const name of coverNames) {
      const found = await coveredPerson(ctx.venueId, who.phone, name);
      if (!found) {
        coverProblem = problem(line, said("srv.imp.coverUnknown", { name }));
        break;
      }
      const { coveredUntil } = await import("./membership-purchases");
      const until = await coveredUntil(ctx.venueId, found.id, from, to);
      if (until) {
        coverProblem = problem(line, said("srv.imp.coverCovered", { name, date: until }));
        break;
      }
      covers.push(found);
    }
    if (coverProblem) {
      out.push(coverProblem);
      continue;
    }
    // Overlapping memberships make "which rate?" ambiguous, here or anywhere in the business (as `sellMembership` refuses):
    // the same one brought across before is left as it is; any other is a problem.
    const clash = (await db
      .prepare(
        `SELECT m.id, m.venue_id, m.plan_id, m.starts_on, m.expires_on, m.import_id FROM memberships m
          WHERE ${inSameBusiness("m.venue_id")} AND m.status = 'active' AND m.holder_kind = 'customer'
            AND phone_key(m.holder_phone) = ? AND m.starts_on <= ? AND m.expires_on >= ?
          ORDER BY m.id LIMIT 1`
      )
      .get(ctx.venueId, who.key, to, from)) as
      | { id: number; venue_id: number; plan_id: number | null; starts_on: string; expires_on: string; import_id: number | null }
      | undefined;
    if (clash) {
      const same = clash.import_id !== null && clash.venue_id === ctx.venueId && clash.plan_id === plan.id && clash.starts_on === from && clash.expires_on === to;
      out.push(same ? already(line) : problem(line, said("srv.imp.memberClash", { date: clash.expires_on })));
      continue;
    }
    const made = (await db
      .prepare(
        `INSERT INTO memberships (code, venue_id, holder_name, holder_phone, user_id, starts_on, expires_on, price, admin_id, plan_id, tier_id,
                                  holder_kind, holder_participant_id, benefits, benefits_version, benefits_source, import_id)
         VALUES (?, ?, ?, ?, NULL, ?, ?, 0, ?, ?, ?, 'customer', NULL, ?::jsonb, ?, 'sold', ?) RETURNING id`
      )
      .get(
        randomCode("MB-"), ctx.venueId, holder.name, who.phone, from, to, ctx.admin.id, plan.id, plan.id,
        JSON.stringify(benefitsOf(plan)), plan.version, ctx.importId
      )) as { id: number };
    for (const p of covers) {
      await db.prepare("INSERT INTO membership_participants (membership_id, participant_id, added_by_admin_id) VALUES (?, ?, ?)").run(made.id, p.id, ctx.admin.id);
      await db
        .prepare("INSERT INTO membership_cover_changes (membership_id, participant_id, change, by_user_id, by_admin_id) VALUES (?, ?, 'named', NULL, ?)")
        .run(made.id, p.id, ctx.admin.id);
    }
    // A suspension of the holder's term before, in force when this one starts, carries on to it, as on a sale.
    await (await import("./membership-suspensions")).carrySuspensions(made.id);
    out.push(
      row(
        line,
        "create",
        covers.length > 0
          ? said("srv.imp.memberFamily", { plan: plan.name, from, to, name: holder.name, covers: covers.map((c) => c.name).join(", ") })
          : said("srv.imp.member", { plan: plan.name, from, to, name: holder.name })
      )
    );
  }
  return out;
}

/** The one person by that name the venue knows with a guardian on this number, or null (none, or more than one). */
async function coveredPerson(venueId: number, phone: string, name: string): Promise<{ id: number; name: string } | null> {
  const { KNOWN_TO, knownArgs } = await import("./participants");
  const { selectionAtVenue } = await import("./participant-bookings");
  const { isRefusal } = await import("./participants");
  const rows = (await getDb()
    .prepare(`SELECT p.id FROM participants p WHERE lower(trim(p.display_name)) = lower(?) AND ${KNOWN_TO} ORDER BY p.id`)
    .all(name.trim(), ...knownArgs(venueId))) as { id: number }[];
  const theirs: { id: number; name: string }[] = [];
  for (const r of rows) {
    const s = await selectionAtVenue(venueId, phone, [r.id], false);
    if (!isRefusal(s)) theirs.push(s.participants[0]);
  }
  return theirs.length === 1 ? theirs[0] : null;
}

// ------------------------------------------------------------------ pass and credit balances

/**
 * `phone, pass or credit, entries left or amount, end date?, account email?`: an opening balance brought forward, not sold.
 * A pass holds the entries (or minutes) left, priced at nothing: its money was taken before. Credit is written to the
 * ledger as owed to the account, which is found by its email as the counter finds one (never by a number).
 */
async function balanceRows(ctx: Context, table: { line: number; cells: string[] }[]): Promise<ImportRow[]> {
  const db = getDb();
  const products = await listPassProducts(ctx.venueId);
  const byName = (name: string): PassProduct | undefined => products.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
  const { creditScope } = await import("./mode");
  const perVenue = creditScope() === "venue";
  const seen = new Map<string, number>();
  const out: ImportRow[] = [];
  const latest = addDays(ctx.today, MAX_PASS_MONTHS * 31);
  for (const { line, cells } of table) {
    const what = cell(cells, 1);
    const credit = CREDIT_WORDS.has(what.toLowerCase());
    const product = credit ? undefined : byName(what);
    const who = phoneOf(cells, line, seen, credit ? ":credit" : `:${product?.id ?? what.toLowerCase()}`);
    if (isRow(who)) {
      out.push(who);
      continue;
    }
    const holder = await knownHere(ctx.venueId, who.key);
    if (!holder) {
      out.push(problem(line, said("srv.imp.unknown")));
      continue;
    }
    if (credit) {
      const amount = readAmount(cell(cells, 2));
      if (amount === null || !isAmount(amount, 0.01, MAX_OPENING_CREDIT)) {
        out.push(problem(line, said("srv.imp.amount", { min: money(0.01), max: money(MAX_OPENING_CREDIT) })));
        continue;
      }
      if (!ctx.mayLinkAccounts) {
        out.push(problem(line, said("srv.imp.creditNotLive")));
        continue;
      }
      const email = cell(cells, 4) || holder.email || "";
      if (email === "") {
        out.push(problem(line, said("srv.imp.creditEmail")));
        continue;
      }
      if (emailRefusal(email)) {
        out.push(problem(line, said("srv.imp.email")));
        continue;
      }
      const account = await findAccountByEmail(email);
      if (!account) {
        out.push(problem(line, said("srv.imp.noAccount", { email })));
        continue;
      }
      const before = await db
        .prepare("SELECT 1 FROM wallet_entries WHERE user_id = ? AND import_id IS NOT NULL AND venue_id IS NOT DISTINCT FROM ?::integer LIMIT 1")
        .get(account.id, perVenue ? ctx.venueId : null);
      if (before) {
        out.push(already(line));
        continue;
      }
      const [reason, phrase] = withPhrase(said("srv.imp.creditReason"));
      await db
        .prepare("INSERT INTO wallet_entries (user_id, amount, reason, reason_phrase, admin_id, venue_id, import_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(account.id, amount, reason, phrase, ctx.admin.id, perVenue ? ctx.venueId : null, ctx.importId);
      out.push(row(line, "create", said("srv.imp.credit", { amount: money(amount), name: maskedName(account.name), email: account.email })));
      continue;
    }
    if (!product) {
      out.push(problem(line, said("srv.imp.what", { name: what })));
      continue;
    }
    const left = Number(cell(cells, 2));
    if (!/^\d+$/.test(cell(cells, 2)) || !Number.isInteger(left) || left < 1 || left > product.entries) {
      out.push(problem(line, said(product.kind === "time" ? "srv.imp.minutesLeft" : "srv.imp.entriesLeft", { max: product.entries })));
      continue;
    }
    const given = cell(cells, 3);
    const until = given === "" ? productExpiry(product, ctx.today) : readDate(given);
    if (!until) {
      out.push(problem(line, said("srv.imp.date", { value: given })));
      continue;
    }
    if (until < ctx.today || until > latest) {
      out.push(problem(line, said("srv.imp.passEnd", { date: latest })));
      continue;
    }
    const before = await db
      .prepare("SELECT 1 FROM passes WHERE venue_id = ? AND product_id = ? AND phone_key(holder_phone) = ? AND import_id IS NOT NULL AND status = 'active' LIMIT 1")
      .get(ctx.venueId, product.id, who.key);
    if (before) {
      out.push(already(line));
      continue;
    }
    await db
      .prepare(
        `INSERT INTO passes (code, venue_id, sport, name, kind, entry_minutes, max_minutes, entries, price, holder_name, holder_phone, user_id,
                             expires_on, admin_id, coach_id, scope, holder_kind, holder_participant_id, product_id, day_pass, import_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?, ?, ?, ?, 'customer', NULL, ?, ?, ?)`
      )
      .run(
        randomCode("PS-"), ctx.venueId, product.sport, product.name, product.kind, product.kind === "time" ? null : product.entryMinutes,
        product.maxMinutes, left, holder.name, who.phone, until, ctx.admin.id, product.coachId, product.scope, product.id, product.dayPass, ctx.importId
      );
    out.push(
      row(line, "create", said(product.kind === "time" ? "srv.imp.passMinutes" : "srv.imp.pass", { pass: product.name, n: left, date: until, name: holder.name }))
    );
  }
  return out;
}

// ------------------------------------------------------------------ regulars' weekly slots

/**
 * `phone, name, court, weekday, start, length, from, weeks`: a regular's weekly slot, booked as the counter books a
 * weekly booking (lib/store.ts `createBookingSeries`, by staff): the venue's policies asked first as at the counter
 * (lib/limits.ts `policyCheck`), the courts locked, today's prices, weeks already taken skipped and said, nothing paid
 * (pay at the counter), and no confirmation owed or sent.
 *
 * A weekly booking needs the customer's account, unless a manager makes it as an assisted booking. The manager's import
 * is that deliberate act (the team's decision of 22 November 2026): a slot brought across for a customer without an
 * account is made as an assisted booking whether or not the venue lets its managers override at the counter, recorded
 * with each week with the import as its reason, so it is listed wherever overrides are. Nothing else is gone past: the
 * venue's waiver and an activity's sign-off are the customer's own, agreed at the desk, never brought across.
 */
async function weeklyRows(ctx: Context, table: { line: number; cells: string[] }[]): Promise<ImportRow[]> {
  const db = getDb();
  const venue = (await getVenue(ctx.venueId))!;
  const most = await seriesWeeks(ctx.venueId);
  const open = await venueIsOpen(ctx.venueId);
  const courtNamed = (name: string) => venue.courts.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
  // Every court the paste names, locked at once and in one order before any is claimed, as a group booking locks its courts.
  const named = [...new Map(table.map((r) => courtNamed(cell(r.cells, 2))).filter((c) => c !== undefined).map((c) => [c!.id, c!])).values()].sort((a, b) => a.id - b.id);
  if (named.length > 0) await lockCourts(named);
  const seen = new Map<string, number>();
  const out: ImportRow[] = [];
  for (const { line, cells } of table) {
    const court = courtNamed(cell(cells, 2));
    const day = readWeekday(cell(cells, 3));
    const start = readTime(cell(cells, 4));
    const who = phoneOf(cells, line, seen, `:${court?.id}:${day}:${start}`);
    if (isRow(who)) {
      out.push(who);
      continue;
    }
    const name = cell(cells, 1);
    if (nameRefusal(name)) {
      out.push(problem(line, said("srv.imp.name", { max: NAME_MAX })));
      continue;
    }
    if (!court) {
      out.push(problem(line, said("srv.imp.court", { name: cell(cells, 2) })));
      continue;
    }
    if (day === null) {
      out.push(problem(line, said("srv.imp.weekday", { value: cell(cells, 3) })));
      continue;
    }
    if (start === null) {
      out.push(problem(line, said("srv.imp.start", { value: cell(cells, 4) })));
      continue;
    }
    const length = readLength(cell(cells, 5));
    if (length === null) {
      out.push(problem(line, said("srv.imp.length", { value: cell(cells, 5) })));
      continue;
    }
    const from = readDate(cell(cells, 6));
    if (!from) {
      out.push(problem(line, said("srv.imp.date", { value: cell(cells, 6) })));
      continue;
    }
    const weeks = Number(cell(cells, 7));
    if (!/^\d+$/.test(cell(cells, 7)) || weeks < 1 || weeks > most) {
      out.push(problem(line, said("srv.imp.weeks", { max: most })));
      continue;
    }
    // The first such weekday on or after the date given, and never today or before: a slot brought across is to come.
    let first = from > ctx.today ? from : addDays(ctx.today, 1);
    while (dayOfWeek(first) !== day) first = addDays(first, 1);
    const dates = Array.from({ length: weeks }, (_, w) => addDays(first, 7 * w));
    const end = start + length;
    // The same slot brought across before, for this number: left as it is.
    const before = await db
      .prepare(
        `SELECT 1 FROM bookings WHERE court_id = ? AND phone_key = ? AND start_min = ? AND end_min = ? AND import_id IS NOT NULL
            AND status = 'confirmed' AND date IN (${dates.map(() => "?").join(",")}) LIMIT 1`
      )
      .get(court.id, who.key, start, end, ...dates);
    if (before) {
      out.push(already(line));
      continue;
    }
    // The venue's waiver, where it has one, is the customer's own to agree to: nobody agrees to it for them here.
    if (!(await waiverSigned(ctx.venueId, who.phone))) {
      out.push(problem(line, said("srv.imp.waiver", { name })));
      continue;
    }
    // The venue's policies, as the counter asks them of a weekly booking, the import standing as the manager's assisted booking.
    const answer = await policyCheck("staff", {
      venueId: ctx.venueId,
      phone: who.phone,
      weeks,
      dates,
      preview: !open,
      overrides: ["assisted"],
    });
    if (answer.refusal) {
      const r = saidOn("staff", answer.refusal);
      out.push(row(line, "error", said("srv.imp.refused", { why: r.error }), { refusal: { error: r.error, code: r.code, vars: r.vars } }));
      continue;
    }
    const overridden: OverriddenPolicy[] = answer.overridden;
    const made = await createBookingSeries({
      courtId: court.id,
      date: first,
      weeks,
      name,
      phone: who.phone,
      start,
      end,
      skipConflicts: true,
      by: "staff",
      // Brought across from the venue's old records, made at no counter: where it came from is not known (lib/booking-source.ts).
      source: { channel: "other", tag: null },
      addedBy: { adminId: ctx.admin.id },
      ...(overridden.length > 0 && ctx.admin.id !== null
        ? { policyOverride: { venueId: ctx.venueId, adminId: ctx.admin.id, adminName: ctx.admin.name, reason: englishOf(said("srv.imp.overrideReason", { name: ctx.admin.name, id: ctx.importId })), overridden } }
        : {}),
    });
    // An activity's sign-off or certification is given at the desk, in front of the person: never brought across.
    if (!made.ok && made.code && SIGN_OFF_CODES.has(made.code)) {
      out.push(problem(line, said("srv.imp.signOff", { name })));
      continue;
    }
    if (!made.ok) {
      const r = saidOn("staff", made);
      out.push(row(line, "error", said("srv.imp.refused", { why: r.error }), { refusal: { error: r.error, code: r.code, vars: r.vars } }));
      continue;
    }
    await db
      .prepare(`UPDATE bookings SET import_id = ? WHERE id IN (${made.bookings.map(() => "?").join(",")})`)
      .run(ctx.importId, ...made.bookings.map((b) => b.id));
    const skipped = made.skipped ?? [];
    out.push(
      row(
        line,
        "create",
        said(skipped.length > 0 ? "srv.imp.weeklySkipped" : "srv.imp.weekly", {
          court: court.name,
          day: said(DAY_PHRASES[day]),
          time: clockValue(start),
          minutes: length,
          from: first,
          n: made.bookings.length,
          skipped: skipped.length,
          dates: skipped.map((s) => s.date).join(", "),
        }),
        skipped.length > 0 ? { skippedWeeks: skipped.map((s) => ({ date: s.date, reason: s.reason })) } : {}
      )
    );
  }
  return out;
}
