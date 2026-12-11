# ADR 0102: A child's place on a team is the child's; authority is whoever acts for them now

- **Status:** current, decided 11 December 2026 by the owner, who asked that a child's sporting identity and team membership stay
  distinct from the guardian who enrolled them, with the requirements below; the choices marked *the team's* are where the request
  left them open. **The data-access and retention rules here are interim and go to legal and child-safeguarding review**
  ([known limitations](../../roadmap/known-limitations.md#teams-and-team-leagues), the legal review row of the
  [roadmap](../../roadmap/roadmap.md)): nothing here is presented as settled law. Builds on
  [ADR 0022](0022-children-managed-from-an-adults-account.md) (children managed from an adult's account),
  [ADR 0023](0023-participants-apart-from-accounts.md) (participants apart from accounts, guardianship as a relationship) and
  [ADR 0049](0049-guardians-in-conflict-and-a-reported-adult-is-not-told.md) (a guardianship paused while a manager reviews it).
  What people see is in [teams](../../features/tournaments.md#teams) and [privacy](../privacy.md#teams). Also settles B118 (a
  former member's history), decided the same day: a former member keeps their own historical participation and results, without
  any current team-management permission.
- **Note, 11 December 2026 (owner decisions 5, 6 and 7):** the owner approved this decision's interim protections as the operating
  rule: keep the children's privacy and guardianship protections; a former guardian keeps their own historical acts and never the
  child's current private information; a captain sees the minimum identity information roster management needs, subject to the
  safeguarding restrictions (points 5 to 7). A child nobody acts for is surfaced in the existing *Needs attention* list, with no
  separate safeguarding subsystem (point 3). A captain's successor must accept the captaincy; nobody is appointed automatically
  (point 9). These remain **interim**: the legal and child-safeguarding review is still required, and its legal-review requirements
  are unchanged.

## Context

A team member row (`team_members`, migration 0269) is an account (`user_id`) or a participant (`participant_id`), never both. For
a child, the row also carries `acting_user_id`: the guardian's account that put the child on the team, and when that guardian
agreed (`agreed_at`). Until now that column was the child's anchor: who saw the child's team, who was emailed about it, who could
declare for the child or take them off, whose list a private venue checked, whose export listed the child's place, and whose
erasure took the child off the team, were all `acting_user_id`, and from S41 (11 December 2026) only while that account still acted
for the child. So:

- a child's other guardian, who acts for the child in everything else, saw nothing of the child's team;
- when the enrolling guardian lost authority, the child was left with nobody acting for them on the team, silently;
- deleting the enrolling guardian's account took the child off every team, even with another guardian;
- the enrolling guardian's data export listed the child's name, declared date of birth and gender, and current place, after the
  guardianship had been revoked;
- a member who left a team could not read its history, and a year after leaving their row was deleted, and with it the team-league
  seasons in their *Past competitions* (B118).

The relationship that says who may act for a child already exists and is the one used everywhere else:
`participant_guardians`, read through `ACTS_FOR` (a live relationship, not revoked and not paused, or the child's own linked
login). No schema change is needed to use it (*the team's*: reviewed before any migration; none was made).

## Decision

**1. Membership belongs to the participant; authority is separate and current.** A child's place on a team is the child's row.
Who may see and act for it is any account that `ACTS_FOR` the child **now**: `TEAM_MEMBER_FOR` in `src/lib/participants.ts`
is the one check, used by every read and action of a member or a guardian (the team and its roster, history, *Your matches* and the
calendar feed, ratings, a league's roster and lineups, the team's messages, the agenda, Play, past competitions; declaring for the
child, taking them off). `acting_user_id` stays as the record of who enrolled the child, with `agreed_at`, `invited_by` and the
child's own history (`participant_events`: `team.joined`, and now `team.left` and `team.removed`); it grants nothing.

**2. Succession.** When the enrolling guardian loses authority (revoked by themself or staff, paused by a manager, their account
erased), their authority ends at once and the child's place, results and history stay as they are. Any other guardian who acts for
the child now sees it and acts on it under the existing guardian rules (declare, take off, be told), and a guardian added later
does too. Nothing is transferred: no financial liability or contractual commitment moves to anybody (a team holds no money: no fee,
no payment, no contract exists on a team today, and a team's entry fee to a tournament is the captain's own entry). The original
agreement stands as recorded, as every other act of a guardian does after their relationship ends (ADR 0023) (*the team's*; whether
the remaining guardian should confirm it again is a review item). Should a responsibility beyond the place itself be added to teams
(a fee, a payment, a role), it needs that guardian's explicit acceptance and never passes automatically.

**3. No guardian left.** A child nobody acts for now stays on the team, **flagged as needing a guardian**: the captain sees a
neutral *needs a guardian* beside the name the roster already shows them, staff see it on the league's roster (and a count on the
league), and nothing else of the child is shown to either. Such a child is picked for nothing new (`TM_MEMBER_NO_GUARDIAN`: nobody
could be told or act for them); rosters and lineups already made stand, as do the results. Nothing is deleted: the retention rule
for participants nobody acts for (`unusedParticipantsWhere`) leaves a child on an active team alone, so the flag waits for review.
The review is the captain taking the child off, or a guardian being recorded for the child by the existing routes. Staff are shown
the case in the *People* block of the dashboard's *Needs attention* list (`childrenWithoutGuardian` in `src/lib/teams.ts`, through
`peopleAttention`, [ADR 0072](0072-a-hosts-no-show-mark-is-told-answered-and-reviewed-and-counts-at-its-venue.md); owner decision 6),
with no new screen and no new role: one line per child, saying the team, its venue and since when nobody has acted for the child
(the latest of their joining the team, the last guardianship's ending or pause, and the closing of the last guardian's account,
recorded on the child as `guardian.account_closed`), and nothing of the child (no name, no participant id). Who sees it follows the
block's other review lines: the owner every team; a manager a team labelled with one of their venues or entered in a live
tournament, team league or ladder there; never the desk. The line goes when a guardian acts for the child again or the child's place
ends; nothing is deleted.

**4. Account deletion.** Erasing an account takes the account's own places off teams, as before. A child it enrolled stays: one
another guardian acts for is unchanged (the enrolment's account link is cleared with the account); one left with nobody, on an
active team, is kept and flagged (point 3) rather than erased with the guardian's account (`eraseGuardian`). A child left with nobody
on no active team, including a team archived because the erased account was its captain and nobody could take over, is erased with
the guardian's account as before (their names on event records become `(removed)`, the results stay).

**5. A former guardian's data export** (`teamsExport`) keeps their own acts and nothing of the child's now. Their own places on
teams as before; for a child they enrolled and no longer act for: when they put a child on a team, the team's name as recorded with
that act, and when they agreed; and when they took a child off. Never the child's name, declared date of birth or gender, what
happened on the team since, or the team as it is now. Nothing is deleted to achieve this. A guardian who acts for the child now
gets the child's place in full, whoever enrolled them. The same holds for the tournament entries, box-league places and ladder
places an account made for a child (`competitionEntriesExport` in `src/lib/privacy.ts`, S42): which event, the venue, when it
entered or joined, when it paid and agreed; never the child's name, declared date of birth, status, box, finish, rank or challenges.
Payments and audit records are unchanged by this decision.

**6. Captains see the minimum.** A captain sees a child by the name the roster shows the team's captain, whether declared facts
were given (never the facts), and the flag of point 3: what roster management needs (owner decision 5). A roster row for a captain
carries the member's id, name, role, when they joined, that they are a junior, and whether a date of birth or gender was declared;
never the date of birth, the gender, the guardian's name or contact details, or the internal participant id. The member's id is
the one identifier kept, because the captain's own actions name it (taking a member off, picking a roster or lineup, asking a
member to captain). An event's eligibility check tells the captain only what it checks (the age a junior event refuses, as the
existing refusal says). Refusals that name a member already entered elsewhere, a league roster, a lineup over its limit, and the
captain's own tournament entry (*Your entries*) name a child as the team's current captain sees them: a former captain, and a captain
restricted by point 7, are shown *a junior player* (`namesAsSeenBy`, `entryRosterAsSeenBy`). Only a guardian acting for the child
gets the participant id, for their own actions. Ordinary members and the public never see a child's name.

**7. Safeguarding outranks a role.** An account whose guardianship of a child is **paused while a manager reviews it**, or was
**ended by staff** (not by the guardian themself), and who does not act for the child now, sees that child as *a junior player*
whatever other role it holds: as the team's captain in the team, a league's roster and lineups, a ladder's lineups, the refusals
it is given and the emails it is sent (`restrictedFrom`). A former guardian whose relationship ended in the ordinary way and who is
the captain sees the child as captain only (point 6): nothing a guardian has.

**8. Former members (B118).** A member who left or was taken off reads the team's history **for the days they were on it**: a
tournament that started, and a league fixture played, between their joining and leaving; results only, no roster, messages or
anything to manage (`teamHistory`, the team page's *former* view of name and sport). A guardian acting for a child who was on the
team reads the same for the child. *Past competitions* lists the team-league and ladder seasons of a member who left or was taken
off. The housekeeping no longer deletes a former member's row: a year after they left it clears what they declared for events (a
date of birth, woman or man), and keeps the row (team, member, dates, enrolment) for as long as the account or the child's record
exists, as the link their history needs.

**9. Captaincy is accepted, never handed over (owner decision 7).** The captain asks one adult member, by account and
declared adult, to take the team on (`proposeCaptain`); the member is emailed and becomes captain only by accepting
(`answerCaptainProposal`). Until then the captain stays captain. The captain can withdraw the request, and the member can decline
it; either way the other is emailed. A request lapses when the member leaves or is taken off, is no longer a declared adult, or the
team is archived. One request is open at a time; a child is never asked and can never be captain. Accepting checks what creating a
team checks (the captain's limit of teams, a name not already in use by their active teams). When the captain's account is erased,
the team has no captain and nobody acts as one: the longest-standing adult member is asked, and on declining, leaving or losing
eligibility the next is asked in order of joining; if nobody accepts, the team is archived and withdrawn from its events, as it
was when nobody could take it on, and the members are told (*the team's*: the most conservative reading; no deadline, and the team
stays entered while it waits). The housekeeping asks again where a request lapsed with no captain. The request is three columns on
`teams` (migration 0398); nothing else changes in the schema.

## Consequences

- `TEAM_MEMBER_FOR` takes the account three times (`teamMemberArgs`); `TEAM_MEMBER_REACHABLE` means some account acts for the
  member now; `actingAccounts` lists them (each is emailed about a child, each has a seat in the team's messages);
  `restrictedFrom` is the safeguarding check of point 7. A private venue's list for a child is checked against those accounts.
- A child's other guardians now see and are told about the child's team, which they were not before.
- Retention of a child on an active team with nobody acting for them is open-ended until reviewed; a former member's row is kept
  without a fixed end. Both are for legal and child-safeguarding review, with the rest of this decision.
- Youth-group conversation restrictions (ADR 0052) and blocks between accounts are not read by teams; only the guardianship states
  above are. Whether other restrictions should outrank a captain's sight is a review item.
- Erasing a captain no longer hands the captaincy on: a team waits, with no captain, until a member accepts (point 9). Whether a
  team without a captain should leave its events sooner, or the request lapse after a time, is for the owner.
- Tests: `tests/team-captaincy-accepted.test.ts` (asking, accepting, declining, withdrawing, lapsing; the emails; a child never
  asked; a captain's erasure; a former guardian who becomes captain), `tests/team-no-guardian-attention.test.ts` (the needs-attention
  line appearing for revoked, paused and erased last guardians, not for one of several, going when a guardian is recorded or the
  place ends, and who sees it), `tests/captain-sees-minimum.test.ts` (a captain's roster row, refusals and entry roster),
  `tests/team-guardian-succession.test.ts` (several, revoked, paused, replaced guardians; no guardian left; notifications;
  fixtures and results; the former guardian's export; a former guardian who is captain or member; safeguarding over a captain;
  account deletion), `tests/former-guardian-teams.test.ts` (S41), `tests/former-guardian-entries-export.test.ts` (S42), `tests/teams.test.ts` and `tests/past-competitions.test.ts`
  (B118).
