import type { Admin } from "./admin-auth";
import { coachesWithoutEmail, type UntoldCoach } from "./coach-schedule";
import { noShowAttention, type NoShowAttention } from "./no-show-marks";
import { expiringSoon, lowPasses, strikeLines, type Expiring, type LowPass, type StrikeLine } from "./standing-notices";
import { childrenWithoutGuardian, type ChildWithoutGuardian } from "./teams";
import { overCapGames } from "./games";

/**
 * The needs-attention lines about people (ADR 0072), for `/api/admin/attention`:
 *
 * - `noShow` (managers and the owner; null for front desk): players' answers to hosts' no-show marks waiting for a decision, older marks that count
 *   at every venue and have not been reviewed (the owner's), and hosts whose marks are often reversed (lib/no-show-marks.ts);
 * - `expiring`, `low`, `strikes`: passes with entries left, memberships that will not renew and gift vouchers ending within two weeks; passes
 *   nearly used; numbers with a strike lately or at the venue's limit (lib/standing-notices.ts);
 * - `coaches`: coaches with lessons still to come and no email address, who therefore cannot be told (lib/coach-schedule.ts);
 * - `noGuardian` (managers and the owner; null for front desk): children on active teams whom nobody acts for now, by team and since
 *   when, nothing of the child, for review (lib/teams.ts `childrenWithoutGuardian`, ADR 0102; the owner's decision of 11 December
 *   2026 to use this interface rather than a separate one). The owner's are every such child; a manager's, those on a team that
 *   names their venue or is entered in an event still to be played there;
 * - `overCap`: open games still to come on a court priced per player with more places than their booking's players, opened
 *   before B151 (lib/games.ts `overCapGames`): the booking's code, when and where, and how many are in, so staff know who to
 *   expect. Nothing is changed or charged; the host is shown it on their game and can set its places to the booking's.
 *
 * Each is scoped to the staff member's own venues, the platform owner's to all.
 */
export interface PeopleAttention {
  noShow: NoShowAttention | null;
  expiring: Expiring[];
  low: LowPass[];
  strikes: StrikeLine[];
  coaches: UntoldCoach[];
  noGuardian: ChildWithoutGuardian[] | null;
  overCap: Awaited<ReturnType<typeof overCapGames>>;
}

export async function peopleAttention(admin: Admin): Promise<PeopleAttention> {
  return {
    noShow: await noShowAttention(admin),
    expiring: await expiringSoon(admin.venueIds),
    low: await lowPasses(admin.venueIds),
    strikes: await strikeLines(admin.venueIds),
    coaches: await coachesWithoutEmail(admin.venueIds),
    noGuardian: await childrenWithoutGuardian(admin),
    overCap: await overCapGames(admin.venueIds),
  };
}
