# ADR 0016: Matchmaking is built on open games, deterministic and opt-in

- **Status:** current, decided 2026-10-24; amended 15 December 2026 to say what feeds
  the one game system ([below](#amendment-of-15-december-2026-one-game-system-and-what-feeds-it)). What players and hosts see is
  [open games and matchmaking](../../features/matchmaking.md).
- **Context:** open games already let a host advertise places on their own
  booking, with shares paid to the venue. Players asked for more: games
  suggested to them, hosts finding players, invitations, private games,
  waiting lists, weekly games and groups. Each of these could have become an
  engine of its own (a second booking path, a ranking model, a wallet for
  splitting money between players), and each would have brought its own
  money, privacy and concurrency questions.
- **Decision:**
  - **One participation model.** Everything is a row per person per game in
    `open_game_players`, whose status says where they stand (invited,
    requested, accepted, declined, left, removed, waitlisted, offered,
    expired). Joining never books a court: the game is the host's booking,
    and a weekly game is the host's weekly booking. A date without a booking
    has no game.
  - **Capacity under one lock.** Every change that takes or frees a place
    runs in one serializable transaction that first locks the game's row
    (`SELECT … FOR UPDATE`), and counts accepted players and places held. On
    Postgres the previous code let six people into a one-place game (B16).
  - **Deterministic, explainable matching.** Hard constraints decide whether
    a game can be suggested; published weights rank the rest; every point is
    a reason shown to the player. No learning, no embeddings, no hidden
    signals; ties are broken by date, distance and id so the order never
    wobbles. Levels and ages are self-declared and presented as such; the
    only rules on who plays are the host's own, the ones joining enforces.
  - **Being found is opt-in, and for declared adults only.** A host sees a
    first name, a level and a distance band, never a point, a phone number,
    an email or a calendar. Somebody under 18, or who has not said, is never
    suggested and can be invited only by a fellow member of a community group,
    whose membership both sides agreed to. A declared adult accepting an
    invitation emailed to their own confirmed address has agreed to that one
    sender, for that one game or group, and to nobody else
    ([ADR 0119](0119-accepting-an-invitation-sent-to-your-own-address-is-agreement.md)).
  - **No new money.** Shares are paid to the venue as before; nothing is
    charged because players match, nothing moves between players, and there
    is no wallet. A freed place is held for the next in line, never filled
    without their yes.
  - **Notices through the outbox, keyed.** Invitations, held places and
    suggested games are emails with a dedupe key, so a job run on two
    servers sends one.
- **Consequences:** the existing money, refund and privacy rules apply to
  every new workflow unchanged. Ranking reads a bounded number of candidates
  (300 games, 500 players) and is not measured at marketplace size. Earned
  ratings and teams that persist across tournaments were left open here and are
  since decided ([ADR 0031](0031-ratings-from-a-ledger-of-results.md); the
  rules above bind them unchanged); messages between players are left to the
  [roadmap](../../roadmap/roadmap.md). Three cases the rules above did not settle
  were decided by the owner on 11 December 2026, within them: a court already
  paid in full takes no shares through the app, rather than leaving one to
  pass between players (*no new money*; a way to settle such shares is
  deferred); on a booking sold by the place each player takes one of the
  places the booking holds, so a game never overruns a resource's places
  (*capacity under one lock*); and on a court priced per player a game has at
  most the players the booking was priced for, the host included, and nobody
  joining is charged on the booking (both rules). All three are in
  [open games](../../features/matchmaking.md#hosting-and-joining).
  Joining with a friend (the owner's brief of 12 December 2026) stays within
  the same rules: it is for two people only, never a group; the friend's place
  is an invitation by email that counts as taken under the game's lock while
  it is kept, so both places are had or neither (*capacity under one lock*);
  and the friend says yes and pays any share themselves (*no new money*,
  *opt-in*), by the rules on who may be invited
  ([joining with a friend](../../features/matchmaking.md#joining-with-a-friend)).

## Amendment of 15 December 2026: one game system, and what feeds it

Decided by the owner (D5 of the [refinement round](../../audits/refinement-2026-12-15.md#owner-decisions)),
after a second matchmaking system beside open games was removed (pull request #37).

- **The game system is one.** Everything that makes, fills or changes a game (a
  booking opened as a game, a row per person in `open_game_players`, every place
  taken or freed under the game's row lock, invitations, waiting lists, shares paid
  to the venue, leaving, blocks) is the open game's, as decided above. Nothing else
  holds a place, books a court, moves money or keeps a game state of its own.
- **Discovery and intent-matching feed it, beside it never.** Ways of finding a game
  or somebody to play with are complementary and end in the game system's own steps:
  suggested games and players, the emails of suggested games, community groups and
  roll calls, Make It Happen's one request read through the existing searches, and
  **sessions proposed between two players** whose saved requests are compatible
  ([ADR 0111](0111-sessions-proposed-between-two-players.md)). Each has its own
  opt-in where it shows a person to somebody else (for declared adults only, never a
  minor), its rules published with their reasons, and no learned ranking; each may
  keep a record of what it suggested (a notice sent, a proposal and its answer), but
  once acted on, what follows is an ordinary booking and an ordinary game: a
  proposal agreed is booked by the proposer as any booking and opened as a private
  game the other is invited to by name.
- **A new way in is judged by this test:** if it would hold a place, a booking, a
  payment or a participant's status of its own, it is a second game system and is
  refused; if it only suggests, and hands over to `openGame`, `askToJoin`,
  `invitePlayer` or the booking flow, it feeds this one.
