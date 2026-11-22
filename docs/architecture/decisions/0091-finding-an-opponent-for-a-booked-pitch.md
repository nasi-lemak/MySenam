# ADR 0091: A booked pitch can look for an opposing team, for adults only, with the booking always the booker's

- **Status:** current, decided 23 November 2026 by the team, the owner having delegated it. What captains see is
  [finding an opponent](../../features/matchmaking.md#finding-an-opponent).
- **Context:** a futsal or football side that has booked a pitch often has no one to play. Captains ask around on
  WhatsApp groups ("cari lawan"), passing phone numbers to strangers. Open games ([ADR 0016](0016-matchmaking-on-open-games.md))
  fill a booking with single players; they do not match one team against another, and a team of ten joining an open game
  one by one would be ten rows and ten shares. The question was whether to build a second engine (team accounts, rosters, a
  challenge ladder) or to reuse what open games already decided.
- **Decision:**
  - **Who lists.** The booker of a confirmed booking still to come, on a court of a team sport (the activity catalogue's
    `team` category: futsal, football, basketball, volleyball, netball, floorball, sepak takraw, cricket), with an account and
    declared 18 or over (their word, never verified), marks the booking *Looking for an opponent*: a team name they type, a
    level (the open games' four, or any) and an optional note. Not a booking for somebody they manage, not a class place,
    not an open game (and an open game is not opened on a listed booking). One row per booking.
  - **Who finds it.** Only declared adults, signed in, on *Find an opponent* on the Play page (by activity, area and date)
    or by the WhatsApp link the booker shares (`/play?opponent=ID`, which asks anybody signed out to sign in). Never anybody
    declared under 18 or who has not said, never the booker, never across a block either way: a block hides the listing and
    a request is refused in the same words as a listing that is not there.
  - **Request and accept.** Another captain (a declared adult, not the booker) asks with their own team's name; one row per
    captain per listing. The booker accepts one (every other request waiting is told it was taken) or declines one. Either
    side can withdraw before the booking starts; when the opposing team withdraws, the booking is listed again. Every change
    runs under the booking's row lock and then the listing's, so two acceptances at once make one match.
  - **Money.** The booker chooses when listing: *free to join* (no money moves) or *they pay half the court*, which on
    acceptance is the booking split two ways through the existing split ([payments and credit](../../features/payments-and-credit.md#splitting-the-cost-with-friends)),
    under its own rules and lock: the opposing captain pays half of what is left to pay, online, to the venue, towards the
    booker's booking. Where the splits' rules refuse (the venue takes no payment online, the booking is paid, held until
    paid, free, already split with friends), *they pay half* is refused, saying why, when listing, and again when accepting
    if the booking changed meanwhile. Withdrawing closes that split: a half already paid is owed back by the venue and the
    booking owes it again; a closed split is never opened again, so another team accepted later gets a share of its own and
    a payment still landing on the old one is owed back to its payer. Nothing else moves; the booking is the booker's in
    every case.
  - **The booker cancelling late** (decided the same day): it was the booker's choice, so the opposing captain gets their
    whole half back; what the venue keeps under its late terms comes out of the booker's own refund, up to what the booker
    paid (and where that is less, the venue keeps only that), through the cancellation's existing refund, credit-note and
    counter-owed paths. The venue cancelling gives both back what its rules give, as for any booking.
  - **After acceptance.** The two captains see each other's team name and first name and initial (`shortName`), never a
    phone number or email, and talk in a conversation of their own (message context `opponent_match`, adults who turned
    messaging on, as every context). A note is refused if it carries a phone number or an email (`contactDetail`, the
    messages' rule), and an open game's note now is too, in the same words, when a game is opened or its note changed;
    notes written before are left alone. Rosters of players are not part of it.
  - **Safety.** Blocks and reports are the players' own (`related` now includes a captain who asked a booker); blocking
    turns down a request still waiting; listing is limited to five bookings a day per account and asking to ten teams a day,
    besides the address limit on the routes.
- **Consequences:** no new money path, no new engine and no team accounts: a match is two captains on one booking. The
  split gains a closed state (`booking_splits.closed_at`, migration 0374) so a half no longer asked for takes no payment,
  and a booking may hold several splits over time, at most one open.
  The level is a word, not enforced. Emails go through the outbox like every player notice; their live delivery is the email
  integration's. Persistent [teams](../../features/tournaments.md#teams) are not chosen here: a captain types a name. What
  is left is in the [roadmap](../../roadmap/roadmap.md) and [known limitations](../../roadmap/known-limitations.md#finding-an-opponent).
