# Open games and matchmaking

Authoritative for open games (players recruiting others to a court one of
them has booked), suggested games and players, invitations and private games,
waiting lists in a game, weekly games, community groups, emails of suggested
games, a team with a booked pitch finding an opposing team, Make It Happen
(one request across games, classes and courts, alternatives when nothing
matches, and sessions proposed between two players), and blocking and
reporting players.
Status: [feature status](../product/feature-status.md#open-games-and-matchmaking).
Design: [ADR 0016](../architecture/decisions/0016-matchmaking-on-open-games.md),
for moving a game, [ADR 0018](../architecture/decisions/0018-moving-open-games-by-consent.md),
for finding an opponent, [ADR 0091](../architecture/decisions/0091-finding-an-opponent-for-a-booked-pitch.md),
and for sessions proposed between two players, [ADR 0111](../architecture/decisions/0111-sessions-proposed-between-two-players.md).

## Scope and roles

- **In scope:** everything a player does to find others to play with, on a
  court somebody has already booked.
- **Not here:** booking the court ([booking](booking.md)); paying a share
  ([payments and credit](payments-and-credit.md)); tournament entries and
  teams, and box leagues ([tournaments and leagues](tournaments.md));
  women-only and men-only games, which use the shared rule
  ([programmes](programmes.md#women-only-and-men-only)).
- **Who does what:** the **host** is the player whose booking it is; other
  **players** need an account to join, be invited or be suggested; the
  venue's **staff** see shares due on the booking and can move it to another
  court; the **platform owner** receives reports of players.

## Hosting and joining

The existing next-session card on signed-in marketplace Home and Play can offer
*Find players or invite your group* for its own future court only after the
same server eligibility check as the hosting form. If that booking already
carries a game, it offers *Your game* only after checking actual host ownership.
It adds no separate recruitment section, does not change directions, parking or
check-in, does not offer family, lesson or competition hosting, and hides its
game action when the session starts. A failed additional read leaves arrival
information intact. Booking and game links use the existing address format,
which is also understood by the separate focused hosting and management changes
(PRs #95–100); neither stack needs the other deployed first.


A player who has booked a court can open it to others at `/games` (*Games* in
the menu): how many players they want ([how many](#how-many-a-game-looks-for)),
at what level ([what each level means](#what-each-level-means)), casual or competitive,
what each pays towards the court (split evenly unless they say otherwise),
whether a full game keeps a waiting list, whether it is adults only, and
whether it is public or private. Others find public games by sport, day,
area, level, who can join, *Near me*, the price per player, the places free or
the venue (the next 14 days by default; a full
game is listed only if it keeps a waiting list), and ask to join, by
themselves or [with a friend](#joining-with-a-friend); the host
accepts or declines from the same page, or lets anybody straight in. The
price, places and venue fold under *More filters* (which says how many are
on) on every screen, and on a phone the level and who may join fold there
too, so the games come into view sooner; sport, day and place stay
in view, and each game's share and the way to join share one row at the foot
of its card, the button at the right (`tests/components/games-screens.test.tsx`;
[finding open games](#finding-open-games)). [Play](#play-the-hub) (`/play`)
shows a few of the games open now with the tournaments, leagues and ladders,
and teams [looking for an opponent](#finding-an-opponent). Everything needs an
account; signing in from a game comes back to that game (`/games?game=<id>`,
which opens a public game by its number alone), and what happens on *Join* is
said beside that game, not at the top of the page. Joining a game never books a court: the game is the host's booking
and only that (`src/lib/games.ts`).

- **Money goes to the venue.** A player who joins pays their share online to
  the venue's own Billplz account, towards the host's booking; staff see
  "RM12 due" instead of the full price, and the host paying online pays only
  the rest. Shares that cover the court mark it paid. Where the venue does not
  take payment online, shares are paid at the counter. The platform never
  holds anybody's money, nothing is charged because players match, and
  nothing moves between players.
  Each online checkout belongs to the player's current accepted place, not
  simply their reusable player row. Leaving and later being accepted again
  starts a new reservation generation; an old checkout is neither reused nor
  counted towards the court, and money arriving on it is owed back. Pending
  checkout pages created before reservation generations were introduced are
  likewise not reused or counted: players must open a fresh payment page.
  Existing paid shares are not rewritten.

  **Payment-deadline foundation (not enabled):** migration 0591 adds an optional
  per-game payment window (5–1440 minutes) and a deadline for each newly accepted
  online paid place, no later than the session start. No public API or UI sets
  the window. A late checkout or late settlement cannot pay the place; money
  arriving late is owed back. The existing hold sweep expires unpaid places
  under the game lock and reuses the waitlist, friend invitation and move-answer
  paths. A fully paid court, free game or disabled online payments does not
  trigger expiry. Rescheduling cannot extend an existing deadline. Existing
  games and places keep their terms. Newly accepted players receive a deadline
  email, then at most one reminder for that deadline during its final ten
  minutes (not immediately after the first email). When expiry actually
  releases a place, both the player and host receive a notice; the booking
  remains the host's responsibility. Queued due/reminder messages are checked
  again before delivery, suppressing obsolete deadlines and paid/cancelled
  bookings. The four account languages and existing email outbox are reused.
  Do not enable until venue settings, pre-join disclosures, reservation-generation
  fencing, duplicate-payment safeguards and integration tests are complete.

  For a place with an optional payment deadline, the player's own game workspace
  and the host's roster distinguish payment pending from a paid place. The
  deadline is displayed in the venue's time zone with a local countdown; the
  workspace stops offering checkout after the deadline, without claiming that
  the server has already released the place. Paid shares, fully paid courts,
  free games and counter-payment games do not show a deadline. No public API
  enables the deadline policy yet; the countdown is informational, never the
  authority for checkout, settlement or expiry.

  A venue manager may restrict admission of new paid games from the venue's
  financial settings: allow or disallow paid shares, require online payments
  to be available at opening, and require a recorded host deposit of 0–99%
  of the booking price (rounded up to the minor unit). The defaults preserve
  current behaviour. The rules also apply when a free game becomes paid;
  existing paid games are not retrospectively changed. These are admission
  checks, not a new deposit collection mechanism, guaranteed payment, or a
  change to cancellation terms. A fully paid court still cannot take shares.
  Payment deadline activation is separate and is not enabled by these settings.

  Before joining, the shared summary and in-app join controls explain that
  joining or asking to join does not charge the player, shares go to the venue,
  leaving before the game starts makes a paid share owed back, and unfilled
  places do not increase another player's share. If a game has an applicable
  payment window, the stated deadline is the earlier of that window after
  acceptance and the game's start. The summary describes acceptance as a held
  place rather than confirmed payment. Free games and fully paid courts have
  no paid-game disclosure, and counter-payment games have no online deadline.
  The display does not enable the policy, record consent, change refunds, or
  guarantee a place. Email-token invitation previews require separate review.

  Email invitations have a read-only, non-cacheable preview for the signed-in
  account matching a live token, subject to game visibility and player-safety
  checks. It shows the venue, time, share, payment method and any applicable
  payment window, but not the booking code, roster or contact details.
  Acceptance of a paid game requires the reviewed financial-terms version;
  changed terms must be reviewed again, without consuming the invitation.
  The check occurs under the game lock before claiming the token. No charge
  is made by acceptance. Free legacy invitations and group acceptance keep
  their existing server behaviour. This does not freeze a share after joining
  or implement new refund rules.

  The game read model includes a fingerprint of its current share, venue,
  session time, payment method, payment window and acceptance mode. The join
  and join-with-friend endpoints require the reviewed version for a paid
  game, and check any supplied version even for a free game. They compare
  it under the game lock before writing a player place or friend invitation.
  Stale terms return a conflict and the game workspace reloads its data; a
  player must deliberately join again. A stale waitlist acceptance does not
  consume its offer. Legacy free requests without a version remain valid.
  This check does not freeze prices after joining, change host approval or
  roll-call re-entry rules, or enable the optional payment window.

  Venue managers can save a future payment-window preference (none, or 5–1440
  whole minutes) in their financial settings. The UI explicitly states it is
  inactive; the code-level readiness gate in lib/game-payment-window.ts is
  false and neither the settings API nor an environment variable can enable it.
  Once separately reviewed and activated, new eligible online paid games
  snapshot the venue preference at creation. Free, fully paid, counter-only,
  demo and group roll-call games are excluded. Existing games never acquire
  or shorten a deadline because the venue changes its preference. Review the
  full payment engine, disclosures, delayed callbacks, roll-call behaviour,
  refunds and notification integration before changing the readiness gate.

  Before voluntarily leaving an accepted place, the player's workspace shows
  the additional refund liability for their recorded online share, including
  a warning for pending checkout attempts. Extras and counter payments are
  excluded from this preview. It is not a promise of immediate payment.
  The leave API requires a reviewed version where an online share refund or
  pending checkout is present and rechecks it under the game lock before
  writing. A changed payment or session requires another review. Nothing in
  this preview changes the existing full-refund rule for pre-start departures,
  removals or cancellation. Late retention and replacement funding require
  separate approved accounting and cancellation terms.

  When a paid share is owed back on departure, its refund obligation is
  cumulative. Only the newly owed portion is removed from the booking's
  counted shares: if RM2 of a RM5 payment has already been refunded or
  accounted for, the remaining RM3 is removed, not another RM5. This assumes
  earlier refund obligations were correctly reflected in the booking ledger.
  Existing full-refund entitlement remains unchanged; no late retention or
  replacement-funded refund policy is enabled by this accounting change.

  A lost dispute on a game share first satisfies the existing cumulative
  refund obligation; only a newly owed portion reduces the booking's counted
  shares. Several partial losses are cumulative, and an already fully owed-back
  payment cannot unsettle a later paid place. The payment is re-read under lock
  when recording the loss. This relies on correctly accounted earlier refund
  obligations. Provider refunds already in flight, credit-note allocation and
  historical inconsistencies require separate reconciliation; no retention or
  replacement-funded refund rule is introduced.

  **Proposed replacement-funded refunds (not active):** the pure planner in
  `lib/game-replacement-refunds.ts` models a future opt-in late-withdrawal
  policy. One verified replacement payment funds at most one explicitly linked
  departure on the same game and booking. It refunds only the retained amount
  not already owed back, counts only the net increase towards the court, and
  refuses underfunding, inconsistent balances, reused payments and overcollection.
  B113 still prohibits collecting shares on fully paid courts. The existing
  checkout and settlement paths do not call the planner; all current refund
  entitlements remain unchanged. Before activation, approve the late-withdrawal
  terms, record consent and vacancy/payment identity, implement atomic allocation
  and idempotency, reconcile provider refunds, receipts and chargebacks, and
  define what happens if the replacement subsequently withdraws or disputes.
  A cheaper replacement does not yet establish a partial-refund entitlement;
  whether to allow that is an open product decision.

  **Proposed replacement allocation records (not active):** migration 0594
  records both payment IDs and their reservation generations, linked to the
  same game, with the currency and integer minor-unit amounts. Unique keys
  prevent reuse of a payment or reservation in the same allocation role;
  amount checks prevent an allocation exceeding replacement funds or the
  original remaining share. Legacy untagged payments cannot be allocated.
  There is no live writer, and a record does not itself create a refund or
  authorize payment. Before activation, verify eligibility and actual ledger
  amounts under transaction locks, ensure the allocation and refund obligation
  commit together, define reversal and cross-role reuse rules, and review
  the effects of foreign keys on account erasure and retention. Existing
  refund entitlements and B113 remain unchanged.

  **Staged replacement transaction (not active):** a future consent flow must
  record explicit vacancy and replacement evidence, policy version, consent
  times and late cutoff before the service can consider the allocation. The
  internal review locks the candidate, game, booking and payments and verifies
  matching generations, session, venue, paid statuses and receipt evidence.
  Initial scope excludes disputed, partially refunded, previously allocated,
  demo, roll-call, moved and fully paid bookings, and respects both gross and
  net collection limits. The guarded writer would atomically insert the
  allocation, increase the original refund obligation, update the two place
  payment markers and net booking balance, and issue the replacement receipt.
  No live caller or consent writer exists; the readiness constant is false.
  Future settlement integration must call this instead of ordinary share
  accounting inside the verified callback transaction. Reversal, refund
  claim, fiscal-document and data-retention review remain activation blockers.

  **Proposed replacement reversal handling (not active):** an earned original
  refund must remain owed even if a replacement withdraws, is removed or loses
  a payment dispute. The replacement keeps their own ordinary refund rights;
  a no-show alone does not create a new financial deduction. The internal
  read-only reversal review in `lib/game-replacement-refund-reversals.ts`
  compares the allocation against both payments and the current booking,
  flags missing refund obligations and open disputes, and reports replacement
  funding loss separately from the current host balance. Never add that loss
  to an already adjusted balance. Recorded refunds can include pending claims;
  the review does not confirm provider delivery or repair the ledger. There
  is no live allocation writer or new reversal hook. Chained replacements,
  claim reconciliation and receipt handling remain activation blockers.

  **Proposed player withdrawal cutoff (inactive):** venue managers can save a
  nonbinding preference of 15–10080 whole minutes before session start, or
  none. It is separate from the venue's court-booking cancellation terms.
  Eligible new online paid games snapshot the proposal at creation; later
  settings changes do not update them. Free, counter-only, demo, fully paid
  and roll-call games are excluded at creation. The internal timing helper
  treats the exact cutoff as late and the session start as started, using
  venue-local session time. Neither snapshot nor helper changes refund
  eligibility, and there is no activation switch. Future approved active
  terms require a separate consent snapshot; never promote a historical
  proposal to binding terms automatically. Changed sessions, late joins,
  withdrawals due to host/venue actions, replacement allocation and fiscal
  reconciliation require separate treatment before activation.

  A newly opened reviewed share checkout records the exact consent record
  that authorized it. An already linked pending checkout cannot be reused
  under a different consent version; the player is asked to contact the
  venue instead of issuing another bill. Legacy unlinked attempts retain
  existing reuse behavior pending reservation-generation integration, and
  are not retroactively relabeled as reviewed. This evidence is not proof
  of payment or permission to apply a future retention policy.
  **Review before paying an online share:** the accepted player sees their
  current amount, venue, session and existing full-refund terms before opening
  a payment page. The signed-in preview is private and read-only. Confirming
  sends an affirmative flag and a version digest; the server compares it to
  current terms under the game and reservation locks and records the snapshot
  once per reservation generation and version. Missing or stale review is
  refused by the public pay action. Rejoining or changed terms require fresh
  confirmation. Free games and counter shares do not use this online checkout
  step. The evidence covers only the current full-refund-before-start policy,
  never future retention or a proposed cutoff. It is not a payment receipt or
  proof of settlement; provider checkout and callback integration still need
  generation fencing and final race verification. Existing refund rights remain
  unchanged.

  **Host financial summary:** the host alone sees the recorded booking total,
  covered amount and outstanding balance in their game workspace. Potential
  contributions from accepted unpaid players are conditional, capped at the
  remaining balance and excluded after session start or full payment. Recorded
  potentially refundable online game shares are shown separately, capped by
  counted non-deposit money; they are not added to the current debt. The
  summary does not promise settlement, include unaccepted places as funding,
  or make a payment. Cancelled and account-billed bookings are excluded. The
  existing payment and refund rules remain unchanged.
- **A court already paid in full takes no shares** (B113, the owner's decision
  of 11 December 2026: the venue-direct model is kept, and with no supported
  way to settle a share once the court is paid, paid participation is
  restricted rather than passed between players). A game with a share is
  refused on a booking paid in full (`409 GAME_COURT_PAID`, *The court is paid
  already, so the app takes no shares for this game: open it with the share at
  0.*); one free to join opens, and the form offers no share for it. A booking
  paid in full after its game opened (the host paying the whole of it, at the
  counter or online, or shares that covered it) closes the game's shares: a
  share not yet started is refused before any payment is begun
  (`startSharePayment`, `409 SHARE_COURT_PAID`, *The court is paid already, so
  this game takes no shares: you have nothing to pay for it.*), the share can
  be changed only to nothing, and the game's card, summary, the player's own
  game, the host's glance, *Your play* and the game's emails say shares are
  closed because the court is paid, never that anybody should pay the host. A
  share already paid stays paid; one that arrives after the court was paid in
  full is owed back (next point). The booker's own
  [list of who owes them](payments-and-credit.md#who-owes-you-your-own-list) is
  not offered on a game, and ways the venue could settle such shares are
  [investigated, not built](../research/2026-12-12-venue-mediated-settlement-for-paid-games.md).
  Tested in `tests/games.test.ts`,
  `tests/play-dashboard.test.ts`, `tests/components/games-play.test.tsx` and
  `tests/components/games-screens.test.tsx` (each *B113*).
- **Owed back when the game does not happen to them**: a player leaving or
  being removed, the host calling the game off, or the booking being
  cancelled by anyone, puts their paid share on the venue's list of refunds to
  make, like any online payment for something that did not happen. A share
  that arrives after the court was paid for in full, or after they left, is
  owed back at once. If two checkout pages are paid for the same player, only
  the first valid share counts; a later duplicate, or a share larger than the
  remaining booking balance, is owed back in full without marking another
  share paid or reducing the outstanding balance. A dispute on a fully
  owed-back payment must not undo a separate valid share. The host owes a handed-back share again; one who had
  already paid the rest online owes just that share, and what they paid keeps
  its own receipt ([business rules](../product/business-rules.md#money)).
- **No-shows.** After the game, the host can mark a player who did not come, with a reason; the
  player is told and can answer it, a manager reviews it, and it counts only at the game's venue
  ([no-show marks](#no-show-marks)). Three that count at a venue in 90 days, and that player cannot
  join games there until they age out.
- **The host's tools**: accept, decline, remove a player (who is emailed and
  owed back), invite players, share a link, close the game to new requests,
  [change its details](#changing-a-game-after-it-opens), call it off while
  keeping the court, and mark no-shows (and take a mark back). Calling one
  game off asks first, on the page: *Call off this game?*, how many players
  are told (those who asked, joined, wait or hold a place; an unanswered
  invitation is only withdrawn) and how many shares already paid the venue
  refunds; nothing happens until it is confirmed, and Cancel leaves it as it
  was. Moving the game to
  another time is [below](#moving-a-game-to-another-time); staff can also
  move its booking to another court.
- **The host's games at a glance.** Under *My games*, games still to come are
  shown in full, each with how many are in and, where it has a share, how many
  of them have paid and what is still owed (*6 in · 4 paid · RM20 still owed*,
  from the players' own rows: those unpaid times the share, owed to the venue
  towards the booking). Of a [weekly game](#weekly-games) only the next date is
  in full; its later dates are one line each (*date, time · in of places*),
  opened with a tap. Games that have started are folded away behind *Show n
  past games*, where a no-show is marked. A game the address names
  (`/games?game=ID`) is opened wherever it is.
- Everyone is emailed through the message queue when it matters: the host
  when somebody asks, joins or leaves; the player when accepted, declined,
  removed, invited, offered a freed place, told of a new share, or the game is off.
  When somebody in the game leaves, the host's email names them (their first
  name, as the host's own game shows it), says their place is free again and,
  if they had paid their share, that the venue refunds it to them and the
  booking owes it again (joining moves no money: the venue refunds), and points
  to the game's own card (`/games?game=ID`) for *Suggested players* or a link
  to share. Somebody leaving because their account is closed is not named.
  Each email about a game leads to the game itself (`/games?game=ID`) for
  whoever still has something to do in it: the host (somebody asked, joined
  or left), and a player accepted, invited, offered a freed place, told of a
  new time or a new share, reminded the day before, or asked to answer a
  change of time; an email of suggested games naming one game leads to it.
  One telling a player they were declined or removed, or that the game is
  off, leads to the list of games (`/games`), since a private game is no
  longer theirs to open (`tests/games-play.test.ts`).

### Finding open games

`/games` lists public games as cards drawn by one component, the same on the
front page and [Play](#play-the-hub): the sport and the game's title where
it has one, the day and the start and end
time, the venue and its area (the court too on `/games`), how far away when a
place was chosen, the level, women or men only and 18+ where the game says
so, *x of y players, host included* and the places left, the host's first name (with their
level), the share each player pays *to the venue*, *Free to join*, or *Court
paid: no shares* where the court is paid in full ([above](#hosting-and-joining)), and the
way in, worded by what the game does: *Join* where the host lets everybody
in, *Ask to join* where the host decides, *Join the waiting list* where it is
full; *View game* where there is nothing to join (yours, already asked, or
full with no list). The host plays too, so *x of y* counts the host and
those accepted (`joined + 1` of `spots + 1`), and says so; the host's own
card and the week at a glance count the same way. A place held for somebody
counts as taken, and those waiting are said as *Full, n waiting*, never as
in. Signed in, a card says where they stand in it (*Your game*, *You're in*,
*Asked*, *On the waiting list*, *Invited*, *Place held*). The game's format
(*Doubles*, *Small-sided game*) is one of its badges where the host gave one;
what to bring is on the game's summary, not the card
([a game's title, format and what to bring](#a-games-title-format-and-what-to-bring)). A card shows only
what the game holds: no pictures of people, and never the booking's code
(`src/components/games/GameCard.tsx`).

**A level far from their own.** Joining a game whose level is two or more
steps from the level the player gave for its sport (a beginner joining an
advanced game) first says so, beside the game: levels are each player's own
word, so *Join anyway* joins and *Not now* goes back. It is a notice, never a
refusal, and says nothing to anybody else (`levelGap`,
`tests/components/games-screens.test.tsx`). Accepting, declining and keeping
a place are full-size buttons on a phone; *Block* and *Report* are apart,
under *More* ([blocking and reporting](#blocking-and-reporting)).

**The choices are in the address**: `?sport=&date=&level=&who=&near=lat,lng&km=&where=&venue=&price=&places=`
(`src/components/games/game-filters.ts`), and the list's API takes the same
query (`GET /api/games`), refusing a price, number of places or venue it
cannot read (`400`) rather than ignoring it. They are read when the page opens,
each new choice is a new step in the browser's history, and Back and Forward
return to the choices before, the games shown staying until the new ones
come; so a list can be reloaded and passed on. Other parameters (`game`,
`link`, `booking`) are kept as they are. A place typed keeps its name and its
point; the phone's own position (*Near me*) is written to two decimals, about
a kilometre, so an address passed on does not say exactly where its sender
stood. Near a place, the games within its distance are listed day by day,
each day's nearest first, then by time
([near somewhere](discovery.md#near-somewhere)).

**The sport.** With no `?sport=` in the address, `/games` opens on
[the sport Play and Games open on](#the-sport-play-and-games-open-on), worked
out on the server (`src/app/games/page.tsx`) and handed to the page
(`src/app/games/GamesClient.tsx`), which shows it from the first load and
writes it into the address in place, without a step of its own in the
history. A sport picked by hand (or *All sports*) is remembered in the
`ms_play_sport` cookie by its one writer (`playSportCookie`, half a year,
[privacy](../architecture/privacy.md#the-play-sport-cookie)); *All sports*
picked by hand is kept in the address as `?sport=all`, so a reload, Back or a
link passed on does not bring a default sport back. The sport chips
are every activity offered here, gym, swimming and kayak hire included: a
game can be opened on a booking of several places at such a resource, each
player taking one of the booking's own places
([how many a game looks for](#how-many-a-game-looks-for)).

**Price, places and venue.** Under *More filters*, three choices narrow the
list further, each worked out in the one query that finds the games
(`openGameClauses` in `src/lib/games.ts`), before the list is cut to its
length, so a match is never lost behind games that did not match
(`tests/game-filters.test.ts`):

- *Price per player*: *Free to join*, or up to RM10, RM20 or RM30 (`?price=`,
  any amount to the sen in the address). The price is what joining costs:
  the game's share, or nothing where the court is paid in full and the game
  [takes no shares](#hosting-and-joining). Joining has no other charge
  (`startSharePayment` charges the share and only that), so *Free to join*
  lists exactly the games that cost nothing to join.
- *Places free*: at least 1, 2, 3 or 4 (`?places=`, up to 50). A place is
  free when nobody has it: those in, a freed place held for somebody, and a
  place [kept for a friend](#joining-with-a-friend) all take one, within the
  most the booking allows ([how many a game looks for](#how-many-a-game-looks-for));
  requests, invitations not yet taken up and the waiting list do not. A full
  game with a waiting list has none free.
- *Venue*: the venues with games that match the other choices, by name
  (`?venue=`, the venue's number); one chosen in an address that has no games
  now stays chosen, as *The venue chosen*, so it can be undone.

They are kept in the address and in the history like the others, and work
with the sport, day, place, *Near me* and the rest; a private game is never
listed whatever they are.

**When nothing is listed**, the page says which: *No open games match these
choices*, with *Any day*, *All sports*, *Anywhere*, *Any venue*, *Any price* or
*Any number of places* for each choice that narrows it, and *Host a game*; or, with no choices, that there are none yet,
with *Host a game* and *Book a court*. No count of zero is shown
(`tests/components/games-play.test.tsx`).

### Joining with a friend

Beside *Join* or *Ask to join* on a public game with two places free, *Join
with a friend* (or *Ask to join with a friend*) opens a short form: *Two
places · RM15 per person · Your friend must confirm their own
participation*, and the friend's email address. It is for two people, the
player and one friend, never a group (`joinWithFriend` in `src/lib/games.ts`,
`tests/game-pairs.test.ts`):

- **Both places or neither.** Under the game's row lock, the two places are
  counted as joining one is, within the most the booking allows (B151); with
  fewer than two free the request is refused (`409 GAME_PAIR_NO_ROOM`) and
  nothing changes, so two pairs and a player asking at once never fill more
  places than there are.
- **The friend says yes themselves.** The friend is invited by email, as
  [any invitation by email](#invitations-links-and-private-games) is: the
  address is never looked up, and the link works once, for the account
  signed in with it. Nobody is put in a game, or charged, for somebody else:
  the friend accepts on their own and pays any share themselves, to the venue,
  as any player does. The game's rule on who may join, adults only, blocks
  and a phone number are checked for the friend when they accept, as for any
  invitation, and so is who may be invited, except that a declared adult who
  accepts a declared adult's invitation sent to their own address has agreed
  to that one (B175; the owner's decision of 15 December 2026): it changes
  nothing of whether they can be found or invited otherwise. A child is invited only within a community group both
  belong to. An acceptance the rules refuse ends the invitation and passes
  the kept place on at once, and the player is not told why (B176); a phone
  number still to check, or a move of the game being decided, leaves it to
  try again.
- **Where the host lets everybody in**, the player is in at once and the
  friend's place is kept with theirs: it counts as taken until the friend
  accepts (they are then in, the place being theirs), turns it down (*I can't
  play* on the link), the invitation is withdrawn, the player leaves, or it
  runs out, after 24 hours or at the game's start (a game moved to another
  time moves that end to the new start, never past 24 hours from when the
  invitation was sent, and never brings back one that ended). A kept place that ends is
  passed on as any freed place is (the waiting list first), and the player is
  emailed when their friend turns it down.
- **Where the host decides**, the two are one request: nothing is held while
  it waits. The friend's yes makes them a request linked to the player's, and
  the host sees *with {name}* beside it. The host's yes lets both in at once,
  only if there are places for both (*There are not places for both of them:
  they asked to join together.*), and holds the friend's place if they have
  not answered yet; the host's no, or the player withdrawing, ends both, and
  the friend is told.
- **Not on a private game**, where the host invites each player
  (`409 GAME_PAIR_PRIVATE`), and not onto a waiting list.

The player's own card says where their friend stands (*Your friend's place
is kept until …*, *Your friend has been asked to confirm*, *Your friend is
in*) and offers *Withdraw my friend's invitation*, after a confirm. The host
sees *{name}'s friend, invited by email* until it is taken up, and no
address.

### A game's summary

A game named in the address (`/games?game=ID`, from a card, an email, a link
or an invitation code) is shown on top with what it takes to decide
(`src/components/games/GameSummary.tsx`): its title where it has one, what
is played and where, its format and what to bring where the host said, when it
starts and ends, the host's first name and level, the level and kind of game,
who can join (and 18 and over, as each player declares), the players and
places left, and what each player pays: the share to the venue, online once
they are in where the venue takes payment online, else at its counter,
towards the court, or nothing where the court is paid in full and the game
takes no shares ([above](#hosting-and-joining)); nobody pays the host, and joining books no court. It says
how joining works (straight in, the host decides, the waiting list, or full
with none), shows the host's note, and under *If plans change*: leaving until
the start with a share paid refunded by the venue and the place passed on;
a game called off, or its booking cancelled, emailing everybody in it with
shares refunded; a game that does not fill going ahead with the share
unchanged, the rest of the court being the host's booking; and that the host
can change the share only until somebody has paid it. A game no longer open
says *Not taking players* or *Called off* and offers no way in. Nothing about
anybody's contact is shown, and nothing about check-in, which is the host's
booking's own. Who may see a game is unchanged: a private one only through
its host's invitations, links and codes ([below](#invitations-links-and-private-games)).

### Hosting: where it starts and what it costs

*Host a game* is at the top of `/games`: signed in, it leads to the focused
`/games/host` screen (the chosen sport is carried); signed out, to signing in
and back to it. The discovery page no longer mounts the hosting form. Hosting
shows the booking first, places, share and visibility, with additional settings
under *More*; after opening, the host can go directly to their own game in
`/games/mine?game=ID` (a weekly creation goes to `/games/mine`). Private game
confirmation says it is invitation-only, not that strangers can discover it.
Existing Play, My Booking, account and court-confirmation shortcuts point to
`/games/host` with their booking and repeat parameters intact. The account and
owned booking’s existing game, and the host’s own Play reminders, link directly
to `/games/mine?game=ID`; shared and invitation links keep their original route.
The hosting form waits for both the booking list and the server’s eligibility
result. The recommendation is the next eligible booking for the selected sport,
ordered by actual start instant (venue time zone), or the next eligible booking
across all sports when none is selected. A different sport is never chosen
implicitly: book the requested sport or explicitly choose another booking.
An eligible booking named in the URL takes priority. The selected booking is
summarised with sport, venue, court, date and time; a single choice needs no
visible picker. Switching bookings clears a custom share, weekly scope and
repeat invitations so they are not silently applied to a different court. An unavailable named booking never falls back to another booking; the
player must deliberately start another hosting flow. A failed availability read
is retryable and offers no unchecked booking; duplicate form submissions are
guarded while the request is in flight.

Discovery keeps sport, date, location and game results up front. Groups, teams,
messages and preferences sit under More; personal level editing is under More
filters. Suggestions are explicitly opened, and use the existing matching
engine without treating the discovery filters as preference changes. The normal
list does not read the personal roster or weekly series. A named shared address
still resolves the viewer’s own card first, but shows just that game. Successful
joining provides a way to the personal game, and owned or joined public cards
link to it. All personal management remains in the workspace.

*Your games* on discovery opens `/games/mine`, the personal workspace with
hosted and joined games, marks, and weekly management, without public search
or suggestions. An individual game address displays only the matching game
from the signed-in player’s own list; it does not fetch an arbitrary game by
ID or use a share token. The full legacy discovery management cards and shared
game links still work. Existing
`/games#open-game`, booking, repeat and group-plan links open the same focused
view and retain their parameters. Hosting does not load discovery results,
levels or weekly management data. A player with an eligible booking may also
book another court. The account page
offers *Open this booking to players* on each booking still to come that a
game could be opened on now, leading to the form with that booking chosen
(`/games?booking=CODE`); the form's list of bookings is the same set. Both
ask the server (`GET /api/games/hostable`, `hostableBookings` in
`src/lib/games.ts`), which applies the rules opening a game applies to the
booking itself: the person's own, not for somebody they manage, confirmed,
not a class place, not started, at a venue taking bookings, not held until
paid, on a resource with places holding more than the host's own
([below](#how-many-a-game-looks-for)), not already a game, not looking for an opposing team, and not split
with friends. A booking used one way is not used another: a split refuses a
booking with a game, and opening a game refuses a booking split with friends
(`409 GAME_BOOKING_SPLIT`, B112). A past game the person hosted offers
[*Organise again*](#organise-again).

With no booking a game can be opened on, the form says why for each booking
still to come that cannot take one, in the words opening a game on it would
refuse it with (`notHostable`, the same query, answered as `notHostable` by
`GET /api/games/hostable`), and offers *Book a badminton court to host*: to
the venue they last booked for the sport, the sport and `host=1` in the
address, else to court search for the sport with `host=1`, which search keeps
and carries on every time it offers
([results by venue](discovery.md#results-by-venue)).
Booked either way, the booking's confirmation leads on with *Open this booking
to players* as its main button, to the form with that booking chosen
(`src/components/BookingBoard.tsx` reads `host=1`; search only carries it).

The form explains the money as it is filled in
(`src/components/games/CostExplained.tsx`): the court's price, the host's
booking; how many players pay what share to the venue; the host's part if
every place fills; that places left empty stay the host's, each adding its
share, and the game still goes ahead; that a player who leaves or is removed
is refunded by the venue and the booking owes it again, as for every share
paid when the game is called off; that the share can change only until
somebody has paid it; and that nobody pays the host. For a booking already
paid in full the form offers no share and says the game takes none: players
join free ([above](#hosting-and-joining)). These are words only:
the server decides as before (`tests/components/games-play.test.tsx`).

### A game's note

A host's note on a game (*Note*, up to 300 characters) is refused if it carries
a phone number or an email address, by the rule messages use (`contactDetail` in
`src/lib/messages.ts`): on opening a game and on changing its note, and on a
booking [looking for an opponent](#finding-an-opponent), always in the same
words (`NOTE_CONTACT`: *Leave phone numbers and email addresses out of the note:
once you play together, you can talk in the app.*). Decided by the team on 23
November 2026. A score or a time is not a number to call ("5-3", "8.30"). Notes
written before the rule are left as they are: changing a game's places, share
or level leaves its note alone, and only a note changed is checked
([known limitations](../roadmap/known-limitations.md#finding-an-opponent)).
Tested in `tests/opponents.test.ts`.

### A game's title, format and what to bring

A host may give a game, none of them needed:

- **A title** (*Title (optional)*, up to 80 characters, as a weekly game's
  title): *Friday Night Casual Badminton*. It is shown on the card under the
  sport and as the heading of the game's summary, and refused, as a note is,
  if it carries a phone number or an email address (`GAME_TITLE_CONTACT`,
  *Leave phone numbers and email addresses out of the title: once you play
  together, you can talk in the app.*; `contactDetail`, [above](#a-games-note));
  too long is `GAME_TITLE`. Control characters become spaces and runs of
  spaces one.
- **A format**, one of those offered for the game's activity: racket sports
  *Singles*, *Doubles*, *Mixed doubles*, *Friendly rotation*; team sports
  *Match*, *Small-sided game*, *Friendly rotation*, *Drills*; basketball
  *Half court*, *Full court*, *Friendly rotation*, *Drills*; pools and
  studios *Social* or *Training*. It is a badge on the card and a line on the
  summary. *Not said* leaves it out.
- **What to bring**, any of those offered for the activity: for badminton
  *Bring your own racket*, *Rackets to borrow*, *Shuttlecocks provided*,
  *Indoor non-marking shoes required*, *Equipment for hire at the venue*; for
  football *Balls provided*, *Bibs provided*, *Boots or turf shoes*, the
  same hire; for a pool *Swim cap required*, and so on. It is on the summary
  (*What to bring*), not the card, and folded away on the form until opened.
  *Equipment for hire at the venue* is the host's word, not the venue's hire
  stock ([equipment hire](venue-operations.md#equipment-hire-and-deposits)).

Which formats and what to bring each activity offers is data, never a branch
on the sport: an activity's own `gameFormats` and `gameKit` in the activity
catalogue (`src/lib/activity-catalogue.ts`), else its category's
(`src/lib/game-details.ts`: racket, team, aquatic, water, fitness, studio,
specialist), so racket words are offered only for racket sports. A format or
item not offered for the game's activity is refused (`GAME_FORMAT`,
`GAME_KIT`); the items are kept once each, in the activity's order, at most
twelve. The note stays as it is beside them.

The title, format and items are set on opening a game, on a weekly game
(each date takes them), and under *Change details*, where only a field
changed is checked: a game keeps what it was given if its activity's options
later change, as a note written before its rule is kept. Games opened before
these fields have none, and are shown as before. The title is in the host's
data export (`db/migrations/0405_game_title_format_kit.sql`). Tested in
`tests/game-details.test.ts` and `tests/components/game-details-ui.test.tsx`.

### Organise again

A game the person hosted, once started, offers *Organise again*: on its card
under *Your games* on `/games` (games of the last seven days, as that list
keeps them), beside the booking in the account page's past bookings, and on
[Your play](#your-play) for the last game hosted in sixty days. It reuses
*Book again* ([booking again](booking.md#booking-again)): `GET /api/games/{id}/again`
(`organiseAgainLink` in `src/lib/games.ts`, the host's own game only, else
404; limited as a booking lookup) asks the availability engine
(`bookAgainLink`) for the next free time on the same weekday and court, else
another court of the sport, else the venue's page, and leads to the venue's
page with the sport, court, date, start, length, and, where the court counts
players or places, as many as the old booking had, with `host=1&again=ID`. The
person books there as any booking, at that day's price, quoted afresh: no
payment, pass use, credit or discount of the old booking is copied. The
booking's confirmation leads on to the game form with that booking chosen and
`again=ID` (`src/components/BookingBoard.tsx`).

The form then fills itself from the old game (`GET
/api/games/{id}/again?prefill=1`, `againSettings`): places, level, casual or
competitive, whether the host decides, the waiting list, who sees it, who can
join, 18 and over, the note, the title, the format and what to bring, and
says so (*Filled in from your last game. Check it before you open it.*). The
places are cut to what the new booking holds. The share is not copied: it is
suggested from the new booking's own price, as for any game. Nobody who
played, asked, waited, was invited or held a place is copied, nor any
attendance, no-show mark or result.

**Invite the players again**, a box left unticked, offers *Also invite the
{n} players from that game again*, n being those accepted who were not marked
as not coming. Only once the host ticks it and presses *Open the game and send
the invitations* does the server open the game, then invite each through
`invitePlayer`, as one invitation by hand: nobody the host blocked or who
blocked the host, nobody the rule on who may join refuses, a child only within
a group both sides joined, an adult only one the host may invite (in a group
together, invitable, findable or related), within the daily limit; it stops
at the limit. The host is told how many were invited, never who was left out
or why. A weekly game opened from it (*Every week*) offers the same box,
unticked, and invites them to its first game only (B166): later dates, and a
weekly game carried on into the next weekly booking, copy no invitations, and
anybody in the group given each week's roll call gets that roll call instead,
so the count is of the others. An invitation is neither a place nor a payment;
a second try the server refuses invites nobody. Tested in
`tests/organise-again.test.ts` and `tests/components/game-details-ui.test.tsx`.

### How many a game looks for

A game looks for up to ten players besides the host, or more where its
activity's game takes more or the venue lets one booking on that court take
more, less the host, who plays too: whichever is most (`mostSpots` in
`src/lib/court-activities.ts`). The *Players wanted* box on `/games` stops at
the booking's own number, and the server refuses more, on opening a game and
on changing it. The team decided the activities' numbers (22 November 2026);
each is the most who play one game, the host included, kept in the activity
catalogue (`gamePlayers` in `src/lib/activity-catalogue.ts`):

| Activity | Players in one game | A game looks for, at most | Why |
| -------- | ------------------- | ------------------------- | --- |
| Football | 22 | 21 | eleven a side |
| Cricket | 22 | 21 | eleven a side |
| Basketball | 15 | 14 | three teams of five taking turns, as pick-up games are played |
| Futsal | 14 | 13 | five a side with substitutes |
| Volleyball | 14 | 13 | six a side with substitutes |
| Netball | 14 | 13 | seven a side |
| Floorball | 14 | 13 | six a side with substitutes |
| Water polo | 14 | 13 | seven a side |
| Racket sports, sepak takraw and everything else | not set | 10 | as before |

- **A booking sold by the place** (a resource with places: a gym floor, pool
  lanes, a fleet of kayaks) looks only for the places it already holds beyond
  the host's own: a booking of four places looks for up to three players, and
  a booking of one place opens no game (`409 GAME_ONE_PLACE`, *Each player in a
  game here takes one of your booking's places, and it holds only your own:
  book more places to host a game.*; too many asked for is `GAME_PLACES_HELD`,
  naming the places held). Each player who joins takes one of those places,
  already paid for with the booking, under the game's row lock as every place
  is taken, so a game never puts more people on the resource than its places
  sold (B114, the owner's decision of 11 December 2026: every participant on a
  capacity-based resource has a place of their own). A game is opened under
  the booking's row lock, and taking a person off a booking with a game is
  refused (`ENT_WITHDRAW_GAME`), so the places it holds stay as they are while
  the game is open (`gameSpotsOn` in `src/lib/court-activities.ts`). The
  places stay the host's booking: nobody joining is named on it, and the
  venue's own checks on each player (a sign-off, the game's rules) apply as on
  any game. A court priced per player is not a resource with places: it has
  its own rule (next point).
- **A booking on a court priced per player** (a pitch at so much a head,
  `perPlayer`) has at most the players it was priced for, the host included:
  a booking for four looks for up to three players, and a booking for the
  host alone opens no game (`409 GAME_ONE_PLAYER`, *Your booking is for you
  alone, and a game here has only the players your booking is for: book for
  more players to host a game.*, and is not offered for hosting); more asked
  for, on opening a game or changing its size, is `GAME_PLAYERS_BOOKED`,
  naming the players booked (B151, the owner's decision of 11 December 2026:
  participation is capped at the players purchased, and charges are never
  raised automatically). Nobody who joins is added to the booking or priced
  on it: the booking's price and players stay as sold, and the players'
  shares go towards that price as on any game. Every place is taken under the
  game's row lock against the booking's players (`lockPlaces`, by joining,
  an invitation, the host accepting or a place passed on), and the game's
  card, the list and its places left count no more. A game opened before the
  rule with more places than that keeps everybody already in it, and takes
  nobody more while the booking's players, besides the host, are in: it shows
  and looks for the booking's number, somebody asking joins its waiting list
  where it keeps one, and the host can still change its share, level or note,
  its places left as they are. Such a game is shown to its host under *Your
  games* (*This game asks for n places, but the booking is for m players*),
  with *Set its places to m-1* where everybody already in fits
  (`fitGameToBooking`, the game's row lock; refused while more are in than
  the booking holds, `GAME_OVER_BOOKED`), and to the venue's staff in *Needs
  attention* (`overCapGames`, [people needing attention](venue-operations.md#people-needing-attention)); nobody is taken out and
  nothing is charged. No change to a booking raises its players: the one
  that changes them takes people off, and is refused on a booking with a
  game, so no fresh quote is needed and the cap stays as it is. A court
  booked whole keeps the numbers above.
- **A bound on the data:** no activity's number counts above 30
  (`MOST_GAME_PLAYERS`), whatever the catalogue or an operator's own activity
  says. A venue that lets one booking take more (a pitch priced per player,
  up to 50) is its own rule, as before.
- An operator's own activity has no number, so its games look for ten,
  unless its courts take more per booking.
- The same number is how many ways a booking for the activity can be
  [split](payments-and-credit.md#splitting-the-cost-with-friends).
- **Suggestions are unchanged:** a game's size enters matching only as
  singles (two players) or doubles (more) for earned ratings, and a bigger
  game is doubles as before.

Tested in `tests/places-per-booking.test.ts` (the numbers, the bound, a
football game refused at 22 and opened at 21, and *B114*: a booking of one
kayak place refused and not offered for hosting, one of four places taking
three players at once and refusing a fourth; and *B151*: a futsal booking for
four taking three players, refusing a fourth, its price unchanged, the last
place to one of two asking at once, a booking for one refused and not offered,
a size changed above the booking's players refused, a game opened before
the rule keeping its players and taking no more, shown to its host and to
staff and set to fit, and no change to a booking that raises its players) and
`tests/components/games-screens.test.tsx` (the box stops at the booking's
number).

### What each level means

A game's level, the level a player says they play at, and the level filter
on `/games` are one of four: beginner, intermediate, advanced, competitive.
Wherever a player picks one (the filter, *Your level in …*, *Level* when
opening a game, and changing it), one line under the choice says what the
chosen level means, worded for the kind of sport, and each choice carries the
same line as its tooltip (`src/lib/level-hints.ts`,
`src/components/LevelHint.tsx`): racket sports by rallies and shots, team
sports by passing and playing in a side, anything else in general words (the
activity's category in the catalogue; general where no sport is chosen):

| Level | Racket sports | Team sports | Anything else |
| ----- | ------------- | ----------- | ------------- |
| Beginner | First time, or still learning to rally and keep score | First time, or still learning to pass, control the ball and the rules | First time, or still learning the basics |
| Intermediate | Rallies comfortably and knows the rules; plays now and then | Knows the game and plays casually now and then | Knows the basics and does it now and then |
| Advanced | Plays often, placing shots and playing tactics | Plays regularly, with good fitness and teamwork | Does it often, and confidently |
| Competitive | Plays in leagues or tournaments | Plays for a club side, in leagues or tournaments | Trains or competes seriously |

**There is no separate "first time" level, by the team's decision (22
November 2026): beginner says it includes first-timers.** A fifth level would
change what is stored (a game's, a player's, a league's, a ladder's and a
team league's level are each checked against the four in the database) and
what matching compares: suggestions score a level by how many steps it is
from the player's, so a first-timer one step below beginner would be matched
differently from beginners today. The descriptions are words only; the
stored levels and every rule comparing them are unchanged. Tested in
`tests/level-hints.test.ts`, `tests/components/split-shares.test.tsx` and
`tests/components/games-screens.test.tsx`.

### Changing a game after it opens

The host changes an open game's **places, share, level, note, title, format
or what to bring** under
*Change details* (`editGame` in `src/lib/games.ts`), until it starts; for a
date of a weekly game, *this date only* or *this and later dates*, each later
date checked on its own and any refused left as it was and said. Every change
runs under the game's row lock, as anything that takes or frees a place does:

- **Places**: never fewer than are taken (players in it and places held for
  somebody), refused saying how many; more places go to whoever waits, as a
  freed place would.
- **Share**: never changed once anybody in the game has paid theirs, or has a
  payment of it under way: refused, and the field says so. So everybody in a
  game pays the same share, and no payment is left at a price the game no
  longer has (the safe choice; a share for only those not yet paid is not
  offered: [known limitations](../roadmap/known-limitations.md#a-group-organisers-week)).
  A new share is emailed to everyone in the game, asking, waiting or holding a
  place, with what it was, and that they may leave before the start if it no
  longer suits them; it is between zero and the court's price, as when opened.
- **Level and note** change nothing anybody agreed to pay and are shown on the
  game; nobody is emailed. A note changed to carry a phone number or email is
  refused ([a game's note](#a-games-note)). A title, format and what to bring
  change likewise, checked as on opening
  ([above](#a-games-title-format-and-what-to-bring)). The time is changed only by
  [moving the game](#moving-a-game-to-another-time).
- A weekly game's new dates take the settings of its newest date, so *this and
  later dates* also carries a change into the weeks opened afterwards.
- **The day before**, each player in a game is emailed a reminder: where and
  when, whether their share is paid, and to leave the game if they cannot
  come, so the place goes to somebody else (`remindPlayers`). The host has the
  booking's own reminder. Nobody who joined within the day before is
  reminded, nor anybody in a game called off; a game that moves is reminded
  of again at its new time, once per player.
- Closing an account takes the player out of games to come (a place freed
  goes to the next in line), calls off games they were hosting, and deletes
  the groups they organised; the
  personal data export includes games, levels, the playing profile, blocks,
  reports they made and groups.

## No-show marks

A host's mark that somebody did not come is told, answered and reviewed, and counts at its own venue
(`src/lib/no-show-marks.ts`, [ADR 0072](../architecture/decisions/0072-a-hosts-no-show-mark-is-told-answered-and-reviewed-and-counts-at-its-venue.md),
the owner's decision DEC-50; migration 0341). The mark is a record on the player's row of the game
(`open_game_players`), not a new table.

- **Making one.** Only the game's host, only for somebody who was in the game, only once it has started and
  within 7 days after it, and only with a **reason** of 3 to 300 characters, which the player is shown. A host
  can make 12 in a week. Making it twice changes nothing and tells nobody twice. A mark that was taken back
  cannot be made again.
- **The player is told** by email, in their language (English, Malay, Chinese, Tamil): who marked them, the
  game, the reason, where it counts and how to answer ([messaging](../integrations/messaging.md#no-show-marks-and-what-ends-soon)).
  An account that said it is under 18 is not emailed (as the venue's other notices to account holders); its marks
  are on its own *Your games* page, and nothing about a child is said to anybody else.
- **It counts at the venue of the game**, for 90 days from the game: three that count there refuse the player
  that venue's open games (and its games are left out of what is suggested to them, and they of its hosts'
  suggested players). It counts at **every** venue only when the platform owner has reviewed it and written why.
  A mark answered by the player and not yet decided does not count; one taken back never does.
- **The player answers** under *Your games* (*Marks that you did not come*): it lists each mark that counts or waits,
  where it counts, the reason, and *This is wrong*, with what happened in a few words (3 to 500 characters). One answer per mark;
  3 answers can wait at once; after 3 answers in 180 days that a reviewer let stand, new ones are refused in the app and the player
  is told to ask the venue.
- **A manager reviews** (for the venue's own marks; the owner for any) in *No-show marks in open games* on the dashboard,
  and the dashboard's *Needs attention* says how many answers are waiting and for how long. Each is *taken off*, *let
  stand* or (the owner's alone) *made to count at every venue*, with a note that is kept; the player is told, and
  the decision is in the staff activity log. A mark can be reversed later by a reviewer, whatever it was decided before. Front desk
  cannot. A manager sees first names only.
- **The host can take their own mark back** (a misclick) until a reviewer has decided it; it is not counted against them.
  Hosts whose marks reviewers reversed 3 times or more in 180 days are shown to the venue's staff and the owner.
- **Marks made before this** stay in force and are scoped to the venue of their game; they have no reason, host or time (the
  reviewer reads that) and can be answered and reviewed like any other. Where the venue cannot be found a mark counts everywhere,
  as it did, until the owner reviews it.
- **Limits of this:** there is no email to a guardian of an under-18 account (none is linked); delivery of the emails is unverified;
  the limits above are constants the owner can change. Tests: `tests/no-show-marks.test.ts` (also on Postgres, with the races),
  `tests/no-show-marks-migration.test.ts`.

## Moving a game to another time

A game is its host's booking, so moving the game is moving the booking, by
the same rules on what is free, how long it may be, what it costs and who may
go past the court's rules ([booking](booking.md#changing-the-date-or-time)).
Where it goes depends on who is in it (`src/lib/game-moves.ts`):

| The game | Moving its booking |
| -------- | ------------------ |
| Called off | Moves as any booking does. The game's record keeps where and when it was (`open_games.was_*`), not where the booking went |
| Nobody in it yet | Moves with its booking, by its host from *Change the time* under *My games* (the customer's rules) or by staff. Whoever asked, was invited, is waiting or holds a place is emailed the new time; an invitation or held place lasts no later than the new start |
| Players in it | Never moved behind their backs: proposed by its host, or changed by a venue manager with a reason (below). Changing it as a plain booking, from *My booking* or the staff screen without the game's own flow, is refused (`RESCHEDULE_GAME`) |
| Begun or over | Its time stays as it was played (`RESCHEDULE_GAME_STARTED`); a finished booking cannot be moved at all |

**Before anything changes**, the host (and staff) see what a move would do:
the old and new time and court, what the court time's price changes by,
who is in the game, how many who asked, were invited or are waiting would
hear, how many players have another game or booking of theirs then (how
many, never who or what), the shares paid online that would be owed back to
a player who leaves, and what happens next. Nothing is held or changed by
looking.

**A host's proposal.** With players in the game, the host proposes the new
time. It is held on the court for the game (a claim of its own, as a
waiting-list offer is held), while the booking keeps its own time; where the
two overlap on floor the booking already holds (the same court, a pitch over
it or a court under it), the booking's own time covers that part there, and
the rest of the new court's floor is held for all of it. Each
player is emailed and answers under *My games*: *Keep my place*, or *Leave
the game*, which owes back any share they paid online, as leaving always
does. When the last player has answered, the booking moves onto the time
held, in one transaction, and everybody is told. Silence is not a yes: a
proposal not every player has answered runs out, the hold goes, and the game
stays where it was. It holds for a day at most, never past the new start or
the point after which the host could no longer change the booking (the
venue's cancellation cutoff); one that cannot give the players half an hour
to answer is refused, and the host asks the venue. While it waits nobody can
join or be accepted (their places are passed on once it ends), the booking
cannot be moved again, and the host can withdraw it. Each answer is kept
(`game_move_answers`), as is the proposal and how it ended (`game_moves`).

**The venue's change.** A venue manager can move a game with players at
once, when the venue has to, giving a reason (front desk staff cannot). The
players are emailed the reason and asked to confirm under *My games* that
they are still coming, or to leave (any share paid online is owed back);
until they do, the host sees who has not confirmed. A host's proposal still
waiting is withdrawn by it: the players hear the venue's change instead. The
change and its reason are in the staff activity log.

## Where somebody stands in a game

Each person has one row per game, and nobody gets a place twice:

| Status | Meaning |
| ------ | ------- |
| `invited` | Asked in by the host or a player, until the invitation expires (48 hours, or the game's start) |
| `requested` | Asked to join; waiting for the host |
| `accepted` | In the game |
| `declined` | The host said no |
| `left` | Dropped out, withdrew, or turned down an invitation or a freed place |
| `removed` | Taken out by the host, or an invitation withdrawn |
| `waitlisted` | Asked when the game was full; in line |
| `offered` | A freed place held for them until it expires (2 hours, or the game's start) |
| `expired` | An invitation or a held place that ran out |

A place is taken by somebody `accepted`, holding an `offered` place, or by a
place [kept for a friend](#joining-with-a-friend) of somebody `accepted`. Every
change that takes or frees a place (joining, the host accepting or removing,
leaving, an offer running out, an account closing) runs in one transaction
that first locks the game's row, so two people answering at once cannot both
have the last place (B16, fixed). A freed place goes to whoever has waited
longest: where the host lets everybody in it is held for them and they are
emailed to take it or let it go; where the host decides, they become an
ordinary request. Nobody is ever moved into a game without saying yes. The
scheduler expires invitations and held places and passes each freed place on;
each such notice carries a key, so a job run twice sends it once.

Once a game has started, nobody's place changes by an answer: the server
refuses accepting, declining, joining and stopping it, so `/games` offers none
of them. The host's card says *This game has started* where *Stop the game*
was, a request, invitation or held place left unanswered reads *The game
started before this was answered*, and a game one plays in that has started
is under the past games with the host's, not among those to come (staging walk
of 15 December 2026, B228; `tests/components/games-screens.test.tsx`).

## Invitations, links and private games

On an individual game in `/games/mine`, the host sees actual unclaimed places,
accepted players (host included), held places, requests awaiting approval and
the waiting list separately. Requests come first in the player list. Creating
a share link is an explicit action; additional invitations and game management
are separate disclosures. The shared WhatsApp message subtracts held places
as well as joined players. A refused invitation retains its input or candidate;
withdrawal of all links asks first and clears the local link only on success.
The personal workspace links each hosted game to this focused view.

The host can invite a player suggested to them, or anybody by email address;
a player in a public game can invite somebody too, but where the host decides
that is still a request for the host. The host's own invitation is their yes.
Who may be invited: a declared adult the inviter has come across here (played
with, been invited by, or in a community group with), or one who has opted in
to being found or invited; somebody under 18, or who has not said, only by a
fellow member of a community group, never out of the blue; nobody across a
block. One person sends at most 30 invitations a day, to games and groups
together, and a game holds at most three outstanding per place.

**Inviting by email** cannot be used to find out who uses MySenam
(`src/lib/player-invitations.ts`;
[no account enumeration](../architecture/security.md#no-account-enumeration)).
The address is never looked up: the answer is the same, and the same work is
done, whether or not an account holds it and whether or not whoever does may
be invited. Every one counts against the daily limit and the game's
outstanding invitations, and the address is emailed a link to the game,
written in the inviter's language. The link works once, for the account
signed in with that address (made then, if there is none), at
`/player-invitation`; it lasts as an invitation does (48 hours, or the
game's start), and inviting the same address again replaces it. Until it is
accepted, the host sees *invited by email, not yet accepted*: no name, no
account, nothing about opting in. Accepting is taking up the invitation, as
with one by name: in, if the host invited (or lets everybody in) and there is
room; a request where another player invited and the host decides; the
waiting list if the game is full and has one. A game full without a waiting
list leaves the link to use if a place frees. Who may be invited is checked on
acceptance, by the rules above, and a link they do not allow gets the same
answer as one that is used, replaced, run out or another address's.

**Withdrawing an invitation by email.** Until it is accepted, the host, or
the player who sent it, can withdraw it (*Withdraw invitation* beside
*invited by email*, after a confirm; `src/lib/player-invitations.ts`
`withdrawPlayerInvitation`). It is withdrawn under the game's row lock, as
accepting takes it, and only while open, so a withdrawal racing an
acceptance is one or the other; it held no place, and it stops counting
among the game's outstanding invitations. Its link then gets the same answer
as one run out (`PLAYER_INVITATION_INVALID`), and the host sees *invited by
email: withdrawn* until it would have run out. Withdrawing again gives the
same answer; one already accepted is refused (`409 INVITATION_ACCEPTED_GAME`:
remove the player from the game instead), as is one run out or replaced
(`409 INVITATION_NOT_PENDING`), changing nothing; anybody else, or another
game's invitation, gets `404 INVITATION_NOT_FOUND`. If its email had not gone
it never goes; if it had, the address it went to is sent a short notice, in
the language the invitation was written in, that it was withdrawn, never by
whom or why: the same work whether or not an account holds it. The
invitation keeps who withdrew it and when. An invitation by name is withdrawn
by removing the player, as before (`tests/invitation-withdrawals.test.ts`,
`tests/components/invitation-withdrawals.test.tsx`).

Inviting somebody the inviter already knows here (a suggested player, last
week's players, a group's members) picks the account from those lists and
invites it by name, as before.

A **private** game is never listed or suggested. Only its host's invitations
and links lead to it: a link lasts what the host chooses (at most 14 days,
never past the game), only the SHA-256 of its secret is kept, and the host
can withdraw every link at once. A link is a way in, not the host's yes.
Each link also has a short code, such as `K7Q4-MXR2`, for reading out or
typing: under *Have an invitation code?* on *Find a game*
(`src/components/games/InviteCodeEntry.tsx`, also on [Play](#play-the-hub)), **Join with
a code** opens the game it leads to, and
the code then does exactly what the link does. It lasts and is withdrawn with
its link; only its hash is kept; case, spaces and the dash do not matter, and
O, I and L read as 0, 1 and 1. A wrong, withdrawn or run-out code, or one for a
game no longer open, gets one answer, and an address may try ten codes in
fifteen minutes ([ADR 0080](../architecture/decisions/0080-a-private-games-link-has-a-short-code-to-type.md)).

**Sharing on WhatsApp.** Beside a link the host has made, *Share on WhatsApp*
opens WhatsApp with a message in the host's language: the venue, the date and
time, the places left, the link and its code. A player who has a place in a
**public** game can pass it on too, from their own card: the game's address by
its number, which a listed game opens for anybody; a private game has no such
button for its players, since only its host's invitations and links lead to it
(`src/app/games/HostTools.tsx` `linkMessage`; `tests/components/roll-call-screens.test.tsx`).

## Suggested games and players

`/games` also suggests games to a signed-in player (`src/lib/matchmaking.ts`,
`/api/games/recommended`), each with the reasons beside it, by fixed rules
with no learning:

1. **Hard constraints** decide whether a game can be suggested at all: a
   public, open game in the next 14 days, not their own and not one they are
   already part of or were turned down from; one they could join (the game's
   rule on who plays, adults only, fewer than three recent no-shows, the venue
   taking their number and letting them in, no block with the host or anyone
   in it); and within what they asked (distance from their point, the most per
   share, a level no more than one step from theirs, and a place free or a
   waiting list). The page shows how many were left out and why, with blocks
   and venue refusals counted together so neither can be told apart.
2. **Preferences** rank the rest, by published points (`WEIGHTS`): a sport
   they gave a level for 20; the same level 25, one step away 10, open to all
   levels 12; up to 20 for distance, falling to none at the edge of how far
   they go (or 12 for the area they named); 10 each for a day and a part of the
   day that suit them and for the same intensity; 5 within their price or
   free; −15 when only the waiting list is left. Ties go to the sooner game,
   then the nearer, then the older game. The last place and a host who decides
   are shown without points.

Levels and ages are what players say about themselves, and reasons say no
more ("the level you gave"); a player who chooses [earned levels](#earned-levels)
is told, in the same way, that the rating their results earned was used. Nothing ranks by gender, age, race or religion:
the only rules on who plays are the host's own, and joining enforces the same
ones.

**Profiles** (`/games/preferences`, `src/lib/player-profiles.ts`) hold only
what matching needs: an area and a point rounded to about a kilometre (never
an address, never shown to anyone else), how far, days, parts of the day,
casual or competitive, the most per share, and whether to hear of suggested
games. Being **discoverable** (suggested to hosts) and **invitable** by
anybody are opt-in, off by default, and only for somebody who declares they
are 18 or over; the declaration is recorded as said, never verified.

**For hosts**, the players suggested for a game (`/api/games/:id/candidates`)
are only discoverable adults who play the sport, at a level one step or less
from the game's, for whom the game is within their distance and price, who
could join it, with no block either way. The host sees a first name, a level,
a distance band ("within 5 km") and the reasons; never a point, a phone
number, an email or anything about their calendar. Inviting goes through
MySenam.

## Earned levels

A player's **declared level** is what they say; an **earned rating** is built
from the results of events a venue marks as rated, by one published rule
([ratings and rankings](tournaments.md#ratings-and-rankings),
[ADR 0031](../architecture/decisions/0031-ratings-from-a-ledger-of-results.md)).
Matching may use the earned rating beside the declared level, and only as the
player chooses (`src/lib/matchmaking.ts`, `src/lib/ratings.ts`):

- **The player chooses which level the matcher uses** under *Preferences*:
  **the one they declared (the default: nothing changes for anybody who has not
  chosen)**, the one their results earn, or either (whichever suits the game
  better). An earned rating is used only when it is **not provisional for matching**:
  built on at least the venue's number of counted results
  ([policy](tournaments.md#a-venues-ranking-policy)) **and never on fewer than the
  install's default, 8**. The number matching uses is `max(venue's rank_after, 8)`
  (`matchingThreshold` in `src/lib/ratings.ts`, the one helper behind
  `earnedRatingsOf`, `gameReferenceRatings` and `poolEarned`): a venue that raises its
  number above 8 raises it for matching too; a venue that lowers it (down to 3) ranks
  players sooner, but matching still needs 8 results and uses the declared level until
  then. It is the rating **at the venue of the game, in the game's
  format** (two players singles, more doubles; pools are per venue). Where there
  is none, the declared level is used whatever they chose.
- **What a rating earns** is a level by published thresholds (beginner below 950,
  intermediate from 950, advanced from 1100, competitive from 1250), then held to the
  game's level by the same steps and points as a declared one: the same level 25,
  one step 10, more than one step out of the question. The reason says so, with
  the rating: *Your earned rating (1300) matches the level it asks*.
- **Similar ratings** are a preference, not a gate: where the people in a game
  (its host and those accepted) who chose to show their rating, and whose rating
  is not provisional, average within the install's band (100) of the player's own, the
  game scores 15 more with the reason *Your rating 1180, theirs 1215: within
  100*. A host looking at the players suggested for a game sees the same beside a
  player who chose to show theirs, if the host chose earned levels too, and the number
  of a player who showed it. Nothing is a hidden score: the weights are published
  (`WEIGHTS.ratingClose`), there are no learned weights, and ties break as ever.
- **Showing a rating is the player's own choice** (adults only, declared:
  `rating_shared`): hosts and players matched with them see the number, once it is not
  provisional; otherwise nobody does, and a suggestion says only that the level
  suits. A child's rating is for their guardian only and is never used for anyone
  else, and nobody who is under 18, or has not said, can share one.
- **An earned rating never finds or ranks a stranger.** Everything about who is
  suggested, who may be invited, who may join, blocks, no-shows and adults-only is
  unchanged: a rating adds a reason and a few points to somebody already allowed,
  and nobody becomes discoverable, invitable or listed by having one. A public
  ranking lists only people who opted in to it.
- **Not built:** a level that is *enforced* on a game or division (a rating band
  checked at entry). Declared levels stay shown, not enforced.

## Blocking and reporting

A player can block, or report to the platform's owners, somebody they have
come across here (`src/lib/player-safety.ts`), a captain who asked to play a
booker's pitch among them ([finding an opponent](#finding-an-opponent)). A block is also made from a
[message](player-messages.md#blocking-and-reporting) in any context the two share, and
then stops what each writes reaching the other. A block works both ways and
says nothing: neither is suggested to the other, neither can invite the
other, and neither can join a game the other hosts or plays in, refused in the
same words as a closed game. Blocking withdraws invitations between them and
quietly turns down anything the blocked player asked of the blocker's games;
somebody already in stays until the host removes them, because a paid share
may hang on it. A doubles partnership between them on a tournament entry, a box
league's or a ladder's place ends, quietly, and partner invitations between them
are withdrawn; the entry or place stays, and what was played together stays each
side's ([a former partner's history](tournaments.md#a-former-partners-history)). Reports (no-show, abuse, spam, safety, other) go to the
owner's list (`/api/admin/player-reports`), one open report per person, at
most ten a day from one player. The platform owner reads them on the
dashboard under *Reports about players* (`src/components/admin/PlayerReportsPanel.tsx`):
open, reviewed or all, fifty at a time and older on request, each with its
reason, the note, who made it, whom it is about with how many reports there
are about them, and the game; *Mark reviewed* is all it does. Acting on a
report (talking to the player, closing an account) happens outside the
screen; a report blocks nobody.

## Weekly games

A host with a weekly booking (a booking series) can make it a **weekly game**
(`src/lib/game-series.ts`): a game, with the same settings, on each of its
upcoming dates. Nothing in it holds a court: a date the host has booked gets a
game, a date without a booking has none, and the series never books anything
itself. A date of its bookings that could not take a game when it was opened
(held until paid, say) gets one from the scheduler within the hour once it can.
Cancelling one date's booking calls off that date's game only. Players are
never carried from one week to the next without being asked: the host invites
last week's players (those who came) to this week's game, and each says yes or
no as to any invitation. Ending a
weekly game stops new dates; the host can call off the games still to come at
the same time, and keeps the court bookings either way. Calling them off asks
first, on the page, saying how many games go and how many players are told
(those who asked, joined, wait or hold a place; unanswered invitations are not
told, as when one game is called off); nothing is sent until it is confirmed.
A weekly game may instead be tied to one of the host's groups, which then gets
each week's [roll call](#roll-call-for-a-groups-games).

**Keeping it going.** A weekly booking runs eight weeks unless the venue allows
more (`seriesWeeks`), and each weekly booking made is a booking series of its
own: nothing adds weeks to one already made. So a weekly game is **carried on**
into the host's next weekly booking (`carryOn`): a game on each of its upcoming
dates with the weekly game's settings (those of its newest date: places, share,
level, note, who, visibility and the rest) and its roll-call group, under the
same weekly game, its earlier dates and their players kept as they are
(`game_series_codes`, migration `0356_series_carry_on.sql`, holds every booking
series a weekly game has; one booking series belongs to one weekly game at
most). Nobody is carried over: each week's players still answer.

- The weekly game offers **Book the next N weeks** (N the venue's weeks): the
  venue page with the same court, time and length chosen, from the week after
  its last date, and the repeat set to N weeks (`nextWeeks`). Until that date
  is within how far ahead the host may book there, it says from when it can be
  booked instead. The host books it as any weekly booking, and pays for it as
  any.
- **Carry it on with** lists the host's weekly bookings with dates to come that
  are not yet any weekly game's, the one at the same court and time, the same
  weekday and starting after the last date chosen first. Carrying on is the
  host's tap; nothing is carried on by itself.
- Dates that cannot take a game are skipped and said, as when it was started;
  a weekly booking that is the host's own and not yet a weekly game's is the
  only kind accepted.
- **Which are listed**: a weekly game with a date to come, or whose last date
  was in the last 14 days (`RUN_OUT_DAYS`), shown as *No dates left* with the
  booking that would carry it on. One that ran out longer ago, or that the host
  ended, is not listed; its games stay where they were.

## Roll call for a group's games

A host can tie a game, or a weekly game, to one of their community groups
(`src/lib/roll-call.ts`; [ADR 0089](../architecture/decisions/0089-roll-call-for-a-groups-games.md)):
an active group they are a member of, chosen as *Invite a group* when opening
the game (*Invite a group each week* for a weekly one, changeable later on the
weekly game). Each member but the host is then invited by the ordinary
invitation, once a game, and answers **I'm in** or **I'm out**:

- **In** takes up the host's invitation: a place if one is free, the waiting
  list if the game keeps one. **Out** turns it down, and stays an answer: the
  host's game shows *Roll call to (group): n in · n out · n not answered yet*,
  with how many wait, and lists those out as *out this time*. Until the game
  starts, somebody who said out sees the game still, with *I'm in after all*,
  which takes up the same invitation again and is refused as any join would be
  (full with no waiting list, say), leaving them out.
- **Who is invited** is decided as for any invitation: being in a group both
  sides agreed to is what lets members invite one another, nobody is invited
  across a block, an adults-only game goes only to declared adults, and the
  game's own rules apply when they answer. A member who has since left the
  group cannot say in after all.
- **How long and how many:** a roll call's invitations stand until the game
  starts, and neither the daily limit nor the game's three outstanding
  invitations a place hold one back, nor does it count toward the host's
  thirty a day (`open_game_players.roll_call`), since it goes once a game to a
  group of at most 60 who each agreed to be in it with the host, and an
  invitation holds no place. Only a roll call's invitation can be changed from
  out to in after all; one the host sent by hand is answered as any.
- **When:** a one-off game's roll call goes as it is opened; each date of a
  weekly game gets its own once it is six days away (`ROLL_CALL_DAYS`), never
  all the weeks at once. The scheduler sends those due within the hour, each
  once (`open_games.roll_call_at`, claimed so a second server sends nothing).
  Before then the host's game says when it goes. Changing a weekly game's group,
  or dropping it, changes the dates whose roll call has not gone; those whose
  has keep theirs.
- **Joining late:** somebody who becomes a member of the group (let in by the
  organiser, or taking up an invitation to it) is invited to each of the
  group's games whose roll call has gone and that are still to come, as the
  roll call would have invited them, by the host and through the same checks,
  and only while the host is still in the group. Anybody already in such a
  game, asking, invited or out keeps that (`rollCallsForNewMember`).
- **Reminding those who have not answered:** once a roll call has gone, while
  the game is open and still to come, the host's game offers *Remind the n who
  haven't answered*: each member whose roll-call invitation still stands
  unanswered gets one email, in their language (*… is waiting for your answer:
  are you in?*, with the game, when, and its own address to answer at), through
  the outbox and keyed so a second server sends none (`nudgeRollCall`). Once a
  game (`open_games.roll_call_nudged_at`, claimed first): the host then sees
  *Reminded at* the venue's time, and a second is refused, as is one with
  nobody left to answer. Nothing about who may answer, or how, changes.
- **Posting it on WhatsApp:** once a roll call has gone, the host's game offers
  *Share on WhatsApp*, a message in the host's language naming the group, the
  date, time, venue and court, how many are in and how many places are left
  (counts only, never a name: a group can hold minors), with the game's own address
  (`/games?game=ID`) to answer at; for a public group it adds where to ask to
  join it. The address is no new way in: it opens the game only for those it
  invited, on their own card (*I'm in*, *I'm out*), picked out on the page.
  Somebody it does not open for is told to sign in, or, signed in, that it is
  not a game they can see and to ask whoever sent it, the same answer whether
  or not the game exists.
- **Privacy:** the group is shown only to the host and to the members it
  invited, never on a listed game.

A booking leads here: the confirmation of a court booked signed in, and My
Booking for one of the account's own courts still to come, offer *Find players
or invite your group*, which opens this page with that booking chosen
(`/games?booking=CODE`). A class place, a booking for somebody the account
manages and several courts booked as one are not offered it, since none can be
a game.

## Community groups

A **group** (`src/lib/groups.ts`, `/games/groups`) is people who play
together again and again: a doubles four, a futsal side, a Wednesday crowd.
It holds no court and no money, and it is not a tournament entry or a team:
a [team](tournaments.md#teams) is who plays for a name in an event, and is joined
the same way (both sides agreeing), but a group's members are not added to a team
by being in the group. What a group does is let a
member who hosts a game invite the whole group in one go, through the
ordinary invitations, each member still saying yes or no; and being in a
group with somebody is what lets you invite them to games.

Membership is always agreed by both sides: somebody asks and the organiser
says yes, or the organiser invites and they say yes; nobody joins by
themselves, because a group is the only way a player under 18 can be invited
to a game, so it must not be a door anybody can walk through. The organiser
invites by email, as a host does: the same answer and work whatever the
address, a single-use link that lasts seven days, and *invited by email* on
the organiser's roster until it is accepted; the organiser can withdraw one
not yet accepted as a host does (above), under the group's row lock, an
accepted one being refused with `INVITATION_ACCEPTED_GROUP` (remove the
member instead). Accepting makes a member, if
there is room, of a declared adult the organiser has come across or who opted
in to being invited; anybody else's link is refused like one that cannot be
used, and a player under 18 asks to join themselves. A public group is
listed; a private one is seen only by its members, not by somebody invited
by email until they accept. A public, open group's page offers anybody *Share
on WhatsApp*: its name, sport and area and its page, where others ask to join
(and the organiser still decides); a private group has no such button
(`tests/components/games-screens.test.tsx`). Members see each other's
first names only. A group holds 2 to 60 people, an organiser runs at most
five, and a closed group no longer counts for invitations.

The groups list (`/games/groups`) filters by sport and area, as its API
always could (`?sport=&area=`); the filter is kept in the address, so a
filtered list can be shared and comes back with Back, and *All sports* is the
filter's own first choice. Starting a group asks which sport: none is chosen
for the organiser (`tests/components/play-community.test.tsx`). A member of an
active group is offered *Organise a group game* on its page: it leads to
opening a game from a court they booked on `/games`, with this group's
[roll call](#roll-call-for-a-groups-games), the one way a group's game is
organised; nothing new is booked or paid by the group. The groups a member is
offered on `/games` (the roll call's group when opening a game, and *Invite a
group* on a hosted game) are read by their own membership, never sifted from a
page of every public group: `GET /api/groups?mine=1` (signed in only,
`myGroups` in `src/lib/groups.ts`) answers the open groups they are a member
of, by name, at most 100, so an older group of theirs is offered however many
newer public groups there are (B119, fixed 11 December 2026;
`tests/community.test.ts` and `tests/components/roll-call-screens.test.tsx`,
each with 31 newer public groups).

A group's organiser may mark it a **supervised youth group**, an advanced setting: members
who have not said they are 18 or over can then write in the group's shared conversation, each
only with their own opt-in and a linked guardian's consent, with supervisors who can read,
remove, pause and close, and never privately ([messages between
players](player-messages.md#supervised-youth-groups); [ADR
0044](../architecture/decisions/0044-supervised-group-messaging-for-minors-and-a-digest.md)).
It changes nothing about invitations: a player under 18 is still invited to a game only
through a group both sides agreed to.

## Finding an opponent

A team that has booked a pitch can look for another team to play ("cari
lawan"), decided by the team on 23 November 2026, the owner having delegated it
([ADR 0091](../architecture/decisions/0091-finding-an-opponent-for-a-booked-pitch.md);
`src/lib/opponents.ts`, `src/components/Opponents.tsx`). It is built on the open
games' rules: one row per booking, one row per captain asking, every change under
the booking's row lock and then the listing's, and nothing books a court: **the
booking is the booker's in every case.**

- **Who lists.** The booker of a confirmed booking still to come, on a court of a
  team sport (the catalogue's `team` category: futsal, football, basketball,
  volleyball, netball, floorball, sepak takraw, cricket), signed in and declared
  18 or over in their [playing profile](#suggested-games-and-players) (their word,
  never verified). On their booking's page (*My booking*) they choose *Look for an
  opponent* and give a **team name** they type (2 to 40 characters), a **level**
  (the [four levels](#what-each-level-means), or any), an optional **note** (up to
  300 characters; one carrying a phone number or an email address is refused,
  as an open game's is: [notes](#a-games-note)), and **who
  pays** (below). Refused, saying why: a booking for somebody they manage, a class
  place, another sport, a booking cancelled or started, a booking that is an
  [open game](#hosting-and-joining) (and an open game cannot be opened on a booking
  looking for an opponent), and a booking already listed. Five listings a day per
  account. Listing again after stopping opens the same row afresh.
- **Who finds it.** Only declared adults, signed in, under *Find an opponent* on
  the Play page (`/play`), by activity (team sports only), area and date, soonest
  first; or by the link the booker shares on WhatsApp (*Share on WhatsApp*: the
  team, the activity, when and where, who pays, and `/play?opponent=ID`). Signed
  out, the page and the link ask them to sign in and come back; an account
  declared under 18, or that has not said, is told it is for adults and shown
  nothing. Never the booker's own, never once the booker says they are under 18,
  never once the booking has started or gone, and **never across a block either
  way**: a blocked account does not see it, and asking is refused in the same
  words as a listing that is not there (`OPP_NOT_FOUND`). Before a match a
  listing shows the team's name, never the booker's name or booking.
- **Asking.** Another captain (a declared adult, not the booker) chooses *Ask to
  play* and types their own team's name. Asking again while waiting changes
  nothing; after being declined, it is refused (`OPP_DECLINED`); after
  withdrawing, or being told another team was chosen, they may ask again. Ten
  requests a day per account. The booker is emailed.
- **Answering.** The booker sees each team asking, by its name, and **accepts
  one** or **declines** one. Accepting makes the match: every other request still
  waiting is set to *taken* and each of those captains is emailed that another
  team was chosen; one match per booking (a second acceptance is refused,
  `OPP_REQUEST_GONE`). A captain who has since said they are under 18, or is now
  across a block, can no longer be accepted.
- **Withdrawing.** Either side can withdraw before the booking starts
  (`OPP_STARTED` after). The captain who asked withdraws their request, or the
  match: the booker is emailed and the booking is listed again. The booker
  *Stops looking*: anybody waiting is told it is no longer looking, and a matched
  team that the match is off. The booking cancelled, by anybody, ends the listing
  the same way, and an account closing withdraws its requests and ends its
  listings.
- **Who pays.** The booker chooses when listing:
  - **Free to join**: no money moves; nothing is asked of the opposing team.
  - **They pay half the court**: on acceptance, the booking is
    [split](payments-and-credit.md#splitting-the-cost-with-friends) two ways for
    them, by the split's own rules and lock: a share of half of what is left to
    pay, which the opposing captain pays online, to the venue, towards the
    booker's booking, from *Pay your half* on the Play page (the split's own
    page). Refused when listing, saying why, wherever the split would refuse: the
    venue takes no payment online, the booking is paid already, held until paid,
    costs nothing, or is split with friends already (`OPP_HALF_*`); refused again
    on accepting if the booking changed meanwhile, and nothing changes. While a
    listing with this choice is open or matched, the booker's own split of the
    booking waits (its half is the opposing team's): *My Booking* offers the booker no
    split of their own and never the opposing team's share as a link for friends, and
    once matched the half shown is the share fixed on acceptance, paid or not. Withdrawing, by either side,
    closes that split: a half already paid is owed back by the venue (on its list
    of refunds) and the booking owes it again; its link takes no more payment.
    **Another team accepted later gets a share of its own**, with its own link
    (decided 23 November 2026): a closed share is never opened again, so a payment
    that still lands on it (a page the team that withdrew had left open) never
    counts towards the new team's half; it is owed back to its payer at once, by
    the path every payment landing on a closed share takes.
  - **The booker cancelling late** (past the venue's cutoff, themselves or by
    closing their account), decided 23 November 2026: it was the booker's choice,
    not the opposing team's, so **the opposing captain gets their whole half
    back**. What the venue keeps under its late-cancellation terms (its share of
    everything paid towards the booking, the half included) comes out of the
    booker's own refund, up to what the booker paid; where the booker paid less
    than that, the venue keeps only what the booker paid. So, of an 80 booking with
    the half (40) paid and a venue keeping 25%: the venue keeps 20, the booker gets
    20 of their 40 back, the opposing team all 40; at 50% the booker gets nothing
    back and the opposing team still 40; a booker who had paid nothing loses
    nothing and the venue keeps nothing. It goes through the cancellation's own
    refund, credit-note and counter-owed paths (`lateCancelShares` in
    `src/lib/opponents.ts`, the shares `refundBooking` in `src/lib/store.ts` gives
    back). **The venue cancelling** gives both back what its own rules give, as
    for any booking.
- **After acceptance** both captains see the other team's name and the other
  captain's first name and initial (*Aina L.*), never a phone number or email,
  and a link to their conversation: a context of its own between the two
  ([messages](player-messages.md#what-a-conversation-is), `opponent_match`), for
  adults who turned messaging on, as every conversation is. Each can block or
  report the other from there or from the match. Rosters of players are not part
  of it: a match is two captains on one booking.
- **Blocking and reporting** are the players' own ([below](#blocking-and-reporting)):
  a captain who asked and the booker have come across each other, so either can
  block or report the other. Blocking turns down a request still waiting,
  quietly; a match already made stays until either side withdraws, as a player
  already in a game does.

Tested in `tests/opponents.test.ts` (listing only on team sports' confirmed future
bookings by adults, contact details refused, the open-game exclusion, the daily
limits, finding by adults only and never across a block, asking, accepting with
the others told, declining, withdrawing either side, the booking cancelled, an
account closing, the conversation's seats, free to join moving no money, half the
court as a share paid online to the venue and owed back on withdrawal, and half
refused by the splits' rules, a new team's share of its own with a stale payment
owed back, and the booker cancelling late against the venue cancelling),
`tests/opponents-routes.test.ts` (signed out,
minors, blocked accounts, each route) and `tests/components/opponents.test.tsx`
(the list, the request, the booker's panel). Limits are in
[known limitations](../roadmap/known-limitations.md#finding-an-opponent).

## Emails of suggested games

A player chooses in their preferences whether to hear of games suggested for
them: never, a daily digest (up to five games), or as they open (at most an
hourly email, up to three). Each game is told once ever (`match_notices`), and
the scheduler works through players in the order they were last looked at,
25 at a time. Each email carries a key, so a run on two servers sends one.

## Make It Happen

`/make-it-happen` (on the marketplace only: a venue's own storefront and a
single-venue install answer 404), linked under the home page's search and from
Play. A player says what they want once: an activity, an area, a date in the
next 14 days, an earliest and a latest start, a length (30 minutes to three
hours), how many are coming with them included (1 to 12) and, if they like,
the most each will pay. The form is a plain `GET`, so the request is in the
address, can be shared and works without script; nothing is kept unless the
player saves it.

What comes back is read through the searches that already exist
(`src/lib/make-it-happen.ts`), up to four of each, each linking to where it is
done:

- **Games to join.** For a signed-in player, the
  [suggestion rules](#suggested-games-and-players) narrowed to the request
  before ranking: the request's area and budget take the place of the
  profile's point, distance and most per share, and every other hard
  constraint stays. For a guest, public open games anybody may join that are
  not for adults only (`findGames`). A game must start in the window, last at
  least the length asked and have places nobody holds for the whole party; a
  court paid in full takes no share.
- **Classes.** That day's scheduled classes of the activity in the area,
  starting in the window, with places for the whole party and a price per
  person within the budget (`listClasses`). The class's own rules (who, ages,
  level) are its enrolment's to check, as on the classes page.
- **Courts.** Timed public starts from court search (`searchAvailability`, held
  places past their time released first) whose total fits the party (the most
  each will pay times the people). A court that needs a sign-off, is sold by
  the game or gives its lane on arrival is left to the full search, which is
  linked; with more courts in reach than search reads at once, only the link
  is shown.
- **Venues** offering the activity in the area, which says nothing about a free
  time.

With results shown, the form folds to a one-line summary of the request
(activity, area, date, times, people) that opens to change it, so a phone opens
on what was found; every card's text wraps inside it (nothing on the page is
wider than a 390-pixel screen).

Nothing is held, booked, joined or charged here: booking, joining and enrolling
check eligibility, price and availability again.

**Other players are found by ways that feed open games**, never by a game
system of its own ([ADR 0016](../architecture/decisions/0016-matchmaking-on-open-games.md#amendment-of-15-december-2026-one-game-system-and-what-feeds-it)):
*Find a court to host a game* (court search for hosting, then the
[players suggested to hosts](#suggested-games-and-players), discoverable
declared adults who answer an invitation); *Tell me when a game opens*
([emails of suggested games](#emails-of-suggested-games), opt-in); the
player's own preferences, to be suggested to hosts themselves (opt-in, declared
adults only); and a saved request's own yes to
[sessions proposed between two players](#sessions-proposed-between-two-players).
Nobody is told that somebody else made a request unless both turned that on.

### When nothing matches

When a request finds no game, class or court at all as asked (and court search
was not too broad to read), the page says so in one sentence (*Nothing matches
all of that: no game, class or court for Badminton in Petaling Jaya on Tue 22
Dec, starting 6:00 PM–7:00 PM.*) and, in place of the empty lists, offers at most
four **close alternatives** (`src/lib/make-it-happen-alternatives.ts`,
`src/components/play/MakeItHappenAlternatives.tsx`). Each is read from the same
searches as the request, with court search's availability and today's price
(the booking's total, any mandatory lights and fees included), and each leads
with the one thing it changes:

- **The nearest free time before or after** at a court in the area within budget,
  up to two hours either side (*1 hour later*, *30 minutes earlier*);
- **a public open game or a class** starting up to two hours either side, by the
  same rules as the request's own games and classes;
- **the same time in an area nearby**, at a venue within 15 km of the requested
  area's venues' centre (*In Subang Jaya, within 5 km of Petaling Jaya*);
- **a court at the time asked over budget**, saying by how much each (*RM15
  more each than your budget*);
- **a session with a compatible player**, for a request the player saved as it is
  with proposals turned on, the court's half within their budget (*With Bee L., who
  wants the same session: about RM20 each*), proposed from the card.

Nothing is changed without saying so: an alternative keeps the activity, the
date, the length and the party, and keeps the time, the area and the budget
unless the change it names is that one. Nothing is invented, guaranteed or held:
each is what the searches show now, and booking or joining checks again.
Choosing one carries every detail through: a court opens on the venue's booking
page with the court, date, start, length and places filled in; a game or class on
its own card. They are ranked by how far each is from the request, by published
points (`COST`): each half hour moved 1; another area 1, and 1 for every 2 km;
over budget 1, and 1 for every 10% over; with a player 2; a class 1 more than a
court at the same time; then by kind (court, game, class, player), start, price
and venue, one of each kind and change. With nothing close either, the page says
*Nothing close to it either. Try another date or area.*

### Sessions proposed between two players

Decided by the owner on 15 December 2026 (D5;
[ADR 0111](../architecture/decisions/0111-sessions-proposed-between-two-players.md)):
two players who each want to play the same thing at about the same time can be
helped to make one session happen, built on open games, not beside them
(`src/lib/session-proposals.ts`, `src/app/api/my/session-proposals/route.ts`,
`src/components/play/`).

- **Each says yes on their own request.** On a saved request, *Let compatible
  players propose a session with me*: off by default, request by request, apart
  from venues' demand and from being discoverable to hosts. Only a declared adult
  with a confirmed email can turn it on (their word, never verified), on a request
  for one person; a declared minor, or somebody who has not said, never can and is
  never shown. Turning it off, removing the request, the request ending or the
  account closing withdraws every proposal it allowed that is still waiting or
  agreed.
- **Who is shown, and why.** Under the request, *Players who want the same
  session*: up to four others whose request has it on too, by fixed rules with the
  reasons beside each. Hard constraints: the same activity, area, date and length;
  start windows that overlap; a declared level for the activity, at most one step
  apart; intensities that do not clash (either not minding is no clash); where both
  gave a point in their [profile](#suggested-games-and-players), no farther apart
  than the nearer of the two distances they travel; no block either way; fewer than
  three missed games; no proposal between them that day already, none declined, and
  neither with a session agreed for that activity that day; and a court that suits
  both (below). Points rank the rest: the same level 25, one step 10; the same
  intensity 10; up to 20 for being close, or 12 for the same area; 5 for a half
  within both budgets. Ties go to the request waiting longest. Reasons read *Both
  free to start Tue 22 Dec, 7:00 PM–8:00 PM*, *Within 5 km of each other*, *Both
  intermediate*, *About RM20 each, within your budgets*. Where a public open game
  suits the request with places for both, nobody is shown: the game comes first.
  Only a player's three soonest requests with proposals on are read on the page.
- **What each sees of the other:** a first name and initial (*Bee L.*), their level,
  the distance band or the area, and the reasons, the hours both are free among
  them; never their own window, point, phone number or email. The points behind
  the reasons stay on the server: the page, the proposal kept and its view carry
  each rule met and the distance band only, since the points for being close are
  worked from the exact distance and would give it away (B241). What moving one's
  own point or widening one's own window can still tell is S64
  ([known limitations](../roadmap/known-limitations.md)).
- **The session suggested** is a court from court search as anybody sees it now,
  in the hours both are free, cheapest first: a public ordinary court (no sign-off,
  not sold by the game or by lane) whose half (to the 50 sen) fits each one's
  budget, at a venue within each one's travel distance that takes both (its refused
  numbers, who it is for, missed games there). Its price is the court's total then,
  lights and fees included, and half each.
- **Suggesting it.** *Suggest this session to Bee L.* proposes it: found again on
  the server by the same rules, refused in one answer however the other cannot be
  proposed to (a block, a declined proposal, their request gone), so none can be
  told apart. One proposal per pair, activity and date; suggesting again gives the
  one there is; two suggesting to each other at once is both saying yes. At most
  five a day and three waiting at once per person, and the hourly limit on saving
  requests (`playIntent`). The other is emailed, through the outbox; it waits 24
  hours at most, never past the session's start.
- **Answering.** Under *Sessions suggested* the one proposed to says *Yes, let’s
  play* or *Not this time*, under the proposal's row lock. A yes is refused if
  either has since turned proposals off, removed or let the request end, said they
  are under 18, missed three games, or blocked the other. *Not this time* sends
  nothing and stops either suggesting again that day. Either can **withdraw** at
  any time before it is a game, never limited; the other is told only if they had
  said yes. Either can **block** the other from the proposal, after a confirm: it
  ends every proposal between them, quietly (`blockFromProposal`); reporting them is
  `POST /api/my/session-proposals` `report`, the platform's
  [reports](#blocking-and-reporting).
- **From a yes to a game.** Both said yes: the one who suggested it books. They see
  *Book the court*, the venue's booking page with the court, date, time, length and
  two places filled in, the ordinary booking and payment flow, nothing booked or
  charged for them; the other is told the one who suggested it books and invites
  them. Then, under the session, the proposer chooses their booking (of the
  activity, on the date, in the area, for the length, starting in the hours both are
  free: the suggested court or another) and *Open it as a game and invite Bee L.*:
  an ordinary **private open game** for one more player, adults only, its share half
  the court (none on a court paid in full), and the other invited by name with the
  usual invitation email (`openGame`, `invitePlayer`), all or nothing. From then on
  it is the game's: joining, paying the share to the venue, leaving and calling it
  off are the game's own, and the proposal shows *See the game*. Two who said yes
  have come across each other, for blocking, reporting and inviting.
- **Kept**, for the two of them: what was suggested and how it stands, the week
  after it ends; deleted a month after the session's date, and with either account
  (the other told if they had said yes); in the data export without the other
  person ([privacy](../architecture/privacy.md#make-it-happen-requests)).

Not built: a party of more than one on either side, or a group of three or more
(the invitation path takes one person); a proposal of an existing open game to two
people at once (an open game that suits is shown instead).

**Saved requests.** A signed-in player may keep a request for later (*Remember
my play request*): the activity, area, date, times, length, party size and
budget only, never a point, a contact or free text (`src/lib/play-intents.ts`,
`POST /api/my/play-intents`). Up to ten active per account; saving the same one
again keeps the one saved. Only its owner sees, runs again or removes it, on
this page and from a link on their account page. A request ends at its latest
start and is deleted by the scheduler (the outbox tick) and before each save;
deleting the account deletes them, and the data export holds them. Saving one
contacts nobody.

**Counted in venues' demand only if the player agrees.** For each saved request
separately, a declared adult with a confirmed email may let it count in the
band venues see in
[Fill My Empty Courts](pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour):
only as one of at least ten distinct accounts for that area, activity and
date, as a coarse band, from the day after it is let count, never with a name,
contact, times or budget (`src/lib/court-fill-demand.ts`;
[the privacy review](../architecture/privacy.md#venues-demand-the-privacy-review)).
Turning it off, removing the request or the request ending takes it out at
once. It is not consent to marketing, which stays each venue's own.

The page is private: never cached, indexed or sent as a referrer.

## Play: the hub

`/play` (*Play* in the menu, on a phone in its menu) is where somebody finds a
game, a competition or people to play with, whether or not they already have
anybody to play with (`src/app/play/page.tsx`, `src/components/play/`). It is
drawn on the server, once, from what is really there; each part shows only
when it has something to say, and no listing is counted (the one number is
how many things a person waits on others for, in *Your play*):

1. **A short welcome**: *Good games. Great company.* and that nobody needs a
   group to play; *Find a game* (to the games below) and *+ Host a game*
   (signed in, the focused hosting view (legacy `/games#open-game` link); signed out, signing in and back
   to it). Low on a phone, so the choice of activity and the first listings
   are on the first screen.
2. **Your play**, for somebody signed in with something waiting or coming
   ([below](#your-play)): the first four, what needs an answer first and
   marked *Needs your answer*, each leading to where it is answered; then,
   closed, *Waiting on others (n)*; then *Your competitions*; then links to
   their games (`/games`), matches (the account page's *Your matches*, only
   when it has something; else *My competitions*, to the list above), groups
   and teams. Left out when there is nothing, and for anybody signed out.
   Signed-in players also have a compact *My group plans* shortcut and, on the marketplace outside a storefront, *Saved play requests*, before discovery (`/play#your-plans`). These are available even when the personal activity dashboard is empty, but not on a shared opponent-request link.
3. **The activity**: *Games · Tournaments · Leagues · Ladders*, links to
   `?mode=games|tournaments|leagues|ladders` (games when none is given), the
   current one marked `aria-current` and drawn raised; two by two on a phone,
   one row wider. Leagues are box leagues and leagues of teams, each with its
   own cards and full list.
4. **The sport**: chips for the sports the activity has something for (in
   the order sports are offered), and *All sports*; the one shown is
   [the sport Play and Games open on](#the-sport-play-and-games-open-on)
   (`?sport=`, `all` for all sports). Chips are left out while the activity has
   nothing at all, or has only one sport and none is chosen. A chip chosen by
   hand also sets the `ms_play_sport` cookie with the one writer. A sport chosen
   in the address goes along when the activity changes; a default does not.
5. **A few real ones, the rest a link away**, each from one bounded query:
   games, today's and then the next seven days' (at most six; with none in
   those seven days, the soonest after, within the list's two weeks), drawn with the shared game card and leading to
   each game's summary, then *See all games* (`/games?sport=`); tournaments
   taking entries now (`open`, at most four, soonest first); up to three box
   leagues and three leagues of teams; up to four ladders open; each with its
   card and a link to its full list. The sports of each activity come from one
   `SELECT DISTINCT`; for games, from one count in the database of the games
   open by sport, by the list's own conditions and leaving out games already
   begun (`openGameCounts` in `src/lib/games.ts`), so a sport with one game
   among hundreds still has its chip. The games shown are read in the
   database too: of the sport shown, the first seven; of *All sports*, a fair
   share of each (two, or six divided among the sports when there are fewer,
   by `row_number()` per sport), so one busy sport does not hide the rest
   (`tests/open-game-counts.test.ts`). Each game card says where the person
   looking stands (*Your game*, *You're in*, *Asked*, *On the waiting list*,
   *Invited*, *Place held*), and each competition card their own place
   (*You're entered*, *You're in*, *You're ranked n*).
6. **Empty, said for what it is**: no games at all (*Be the first to get a
   game going*, with *Host a game* and *Book a court*); none of the sport
   shown (*There aren't any open badminton games right now*, with *Host a
   game*, *All sports* and a court for it); no tournament taking entries, at
   all or of the sport (the full list, which also shows those coming up, all
   sports, and a game); no league, or no ladder, at all or of the sport.
   Competitions are run by venues: nothing offers a customer to create one.
   Signed in, an empty sport also offers *Tell me when a tennis game opens
   near me*: one tap that turns on the [suggestion emails](#emails-of-suggested-games)
   that already exist, with nothing stored of its own. Suggestions come from
   the sports a player gave a level for, so the level for the sport is asked
   in place when there is none; emails left off are turned on as games open
   (at most hourly), a daily digest already chosen is kept, and where and how
   far stay as their game preferences say. It is opt-in and for somebody who
   says they are 18 or over: anybody else is sent to their preferences
   (`src/components/play/TellMeWhen.tsx`, `tests/components/tell-me-when.test.tsx`).
7. **Have an invitation code?**: the private game's code, as on `/games`
   ([invitations](#invitations-links-and-private-games); one answer for every
   code that does not work).
8. **Your sporting community**: groups (`/games/groups`, the sport shown
   carried), teams (`/teams`; signed out, signing in first) and doubles
   partners, said where they really are: named when entering a doubles
   tournament, league or ladder, on its page; then the
   [opponent finder](#finding-an-opponent) itself (`#opponents`), with no
   shortcut card repeating it. `?opponent=ID`, the link a booker shares, opens
   that request first, above everything but the welcome.
9. **How it works**, once: joining a game books no court; each player pays
   their share to the venue, online or at its counter; nobody pays the host;
   competitions are the venues', entered on their pages.

Every view is an address (`/play?mode=leagues&sport=tennis`), so it works
without script, can be passed on, and Back and Forward step through views as
the browser does; every view's canonical address is `/play`. Decided for the
redesign (6 December 2026), besides D1 to D7: the hub lists the venues' own
lists' rows through their own functions (`findGames`, `publicTournaments`,
`publicLeagues`, `publicTeamLeagues`, `publicLadders`), never a search of its
own; *Your play* sits above the activities rather than between the sport
chips and what they choose, so the chips stay beside their listings. The
default sport is each activity's own since 11 December 2026
([below](#the-sport-play-and-games-open-on)). Tested in `tests/components/play-hub.test.tsx`.

## The sport Play and Games open on

Decided on the server, so the page is drawn once and nothing switches after
it loads (`src/lib/sport-preference.ts`, `playSportDefault`; decision D2 of
the Play redesign, 6 December 2026, changed by the owner on 11 December 2026
to a default for each activity, as the Play brief asked: B122):

1. **The address**: `?sport=` a sport offered there, or `all` (or empty) for
   all sports.
2. **The person's own recent play of the activity shown**: on `/games` and
   Play's *Games*, the games they joined (a place accepted) or hosted and their
   own court bookings; on *Tournaments*, the tournaments they entered
   themselves; on *Leagues*, their box-league places and their teams' leagues;
   on *Ladders*, their ladder places. The sport they played most of it over
   the last half year (183 days, and what is already arranged for the next
   60), once it is played at least twice for games and once for a competition,
   whose one entry or place is itself weeks of play (`PLAY_KIND_MIN`).
3. **Their recent play of every activity together**, as D2 first decided: the
   same games, bookings, entries and places added up, once a sport is played
   at least twice (`PLAY_HISTORY_MIN`). Classes, lessons and bookings for
   somebody they look after are never counted. Steps 2 and 3 are worked out
   afresh each time, as [your usual](booking.md#your-usual) is, from one
   bounded query (`recentPlay`).
4. **The last sport they chose by hand** on Play or Games: the `ms_play_sport`
   preference cookie (a sport's id or `all`, half a year,
   [privacy](../architecture/privacy.md#the-play-sport-cookie)).
5. **All sports.**

Every value is checked against the sports offered where the page lists, and
passed over if it is not one of them (or is not a sport's id at all). There
is **no stored favourite sport**: keeping one would need the owner's approval.
It personalises where the page starts, never the choices: every sport offered
stays one tap away, and *All sports* is always there. Somebody whose games are
badminton and whose tournaments are tennis starts on badminton on `/games` and
Play's *Games*, and on tennis on *Tournaments*; on *Ladders*, which they have
not played, on badminton, their play of every activity. Classes have no
default of their own: Play has no classes view, and *Classes and coaching*
starts on all sports unless its address names one.
[Play](#play-the-hub) and `/games` use it (`tests/sport-preference.test.ts`
for the order itself, *B122* for each activity; `tests/components/play-hub.test.tsx` and
`tests/components/games-play.test.tsx` through the pages).

## Your play

For a signed-in player, `playDashboard` (`src/lib/play-dashboard.ts`) gathers
only what waits on them or comes next, never a whole account page: game
invitations still standing, a freed place offered from a waiting list, people
asking to join a game they host, a host's new time for a game they are in
(keep the place or leave, by when the hold on the new time runs out) and a
venue's change of a game's time (say they are still coming, by the game's
start), results to confirm, ladder challenges to
answer, matches to arrange or (for a team's captain) report, people asking to
join a group they organise and a group's standing invitation; then the next
game they host or play in, the next competition match and their team's next
fixture. A match between two sides the account answers for (two of its children) is one item, naming each child of
its own on it and marked *Both sides yours*; one the venue settles counts as a match to play
([your matches](tournaments.md#your-matches)). What needs an answer comes first, soonest first, at most eight in
all; each with its words (a phrase in every language), the page where it is
answered, and when: the day and time it happens (*Today at 8:00 PM*) and,
where there is a deadline, *Answer by* it; never an ISO date. Answered, an
item is gone.

Apart, closed under *Waiting on others (n)*: their own asking to join a game
or place on its waiting list, a result they reported for the other side to
confirm, and the share they owe for the next game they play in (not host),
until it is paid: *Pay your RM6.25 share at the venue*, or online where the
venue takes it; none once the court is paid in full and the game takes no
shares ([B113](#hosting-and-joining)). Then *Your competitions* (`myCompetitions`): one row for each
tournament entry not withdrawn in a tournament still to finish (entered and
when entries close, on the waiting list, when it starts, or being played),
each box-league place not left in a league still running (the season
forming, their box and when the season ends, or signed up), and each ladder
place on an open ladder (their rank of how many and how many above they may
challenge now, or frozen until a day), and each team of theirs entered in a
league of teams still forming (the team, and when the league starts) or
being played (to its last day). The places of children the account acts for
are listed with the child's name, to that account alone (a team with a child
on it only while the account still acts for the child); a pair's entry or
place on which the account is the accepted partner is listed too, marked *as
partner*, without the holder's name, and a partner is never offered a
challenge, which is the holder's. At most six of each kind, read in a fixed
number of queries however many places there are: the places of each kind,
then the competitions together, the boxes in one query, and the ladders'
standings by the ladders' own rules (B126, fixed; `tests/play-dashboard.test.ts`
counts them). Matches are read through `myMatches`, as the
account page reads them (partners and the children an account acts for
included, the child named to the account alone); games and groups by small
queries of their own, five rows each, rather than the full `myGames`. Nobody
else is named: not an opponent, not a player asking. A block already
withdraws what is outstanding between the two, so nothing across one is
listed (`tests/play-dashboard.test.ts`). Invitations by email to a group, a
team or a doubles place are tokens for an address, never matched to an
account ([no account enumeration](../architecture/security.md#no-account-enumeration)),
so they are not listed. [Play](#play-the-hub) shows it, the first four, and
the last game they hosted in the past sixty days with
[*Organise again*](#organise-again).

## What is not here

Players can write to each other only inside a game, team, group or fixture they share,
as adults who turned it on: see [messages between players](player-messages.md). Levels
are self-declared unless a player
chooses [earned levels](#earned-levels), built from rated events' results. A
rating is never enforced as a level on a game. (A team that enters tournaments and leagues is a
[team](tournaments.md#teams), not a group.)

## Related capabilities

- **The court** is the host's ordinary booking, under its venue's
  [booking rules](booking.md); joining never books anything.
- **Shares** are paid online to the venue's own account, or at the counter,
  and shares owed back join the venue's refunds
  ([payments and credit](payments-and-credit.md),
  [business rules](../product/business-rules.md#money)).
- **Emails** go through the [outbox](../integrations/messaging.md), whose
  live delivery is unverified ([feature status](../product/feature-status.md#integrations)).
- **Players' data**: the playing profile, levels, games, blocks, reports
  made and groups are in the data export and go with the account
  ([privacy](../architecture/privacy.md)).

## Implementation and tests

| Part | Code | Tests |
| ---- | ---- | ----- |
| Open games, joining, waiting lists, invitations, private links | `src/lib/games.ts`, `src/app/games/HostTools.tsx` | `tests/games.test.ts`, `tests/matchmaking.test.ts`, `tests/matchmaking-routes.test.ts` |
| Moving a game to another time | `src/lib/game-moves.ts`, `src/app/games/MoveGame.tsx`, `src/components/ChangeTime.tsx` | `tests/game-moves.test.ts` |
| Suggested games and players | `src/lib/matchmaking.ts`, `src/app/games/Suggested.tsx` | `tests/matchmaking.test.ts`, `tests/matchmaking-routes.test.ts` |
| Playing profiles | `src/lib/player-profiles.ts` | `tests/matchmaking.test.ts` |
| Earned levels: which level matching uses, similar ratings, what a host sees, who may share one | `src/lib/matchmaking.ts` (`levelFor`, `earnedLevelReason`), `src/lib/ratings.ts` (`matchingThreshold`, `earnedRatingsOf`, `gameReferenceRatings`, `poolEarned`), `src/lib/player-profiles.ts`, `src/app/games/preferences/page.tsx` | `tests/rating-matchmaking.test.ts`, `tests/ratings.test.ts` |
| Blocking and reporting | `src/lib/player-safety.ts` | `tests/matchmaking.test.ts`, `tests/matchmaking-routes.test.ts` |
| Messages between players (a block can be made from a conversation: `blockPlayer`'s `related` option) | `src/lib/messages.ts`, [messages](player-messages.md) | `tests/player-messages.test.ts` |
| Weekly games, groups, suggestion emails; the groups a member may invite, read by membership (B119) | `src/lib/game-series.ts`, `src/lib/groups.ts` (`myGroups`), `src/app/api/groups/route.ts` | `tests/community.test.ts`, `tests/components/roll-call-screens.test.tsx` |
| A group organiser's week: a roll call's reminder and tally, calling off a date, the week at a glance, changing a game, a weekly game carried on, who left | `src/lib/games.ts` (`editGame`, `tellHost`), `src/lib/roll-call.ts` (`nudgeRollCall`), `src/lib/game-series.ts` (`carryOn`, `nextWeeks`, `weeklyBookings`), `src/app/games/GamesClient.tsx`, `src/app/games/HostTools.tsx`, `src/components/BookingBoard.tsx`, `db/migrations/0356_series_carry_on.sql` | `tests/organiser.test.ts`, `tests/components/organiser-screens.test.tsx`, `tests/components/booking-friction.test.tsx` |
| Roll call for a group's games; a booking leading to its game | `src/lib/roll-call.ts`, `src/lib/game-series.ts`, `src/app/games/GamesClient.tsx`, `src/components/BookingBoard.tsx`, `src/app/my-booking/page.tsx`, `db/migrations/0353_roll_call.sql` | `tests/roll-call.test.ts`, `tests/components/roll-call-screens.test.tsx`, `tests/components/booking-friction.test.tsx`, `tests/components/q8a-customer-flows.test.tsx` |
| Invitations by email to a game or a group | `src/lib/player-invitations.ts`, `src/app/player-invitation/page.tsx` | `tests/player-invitations.test.ts`, `tests/components/games-screens.test.tsx` |
| Joining with a friend: both places or neither, the kept place, one request where the host decides | `src/lib/games.ts` (`joinWithFriend`, `declineGameInvitation`, `pairHeld`), `src/lib/player-invitations.ts` (`declinePlayerInvitation`), `src/app/api/games/[id]/route.ts`, `src/app/games/GamesClient.tsx`, `db/migrations/0409_game_pairs.sql` | `tests/game-pairs.test.ts`, `tests/components/games-screens.test.tsx` |
| Finding games by price per player, places free and venue | `src/components/games/game-filters.ts` (`readNarrowing`), `src/lib/games.ts` (`openGameClauses`, `gameVenues`), `src/app/api/games/route.ts`, `src/app/games/GamesClient.tsx` | `tests/game-filters.test.ts`, `tests/components/games-screens.test.tsx` |
| Withdrawing an invitation by email | `src/lib/player-invitations.ts` (`withdrawPlayerInvitation`), `src/lib/games.ts`, `src/lib/groups.ts`, `db/migrations/0213_player_invitations_withdrawn.sql` | `tests/invitation-withdrawals.test.ts` (races on Postgres), `tests/components/invitation-withdrawals.test.tsx` |
| Women-only and men-only games | `src/lib/who.ts` | `tests/who.test.ts` |
| Play, the hub: the welcome, the activities and their sports as addresses, a few of each, empty states, Your play, the invitation code, the community | `src/app/play/page.tsx`, `src/components/play/` | `tests/components/play-hub.test.tsx` |
| Games counted and read in the database for Play and the date strip (B121): sports, days, a fair taste of every sport | `src/lib/games.ts` (`openGameCounts`, `findGames`, `gameDays`), `src/app/play/page.tsx` | `tests/open-game-counts.test.ts`, `tests/components/play-hub.test.tsx` |
| *Tell me when a game opens*, on an empty sport | `src/components/play/TellMeWhen.tsx` | `tests/components/tell-me-when.test.tsx`, `tests/components/play-hub.test.tsx` |
| The sport Play and Games open on, and its one cookie writer | `src/lib/sport-preference.ts`, `src/lib/play-sport-cookie.ts`, `src/app/games/page.tsx`, `src/app/games/GamesClient.tsx`, `src/components/games/game-filters.ts` | `tests/sport-preference.test.ts`, `tests/components/play-hub.test.tsx`, `tests/components/games-play.test.tsx` |
| Your play: what waits on a signed-in player, what they wait on others for, their competitions | `src/lib/play-dashboard.ts` (`playDashboard`, `myCompetitions`), `src/components/play/PlayHub.tsx`, `src/components/play/PlayDiscovery.tsx` | `tests/play-dashboard.test.ts`, `tests/components/play-hub.test.tsx` |
| The groups list's filters, a group's sport chosen, organising a group's game | `src/app/games/groups/page.tsx`, `src/app/games/groups/[id]/page.tsx` | `tests/components/play-community.test.tsx`, `tests/components/games-screens.test.tsx` |
| Finding an opponent for a booked pitch | `src/lib/opponents.ts`, `src/lib/splits.ts` (`splitForOpponent`, `closeSplit`), `src/lib/message-contexts.ts` (`opponent_match`), `src/components/Opponents.tsx`, `src/app/play/page.tsx`, `src/app/my-booking/page.tsx`, `src/app/api/opponents/`, `db/migrations/0374_opponent_requests.sql` | `tests/opponents.test.ts`, `tests/opponents-routes.test.ts`, `tests/components/opponents.test.tsx` |
| How many a game looks for, by activity, on a booking sold by the place (B114) and on a court priced per player (B151) | `src/lib/court-activities.ts` (`mostSpots`, `gameSpotsOn`, `gamePlayersOf`), `src/lib/activity-catalogue.ts` (`gamePlayers`), `src/lib/games.ts` | `tests/places-per-booking.test.ts`, `tests/activities.test.ts`, `tests/components/games-screens.test.tsx` |
| A court already paid in full takes no shares (B113) | `src/lib/games.ts` (`openGame`, `editGame`, `GAME_COURT_PAID`), `src/lib/payments.ts` (`startSharePayment`), `src/lib/play-dashboard.ts`, `src/components/games/` | `tests/games.test.ts`, `tests/play-dashboard.test.ts`, `tests/components/games-play.test.tsx`, `tests/components/games-screens.test.tsx` |
| A game's title, format and what to bring, offered by activity | `src/lib/game-details.ts`, `src/lib/activity-catalogue.ts` (`gameFormats`, `gameKit`), `src/lib/games.ts` (`readGameDetails`), `src/components/games/GameCard.tsx`, `src/components/games/GameSummary.tsx`, `src/app/games/GamesClient.tsx`, `src/app/games/HostTools.tsx`, `db/migrations/0405_game_title_format_kit.sql` | `tests/game-details.test.ts`, `tests/components/game-details-ui.test.tsx` |
| Organise again: a new slot, the form filled in, the players invited again on request | `src/lib/games.ts` (`againSettings`, `organiseAgainLink`, `invitePrevious`), `src/app/api/games/[id]/again/route.ts`, `src/components/BookAgain.tsx`, `src/components/BookingBoard.tsx`, `src/lib/play-dashboard.ts` | `tests/organise-again.test.ts`, `tests/components/game-details-ui.test.tsx` |
| What each level means | `src/lib/level-hints.ts`, `src/components/LevelHint.tsx`, `src/app/games/GamesClient.tsx`, `src/app/games/HostTools.tsx` | `tests/level-hints.test.ts`, `tests/components/split-shares.test.tsx`, `tests/components/games-screens.test.tsx` |
| The game card, the choices in the address, a game's summary, the invitation code, *Host a game* and the cost explained, a level far from the player's own | `src/components/games/`, `src/components/home/HomeDiscovery.tsx`, `src/app/games/GamesClient.tsx` | `tests/components/games-play.test.tsx`, `tests/components/games-screens.test.tsx` |
| The bookings a game opens on (B112) and why the others cannot, *Book a court to host*, a player's own games in a fixed number of queries, emails that lead to the game | `src/lib/games.ts` (`hostableBookings`, `notHostable`, `myGames`, `findGames`), `src/app/api/games/hostable/route.ts`, `src/app/account/page.tsx`, `src/components/BookingBoard.tsx` | `tests/games-play.test.ts`, `tests/components/games-screens.test.tsx`, `tests/components/booking-friction.test.tsx` |
| Make It Happen: one request across games, classes and courts; saved requests and the demand they may share | `src/lib/make-it-happen.ts`, `src/lib/play-intent.ts`, `src/lib/play-intents.ts`, `src/lib/court-fill-demand.ts`, `src/app/make-it-happen/page.tsx`, `src/app/api/my/play-intents/route.ts`, `db/migrations/0424_play_intents.sql` | `tests/play-intents.test.ts`, `tests/court-fill.test.ts` |
| Make It Happen: alternatives when nothing matches | `src/lib/make-it-happen-alternatives.ts`, `src/lib/make-it-happen.ts`, `src/components/play/MakeItHappenAlternatives.tsx`, `src/components/play/session-text.ts` | `tests/make-it-happen-alternatives.test.ts`, `tests/components/session-proposals.test.tsx` |
| Sessions proposed between two players: the request's own yes, the rules and reasons, proposing, answering, withdrawing, limits, blocks, the game it becomes | `src/lib/session-proposals.ts`, `src/lib/player-safety.ts` (`related`, `blockPlayer`, `reportPlayer`), `src/app/api/my/session-proposals/route.ts`, `src/app/api/my/play-intents/route.ts`, `src/components/play/ProposalConsent.tsx`, `src/components/play/SessionPlayers.tsx`, `src/components/play/SessionProposals.tsx`, `src/components/play/ProposeButton.tsx`, `db/migrations/0485_session_proposals.sql` | `tests/session-proposals.test.ts`, `tests/components/session-proposals.test.tsx` |
| Visual acceptance, several players at once | | `tests/uat/matchmaking.uat.ts`, `tests/uat/community.uat.ts` |

Which parts are verified, and how, is in
[feature status](../product/feature-status.md#open-games-and-matchmaking).

## Open decisions and known issues

- Decided for the Play redesign (6 December 2026): the default sport on Play
  and Games comes from the server (D2, [above](#the-sport-play-and-games-open-on);
  each activity's own since the owner's decision of 11 December 2026, B122);
  the hub's layout and lists ([Play: the hub](#play-the-hub)); games
  got no title, format or equipment fields in that round (D4; built since,
  [above](#a-games-title-format-and-what-to-bring)); a wrong,
  withdrawn, run-out or closed invitation code keeps its one answer (D5,
  [ADR 0080](../architecture/decisions/0080-a-private-games-link-has-a-short-code-to-type.md));
  no analytics are added (D6).
- Decided by the owner on 11 December 2026: a court already paid in full takes
  no shares, and the game says so (B113, [above](#hosting-and-joining)); no way
  of settling a share once the court is paid is designed, and one would be a
  [roadmap](../roadmap/roadmap.md) proposal for the owner. On a booking sold by
  the place each player takes one of its places (B114,
  [how many a game looks for](#how-many-a-game-looks-for)); on a court priced
  per player a game has at most the players the booking was priced for, the
  host included, and nothing is charged again (B151, the same section); a
  game over that is shown to its host and staff to set right, and no change
  to a booking raises its players. The
  owner kept the restriction on paid shares for courts paid in full and
  deferred a settlement model (11 December 2026,
  [roadmap](../roadmap/roadmap.md)).

- Moving a game is decided by its owner: a called-off game does not block
  its booking, a game with players moves only as a proposal they answer or
  as the venue's change with a reason (decided 24 October 2026). How long a
  proposal holds the new time (a day at most) is fixed, not set by the venue.
- Messages between players are built ([messages](player-messages.md)); group news is a
  proposal in the [roadmap](../roadmap/roadmap.md). Persistent teams are built: see
  [teams](tournaments.md#teams); earned levels are built ([above](#earned-levels)).

### Focused games integration review (17 December 2026)

PRs #95–100 are a six-commit stack on the newer default branch. PR #101 is
on #94, a separate older arrival stack. They are not a single linear release:
the comparison reports divergent histories, with an earlier common ancestor.
Integrate changes against the current release base, not by replacing entire
files from the older branch. In particular reconcile account, booking and
Play surfaces, booking confirmation, phrase dictionary layout, and the
matchmaking/feature-status documentation. Preserve newer group-plan, booking
and payment rules and the independent arrival/provider work.

This hardening round isolates weekly management failures from personal game
reads, distinguishes service failures from missing invitations, ignores stale
responses, remounts the focused task for a new booking/game URL, and computes
the suggested share from the actual capped number of players. Switching the
court also clears the selected group. No test execution is claimed. Verify
typecheck, lint, phrase completeness, PGlite and PostgreSQL suites, and the
browser matchmaking, group plan, booking/reschedule and arrival journeys on a
single integrated branch before deployment.

### Check minimums before stopping recruitment

On the host's focused game page, **Check minimums before closing** makes a
one-time decision on an open, upcoming game. The host counts once. Only
accepted players with no outstanding time change count towards the minimum.
Only those players' recorded paid shares count towards the separate payment
minimum. This is a count, not a guarantee of the court balance or future attendance.

The `closeIfReady` action rechecks the booking, game and roster in one
transaction. A shortfall leaves recruitment open. Success uses the same
close operation as **Stop taking players**, which remains available separately.
Hosts can also save or clear private advisory targets for that game. Saved
targets populate the form on later visits; saving never closes recruitment.
An explicit check refuses while a move is pending. Targets may become
unreachable after capacity or price changes and must then be adjusted by the
host. No automatic confirmation, booking, cancellation, payment or refund
terms change.
