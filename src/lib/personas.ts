/**
 * Test accounts for a staging install: people to sign in as, each with something waiting, so a person or an AI can walk
 * the screens as a manager, the front desk, a newcomer, a regular, a competitor and a parent
 * (docs/operations/deployment.md#test-accounts-on-staging).
 *
 * Offered only on an install that says it holds invented data (`MYSENAM_SYNTHETIC_DATA=on`); refused anywhere else,
 * whoever asks. Everything is made through the app's own functions, as the routes would make it: accounts, a playing
 * profile, a child, a booking opened as a game, a group, a team, and a tournament, box league and ladder with entrants.
 * Every account has the same password, made for this run and shown once; only its hash is kept. Run again, it makes no
 * second set: it gives the same accounts a new password (the old one stops working) and the sheet again.
 *
 * What waits for them is dated, so every press also makes sure it is still to come (`keepCurrent`): Hafiz's game with
 * Nadia's request, Siti's game, the tournament taking entries and the box league's coming season. One that has started,
 * closed or ended is left as it is, in their history, and a fresh one is made beside it the same way; one still to come
 * is left alone, so pressing twice on the same day makes nothing twice.
 *
 * The emails end in `@personas.mysenam.test`: `.test` is reserved, so nothing can ever be delivered to one.
 */
import crypto from "node:crypto";
import { createAdmin } from "./admin-auth";
import { hashPassword, registerUser } from "./auth";
import { saveCoach } from "./coaching";
import { setCoachLink } from "./coach-schedule";
import { getDb } from "./db";
import { askToJoin, gameById, openGame, setPlayerLevel } from "./games";
import { createGroup, decideMember, joinGroup } from "./groups";
import { createLadder, join as joinLadder } from "./ladders";
import { createLeague, join as joinLeague } from "./leagues";
import { addManaged } from "./managed-people";
import { isMarketplace, isSyntheticInstall } from "./mode";
import { baseUrl } from "./outbox";
import { saveProfile } from "./player-profiles";
import { region } from "./region";
import { createBooking, listVenues } from "./store";
import { acceptInvitation, createInviteLink, createTeam } from "./teams";
import { addDays, isPastSlot, todayISO } from "./time";
import { createTournament, enter as enterTournament } from "./tournaments";
import { staffTwoFactor, twoFactorRequired } from "./two-factor";

export const PERSONA_DOMAIN = "personas.mysenam.test";
const email = (key: string) => `persona-${key}@${PERSONA_DOMAIN}`;

type Key = "manager" | "desk" | "newcomer" | "regular" | "competitor" | "parent";

/** Who each test account is, and what to try as them. */
const PEOPLE: { key: Key; name: string; role: string; staff: "manager" | "desk" | null; level: "beginner" | "intermediate" | "advanced" | null; tryThis: string[] }[] = [
  {
    key: "manager",
    name: "Maya Manager",
    role: "Venue manager at {venue}",
    staff: "manager",
    level: null,
    tryThis: [
      "The dashboard: today's day list, takings and occupancy.",
      "Courts and prices, opening hours, a promo code, a blocked court.",
      "Competitions: the tournament, box league and ladder, with their entrants.",
      "Reports, and the staff accounts (the front desk works here too).",
    ],
  },
  {
    key: "desk",
    name: "Danial Desk",
    role: "Front desk at {venue}",
    staff: "desk",
    level: null,
    tryThis: [
      "Today's list: check somebody in, mark a no-show, take a payment at the counter.",
      "Book a walk-in on a free court.",
      "Check what the front desk cannot open (prices, reports, staff).",
    ],
  },
  {
    key: "newcomer",
    name: "Nadia Rahman",
    role: "New player, a beginner with nobody to play with yet",
    staff: null,
    level: "beginner",
    tryThis: [
      "Play: find a game to join without knowing anybody; she has already asked to join one.",
      "Her playing profile and level; book a court of her own.",
      "Browse tournaments, leagues and ladders; find a group to join.",
    ],
  },
  {
    key: "regular",
    name: "Hafiz Hamid",
    role: "A regular who hosts games, runs a group and captains a team",
    staff: null,
    level: "intermediate",
    tryThis: [
      "Your play on Play: a request to join his game and a request to join his group, both to answer.",
      "Host another game from one of his bookings.",
      "His team: invite somebody, see the team leagues and tournaments it could enter.",
      "His ladder place: challenge somebody.",
    ],
  },
  {
    key: "competitor",
    name: "Siti Lim",
    role: "A competitive player entered in a tournament, a box league and a ladder",
    staff: null,
    level: "advanced",
    tryThis: [
      "Her competitions on Play (her account page links there, and lists their matches once drawn and those that are over).",
      "The ladder: challenge the player above her.",
      "Her own open game, which anybody may join at once.",
    ],
  },
  {
    key: "parent",
    name: "Priya Krishnan",
    role: "A parent who books for her child Arjun (11)",
    staff: null,
    level: null,
    tryThis: [
      "Book a class or a court for Arjun, and for herself.",
      "Check that Arjun's name is never shown to the public.",
    ],
  },
];

