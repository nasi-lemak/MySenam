# ADR 0098: A former doubles partner keeps what they played; ending a partnership ends only what it allowed

- **Status:** current, decided 6 December 2026 by the owner, who asked that former playing partners keep the historical events,
  results and participation statistics of the events they played in together, with the requirements below; the choices marked
  *the team's* are where the request left them open. What players see is in
  [a former partner's history](../../features/tournaments.md#a-former-partners-history) and
  [past competitions](../../features/tournaments.md#past-competitions). Builds on the partner with an account of their own
  ([a tournament's](../../features/tournaments.md#a-partner-with-their-own-account),
  [a league's or ladder's](../../features/tournaments.md#a-partner-with-their-own-account-in-leagues-and-ladders)), on
  [blocking](../../features/matchmaking.md#blocking-and-reporting) and on
  [ADR 0031](0031-ratings-from-a-ledger-of-results.md) (results are a ledger; nothing derived is updated in place).

## Context

A pair's partner with their own account acts for the pair while the partnership is live: they see the entry or place as theirs, are
sent its emails, and report and answer its results. Ending the partnership (either side, the entry withdrawn before the draw, the
place leaving) ended all of that, and with it the partner's sight of what they had played: *Past competitions* listed only live
partnerships, so a partner who stopped after playing half a season had nothing to show for it, and one who stopped after the final
lost the event they won. The partnership's lifecycle and the record of play were the same thing.

## Decision

**1. Two things, kept apart.** The partnership (`entry_partners`: invited, accepted, ended) is a set of rights. What was played is
the event's own record (entries, places, matches, challenges, results), which a partnership never writes and ending one never
touches: the entry stays entered, the typed partner name stays on the draw, the matches and their results stay as they are, and a
confirmed registration for a later event is untouched unless its holder withdraws it.

**2. What a partnership covered is noted when it starts and when it ends** (migration 0389). On acceptance the row notes the
place's matches that already had a result (`played_before`); on ending, every way it ends, those that had one by then
(`played_through`): ids of tournament matches, box-league matches or ladder challenges. The partner's share of the play is the
place's matches with a result that are not in the first and, once ended, are in the second. The notes are ids, not results: a
result corrected later is read as it now stands, so the history stays accurate. Partnerships made again on the same place (ended,
then accepted anew) are one history, their shares together, so nothing is counted twice (`partnerHistory` in
`src/lib/entry-partners.ts`).

**3. A former partner's history** is the events and seasons they played in together, in [past
competitions](../../features/tournaments.md#past-competitions): each with the matches won, drawn and lost **in their share
only**; the pair's place (*Winner*, a rank, a box) only if they partnered every match the place played there, otherwise *took
part* (*the team's*: a pair's result belongs to the pair that earned it); an event or season they played no match in is not
listed once the partnership has ended. Partnerships ended before migration 0389 noted nothing, so they show no history, as before
(*the team's*: nothing is guessed).

**4. Ending ends the rights, now.** A former partner is no longer told anything about the place, does not see it in *Your
matches* or on its page as theirs, cannot report or answer its results, and is in no list the place's holder or its partner
mechanics use. There is no automatic partner selection to take them out of: a partner is chosen only by the holder's invitation
to an address, and the history is never read to suggest, prefill or invite anybody.

**5. A block ends a partnership** between the two, either holding the place the other partners, **quietly** (neither is sent
anything, as a block says nothing elsewhere), with the reason `blocked`; partner invitations still open from either to the other's
address are withdrawn; an invitation across a block cannot be accepted, as before, and one can be made again once unblocked
(*the team's*: a block already means neither invites or joins the other). The entry and what was played stay; each side keeps
their history.

**6. Privacy.** The history names nobody: no holder, opponent or partner, no address, no number; a child's name only to the
guardian who still acts for them. A guardian no longer acting for a child, a partner whose account is erased (their rows go) and
a child's record erased see none. The holder's erasure leaves the partner's history, nameless. The history is read by the account
it belongs to and served `private, no-store`.

## Consequences

- `endPartnerships` in `src/lib/entry-partners.ts` is the one way a partnership ends (taken off by either side, the entry
  withdrawn before the draw, the place leaving, a block); `notePlayedBefore` runs inside each acceptance's transaction.
- Ratings are unchanged: a partner is still not rated ([ADR 0031](0031-ratings-from-a-ledger-of-results.md)); this is a record of
  play, not a scoring path.
- A partner's share is by the result's being entered, not the day it was played: a match played under the partnership whose
  result is entered only after it ended counts for nobody's share (known limitations).
- Tests: `tests/partner-history.test.ts` (removal by either side, rights revoked, the entry and its matches unchanged, made
  again and counted once, never played together, a block, erasure of either side, a box-league and a ladder season).
