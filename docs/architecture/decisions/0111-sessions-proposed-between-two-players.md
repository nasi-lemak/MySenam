# ADR 0111: Sessions proposed between two players feed open games, by published rules

- **Status:** current, decided 15 December 2026 by the owner (decision D5 of the
  [refinement round](../../audits/refinement-2026-12-15.md#owner-decisions)), within
  [ADR 0016](0016-matchmaking-on-open-games.md) as amended the same day. What players
  see is [sessions proposed between two players](../../features/matchmaking.md#sessions-proposed-between-two-players).
- **Context:** two people who each want to play the same thing at about the same
  time and place could not find each other unless one of them first booked a court
  and hosted a game. A proposal engine written in December 2026 (pull request #37)
  paired saved requests, but beside open games: its own opt-in besides being
  discoverable, pairings tied to no game and made without a row lock, its own outbox
  step. It was removed. The owner asked for the capability to be kept, built on the
  unified open-game architecture rather than beside it.
- **Decision:**
  - **Discovery that feeds the one game system.** A proposal is a suggestion with a
    lifetime, not a game, a booking or a second participation model. Once both say
    yes, the proposer books the court as any booking is booked, and opens it as a
    **private open game** for one more player, adults only, inviting the other by name
    through `openGame` and `invitePlayer`: the game's row lock, invitation, share,
    leaving and notices are the game's own from then on (`arrangeGame`, all or
    nothing). Nothing is booked, held or charged by a proposal.
  - **Opt-in on the request itself.** Only a saved Make It Happen request whose owner
    turned on *Let compatible players propose a session with me* is ever shown, and
    only to somebody whose own request has it on too. It is for declared adults with
    a confirmed email (their word, never verified), on a request for one person.
    Turning it off, removing the request, the request ending or the account closing
    ends what it allowed. Being discoverable to hosts is a separate choice and is
    neither needed nor implied.
  - **Two people, bounded.** Each request is for one person; a party of more is not
    proposed to anybody, since the invitation path takes one person and a group's
    companions have no place in it. Extending to small groups is not built.
  - **Published, deterministic rules with their reasons.** Hard constraints: both
    declared adults and opted in, the same activity, area, date and length, start
    windows that overlap, a declared level for the activity at most one step apart,
    intensities that do not clash, within the nearer of the two travel distances
    where both gave a point, no block either way, fewer than three missed games, no
    proposal already between them that day and none declined, and a court that suits
    both. Points rank the rest, each a reason shown: the same level 25 or one step 10,
    the same intensity 10, up to 20 for being close (12 for the same area), 5 for a
    half within both budgets; ties go to the request waiting longest, then the
    account. No learning, no hidden signal, no LLM.
  - **A real court at today's price.** The session's court and time come from court
    search as anybody sees it (`searchAvailability`, its total with mandatory fees and
    lights), in the hours both are free, cheapest first, at a public ordinary court
    whose half fits both budgets, within each one's travel distance, at a venue taking
    both. The booking checks availability and price again.
  - **Open games first.** Where a public open game suits the request with places for
    both, nobody is proposed: the game is shown.
  - **Concurrency.** One proposal per pair, activity and date while it waits, is
    agreed or is a game (a partial unique index); two proposing to each other at once
    make one, the second a yes. Answering, withdrawing and arranging run under the
    proposal's row lock; proposing locks both requests' rows in one order, and counts
    the proposer's limits again in the serializable transaction that inserts, so two
    proposals by one person at once cannot both pass on the same count (B239). These
    are raced on PostgreSQL on separate connections, every call held at the lock
    until all are waiting, as well as on PGlite (B212).
  - **Limits and abuse.** Five proposals a day and three waiting at once per person;
    a declined proposal stops both for that day; a block ends every proposal between
    them quietly. Withdrawing, declining, turning it off and blocking are never
    limited.
  - **Privacy and wording.** The other side is a first name and initial, a level, a
    distance band or the area, and the reasons (including the hours both are free),
    never their own window, point or contact. The words are about playing a session
    (*suggest*, *play together*, *not this time*), never about matching people.
  - **Notices through the outbox, keyed:** the proposal to the other, a yes to the
    proposer, and a withdrawal after a yes to the other. A decline sends nothing.
- **Consequences:** no new money, booking, game state or permission system: the
  rules of ADR 0016 bind the game the proposal becomes. A pair who agreed come across
  each other for blocking, reporting and invitations (`related`); before that, a
  block or report is made from the proposal itself. A proposal past its time is
  marked expired, and those for sessions a month gone are deleted by the outbox tick.
  The candidates read for one ranking are bounded (50 requests), and the page reads
  candidates for a person's three soonest requests only.
