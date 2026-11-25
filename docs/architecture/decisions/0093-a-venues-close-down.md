# ADR 0093: A venue closes for good through an owner-run close-down that settles what customers hold with the existing paths

- **Status:** current, decided 25 November 2026 by the team, the owner having delegated it: option (a) of
  [DEC-03](../../audits/business-decisions-2026-11-06.md#dec-03-how-a-venue-leaves-and-what-happens-to-customers-credit), the
  recommended default (audit finding A5 = H8). Built in migration 0385. How it works for the platform owner, the venue and its
  customers is in [closing a venue for good](../../product/marketplace.md#closing-a-venue-for-good); the notice is in
  [messaging](../../integrations/messaging.md#a-venue-closing-for-good); the erasure change is in
  [privacy](../privacy.md#erasure-keeps-the-books); the routes are in [the HTTP API](../http-api.md). Builds on
  [ADR 0063](0063-a-suspended-venue-tells-its-customers-sells-nothing-new-and-an-overdue-one-can-be-given-time.md) (a suspension tells
  customers and sells nothing new), [ADR 0068](0068-money-hardening-credit-notes-are-not-cash-spent-is-money-paid-and-the-till-lists-every-payout.md)
  (money owed back at the counter) and [ADR 0057](0057-staff-lookups-masked-secrets-and-an-audit-trail-for-owner-decisions.md) (the
  owner's decisions in the activity log).
- **Context:** a venue was draft, live or suspended. Nothing settled what a venue that leaves owes its customers (bookings, stored
  credit, passes, memberships, tournament and league fees, refunds already owed); it kept being invoiced; and a customer holding credit
  there could never erase their account, because erasure refuses while credit is held. The owner could only suspend, which settles
  nothing. The restricted pilot ran on an operating policy instead (close by hand, keep stored value small).

## Decision

1. **Who.** The platform owner starts a close-down, on their own or at the venue's request. A venue's manager asks from the dashboard
   (*Venues & staff → Close-down*); the request is logged, the owners are emailed, and the venue shows *Asked to close* in the owner's
   list. A close-down has a **closing date** (`venues.closed_at`, the venue's last day open, by its own clock; today or later) and a
   reason its staff are told.
2. **From the start, nothing new is sold.** No booking (online, at the counter, by its API, a class or lesson, a waiting list's
   claim), sign-up, membership, pass, gift voucher, top-up or entry (tournament, league, ladder, team, a day's entry): one refusal,
   `VC_CLOSING`, with the venue and the date, in all four customer languages and, by its code, in the staff's
   (`src/lib/venue-closing.ts`, asked by `policyCheck`, `counterSaleRefusal`, the online sales and `entrantVenueRefusal`). The venue
   leaves every public list; its page stays, with a notice that it is closing on that date. **Bookings up to the closing date stand.**
   The renewal reminders (a weekly booking's, a pass's or membership's end) are not sent for it.
3. **Renewals and billing stop.** Memberships that renew themselves are stopped at the gateway when the close-down starts (the
   membership in force runs on, to be settled at the date); what a gateway will not stop is answered to the owner to stop there. No
   venue invoice is raised for a month that begins after the closing date; the month it closes in is invoiced as any month is (nothing
   is prorated, as before).
4. **Customers are told once**, by email (`venue_closing_notice`, urgent news, a service message and never marketing), in their own
   language: the date, that their bookings up to it stand, that bookings after it will be cancelled and refunded in full, that unused
   pass entries are refunded at the price paid for each, that a membership stops on the date with its unused whole months refunded,
   and that stored credit is refunded in money or, where it is valid at the business's other branches, stays valid there. An account
   declared under 18 is not written to, as in the venue's other notices.
5. **What the venue owes is listed by type**, read from the tables that hold it, never copied (`closeDownLines`): bookings after the
   date; stored credit; pass entries left; memberships running past the date; tournament and league fees paid for events after it;
   refunds already owed online and at the counter; the venue's unpaid invoices. The owner sees counts, amounts and who holds credit
   the venue owes; the venue's managers read the same list (not the front desk).
6. **Settled only with the existing paths; the platform never moves money itself.**
   - Bookings and classes after the date: cancelled by the venue as a closed day cancels them (`venueCancel` with the cause `closure`,
     `cancelClassAndTell`), refunded in full the way they were paid (`refundCancelled`, by the venue), the customer told as a venue's
     cancellation tells them.
   - Memberships: from the day after the date, voided with their unused **whole months counted from the closing date**
     (`voidMembership` with `giveBack: "unused"` and that date, the rule a manager's cancellation uses), owed back as that path owes
     it.
   - Passes: from the day after the date, voided with the entries left refunded at the price paid for each (`voidPass` with a refund,
     `oweBackPass`).
   - Refunds owed online: sent through the venue's gateway while its account is still connected and the gateway can refund
     (`refundOnline`); the rest stay under *Refunds owed*, refunded in the gateway and marked refunded by hand with a note, as today.
     Counter money owed back is handed back at the counter as it always is.
   - **Stored credit** (DEC-03 (a)): refunded in money by the venue or the owner, outside the app, and recorded per customer with how
     (a ledger line takes the balance to nothing, logged). Where credit is the business's and another branch is still open, it stays
     valid there and is **not owed**; where it is the install's (`MYSENAM_CREDIT_SCOPE=platform`) it is not the venue's at all.
   - Tournament and league fees, and the venue's invoices, are settled where they are kept (withdrawing entrants with a refund;
     *Billing*), then marked settled.
   Any line may be **marked settled with a reason** by the owner (settled outside the app, or nothing to do); the reason and who are
   kept (`venue_close_settled`) and logged.
7. **Marked closed** by the owner after the closing date, once every line is settled or marked settled: customers see a plain *This
   venue has closed* page and cannot book it; it is out of every list; its staff can still sign in and read its records, which are kept
   for the retention period as any venue's are. **A customer's erasure is no longer refused** for credit at it (where every venue
   sharing that credit is closed), nor for a pass or membership there (`src/lib/privacy.ts`).
8. **Called off, when started by mistake.** The owner may call a close-down off, with a reason, on or before the closing date and
   only while nothing of it has been settled or marked settled (what was cancelled, voided or refunded cannot be put back):
   `VC_CALL_OFF_SETTLED` or `VC_CALL_OFF_PASSED` otherwise, in all four languages. The closing state is cleared, so the venue sells
   again and is back in every list; each customer sent the closing notice is told once that it is staying open
   (`venue_staying_open_notice`) and its staff are told. Renewals the start stopped at the gateway are **not** restarted (a cancelled
   Stripe subscription cannot be revived, and no primitive starts one again for an existing member): they are listed for the owner,
   on the screen and in the activity log, to ask those members to renew. A manager's request may be taken back by them while no
   close-down has started.
9. **Logged.** Every step is in the staff activity log with its own label: `venue.close_requested`, `venue.closing_started`,
   `venue.closedown_settled`, `venue.closedown_marked`, `venue.credit_refunded`, `venue.closed`, `venue.closing_called_off`,
   `venue.close_request_withdrawn`, and the existing
   `booking.cancelled`, `class.cancelled`, `membership.voided` and `pass.voided` for each item settled.

## Consequences

- One more state on a venue (closing, then closed) read in one place each: selling (`venue-closing.ts`) and being open
  (`OPEN_TO_CUSTOMERS`).
- Settling uses the same functions, receipts, credit notes, counter payouts and refund lists as any cancellation, so the cash-up,
  the reports and *Refunds owed* show it as they show everything else.
- Customers' bookings after the date are cancelled only when the owner settles that line, so a close-down started early leaves them
  standing until then (they were told when it started).

## What was left open

- **Malaysian consumer law** (a notice period, refund timing, whether whole-month membership refunds suffice) is not settled in code:
  a question for a lawyer, recorded in [known limitations](../../roadmap/known-limitations.md#closing-a-venue-for-good).
- **Not automated:** withdrawing tournament and league entrants with their fees (settled from the tournament or league, then marked);
  a membership's days of a month already begun at the date (whole months only, as a manager's cancellation); a close-down cannot be
  called off once something is settled or after its date; renewals stopped are not restarted when it is called off; the customer
  notice is sent when the close-down starts and not swept again after a stop. Planned on the
  [roadmap](../../roadmap/roadmap.md).
- **Not verified against real services:** stopping a Stripe subscription and refunding through a gateway are tested against
  stand-ins only (`INTEGRATION_VERIFICATION_REQUIRED`); the email is the email integration.
