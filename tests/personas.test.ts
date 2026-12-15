import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, authenticateAdmin, createAdminSession, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { authenticate } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { holdStrandedBookings, releaseExpiredHolds } from "../src/lib/holds";
import { gameById, myGames } from "../src/lib/games";
import { makePersonas, personaState, PERSONA_DOMAIN } from "../src/lib/personas";
import { addDays, isPastSlot, todayISO } from "../src/lib/time";
import { POST as personasPost } from "../src/app/api/admin/personas/route";

let adminId: number;
const SYNTHETIC = process.env.MYSENAM_SYNTHETIC_DATA;
const count = async (sql: string, ...args: unknown[]) => ((await getDb().prepare(sql).get(...args)) as { n: number }).n;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  adminId = (await listAdmins())[0].id;
});
afterEach(() => {
  if (SYNTHETIC === undefined) delete process.env.MYSENAM_SYNTHETIC_DATA;
  else process.env.MYSENAM_SYNTHETIC_DATA = SYNTHETIC;
});

/** Making every account, game, group, team and competition writes a good deal into PGlite. */
const MAKING = 120_000;

describe("test accounts for a staging install", () => {
  it("are refused, and not offered, on an install that does not say it holds invented data", async () => {
    delete process.env.MYSENAM_SYNTHETIC_DATA;
    expect(await personaState()).toEqual({ offered: false, made: false });
    const result = await makePersonas({ adminId });
    expect(result).toMatchObject({ ok: false, code: "NOT_SYNTHETIC" });
    expect(await count("SELECT COUNT(*)::int AS n FROM users WHERE email LIKE ?", `%@${PERSONA_DOMAIN}`)).toBe(0);
    expect(await count("SELECT COUNT(*)::int AS n FROM admins WHERE email LIKE ?", `%@${PERSONA_DOMAIN}`)).toBe(0);
  });

  let first = "";
  it("make staff and players who can sign in, each with something waiting", async () => {
    process.env.MYSENAM_SYNTHETIC_DATA = "on";
    expect(await personaState()).toEqual({ offered: true, made: false });
    const result = await makePersonas({ adminId });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.missed).toEqual([]);
    expect(result.again).toBe(false);
    first = result.password;
    expect(first.length).toBeGreaterThanOrEqual(16);

    // Every account signs in with the one password, staff at the dashboard and players on the site.
    const staff = result.accounts.filter((a) => a.signIn === "/admin");
    const players = result.accounts.filter((a) => a.signIn === "/login");
    expect(staff.map((a) => a.key)).toEqual(["manager", "desk"]);
    expect(players.map((a) => a.key)).toEqual(["newcomer", "regular", "competitor", "parent"]);
    for (const a of staff) expect((await authenticateAdmin(a.email, first))?.role).toBe(a.key === "desk" ? "desk" : "manager");
    for (const a of players) expect(await authenticate(a.email, first)).not.toBeNull();
    expect(result.accounts.every((a) => a.email.endsWith(`@${PERSONA_DOMAIN}`))).toBe(true);
    // Their emails count as confirmed, as if the sign-up link (only in the log on staging) had been followed.
    expect(await count("SELECT COUNT(*)::int AS n FROM users WHERE email LIKE ? AND email_confirmed_at IS NULL", `%@${PERSONA_DOMAIN}`)).toBe(0);

    const id = async (key: string) => ((await getDb().prepare("SELECT id FROM users WHERE email = ?").get(`persona-${key}@${PERSONA_DOMAIN}`)) as { id: number }).id;
    const [nadia, hafiz, siti, priya] = [await id("newcomer"), await id("regular"), await id("competitor"), await id("parent")];

    // Two open games: Hafiz's, which Nadia has asked to join, and Siti's, open to anybody.
    expect(await count("SELECT COUNT(*)::int AS n FROM open_games WHERE host_id IN (?, ?)", hafiz, siti)).toBe(2);
    expect(await count("SELECT COUNT(*)::int AS n FROM open_game_players p JOIN open_games g ON g.id = p.game_id WHERE g.host_id = ? AND p.user_id = ?", hafiz, nadia)).toBe(1);
    // Hafiz's group: Siti a member, Nadia asking.
    expect(await count("SELECT COUNT(*)::int AS n FROM group_members m JOIN community_groups g ON g.id = m.group_id WHERE g.organiser_id = ? AND m.user_id = ? AND m.status = 'member'", hafiz, siti)).toBe(1);
    expect(await count("SELECT COUNT(*)::int AS n FROM group_members m JOIN community_groups g ON g.id = m.group_id WHERE g.organiser_id = ? AND m.user_id = ? AND m.status = 'requested'", hafiz, nadia)).toBe(1);
    // A child on Priya's account, and a coach with a link to their own schedule.
    expect(await count("SELECT COUNT(*)::int AS n FROM participants p JOIN participant_guardians g ON g.participant_id = p.id WHERE g.user_id = ? AND p.display_name = 'Arjun'", priya)).toBe(1);
    expect(result.coachLink).toMatch(/\/coach\//);
    // A tournament with two entries, a box league with one player, a ladder with two.
    expect(await count("SELECT COUNT(*)::int AS n FROM tournaments WHERE name LIKE 'Staging Open%'")).toBe(1);
    expect(await count("SELECT COUNT(*)::int AS n FROM leagues WHERE name = 'Staging box league'")).toBe(1);
    expect(await count("SELECT COUNT(*)::int AS n FROM ladders WHERE name = 'Staging ladder'")).toBe(1);
    expect(await count("SELECT COUNT(*)::int AS n FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id WHERE t.name LIKE 'Staging Open%' AND e.user_id IN (?, ?)", hafiz, siti)).toBe(2);
    expect(await count("SELECT COUNT(*)::int AS n FROM league_players p JOIN leagues l ON l.id = p.league_id WHERE l.name = 'Staging box league' AND p.user_id = ?", siti)).toBe(1);
    expect(await count("SELECT COUNT(*)::int AS n FROM ladder_players p JOIN ladders l ON l.id = p.ladder_id WHERE l.name = 'Staging ladder' AND p.user_id IN (?, ?)", hafiz, siti)).toBe(2);
    // Hafiz's team, Siti in it with him.
    expect(await count("SELECT COUNT(*)::int AS n FROM team_members m JOIN teams t ON t.id = m.team_id WHERE t.name = 'Shuttle Squad' AND m.user_id IN (?, ?) AND m.status = 'member'", hafiz, siti)).toBe(2);

    // The sheet names every account, the password once, and nothing of the owner's.
    expect(result.sheet).toContain(first);
    expect(result.sheet.split(first).length - 1).toBe(1);
    for (const a of result.accounts) expect(result.sheet).toContain(a.email);
    expect(result.sheet).not.toMatch(/ADMIN_PASSWORD|MYSENAM_SECRET/);
    expect(await personaState()).toEqual({ offered: true, made: true });
  }, MAKING);

  it("made again, give the same accounts a new password and make nothing twice", async () => {
    process.env.MYSENAM_SYNTHETIC_DATA = "on";
    const before = await count("SELECT COUNT(*)::int AS n FROM open_games");
    const result = await makePersonas({ adminId });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.again).toBe(true);
    expect(result.password).not.toBe(first);
    expect(await authenticate(`persona-newcomer@${PERSONA_DOMAIN}`, first)).toBeNull();
    expect(await authenticate(`persona-newcomer@${PERSONA_DOMAIN}`, result.password)).not.toBeNull();
    expect(await authenticateAdmin(`persona-manager@${PERSONA_DOMAIN}`, result.password)).not.toBeNull();
    expect(await count("SELECT COUNT(*)::int AS n FROM users WHERE email LIKE ?", `%@${PERSONA_DOMAIN}`)).toBe(4);
    expect(await count("SELECT COUNT(*)::int AS n FROM admins WHERE email LIKE ?", `%@${PERSONA_DOMAIN}`)).toBe(2);
    expect(await count("SELECT COUNT(*)::int AS n FROM open_games")).toBe(before);
    expect(result.coachLink).toMatch(/\/coach\//);
  }, MAKING);

  it("leave their hosts' unpaid courts booked through the stranded-booking sweep and the hold release", async () => {
    // Hafiz's and Siti's courts are booked as a customer would and stay unpaid (their players' shares go towards them).
    // Made half an hour ago, at a venue that does not ask for payment online to hold (the starter venue's setting), the
    // scheduler's sweep holds neither and the release lets neither go: the games keep their courts.
    const hosted = (await getDb()
      .prepare(
        `SELECT b.id FROM bookings b JOIN open_games g ON g.booking_id = b.id JOIN users u ON u.id = g.host_id
          WHERE u.email LIKE ? AND b.payment_status = 'unpaid' AND b.status = 'confirmed'`
      )
      .all(`%@${PERSONA_DOMAIN}`)) as { id: number }[];
    expect(hosted).toHaveLength(2);
    const ids = hosted.map((h) => h.id);
    await getDb().prepare(`UPDATE bookings SET created_at = datetime('now', '-30 minutes') WHERE id IN (${ids.map(() => "?").join(",")})`).run(...ids);
    await holdStrandedBookings();
    await releaseExpiredHolds();
    const after = (await getDb()
      .prepare(`SELECT status, payment_status, hold_until FROM bookings WHERE id IN (${ids.map(() => "?").join(",")})`)
      .all(...ids)) as { status: string; payment_status: string; hold_until: string | null }[];
    expect(after).toEqual(ids.map(() => ({ status: "confirmed", payment_status: "unpaid", hold_until: null })));
  });

  it("pressed on the dashboard, leave a line in the staff activity log without the password", async () => {
    process.env.MYSENAM_SYNTHETIC_DATA = "on";
    const cookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(adminId)).token}`;
    const res = await personasPost(new NextRequest("http://localhost/api/admin/personas", { method: "POST", headers: { cookie } }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const { password } = (await res.json()) as { password: string };
    const logged = (await getDb()
      .prepare("SELECT action, detail, admin_id FROM staff_actions WHERE action LIKE 'personas.%' ORDER BY id DESC")
      .all()) as { action: string; detail: string; admin_id: number }[];
    expect(logged[0]).toMatchObject({ action: "personas.renewed", admin_id: adminId });
    expect(logged[0].detail).toContain("6 test accounts");
    expect(logged.some((l) => l.detail.includes(password))).toBe(false);
  }, MAKING);

  it("pressed again weeks later, make fresh games, a request, a tournament and a box league still to come, and nothing twice that day (B227)", async () => {
    process.env.MYSENAM_SYNTHETIC_DATA = "on";
    const id = async (key: string) => ((await getDb().prepare("SELECT id FROM users WHERE email = ?").get(`persona-${key}@${PERSONA_DOMAIN}`)) as { id: number }).id;
    const [nadia, hafiz, siti] = [await id("newcomer"), await id("regular"), await id("competitor")];
    const games = () => count("SELECT COUNT(*)::int AS n FROM open_games WHERE host_id IN (?, ?)", hafiz, siti);
    const tournaments = () => count("SELECT COUNT(*)::int AS n FROM tournaments WHERE name LIKE 'Staging Open%'");
    const leagues = () => count("SELECT COUNT(*)::int AS n FROM leagues WHERE name = 'Staging box league'");
    const ladders = () => count("SELECT COUNT(*)::int AS n FROM ladders WHERE name = 'Staging ladder'");
    const before = { games: await games(), tournaments: await tournaments(), leagues: await leagues(), ladders: await ladders() };
    expect(before).toEqual({ games: 2, tournaments: 1, leagues: 1, ladders: 1 });

    // Four weeks on: the games have been played, the tournament has begun, the league's season is under way or past.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 28 * 86_400_000));
    try {
      const today = todayISO();
      const upcoming = async (host: number) => (await myGames(host)).hosting.filter((g) => g.status === "open" && !isPastSlot(g.date, g.startHour, g.timeZone));
      expect(await upcoming(hafiz)).toEqual([]);
      expect(await upcoming(siti)).toEqual([]);

      const result = await makePersonas({ adminId });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.again).toBe(true);
      expect(result.missed).toEqual([]);
      expect(result.made).toEqual(
        expect.arrayContaining([
          "Hafiz's open game (he decides who joins)",
          "Nadia asking to join Hafiz's game",
          "Siti's open game (anybody may join at once)",
          "A badminton tournament taking entries",
          "Siti Lim entered in the tournament",
          "Hafiz Hamid entered in the tournament",
          "A badminton box league",
          "Siti in the box league",
        ])
      );
      // A game of each still to come, Nadia's request waiting on Hafiz's: the past ones are kept as history.
      const [his] = await upcoming(hafiz);
      const [hers] = await upcoming(siti);
      expect(his && hers).toBeTruthy();
      expect(his.date >= today && hers.date >= today).toBe(true);
      expect((await gameById(his.id))?.autoAccept).toBe(false);
      expect(await count("SELECT COUNT(*)::int AS n FROM open_game_players WHERE game_id = ? AND user_id = ? AND status = 'requested'", his.id, nadia)).toBe(1);
      expect((await myGames(nadia)).playing.map((g) => g.id)).toContain(his.id);
      // The tournament takes entries and has not begun; the league's season is still to start; the ladder is the same.
      const open = (await getDb()
        .prepare("SELECT id, starts_on, entries_close_on FROM tournaments WHERE name LIKE 'Staging Open%' AND status = 'open' AND starts_on > ? ORDER BY id DESC")
        .all(today)) as { id: number; starts_on: string; entries_close_on: string }[];
      expect(open).toHaveLength(1);
      expect(open[0].entries_close_on >= today).toBe(true);
      expect(open[0].starts_on).toBe(addDays(today, 21));
      expect(await count("SELECT COUNT(*)::int AS n FROM tournament_entries WHERE tournament_id = ? AND user_id IN (?, ?)", open[0].id, hafiz, siti)).toBe(2);
      expect(
        await count(
          "SELECT COUNT(*)::int AS n FROM league_players p JOIN leagues l ON l.id = p.league_id JOIN league_seasons s ON s.league_id = l.id WHERE l.name = 'Staging box league' AND p.user_id = ? AND s.status = 'forming' AND s.starts_on > ?",
          siti,
          today
        )
      ).toBe(1);
      const after = { games: await games(), tournaments: await tournaments(), leagues: await leagues(), ladders: await ladders() };
      expect(after).toEqual({ games: 4, tournaments: 2, leagues: 2, ladders: 1 });

      // Pressed again the same day: everything is still to come, so nothing is made twice.
      const again = await makePersonas({ adminId });
      expect(again.ok && again.missed).toEqual([]);
      expect({ games: await games(), tournaments: await tournaments(), leagues: await leagues(), ladders: await ladders() }).toEqual(after);
      expect(await count("SELECT COUNT(*)::int AS n FROM open_game_players WHERE game_id = ? AND user_id = ?", his.id, nadia)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  }, MAKING);
});
