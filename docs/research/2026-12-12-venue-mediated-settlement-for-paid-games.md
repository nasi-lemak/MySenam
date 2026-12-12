# Settling a game's shares once the court is paid in full: a venue-mediated model

**Investigation, 12 December 2026.** Asked for by the owner's brief of 12 December 2026
(item 19). Nothing here is built, decided or a requirement: the restriction on paid shares for
a booking paid in full (B113) stays as it is until the owner approves a model and its
financial rules, and the payment providers' abilities it rests on are checked in their test
modes. What is built and true now is in [open games](../features/matchmaking.md#hosting-and-joining);
the deferral is in the [roadmap](../roadmap/roadmap.md).

Sources: this codebase (`src/lib/games.ts`, `src/lib/payments.ts`, `src/lib/gateways/`,
`src/lib/splits.ts`, `src/lib/counter-refunds.ts`) and its documents
([payment gateways](../integrations/payment-gateways.md), [choosing launch providers](../integrations/launch-providers.md),
read by that document from the providers' own pages on 24 October 2026). No provider was
contacted and no account was used for this; a provider's ability not shown by the code is
marked *unverified*.

## The problem as it stands

A host opens a game on their own booking and players pay a share **to the venue**, towards
that booking (`bookings.shares_paid`), each on a receipt of their own; the host pays only the
rest ([ADR 0016](../architecture/decisions/0016-matchmaking-on-open-games.md): no new money,
nothing between players, no wallet). Once the host has paid the whole court, a share has
nothing left to pay for: taking it would leave the venue holding more than the price, and the
only way to "settle" it would be the host collecting from the players. So, by the owner's
decision of 11 December 2026, a court paid in full takes no shares through the app
(`GAME_COURT_PAID`, `SHARE_COURT_PAID`); a share already paid follows the owed-back rule, and a
game may still be free to join. The booker's own private list of who owes them
([who owes you](../features/payments-and-credit.md#who-owes-you-your-own-list)) is not offered
on a game at all.

The cost of the restriction is real: a regular host who pays for the court up front (often
because the venue holds a booking only until it is paid) cannot then use the app to collect
the players' shares, and is left to collect cash or transfers themselves, outside the app.

## What any model must keep

From ADR 0006 (each venue's own merchant account), ADR 0016 and the brief's deferred list:

- Money is paid **to the venue** and refunded **by the venue**, on its own account: never
  held by the platform, never passed from one player to another, no group wallet, no
  settlement ledger of MySenam's.
- No cash-equivalent payout from a pass or stored credit, and nothing automatic that pays a
  host back without an approved rule.
- Every amount has a receipt or credit note, and what is owed back is visible to the venue
  (*Refunds owed*) and to the customer (their refund status) as today.
- A share never ends above the price ([ADR 0054](../architecture/decisions/0054-money-paid-never-above-price-and-no-silent-price.md)).

## What the providers in this codebase can do

| | Billplz | Stripe | At the counter |
| - | ------- | ------ | -------------- |
| Take a share | A bill per share, hosted page, signed callback (built) | A Checkout Session per share (built) | Staff mark it paid (built) |
| Give money back | **No refund API**: staff refund in Billplz's own tools (an FPX refund is a payout to the customer's bank) and mark it done (built as *refunds made by hand*) | Refund API, full or partial, with an idempotency key, and refund webhooks (built: `refund`, `refundStatus`, `verifyRefunds`) | Cash or transfer handed back, recorded as counter money owed (built) |
| Fees on a refund | Not returned (*unverified* beyond the October reading) | No refund fee; the original processing fee is not returned | None |
| Disputes | Through Billplz | `charge.dispute.*` events (built) | — |
| A page closing by itself | No: a bill stays payable until paid | 30 minutes to 24 hours (`pageExpiry`) | — |

So a refund that follows each share automatically is possible only on Stripe today; on
Billplz every share would mean a refund made by hand; at the counter, cash handed back.
HitPay, compared in the launch document, is not built.

## Models considered

### A. The venue refunds the host as each share arrives

A player pays their share to the venue as now. Once it settles, under the booking's lock, the
same amount is owed back to the host on the host's own payment (a credit note on the host's
receipt), and goes back the way the host paid: Stripe's refund API, a Billplz refund made by
hand, or counter money owed. The court's price and the venue's takings are unchanged: the host's
receipt is reduced, the player's receipt stands.

- **For it:** the money only ever moves between the venue and its own customers; it reuses the
  owed-back machinery already built for over-payments, cancellations and moves.
- **Against it:** two processing fees for one share's money, the refund's not returned; on
  Billplz, manual work for every share; a host who paid at the counter is handed cash back by
  staff each time; a host who paid with a pass or credit cannot be refunded in money (that
  would be a cash payout from a pass or credit), so would be excluded; a player's chargeback
  after the host was refunded leaves the venue short; a cancellation afterwards has to unwind
  both the shares and the host's refunds.

### B. The venue gives the host stored credit as each share arrives

As A, but the host's part comes back as the venue's [stored credit](../features/payments-and-credit.md#stored-credit),
never as money.

- **For it:** no gateway refund, no second fee, no manual Billplz work, instant; works whatever
  the host paid with (money in, credit out, never the reverse).
- **Against it:** the host gets credit at one venue, not their money; credit is the venue's
  liability with its own ownership and expiry rules; it reads, to a player, as paying the host
  in kind, which needs saying carefully.

### C. Collect the shares before the court is paid, rather than settling after

Today a booking the venue holds only until it is paid cannot open a game (*Pay for the court
first: this venue holds it only until it is paid*, `bookingRefusal` in `src/lib/games.ts`, as a
split refuses it), because a share could arrive after the booking was let go. That is the usual
way a court comes to be paid in full before its game fills. C would let such a booking open a
game while the venue's hold (or a deposit already paid) keeps it: players pay their shares
towards it as now, and the host pays the rest before the hold ends or the booking is let go.
Nothing is ever settled after the fact.

- **For it:** no refund to the host, no credit, no new settlement rule; it is the venue-direct
  model already built, applied before the court is paid. It needs no provider ability the code
  does not use.
- **Against it:** only at venues taking payment online; the host carries the risk that the game
  does not fill before the hold ends; a short hold leaves little time; a share arriving after the
  booking was let go is owed back to its player (the existing rule), which is a refund the venue
  makes; whether a deposit or a longer hold for a game is acceptable is the venue's policy.

### D. Keep the restriction (what is built)

Shares closed once the court is paid; the host collects outside the app, with their own
private list if they want one.

## Comparison

| | A: refund the host | B: credit the host | C: shares before payment | D: as now |
| - | ------------------ | ------------------ | ------------------------ | --------- |
| Money between players | None | None | None | Outside the app |
| Provider needs | Refund API for automatic (Stripe); by hand on Billplz | None | None beyond today | None |
| Fees | Two processing fees per share | One | One | One |
| Staff work | Billplz and counter refunds by hand | None | A late share's refund, as today | None |
| Host paid by pass or credit | Excluded | Works | Not applicable | — |
| Disputes | Venue exposed after refunding the host | Venue exposed, smaller | As today | As today |
| Tax documents | A credit note on the host's receipt per share | A credit note and a credit top-up per share | As today | As today |
| Change to the code | Settlement, refunds, reports, receipts | Settlement, credit, reports, receipts | Holds and games (a game on a held booking) | None |

## Open questions for the owner

1. **Which model, if any:** refund the host (A), credit the host (B), collect before payment
   (C), or keep the restriction (D)?
2. **Under C:** may a game open on a booking the venue holds until paid, and must the venue
   then hold it longer, or take a deposit, for a game to fill?
3. **Fees:** under A, who bears the second processing fee and the one not returned on a refund:
   the venue, the host (taken off their refund) or the player?
4. **Billplz venues:** offer A only where the venue's gateway refunds by API (Stripe), or accept
   a refund made by hand for every share?
5. **How the host paid:** are hosts who paid at the counter, with a pass, with credit or on a
   company account excluded (A), or credited (B)?
6. **When the host is paid back:** as each share settles, or after a waiting period against
   disputes? Who bears a player's chargeback once the host has been refunded?
7. **Cancellation:** if the booking is cancelled late after shares were paid and the host
   refunded, how is the venue's late fee shared between the host and the players?
8. **Tax:** a credit note on the host's receipt for each share, and the e-invoice treatment, to
   be reviewed by the venue's adviser; nothing here assumes it.
9. **Terms:** what the host agrees to when opening a game (refunds to the original method, or
   credit), and what players are told.
10. **Legal:** whether a venue refunding one customer because another paid raises any question
   of payment facilitation or e-money; a legal question, not settled here or in code.
11. **Verification before it could be switched on:** the provider checks in test mode (Stripe
    partial refunds and their webhooks; a Billplz sandbox refund), each passing against the real
    service, as for every payment row.

## Recommendation (not a decision)

If the restriction is to be eased, **C** first: it solves the common case (a host who pays only
because the venue holds a booking until paid) without any new financial rule, provider ability
or settlement. **A** on Stripe only would be the next step, once the fee, dispute and tax
questions above are answered. Until then **D** stands, with the private list of who owes the
booker, which never touches a game.
