# Group planning: one link for a group's game

How a group of friends settles a game on one shared link: a date poll anyone
with the link can vote in, the organiser's date, a court suggested from live
search, the booking made in the ordinary booking flow and shown to the group,
calendar entries, the existing game and split-payment pages, and restarting
on the same link when the booking falls through (*Save My Game*). This
document is authoritative for the plan link and what it shows; the booking,
the game and the money stay in their own documents, which it links to. Its
rows in feature status are the *Group plans* rows
([feature status](../product/feature-status.md#marketplace-and-discovery)).

Built for a casual WhatsApp group: nobody but the organiser signs in, there is
one link from first vote to the day played, and the link never books, pays or
names anybody.

## The journey

1. **Start.** A signed-in customer on a court search (`/search`, times view)
   chooses *Create a date poll*: the search's date and one more, with the
   search's activity, area, time window, length and headcount. The exact map
   pin, named participants and host mode stay out of the plan, as they stay out
   of a [shared search](discovery.md#sharing-a-search-with-friends). The plan
   is at `/plan/<token>`; *Share on WhatsApp* and *Copy link*, at the top of the
   plan above its dates, send it.
2. **Vote.** Anyone with the link votes for one date, without an account, and
   may change their vote from the same browser. Everybody sees the totals and
   their own vote (marked *Your vote*), never who voted. *Check current prices* shows, per date,
   the lowest whole-court price search returns now ([prices on a
   card](discovery.md#prices-on-a-card)); *Check live courts* opens the
   ordinary search for that date.
3. **Pick a date.** The organiser picks one date (*Pick this date*), which
   closes voting. A chosen date is never changed; a poll closed through the
   API with no date can still be given one.
4. **Suggest a court** (optional). *Find a court for this date* lists up to
   eight of the cheapest public, whole-court, timed results for that date,
   hours and length; *Suggest this to the group* saves one after the server
   checks it against live search again. Friends see the venue, court and time
   marked *suggested, not booked*. A suggestion holds nothing and can be
   replaced.
5. **Book.** *Book this court* opens the venue's ordinary booking flow with
   the date, court, start, length and headcount filled in (counted as come by a
   shared link, [where each booking came from](reporting.md#where-bookings-came-from)).
   Everything about price, holds, payment and the receipt is the booking's own.
6. **Show the group.** *Show the group my booking* links the organiser's
   booking to the plan. With a suggestion, only a booking on that court and
   start counts; without one (the organiser booked first), their one booking
   that day starting within the plan's hours and of its length, which then
   becomes the plan's court and time. Two such bookings are ambiguous and
   refused. The booking must be the organiser's own account's, confirmed, and
   not an unpaid online hold: paid, a deposit paid, or a counter-pay booking
   whose booking attempt finished. Friends then see *Booked* with the venue,
   court and time.
7. **Before the day.** Friends add it to a calendar (an `.ics` file or Google
   Calendar). A signed-in friend who can already see a game on the booking
   opens it (*Open group game*); the organiser can host one (*Organise game or
   invite friends*), which opens the ordinary game form for that booking,
   private and with no share. If the organiser has split the cost on My
   Booking and chooses to, *Pay your share* appears for everyone with the link.
8. **If it falls through** (*Save My Game*). When the booking no longer stands
   as the group was told (cancelled, deleted, moved to another court or time,
   another account's, or at a venue no longer public), friends see that it
   changed and to check with the organiser before travelling. The organiser can
   restart the same link on one of the plan's dates (the votes stay, labelled
   *original votes*), or ask the group to vote on two or three new dates. Then
   steps 4 to 7 again, the plan saying a replacement is being arranged until
   the new booking is shown. Nothing about the old booking, its refund, its
   game or its payments changes.

The organiser's controls sit apart, under *Only you see this*, and are drawn
only for the organiser's own session; every one of them is also refused by the
server to anybody else.

## What the link shows, and what it never does

Anyone with the link sees: the activity, broad area, time window, headcount,
dates and vote totals; once shown, the venue's public name and address, the
court and the time, and whether it is booked. Never the organiser's name or
contact, a voter, a player, the booking code, its price or payment status, or
a game's identifier.

- **Votes** are kept as a key derived from a random first-party, HTTP-only
  browser cookie and the plan, never the cookie itself; the plan shows totals
  and the browser's own choice only.
- **The booking** is linked by its row, not by a code or phone number; the
  plan answers *booked*, *changed* or nothing. Managing it, paying for it and
  its refunds stay on [My Booking](booking.md#my-booking-drawn-on-the-server), reached from
  the plan by the organiser only (`/api/plans/:id/payment`).
- **A game** opens from the plan only for a signed-in viewer who could already
  see it ([open games](matchmaking.md#hosting-and-joining)); blocks are
  respected, and the plan never invites anybody, adds a voter to a game or
  unlocks a private game. Being found or invited stays opt-in for declared
  adults (ADR [0016](../architecture/decisions/0016-matchmaking-on-open-games.md)).
- **Pay your share** is the booking's existing friends' split
  ([splitting the cost](payments-and-credit.md#splitting-the-cost-with-friends)), never an
  opponent's half or a game's share, and appears only after the organiser
  turns it on for that split and that round of the plan. Its page shows the
  organiser's first name, the session and the share, and each friend pays the
  venue directly. Turning it off takes it off the plan; a copy of the split's
  own link already sent keeps working, as it would had the organiser pasted it
  into the chat. The plan never creates, changes or settles a split.
- **Calendar entries** carry the venue and court, the start and end in UTC
  (written from the venue's own time zone) and the venue's address: no
  booking code, price, plan link or participant. They are snapshots; one
  event id per plan with a sequence that rises on each restart, so a calendar
  that re-imports it replaces the old one, but nothing updates an entry by
  itself.

## Following a plan by email

A signed-in friend or the organiser whose email is confirmed may choose *Email
me updates* on the plan. An email goes when the date is picked, a booking is
shown, the booking stops standing, or the plan is restarted; not for votes,
suggestions or payment sharing. Changes between two sweeps make one email.
Each is a generic message in the account's language, through the ordinary
outbox and its daily limits per recipient, linking to `/my-plans` (sign-in
required): no plan link, venue, booking or person is in it. Before sending, the
outbox checks again that the account still follows, its email is still
confirmed, the plan has not expired and has not changed again. *Stop email
updates*, on the plan or on `/my-plans`, ends it. An account follows at most
20 live plans and a plan has at most 100 followers. Voting never subscribes
anybody, and nothing is ever sent to someone who did not choose it.

`/my-plans` lists the plans the account organises (the way back to a link the
organiser lost) and the ones it follows.

## Rules and limits

| Rule | Value |
| --- | --- |
| Dates | Two or three different dates, today to 90 days ahead, not already past at the end of the time window; the poll on a search starts with two |
| How long a plan lasts | A week after it is made, or until the day after its last date if later; a fresh poll extends it the same way from its new dates. Then the plan, its ballots, followers and link to the booking are deleted |
| Ballots | At most 50 browsers per plan; a browser that voted can always change its vote |
| Rate limits | Votes 30 per 10 minutes per address; each organiser action and following 10 an hour per account; *Pay your share* follows the split-share limit |
| Revisions | Every change carries the plan's revision; a page left open across a restart is refused and asked to refresh |
| Courts suggested or shown | Public, listed venues only; whole courts sold by time (no shared-places resource, game-sold lane or lane given on arrival, nothing needing a sign-off); on a venue's own storefront, only its venues |

## Code

`src/lib/group-plans.ts` (the plan, ballots, the date, expiry),
`src/lib/group-plan-court.ts` (suggestion and what the plan shows),
`src/lib/group-plan-booking.ts` (showing a booking; when it still stands),
`src/lib/group-plan-calendar.ts`, `src/lib/group-plan-recovery.ts`,
`src/lib/group-plan-payment-share.ts`, `src/lib/group-plan-notices.ts`;
`src/app/plan/[id]/page.tsx` and `src/components/GroupPlanPanel.tsx`,
`src/app/my-plans/page.tsx`, `src/components/CreateGroupPlan.tsx`,
`src/components/PlanFollow.tsx`; routes under `/api/plans` ([HTTP
API](../architecture/http-api.md)). Data: `group_plans` and its ballots,
poll history, payment-share consent and followers (migrations 0416 to 0423);
what is kept and for how long is in [privacy](../architecture/privacy.md#date-polls).

## Tests

`tests/group-plans.test.ts` (the whole journey through the routes on the
database: polls, dates, suggestions, showing a booking with and without a
suggestion, calendar, game and payment handoffs, payment sharing, restarts and
fresh polls, expiry and ballots, following and its emails);
`tests/components/group-plan-panel.test.tsx` (what a friend and the organiser
see in each state). Not run in a real browser.

## Known limitations

Ballots are per browser, so one person can vote from several browsers; the
totals are a show of hands, and the organiser decides
([known limitations](../roadmap/known-limitations.md#booking-and-availability-b),
`B-NEW-plans-1`). A booking moved by the venue to a court or time that the
plan cannot suggest (the slot is taken by that very booking) is shown again
only after a restart, through *Show the group my booking* with no suggestion.
Live email delivery is unverified ([email transports](../integrations/messaging.md#email-transports)).