export interface PersonaAccount {
  key: Key;
  name: string;
  role: string;
  email: string;
  /** Where they sign in: customers at /login, staff at /admin. */
  signIn: string;
  tryThis: string[];
  /** Whether this account will be asked to set up two-factor sign-in, by the install's rule. */
  twoFactor: boolean;
}

export type PersonaResult =
  | { ok: true; again: boolean; password: string; site: string; accounts: PersonaAccount[]; coachLink: string | null; made: string[]; missed: string[]; notes: string[]; sheet: string }
  | { ok: false; error: string; code: "NOT_SYNTHETIC" | "NO_VENUE" };

export interface PersonaState {
  /** This install holds invented data, so the test accounts may be made here. */
  offered: boolean;
  made: boolean;
}

export async function personaState(): Promise<PersonaState> {
  if (!isSyntheticInstall()) return { offered: false, made: false };
  return { offered: true, made: await personasMade() };
}

async function personasMade(): Promise<boolean> {
  const row = await getDb().prepare("SELECT 1 AS one FROM users WHERE email = ?").get(email("newcomer"));
  return Boolean(row);
}

/** A mobile number in the install's country's shape, apart from the demo customers' (lib/demo.ts). */
function phoneFor(index: number): string {
  const tail = String(5000000 + index * 104729).slice(0, 7);
  if (region().country === "SG") return `${index % 2 ? "8" : "9"}${tail}`;
  return `${["012", "013", "016", "017", "019"][index % 5]}${tail}`;
}

/**
 * Make the test accounts, or give the ones already made a new password. Refused unless the install holds invented
 * data. `adminId` is the platform owner asking: the competitions are made in their name, as from the dashboard.
 */
