# Competitor research for the redesign: where others cut friction, and what MySenam should and should not copy

Retrieved **10 December 2026** with web search and fetches from the investigation VM. This **adds to** the dated go-to-market
research (`docs/research/go-to-market/global-competitors.md` and `malaysian-competitors.md`, 18 October 2026). Those files
cover **prices, who holds the money, messaging costs and claimed scale**. They are not repeated here. This file covers
**player and operator friction**: booking flow, open matches, levels, wallets, waitlists, discovery and community. It also
covers the platforms those files left out: Mindbody, ClassPass, OpenSports, MATCHi and SportyHQ.

Labels follow the research convention:

- **VERIFIED**: read on the vendor's own page or help centre today.
- **REPORTED**: from a search summary, an app-store listing, a third party, or a vendor page I could not open in full.
- **UNVERIFIED**: I could not check it. Do not rely on it.

Several vendor help centres refused automated fetches (HTTP 403): Playtomic's player and manager help, and ClassPass. For
those platforms the findings rest on search summaries of the vendors' own help articles, so they are labelled REPORTED. No
app was installed and no account was created. Nothing here comes from using a competitor's product.

## Summary table

| Platform | Where it removes friction | Where it confuses | What MySenam already does better | Conventions Malaysian customers will expect | Not appropriate for MySenam |
| -------- | ------------------------- | ----------------- | -------------------------------- | ------------------------------------------- | --------------------------- |
| **Playtomic** (padel-first marketplace and club SaaS; already live in KL per the October research) | Open matches with a level range. Split payment at booking: each player pays a share. A club wallet. One app for finding a club, booking and joining a match | Opaque level algorithm with "reliability". Friendly and competitive matches behave differently. The booker is charged for unpaid shares 2 h after the match. Club wallets only work at one club and cannot part-pay. The Playtomic Wallet was withdrawn | Shares go to the venue and joining books no court or money (ADR 0016). Ratings are a published function of a ledger, never learned (ADR 0031). No commission (ADR 0006). Credit is owned per venue and stated as such on the account page | A visible level next to each player in a game. "Join" from a list of open games. Paying your share up front | A hidden, learned level algorithm. Auto-charging the host for others' unpaid shares. A platform service fee on bookings |
| **CourtReserve** (US club SaaS) | Court waitlist: the first in line gets an email with a time-limited booking link, then the next. Event waitlists notify everyone at once. Matchmaker by skill and availability. Ladders and leagues. Kiosk check-in | Push notifications are a **paid add-on**. A waitlist place "does not guarantee a court". Two different waitlist rules (courts vs events) | Waitlist offers held as a claim on the court, with the venue's window and never past the start (feature status rows 112, 127). Email included. Ladders, box leagues and team leagues on one rules engine | A waitlist that actually holds the place for a few minutes | Charging for notifications |
| **Mindbody / Mindbody app** (fitness and wellness) | Consumer app with "Deals" for intro offers. Automatic waitlist notification. A client who buys an intro offer is auto-saved as a favourite. Ratings and reviews | Marketplace fees "may apply depending on how the booking occurs", and the exact terms are not on the marketplace page. Requires Mindbody card processing to list | No commission on any booking. No requirement to use our processor. Every price published | **Intro offers** for gyms and studios (first class free or a discount). **Favourite studios** | Commission on new clients. Dynamic (demand) pricing, which MySenam rejects deliberately (known limitations, *Deliberately unsupported*). Forcing a processor |
| **ClassPass** (credit marketplace for classes; present in KL) | One credit balance across many studios. Booking in a few taps. Fixed cancellation window (12 h) shown up front. Credits roll over up to a cap | Credit prices vary by studio and time. Late-cancel and no-show **fees** differ by region and studio. Credits are forfeited on cancelling the plan | Venues keep their own prices and customers. Credit is in ringgit and per venue, so nothing is forfeited by a plan change | A clear cancellation cut-off on every booking (MySenam already shows one) | A cross-venue credit currency: MySenam holds no customer money (ADR 0006/0007). Opaque fees |
| **OpenSports** (organisers of pickup and drop-in games) | Automatic waitlist with automatic refunds before a refund deadline. Pay to hold a place, which cuts no-shows. Bulk recurring events. Memberships and punch cards with a discount on drop-ins. Invitations by skill, availability and tags | Mostly vendor claims; no independent evidence found | Open games are tied to real court bookings at a listed venue. Minors are protected (opt-in, adults only, groups by agreement) | **Recurring weekly sessions** run by an organiser, paid in advance | Inviting strangers by personal attributes without their opt-in (MySenam's opt-in rule is better) |
| **MATCHi** (Swedish racket-club booking; padel, tennis, badminton, pickleball, squash) | Filter by sport, date, time and court type. Invite friends. Several payment methods | App-store reviews complain about support and payment glitches. Split payment was still on its roadmap per one review | Split costs exist (`SplitCost.tsx`). Four languages. Counter payment is first-class | — | — |
| **SportyHQ** (club management: ladders, bookings, memberships, websites) | Ladders and friendly competition used as the retention loop. Modular pricing for small clubs | Pricing only from third parties: USD 10–25 a month per module, 2.9% + 30¢ on payments | No per-module pricing ("every feature included"). Ladders are already built | Ladders as the reason to come back every week | Module-gated features |
| **Courtsite** (Malaysia) | — | Its business FAQ still says "badminton only" and "no mobile app yet". This contradicts the 2023–24 press (27 sports, a PWA), so the FAQ appears stale | Published prices. No commission (the October research recorded Courtsite's transaction fees) | Add-to-home-screen web app (a PWA) instead of an app-store download. Vouchers from corporates and brands | — |
| **AFA** (Malaysia; backed by the Ministry of Youth and Sports and ISN) | Create an activity, RSVPs, team grouping and **split venue fees in the app**. Loyalty points and partner deals | Feature news is mostly from 2023; nothing from 2026 was found | No points economy. Clear opt-in for strangers | Group RSVPs and split fees for a weekly game | Loyalty points as an engagement loop (see below) |
| **Reclub** (pickleball community; many Malaysian clubs) | Club pages and events. DUPR rating sync for tournaments (Johor and Selangor events in 2026) | Rating gating depends on an external rating (DUPR) | Ratings computed locally from a published ledger | **DUPR** for pickleball tournaments | Making a third-party rating mandatory |
| **Book & Go** (KL pickleball; e.g. Pickle Park) | Open play with skill grouping, waitlists and automatic court rotation. Branded apps with loyalty rewards | Vendor marketing only | — | Court rotation for open play sessions | — |

## Sources (retrieved 10 December 2026)

### Playtomic (REPORTED)

Search summaries of the vendor's own help centre; direct fetch refused with 403.

- [How the Playtomic level system works](https://playerhelp.playtomic.com/hc/en-gb/articles/43310980754193-How-the-Playtomic-level-system-works):
  - only competitive matches change the level;
  - "reliability" governs how far a level moves;
  - manager-created open matches are always competitive.
- [The Playtomic Levels: ups and downs](https://playerhelp.playtomic.com/hc/en-gb/articles/19831827459345-The-Playtomic-Levels-ups-downs).
- [What is the 10-Match Challenge](https://playerhelp.playtomic.com/hc/en-gb/articles/42759192068369-What-is-the-10-Match-Challenge-and-how-does-it-work).
- [Club Wallet](https://playerhelp.playtomic.com/hc/en-gb/articles/19831817632273):
  - usable only at the issuing club;
  - no partial payment.
- [How to split the payment of a reservation](https://playerhelp.playtomic.com/hc/en-gb/articles/19832089052561-How-to-split-the-payment-of-a-reservation):
  - if others do not pay, the booker is charged 2 h after the reservation ends.
- [Payment Methods in Playtomic](https://playerhelp.playtomic.com/hc/en-gb/articles/19831969439761-Payment-Methods-in-Playtomic):
  - Playtomic Wallet top-ups are no longer available.
- [Base Pickle & Padel Club, Petaling Jaya](https://playtomic.com/pt/clubs/base-pickle-padel-club): a Malaysian club listing on Playtomic.

### CourtReserve

- [Court Waitlisting](https://help.courtreserve.com/en/articles/7235129-court-waitlisting) (REPORTED via search summary):
  - the first person is emailed and has N minutes to book, then the next;
  - "notify all at once" is marked coming soon;
  - 25 names per slot.
- [Event waitlists](https://intercom.help/courtreserve/en/articles/6601471-event-waitlists) (REPORTED): everybody is notified at once.
- [Push notifications](https://intercom.help/courtreserve/en/articles/7250851-push-notifications) (REPORTED): a paid add-on.
- [Features](https://courtreserve.com/features/) (VERIFIED, fetched):
  - waitlists that fill cancellations;
  - Player Match-Maker;
  - ladders and leagues;
  - kiosk check-in;
  - add-ons, including a branded app, access control and Reserve with Google.

### Mindbody

- [Marketplace](https://mindbodyonline.com/business/marketplace) (VERIFIED, fetched):
  - listing is for software customers and needs Mindbody card processing;
  - "certain fees or commissions may apply";
  - promoted intro offers are pay-on-purchase;
  - a buyer auto-favourites the studio;
  - 1–5 star reviews;
  - dynamic pricing;
  - daily payouts.
- [Mindbody app for business](https://www.mindbodyonline.com/business/mindbody-app) (REPORTED via search summary):
  - automatic waitlist notifications;
  - "Deals".
- A Mindbody pricing page reportedly states a 20% fee capped at USD 30 on a new client's first purchase. **UNVERIFIED**: it is
  not on the marketplace page I could read.

### ClassPass

Direct fetch refused with 403.

- [Cancellation policy](https://help.classpass.com/hc/en-us/articles/207942743) (REPORTED):
  - 12 h free cancellation;
  - late-cancel and missed fees by region.
- [ClassPass, Kuala Lumpur](https://classpass.com/locations/kuala-lumpur) and
  [RinggitPlus: ClassPass now in KL](https://ringgitplus.com/en/blog/lifestyle/classpass-is-now-available-in-kuala-lumpur.html)
  (REPORTED): present in Klang Valley. No 2026 city list was found.

### OpenSports (REPORTED: vendor marketing via search)

- [Badminton drop-in on OpenSports](https://opensports.ca/blog/run-your-badminton-facilityclubs-drop-in-play-on-opensports).
- [Memberships guide](https://opensports.ca/blog/guide-to-setting-up-pickup-sports-memberships-on-opensports).
- [Moving from Meetup](https://opensports.ca/blog/thinking-of-moving-your-meetup-group-to-opensports).

### MATCHi

- [App Store listing](https://apps.apple.com/gb/app/matchi/id720782039) (REPORTED):
  - sports covered;
  - filters;
  - mixed reviews.
- No Malaysian presence was found: **UNVERIFIED either way**.

### SportyHQ

- [TrustRadius pricing](https://www.trustradius.com/products/sportyhq/pricing) (REPORTED, third party).
- [asrc.co.uk sportyHQ facilities](https://asrc.co.uk/solutions/facilities-and-clubs) (REPORTED).

### Malaysian platforms

- **Courtsite:** [business FAQ](https://business.courtsite.my/support/faq) (VERIFIED, fetched, undated): "Currently Courtsite
  does not have a mobile app", and badminton only. The press says otherwise:
  [Business Today 2023](https://www.businesstoday.com.my/2023/01/10/courtsite-helps-malaysians-book-sports-facilities-for-27-sports-with-just-one-web-app/)
  (27 sports, a PWA). Treat the FAQ as stale.
- **AFA:**
  - [App Store, "AFA: Meet People, Play Sports"](https://apps.apple.com/us/app/id1526420132) (REPORTED: activities, RSVPs,
    team grouping, split fees);
  - [Vulcan Post](https://vulcanpost.com/820409/afa-superapp-malaysia-sports-community-venue-booking-app) (REPORTED: loyalty
    points and rewards);
  - [Business Today, Nov 2025](https://www.businesstoday.com.my/2025/11/27/afa-claims-second-place-at-ai-youth-festa-2025/).
- **Reclub:** player and club pages on [reclub.co](https://reclub.co/players/@eric-chua-929) (REPORTED via search). Klang
  Valley pickleball clubs and 2026 tournaments ask for a DUPR sync.
- **Book & Go:** [pickleball page](https://bookandgo.app/en/pickleball) (REPORTED: open play, skill grouping, waitlists,
  court rotation, loyalty).

## What to take, and what to reject

### Take (all fit MySenam's rules and its low marketplace density)

1. **A waitlist offer that holds the place, told by email and WhatsApp.** MySenam already holds the place. The gap is that
   customers rarely meet it: they see the waitlist only when they press on a fully taken time. CourtReserve and OpenSports
   lead with it.
2. **Intro offers for gyms and studios.** This is the convention set by Mindbody and ClassPass. MySenam can do it today with
   a concession or a promo code. A "first visit" offer type would make it visible on the venue page.
3. **Favourite venues, or a derived "your venues".** Mindbody auto-favourites on a first purchase. MySenam can derive the
   list from booking history with no new table (roadmap row PROPOSED).
4. **Recurring organiser sessions with payment up front.** These are OpenSports' and AFA's core loop. MySenam has weekly
   games and groups; make them the default thing a host creates.
5. **A PWA installed from a QR poster.** Courtsite chose a web app that installs to the home screen. MySenam has a PWA and a
   bilingual venue poster: make the poster carry "install" as well as "book".
6. **A visible level on open games.** Already built. Keep levels self-declared and the published rating ledger (ADR 0031)
   rather than a learned algorithm.

### Reject

- **Loyalty points and streaks:**
  - They are engagement loops that pay people to book.
  - With bookings by phone number and no proof that two numbers are two people, they reward gaming the system. This is the
    same reasoning that made referral credit deliberately unsupported.
- **Auto-charging a host for players who did not pay:** it moves money MySenam does not hold, against ADR 0006 and 0016.
- **Dynamic pricing:** deliberately unsupported.
- **Platform commission or new-client fees:**
  - "No commission" is MySenam's clearest difference from Courtsite, AFA and Mindbody.
- **A cross-venue credit currency:** MySenam holds no customer money (ADR 0006/0007).
- **Learned rankings and opaque level algorithms:** against ADR 0016 and ADR 0031.
- **Paid notifications:** charging for push or SMS waitlist alerts cripples the one mechanism that fills empty courts.

## Gaps in this research

- No competitor app was used hands-on, so booking-flow step counts for competitors are **UNVERIFIED**.
- Local prices were not re-checked: the October figures stand as dated.
- Playtomic's and ClassPass's help pages could not be fetched directly.
- No customer interviews: as in October, there is no customer evidence.