export async function makePersonas(opts: { adminId: number }): Promise<PersonaResult> {
  if (!isSyntheticInstall()) {
    return { ok: false, code: "NOT_SYNTHETIC", error: "Test accounts are made only on an install holding invented data (MYSENAM_SYNTHETIC_DATA=on)." };
  }
  const venues = await listVenues();
  const venue = venues.find((v) => v.courts.some((c) => c.sport === "badminton" && c.capacity === 1));
  if (!venue) return { ok: false, code: "NO_VENUE", error: "No venue here has a badminton court to play on." };
  const courts = venue.courts.filter((c) => c.sport === "badminton" && c.capacity === 1);

  const db = getDb();
  const password = crypto.randomBytes(12).toString("base64url");
  const made: string[] = [];
  const missed: string[] = [];
  const note = (what: string, result: { ok: boolean; error?: string }) => {
    if (result.ok) made.push(what);
    else missed.push(`${what}: ${result.error ?? "refused"}`);
    return result.ok;
  };

  const again = await personasMade();
  const users: Partial<Record<Key, { id: number; name: string; email: string; phone: string }>> = {};
  let coachLink: string | null = null;

  if (again) {
    // The same people, a new password: nothing else is made twice.
    const hash = hashPassword(password);
    for (const p of PEOPLE) {
      if (p.staff) {
        const row = (await db.prepare("SELECT id FROM admins WHERE email = ?").get(email(p.key))) as { id: number } | undefined;
        if (!row) continue;
        await db.prepare("UPDATE admins SET password_hash = ? WHERE id = ?").run(hash, row.id);
        await db.prepare("DELETE FROM admin_sessions WHERE admin_id = ?").run(row.id);
      } else {
        await db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run(hash, email(p.key));
      }
    }
    made.push("A new password for every test account; the old one no longer works");
    const coach = (await db.prepare("SELECT id FROM coaches WHERE venue_id = ? AND name = ?").get(venue.id, "Coach Kumar")) as { id: number } | undefined;
    if (coach) coachLink = (await setCoachLink(coach.id, venue.id, true))?.link?.pageUrl ?? null;
  } else {
    // Staff at the venue, with the password typed in, as the owner would make them on an install that sends no email.
    for (const [i, p] of PEOPLE.entries()) {
      if (p.staff) {
        note(`${p.name}, ${p.staff === "desk" ? "front desk" : "venue manager"}`, await createAdmin({ name: p.name, email: email(p.key), password, venueId: venue.id, role: p.staff }));
        continue;
      }
      const phone = phoneFor(i);
      const account = await registerUser({ name: p.name, email: email(p.key), phone, password });
      if (!note(`${p.name}'s account`, account) || !account.ok) continue;
      // As if they had followed the sign-up link, which on staging only reaches the log.
      await db.prepare("UPDATE users SET email_confirmed_at = COALESCE(email_confirmed_at, datetime('now')) WHERE id = ?").run(account.user.id);
      users[p.key] = { id: account.user.id, name: p.name, email: email(p.key), phone };
      if (p.key !== "parent") {
        note(
          `${p.name}'s playing profile`,
          await saveProfile(account.user.id, {
            adult: true,
            area: venue.area ?? undefined,
            discoverable: p.key !== "newcomer",
            invitable: p.key !== "newcomer",
            intensity: p.key === "competitor" ? "competitive" : "casual",
          })
        );
      } else {
        note("Priya's own profile", await saveProfile(account.user.id, { adult: true }));
      }
      if (p.level) await setPlayerLevel(account.user.id, "badminton", p.level);
    }

    const { newcomer, regular, competitor, parent } = users;
    const today = todayISO();

    if (parent) {
      note(
        "Arjun, Priya's child",
        await addManaged(parent.id, { displayName: "Arjun", birthYear: Number(today.slice(0, 4)) - 11, relationship: "parent", authority: true }, parent.name)
      );
    }

    // Hafiz's group: Siti a member, Nadia asking to join.
    if (regular) {
      const group = await createGroup(regular.id, { name: "Weeknight badminton", sport: "badminton", area: venue.area ?? undefined, privacy: "public", description: "Doubles after work, all levels." });
      if (note("Hafiz's group, Weeknight badminton", group) && group.ok) {
        const groupId = group.group.id;
        if (competitor && (await joinGroup(competitor.id, groupId)).ok) {
          const row = (await db.prepare("SELECT id FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, competitor.id)) as { id: number } | undefined;
          if (row) note("Siti in Hafiz's group", await decideMember(regular.id, row.id, "accept"));
        }
        if (newcomer) note("Nadia asking to join Hafiz's group", await joinGroup(newcomer.id, groupId));
      }
    }

    // Hafiz's team, with Siti in it.
    if (regular) {
      const team = await createTeam(regular.id, { name: "Shuttle Squad", sport: "badminton", venueId: venue.id, published: false });
      if (note("Hafiz's team, Shuttle Squad", team) && team.ok && competitor) {
        const invite = await createInviteLink(regular.id, team.value.id);
        const token = invite.ok ? new URL(invite.value.link).searchParams.get("token") : null;
        if (token) note("Siti in Shuttle Squad", await acceptInvitation({ id: competitor.id, email: competitor.email, name: competitor.name }, token));
        else missed.push("Siti in Shuttle Squad: no invitation link");
      }
    }

    // A coach, who has no sign-in: a private link to their own schedule instead.
    const coach = await saveCoach(venue.id, { name: "Coach Kumar", sports: ["badminton"], rate: 80, hours: [{ weekday: 2, from: 17 * 60, until: 21 * 60 }] });
    if (note("Coach Kumar", coach) && coach.ok) coachLink = (await setCoachLink(coach.coach.id, venue.id, true))?.link?.pageUrl ?? null;
  }

  // What waits for them is dated: made the first time, and on every later press made again where the last has started,
  // closed or ended, so a walk on any day finds it still to come (staging walk of 15 December 2026, B227).
  await keepCurrent({ venue, courts, adminId: opts.adminId, note });

  const site = baseUrl();
  const accounts: PersonaAccount[] = PEOPLE.map((p) => ({
    key: p.key,
    name: p.name,
    role: p.role.replace("{venue}", venue.name),
    email: email(p.key),
    signIn: p.staff ? "/admin" : "/login",
    tryThis: p.tryThis,
    twoFactor: p.staff ? twoFactorRequired({ venueId: venue.id, businessId: null, role: p.staff }) : false,
  }));
  const notes: string[] = [];
  if (accounts.some((a) => a.twoFactor)) {
    notes.push(
      "The venue manager will be asked to set up two-factor sign-in with an authenticator app. To let an AI sign in as staff on this test site, add MYSENAM_STAFF_2FA=off to /etc/mysenam/env and restart the app (allowed only on an install holding invented data)."
    );
  }
  if (!isMarketplace()) notes.push("This install is not the marketplace (MYSENAM_MARKETPLACE is not on): Classes, List your venue and For venues may be missing from the menu.");
  if (staffTwoFactor().offSynthetic) notes.push("Two-factor sign-in for staff is off on this test site.");
  return { ok: true, again, password, site, accounts, coachLink, made, missed, notes, sheet: sheetText({ site, password, venue: venue.name, accounts, coachLink, notes }) };
}

type Venue = Awaited<ReturnType<typeof listVenues>>[number];
type Person = { id: number; name: string; email: string; phone: string };
type Level = "beginner" | "intermediate" | "advanced";

/** A test account by its key, as made (null if it was not). */
async function personaUser(key: Key): Promise<Person | null> {
  const row = (await getDb().prepare("SELECT id, name, email, phone FROM users WHERE email = ?").get(email(key))) as Person | undefined;
  return row ?? null;
}

/**
 * The latest game this host opened at the venue, while it is open and has not started: the one waiting for the walk.
 * One that has started, or was closed or called off, is history, and null is answered.
 */
async function upcomingGame(hostId: number, venueId: number): Promise<number | null> {
  const row = (await getDb()
    .prepare(
      `SELECT g.id FROM open_games g JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id
        WHERE g.host_id = ? AND c.venue_id = ? AND b.status = 'confirmed'
        ORDER BY b.date DESC, b.start_min DESC, g.id DESC LIMIT 1`
    )
    .get(hostId, venueId)) as { id: number } | undefined;
  if (!row) return null;
  const game = await gameById(Number(row.id));
  if (!game || game.status !== "open" || isPastSlot(game.date, game.startHour, game.timeZone)) return null;
  return game.id;
}

/**
 * Make sure what waits for the test accounts is still to come: Hafiz's game with Nadia's request to join it, Siti's game,
 * a tournament taking entries with Siti and Hafiz entered, and a box league whose season has not begun, Siti in it. Each
 * one still to come is left as it is; one that has started, closed or ended stays as history and a fresh one is made
 * beside it, through the app's own functions, as the first press made it. The ladder and the coach's weekly hours have
 * no date to pass.
 */
async function keepCurrent(ctx: {
  venue: Venue;
  courts: Venue["courts"];
  adminId: number;
  note: (what: string, result: { ok: boolean; error?: string }) => boolean;
}): Promise<void> {
  const { venue, courts, adminId, note } = ctx;
  const db = getDb();
  const today = todayISO();
  const [newcomer, regular, competitor] = [await personaUser("newcomer"), await personaUser("regular"), await personaUser("competitor")];

  // A court booked by its host and opened as a game: the free hour nearest the early evening, when people play. The
  // court stays unpaid, so the players' shares go to the venue towards it: a court paid in full takes no shares (B113).
  const hosted = async (host: Person, date: string, input: { spots: number; autoAccept: boolean; level: Level | null }) => {
    const hours = Array.from({ length: venue.closeHour - venue.openHour }, (_, k) => venue.openHour + k).sort((a, b) => Math.abs(a - 19.4) - Math.abs(b - 19.4));
    for (const hour of hours) {
      for (const court of courts) {
        const booked = await createBooking({ courtId: court.id, date, hours: [hour], name: host.name, phone: host.phone, email: host.email, userId: host.id });
        if (!booked.ok) continue;
        const share = Math.round((Number(booked.booking.totalPrice ?? 0) / (input.spots + 1)) * 100) / 100;
        return openGame(host.id, { bookingCode: booked.booking.code, spots: input.spots, level: input.level, share, autoAccept: input.autoAccept, visibility: "public" });
      }
    }
    return { ok: false as const, error: "no free court that day" };
  };

  if (regular) {
    let game = await upcomingGame(regular.id, venue.id);
    if (game === null) {
      const opened = await hosted(regular, addDays(today, 2), { spots: 3, autoAccept: false, level: "beginner" });
      if (note("Hafiz's open game (he decides who joins)", opened) && opened.ok) game = opened.game.id;
    }
    // Nadia's request, on the game still to come: asked once, and left as the walk answered it.
    if (game !== null && newcomer) {
      const asked = await db.prepare("SELECT 1 AS one FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game, newcomer.id);
      if (!asked) note("Nadia asking to join Hafiz's game", await askToJoin({ id: newcomer.id, phone: newcomer.phone }, game, { termsVersion: (await gameById(game))?.joinTermsVersion }));
    }
  }
  if (competitor && (await upcomingGame(competitor.id, venue.id)) === null)
    note("Siti's open game (anybody may join at once)", await hosted(competitor, addDays(today, 3), { spots: 3, autoAccept: true, level: "advanced" }));

  // Competitions, as the owner would set them up, after the demo fortnight so their courts are free. A tournament is
  // current while it takes entries and has not begun.
  const taking = await db
    .prepare(
      `SELECT 1 AS one FROM tournaments WHERE venue_id = ? AND name LIKE 'Staging Open%' AND status = 'open'
          AND starts_on > ? AND (entries_close_on IS NULL OR entries_close_on >= ?)`
    )
    .get(venue.id, today, today);
  if (!taking) {
    const startMin = Math.max(venue.openHour, 10) * 60;
    const endMin = Math.min(startMin + 180, venue.closeHour * 60);
    const tournament = await createTournament(
      {
        venueId: venue.id,
        name: "Staging Open (badminton singles)",
        sport: "badminton",
        format: "knockout",
        teamSize: 1,
        level: null,
        entryFee: 0,
        maxEntries: 16,
        startsOn: addDays(today, 21),
        endsOn: addDays(today, 21),
        startMin,
        endMin,
        courtIds: courts.map((c) => c.id),
        entriesCloseOn: addDays(today, 14),
      },
      adminId
    );
    if (note("A badminton tournament taking entries", tournament) && tournament.ok) {
      const id = (tournament.value as { id: number }).id;
      for (const who of [competitor, regular]) if (who) note(`${who.name} entered in the tournament`, await enterTournament({ id: who.id, name: who.name }, id));
    }
  }
  // A box league is current while it runs and its season is under way or still to begin.
  const league = await db
    .prepare(
      `SELECT 1 AS one FROM leagues l JOIN league_seasons s ON s.league_id = l.id
        WHERE l.venue_id = ? AND l.name = 'Staging box league' AND l.status = 'running'
          AND (s.status = 'running' OR (s.status = 'forming' AND s.starts_on > ?))`
    )
    .get(venue.id, today);
  if (!league) {
    const made = await createLeague({ venueId: venue.id, name: "Staging box league", sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(today, 7) }, adminId);
    if (note("A badminton box league", made) && made.ok && competitor) {
      note("Siti in the box league", await joinLeague({ id: competitor.id, name: competitor.name }, (made.value as { id: number }).id));
    }
  }
  // The ladder has no dates: made once, the first time.
  const ladder = await db.prepare("SELECT 1 AS one FROM ladders WHERE venue_id = ? AND name = 'Staging ladder'").get(venue.id);
  if (!ladder) {
    const made = await createLadder({ venueId: venue.id, name: "Staging ladder", sport: "badminton", teamSize: 1, level: null }, adminId);
    if (note("A badminton ladder", made) && made.ok) {
      for (const who of [regular, competitor]) if (who) note(`${who.name} on the ladder`, await joinLadder({ id: who.id, name: who.name }, made.value.id, { adult: true }));
    }
  }
}

/** The sheet to hand somebody (or an AI) walking the site: plain text, in English. */
function sheetText(s: { site: string; password: string; venue: string; accounts: PersonaAccount[]; coachLink: string | null; notes: string[] }): string {
  const lines = [
    "MySenam test site: accounts to sign in as",
    `Site: ${s.site}`,
    "Everything here is invented: no venue, person, booking or payment is real, and no email or message is sent (they go to the server's log).",
    `Every account below has the same password: ${s.password}`,
    "",
  ];
  for (const [i, a] of s.accounts.entries()) {
    lines.push(`${i + 1}. ${a.name}: ${a.role}`);
    lines.push(`   Sign in at ${s.site}${a.signIn} with ${a.email}${a.twoFactor ? " (asks for two-factor set-up)" : ""}`);
    for (const t of a.tryThis) lines.push(`   - ${t}`);
    lines.push("");
  }
  lines.push(`Also: aiman@example.com, password demo-password, a customer holding credit (from Load demo data, if it was loaded).`);
  if (s.coachLink) lines.push(`Coach Kumar has no sign-in; his own schedule is at ${s.coachLink}`);
  lines.push(`Visitors who are not signed in: ${s.site}/play, ${s.site}/search, ${s.site}/classes.`);
  if (s.notes.length) lines.push("", ...s.notes);
  return lines.join("\n");
}
