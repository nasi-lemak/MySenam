# Known limitations and gaps

Authoritative list of what is known to be wrong, missing or unverified, kept
apart from what works ([feature status](../product/feature-status.md)) and
from ideas ([roadmap](roadmap.md)). First recorded by the
[documentation audit](../audits/documentation-2026-10-22.md) of October 2026. The numbered
defects it found (S1–S8, B1–B8, M1–M11) have since been fixed, each with a
test. So have those found since (S9–S11, B9–B16, M12–M15); every fixed one is under [fixed since the audit](#fixed-since-the-audit).
Reconciled against the code and tests on 24 October 2026. The
[business-process audit](../audits/findings-register-2026-11-06.md) of 6 November
2026 found 140 more; the 77 fixed are under [fixed since the audit](#fixed-since-the-audit)
(cited *audit A1* and so on, never as S, B or M numbers) and the rest, with what the fixes
left, are under [its open items](#business-process-audit-6-november-2026-open-items).

[What the launch depends on](#what-the-launch-depends-on) sorts what is open
by whether it affects the first launch, and gives each consequential item an
action for the owner or a decision to make. The sections after it hold the
detail.

Priorities:

- **P0** — critical security, data-integrity or financial-correctness issue.
- **P1** — required for a reliable production launch.
- **P2** — important for broader adoption or operational efficiency.
- **P3** — optional enhancement.

## What the launch depends on

The first launch is taken to be one Malaysian install in marketplace mode
with a few pilot venues, whose customers pay at the counter or online through
each venue's own Billplz account, with no fee charged to venues until the owner
sets a price
([launch providers](../integrations/launch-providers.md#launch-stack-and-what-is-still-to-decide),
[pricing](../business/pricing.md#free-trials-and-pilot-offers)). A Singapore
install is a later launch of its own; for it, Stripe moves into the first
table. No P0 is open.

### Blockers for any launch

Each must be done, or its risk accepted by the owner and recorded here,
before the first real customer. The rest of the
[launch checklist](../operations/deployment.md#before-going-live-what-only-a-live-account-can-prove)
(secrets, the scheduler's heartbeat, monitoring, a real venue end to end)
applies too; these are the items where something is missing today.

| Blocker | Why it matters | Owner action |
| ------- | -------------- | ------------ |
| Email delivery is proven to one inbox, not yet production access ([integrations](#integrations-awaiting-live-verification-or-a-partner)) | Booking confirmations, password resets and every game, tournament and league message go by email. On 10 November 2026 the owner confirmed the sign-up, reset and cancellation messages in the approved recipient's inbox, with DMARC, DKIM and SPF passing and aligned with `mysenam.com` ([SES checklist](../operations/email-ses-checklist.md#a-read-the-messages-already-sent-to-the-approved-recipient)); a sandboxed SES account delivers only to verified addresses, and the key cannot read whether this one is | Confirm production access in the SES console (Account dashboard), set `MAIL_DELIVERY_VERIFIED` on the install and restart |
| Off-site backups proven on a real test bucket; no production copy yet ([backup and restore](#production-readiness)) | Without an off-site copy, losing the server loses every booking and balance | On 13 November 2026 `npm run verify-offsite -- --go` passed against a real Backblaze B2 test bucket (US East) with synthetic data, except that the test bucket's own upload key could hide a file (its rights are wider than production's; [readiness](../operations/pilot-readiness-2026-11-07.md#update-16-november-2026)). The production buckets and keys exist (upload keys `writeFiles` only, checked). Backups may be held abroad (the owner, 24 October 2026). Still to do: the first copy from the production server, a restore drill from it on the owner's computer, and the transfer steps in [privacy](../architecture/privacy.md#backups-held-abroad) recorded |
| `/terms` and `/privacy` are unreviewed drafts ([gaps](#gaps-in-verification-and-documentation)) | Legal exposure from the first customer | The owner decided on 12 November 2026 to start the restricted pilot without a lawyer's review, accepting this risk, and to revisit it once the pilot shows it can pay; the pages stay drafts and nothing in them is treated as reviewed. Set `OPERATOR_NAME` and `OPERATOR_EMAIL`; a Malaysian lawyer reviews both and their translations before a wider launch |
| The breach-notification rules are not confirmed, and nobody is named to lead an incident ([gaps](#gaps-in-verification-and-documentation)) | A breach could be reported late, or to the wrong party | A lawyer confirms the Malaysian rules in [incident response](../operations/incident-response.md#a-suspected-breach-of-personal-data); the owner names the incident lead |
| Customer pages, messages and invoices in Malay, Chinese and Tamil, and the staff dashboard in Malay and Chinese, are machine-assisted, partly never reviewed by a native speaker ([languages](#languages)) | The launch promises all four languages (the owner, 24 October 2026): a wrong phrase in a booking, refund or invoice misleads the customer who relies on it | A native speaker of each reviews what [languages](#languages) lists, Tamil first; or the owner accepts the risk for a language here |
| The operating company and where the data is hosted are not decided ([launch providers](../integrations/launch-providers.md#operating-company-and-jurisdictions)) | The privacy notice, the provider contracts and the gateway accounts all name them | The owner decides the entity, its tax registration and the hosting country, and has them written into the privacy notice and venue agreement |

### Blockers only where a feature is switched on

None of these stops a launch that leaves the feature off. Each must be done
before the feature is used with real customers.

| Feature, and what switches it on | What must happen first | Owner action |
| -------------------------------- | ---------------------- | ------------ |
| Game payment deadlines, withdrawal cutoff and replacement-funded refunds (`GAME_SHARE_DEADLINES_READY`, `REPLACEMENT_REFUND_READY`, both false in code) | M34 fixed; what the [audit](../audits/commercial-readiness-2026-12-18.md#activation-blockers) lists for each; checked on PostgreSQL as well as PGlite | Approve the late-withdrawal terms before any refund rule but the full refund before the start |
| Bounded recruitment holds (readiness switches remain false) | Verify the [staged checkout and release lifecycle](../features/group-planning.md#recruitment-checkout-conversion-staged-not-enabled) on both database modes, separate-connection races, current quote and policy/waiver handling, staged late/duplicate/deposit payment and refund paths, evidence-pending reconciliation, one-time gateway-open retry and fully refundable return-page treatment (including real gateways, concurrent page creation, counter settlement and chargebacks), staged authenticated routes, queue quotas, shared throttling, current terms and staged private organiser/manager browser flows, countdowns, stale decision fencing, native-language and accessibility review; operator pause and active-grant drain with independent connections and mixed-version processes, staged owner-only notification delivery, stale retry suppression, outbox races and private My Plans UX | Keep inactive until reviewed and verified; no guaranteed collection of friends' shares or new platform payout |
| Online payment at a Malaysian venue: the venue connects Billplz | The Billplz check: a sandbox bill paid by FPX and by card, a tampered callback refused, an expired hold's bill expiring. Refunds are by hand (accepted for a small launch, [launch providers](../integrations/launch-providers.md#launch-stack-and-what-is-still-to-decide)) | Pass the check before the first venue takes money online; until then venues take payment at the counter |
| Stripe: a Singapore install, membership renewals, or the platform's own invoices through Stripe | The Stripe test-mode check: checkout, webhook, refunds, a dispute, a renewal. Refund reconciliation is tested against a stand-in only ([money](#money-m)) | Pass the check before switching any of them on. A venue's suspension also pauses its members' subscriptions at Stripe (`pause_collection`, [audit A4](#business-process-audit-6-november-2026-open-items)); that call is tested against a stand-in only and needs the key's *Subscriptions: write* |
| Charging venues a fee: `MYSENAM_VENUE_FEE`, plan tiers, or a venue's own fee | The price decided, and the pilot's size and the two claims on `/pricing` ("no setup fee; month to month, stop any time") decided on 23 November 2026 ([pricing](../business/pricing.md#open-decisions)). The platform's invoices need a verified gateway | The owner saves the tiers and the pilot's free months in production |
| Phone checks by WhatsApp or SMS: `WHATSAPP_TOKEN`, `SMS_TWILIO_ACCOUNT_SID` or `SMS_HTTP_URL` | A live send; every WhatsApp template approved by Meta word for word; in Malaysia, a registered SMS sender | Pass the phone check. Without phone checks, numbers are taken as given (a decision below). The `mysenam_waitlist_offer` template gained a parameter (the offer's minutes) and must be resubmitted to Meta ([audit B13](#business-process-audit-6-november-2026-open-items)) |
| Money kept from a hire deposit: a venue deducts from one | The venue's tax adviser's review recorded under *Tax*; until then every amount kept is marked provisional ([money](#money-m)) | Each venue's manager records it before the first real deduction; the owner tells pilot venues so |
| E-invoicing: `MYINVOIS_CLIENT_ID` | The MyInvois sandbox check with the venue's own TIN and certificate | Only for venues that must e-invoice, and for the platform if it must. Not for a venue that sells stored credit or vouchers until its adviser has answered what a consolidated e-invoice does with them ([audit C2](#business-process-audit-6-november-2026-open-items)) |
| Google sign-in: `GOOGLE_CLIENT_ID` | The redirect URI registered | Register it before switching on |
| Youth messaging: `YOUTH_MESSAGING_LAUNCH_APPROVED=yes` (off in production without it) | The written advice, the venue-agreement terms, a safeguarding policy and trained safeguarding contacts of the [launch gate](../operations/legal-review-youth-messaging.md#launch-gate); the questions are under [pending legal verification](#youth-messaging-pending-legal-verification) | Take [the checklist](../operations/legal-review-youth-messaging.md) to a Malaysian lawyer and a child-safeguarding professional; set the variable only afterwards, deliberately |
| Photos in a bucket: `PHOTOS_S3_BUCKET` | A photo uploaded and served from the real bucket | Needed before running more than one instance |
| More than one app instance | Not measured; shared rate limits, one secret and a photo bucket are needed ([production readiness](#production-readiness)) | Re-run the benchmark on the production set-up before scaling out |
| A tournament under a governing body's rules | Sport templates are club practice ([tournaments](#booking-and-availability-b)) | The organiser checks and sets the rules before the draw |

### Decisions the owner has to make

Consequential limitations with no fix planned for the launch. The code's
present behaviour stands until the owner decides; each row gives a
recommendation, not a decision. A decision is recorded by changing the row to
*accepted* (with the date) or by moving the work into the
[roadmap](roadmap.md).

| Limitation | What happens today | Recommendation |
| ---------- | ------------------ | -------------- |
| Renewing a weekly booking at the counter ([renewing a weekly booking](#renewing-a-weekly-booking)) | **Decided 22 November 2026** (the owner leaving it to the team): the front desk renews a series a customer account booked as that account's own weekly booking, no manager needed, the customer emailed that the desk renewed it and the activity log naming who did; a walk-in's series keeps the counter's rule (a manager's assisted booking with a reason for more than one week) | Accepted as decided ([booking](../features/booking.md#renewing-a-weekly-booking)) |
| An entry resource used when nobody is on the counter need not be *unmanned* ([activities](#activities)) | A member or pass holder lets themself in on a gym floor taking entries outside the staffed times, by the check-in page or the venue's door, once inducted (ADR 0090); a booking's door code also asks that the resource is unmanned | Ask it of entries too, so a venue marks the resources it lets people use alone; the team did not change it unasked |
| Email bounces are not read back ([operations and security](#operations-and-security-s)) | *Sent* means the mail server took it; a venue's own cancellations and moves stay under *Needs attention* until staff know the customer heard | Accept; the owner looks at bounces in the provider's dashboard each week |
| Where the other player's point is, for sessions proposed between two players (S64, [Make It Happen](#make-it-happen-and-fill-my-empty-courts)) | A player with proposals on who moves their own point and travel distance and reloads the page can narrow down where another opted-in adult's point is to about a kilometre square, in some tens of tries | Count a point or travel distance set while proposals are on from the next day, and limit how often it changes; or pair on the area alone |

### Accepted

Decided, with the reason recorded where they are described:
[deliberately unsupported](#deliberately-unsupported) (including one country
per install); no
CSRF token, by design ([security](../architecture/security.md#requests-from-another-site));
continuous integration deferred for cost (the owner, October 2026): no paid CI,
each release checked by hand and its record kept in
[release records](../development/testing.md#release-records), which is what
the commit to be launched is judged by;
Billplz refunds by hand for a small Malaysian launch
([launch providers](../integrations/launch-providers.md#launch-stack-and-what-is-still-to-decide));
negative stored credit after a chargeback, reported apart (M14);
the booking defaults put for review (the owner, 25 October 2026): minimum
separation between neighbours no longer adds up while setup and cleaning
time does ([booking time model](../architecture/booking-time-model.md)),
eight places per booking unless the venue allows more, up to every place,
and first lessons and registrations applied for online and approved remotely
([activities](../features/activities.md#registering-online-for-approval));
the launch promises customers English, Malay, simplified Chinese and Tamil
(the owner, 24 October 2026), and the staff dashboard English, Malay and
Chinese, not Tamil (the owner, 24 October 2026; [languages](#languages));
off-site backups may be held abroad (the owner, 24 October 2026), once the
transfer steps in [privacy](../architecture/privacy.md#backups-held-abroad)
are done; and the approval workflow's rules (the owner, 26 October 2026):
approval is eligibility, not payment, and a booking made on it follows the
venue's payment policy; no unmanned access without the sign-off it needs,
whoever made the booking, a manager's override and staff-supervised
attendance included; a safety approval needs a manager, a coach named for it
or front desk delegated by name; applications kept by purpose, with 90 days
for documents and 365 for closed records as provisional defaults subject to
legal review; supporting documents may be PDFs, checked and never rendered
([ADR 0020](../architecture/decisions/0020-approval-to-booking-payment-and-authority.md),
[ADR 0021](../architecture/decisions/0021-approval-retention-and-pdf-documents.md)).
The owner's decisions of 27 October 2026, after the round of functional
work: no discount stacking unless the venue and the code allow it; a paid
lesson keeps its coach when moved, another coach only by a manager's
explicit change, and customers choose a coach only where the venue offers it
([programmes](../features/programmes.md#one-to-one-coaching)); the
60-minute membership hold where the gateway fits it, and family dependants
changed by the plan's policy, not freely
([pricing](../features/pricing.md#changing-whom-a-family-membership-covers));
a child named on the receipts their guardian is sent, the guardian the
purchaser; phone checks recommended, not required, without them staff
linking accounts and codes going to recorded numbers; booking privileges
asked when booking and a members' place asked for the participation date
([membership validity](../features/pricing.md#membership-validity)); the
`mysenam_guardian_notice` template prepared but not submitted; box leagues
on their own result functions with the shared rules (`AGENTS.md`).
The owner's decisions of 28 October 2026: the counter and the venue's API
are held to the same venue policies as online bookings, a manager overriding
the house rules' limits, no-show strikes, the guest limit or an assisted
weekly booking only where the venue permits it, each override recorded, and
nothing overriding a blocked number, the unpaid limit, eligibility, safety
prerequisites, capacity or payment
([ADR 0026](../architecture/decisions/0026-same-policies-on-every-path-with-manager-overrides.md));
sign-up by an emailed link, Google sign-in and passwords kept; invitations
withdrawn before they are accepted; a dearer coach's difference payable
online; memberships suspended and reactivated without automatic
cancellation, refund or extension; staff times in the staff language;
e-invoices sent to LHDN never rewritten.
The owner's further decisions of 28 October 2026 (being built in round 8):
participants' and coaches' names left out of e-invoice descriptions, the
legally required information kept; e-invoice records kept for the
statutory period, seven years where it applies, pending legal verification,
optional customer-profile data kept apart; a language of their own for staff
and coaches; and actual guests counted, those registered at the counter
included, ordinary walk-in customers told apart from guests accompanying
members.
The owner's decisions of 29 October 2026, closing round 9: what the venue
cancels (a closed day, a rain-out, a court out of service, a class or
tournament called off, a staff cancellation) is refunded through the gateway
wherever it has a refund API and otherwise owed for staff to settle by hand,
once, with its credit note and reconciliation
([payments](../features/payments-and-credit.md#paying-online)); a counter
payment on what the venue cancels is owed back until a named person confirms
handing it back, a payment taken on an earlier day needing a manager, and a cash
refund never reported complete before the money is returned
([owed back](../features/payments-and-credit.md#owed-back-after-the-venue-cancels));
test bookings cleared or kept by a manager at go-live, with no real payment,
receipt, liability or tax-relevant transaction ever hidden from the financial
records by the mark
([marketplace](../product/marketplace.md#test-bookings-before-going-live));
fixture moves, late result corrections and disqualifications a manager's, the
desk keeping registration, attendance, payments, officials and results
([tenancy](../architecture/tenancy.md)); class change notices by email only,
WhatsApp optional once a provider and template exist; an e-invoice submission
interrupted with its outcome unknown shown as needing verification, never
resent blindly, reconciled against LHDN first with its history kept
([MyInvois](../integrations/myinvois.md)); giving a court back late
without a refund off by default; the *Find another time* link when the
venue calls a booking off by email only, the WhatsApp template unchanged
([messaging](../integrations/messaging.md)); and a coach's own figures at
their link for lessons only, as the manager's coach report, a class's pay not
calculated ([programmes](../features/programmes.md#a-coachs-own-past-and-what-they-are-owed))
(both decided 23 November 2026).

### Not affecting the first launch

Everything else on this page is P2 or P3: an improvement, a known edge, or a
verification to add. Each names where its work is tracked (a test to write,
or the [roadmap](roadmap.md)), and none changes what the first launch can
promise. The P2 items among them:

- The marketplace benchmark is run by hand ([booking time model](#booking-and-availability-b)):
  it is re-run with the launch checklist's performance row, and could run
  on a schedule once CI does.
- Ways basic and specialised activities are commonly sold ([activities](#activities)):
  roadmap rows; operators see the note as they pick one.

## Every open limitation, by kind

Each open limitation on this page, once, with what kind of thing it is and
what would close it; the detail is in the section linked. Kinds:
**1** a defect, **2** a workflow not finished, **3** a technical limitation
that could be removed, **4** a missing test, **5** a decision, kept on
purpose, **6** waiting on an outside service, **7** a legal or commercial
decision needing approval, **8** not needed until a market or customer
that needs it. Kinds 1 to 4 are worked off; 5 stays unless the reason
changes; 6 to 8 name what they wait for. As of 5 November 2026 no defect
(kind 1) was open (B76, found and fixed on 5 November, is under *fixed since the audit*).
The business-process audit of 6 November 2026 then found defects, most fixed; those still open
(kind 1), with its other open items and decisions, are in [their own section](#business-process-audit-6-november-2026-open-items)
and are not counted below.

| Limitation | Kind | Who it affects | Next action, or what it waits for |
| ---------- | ---- | -------------- | --------------------------------- |
| [Email, WhatsApp, SMS, Billplz, Stripe, MyInvois, Google sign-in, off-site and photo buckets](#integrations-awaiting-live-verification-or-a-partner) never checked against the real service | 6 | Everyone, once the feature is on | Each passes its live check ([launch checklist](../operations/deployment.md#launch-integration-checklist)) |
| [Email bounces not read back](#operations-and-security-s) | 6 | Venues whose customers' mail bounces | The owner reads bounces in the provider's dashboard weekly; a bounce webhook once a provider is chosen |
| [Without WhatsApp or SMS, no number is proved](#operations-and-security-s): staff link each member's or resident's account before they book online; the screens say so and recommend phone checks | 6 | Members-only and private venues | Phone checks recommended, not required (the owner, 27 October 2026); switched on per install once the templates are approved |
| [Refunds by hand](#money-m) (every Billplz refund) depend on staff | 6 | Customers owed a refund at Billplz venues | A gateway with a refund API (HitPay is the candidate) |
| [Reserve with Google, smart locks, Stripe Connect, InvoiceNow, web push, LINE, Zalo](#integrations-awaiting-live-verification-or-a-partner) | 6 / 8 | Venues wanting them | A partner approval or contract each |
| [Remote staging](#production-readiness) never run; [load](#production-readiness) measured on one machine | 6 | The owner | An agreed spend for a droplet; re-run the benchmark on the production set-up |
| [Bringing customers across](#bringing-customers-across): no children or guardians; credit only on an existing account; safety agreements (waiver, sign-offs) never imported | 5 | Venues moving onto MySenam | Decided 22 November 2026; children and credit held against a number are proposed in the [roadmap](roadmap.md) |
| [Terms and privacy notice](#gaps-in-verification-and-documentation) unreviewed, and the privacy notice names no cookie ([B120](#booking-and-availability-b)); [breach-notification rules](#gaps-in-verification-and-documentation) unconfirmed | 7 | Everyone | A Malaysian lawyer's review; the cookie question (B120) is not yet in the [legal review packet](../operations/legal-review-packet-2026-11-08.md) |
| [Operating company and data hosting](#blockers-for-any-launch) undecided | 7 | Everyone | The owner decides |
| [Off-site backups abroad](#blockers-for-any-launch): allowed by the owner; the transfer steps not yet done | 7 | Everyone | The steps in [privacy](../architecture/privacy.md#backups-held-abroad) recorded and a lawyer's answers, then `OFFSITE_TRANSFER_APPROVED` |
| [Tax on money kept from deposits](#money-m) provisional | 7 | Venues that deduct from deposits | Each venue's adviser's review, recorded |
| [Charging venues](#blockers-only-where-a-feature-is-switched-on): price and terms undecided | 7 | Venues | The owner decides |
| [The map's tiles](#operations-and-security-s) from OpenStreetMap's public server, for light use and blocked without notice (S60) | 6 / 7 | Everyone who sees a venue's map | D-10, still to be taken ([R5](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner)): a provider under contract or tiles served from our own server ([ADR 0114](../architecture/decisions/0114-map-tiles-from-one-configuration-with-an-origin-only-referrer.md)); OpenStreetMap's public server with an origin-only referrer meanwhile |
| [Migrations the deployed code lacks](#operations-and-security-s) are ignored without a word, and a renamed or renumbered one runs again (S65) | 3 | A staging server after a preview of a draft branch; never production, whose migrations are never renamed | Reset staging after such a deploy ([staging before a release](../operations/deployment.md#staging-before-a-release)); a warning at start, if the owner wants one |
| [Paid location lookups](#operations-and-security-s) answer anybody once a Google or Geoapify key is set, on the draft preview only (S66) | 1 | The install's bill | A daily total or a signed-up applicant asked for before any provider is called |
| [Native review](#languages) of Tamil, of activity names in Malay and Chinese, and of programme emails and company-account invoices in Malay, Chinese and Tamil; the four languages are promised | 6 | Customers reading those languages | A native speaker of each reviews ([launch blocker](#blockers-for-any-launch)) |
| [The terms](#languages) in English | 7 | Customers reading other languages | Translated after the lawyer's review |
| [Staff screens](#languages): records written before migration 0120, and what people, providers and gateways wrote, stay as stored | 5 | Staff reading Malay or Chinese | Kept: data is shown as written |
| [Benchmark](#booking-and-availability-b) run by hand; CI deferred | 5 | The owner | Re-run with each release ([release records](../development/testing.md#release-records)) |
| [Ways some activities are sold](#activities): cycling heats, choosing a kind within one fleet | 5 | Venues selling them | [Roadmap](roadmap.md) rows; built when such a venue signs |
| [Rosters and supervision](#rosters-and-supervision): court time that is not a booking is not asked; no end date on a pattern; no messages; a legally required qualification is the venue's declaration, never verified | 2 / 5 | Venues with supervised activities | Kept; the owner decides the open question in the section |
| [Launch and tide windows](#launch-and-tide-windows): a venue's own table, never a forecast; a manager may override an advisory window with a reason, never a hard one; no owner emergency override | 5 | Venues hiring on water | Kept; the owner decides whether the worklist should message customers |
| [One login for several branches](#one-login-for-several-branches): one branch at a time; one business only; the lowest role until a branch is chosen | 3 / 5 | Staff of businesses with several branches | Kept as decided (ADR 0092) |
| [Finding an opponent](#finding-an-opponent): a typed team name, no roster; the level not enforced; older open-game notes may still hold contact details; a late cancellation's keep measured on the court; no browser scenario | 3 / 5 | Captains of team sports | Kept (decided 23 November 2026); the [email and payment integrations](#integrations-awaiting-live-verification-or-a-partner) checked live |
| [Messages between players](#messages-between-players): a minor writes only in a supervised youth group of a community group, and in production only once the owner approves the launch; guardian consent is a declared word, never verified; the notice email unverified; no browser scenario | 5 / 6 | Players, guardians | Kept; the [email integration](#integrations-awaiting-live-verification-or-a-partner) is checked live |
| [Youth messaging: pending legal verification](#youth-messaging-pending-legal-verification): eight questions, each with an interim measure in force, none a defect; youth messaging stays off in production until the launch gate | 7 | Children, guardians, venues, reported adults | The owner takes [the checklist](../operations/legal-review-youth-messaging.md) to a Malaysian lawyer and a child-safeguarding professional |
| [Moving classes, lessons and registers](#moving-classes-lessons-and-registers): a manager's move, and the desk's with a manager's approval for a consequential one (a request withdrawn and asked again, never changed); no coach pay for classes; absent does not use a pass entry | 2 / 5 | Venues running classes and lessons | Kept; [roadmap](roadmap.md) proposals for coach pay and for absent as a pass entry |
| [A phone's speed: measured only in a lab](#gaps-in-verification-and-documentation), never on a real mid-range phone or a Malaysian mobile network | 4 | Customers on a phone | Measured again with `scripts/mobile-audit.mjs` ([mobile audit](../audits/mobile-speed-and-accessibility-2026-11-25.md)), and on a real phone and network |
| [A page's phrases](#booking-and-availability-b) (B225, B226): a phrase's name a client component receives as data is not seen by the guard test; a page in Malay, Chinese or Tamil fetches every page's phrases in that language, and the venue page carries every refusal's English | 4 / 3 | Customers on a phone | A browser run of every page counting the console's reports of a missing phrase; a language's parts fetched by page, and the pass picker's refusals named as the venue's phrases |
| [Promo codes: what they cover](#booking-and-availability-b) (B161 to B163, B206, B207, S53): a code only on a single drop-in class place online, never a pass or membership; a first-time code at the counter only on the customer's six-digit counter code (shown once; two bookings for one customer at once both lose it; six digits guarded by a lockout the venue's staff can set off), never through an API key; no weekly price ceiling for an off-peak or one-person concession | 3 / 4 | Customers using codes, venue managers | B161's class form in a browser and a refund of a discounted place (codes on classes beyond a drop-in place deferred by the team on 23 November 2026); B162's counter code tried with a phone's camera at a real desk; B206, B207 and S53 the defaults in force while the owner answers [R9](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) |
| [What the product redesign left](#booking-and-availability-b) (S38, S51, S52, B129, B134, B150, B154, B158, B203): a guest with no email who lost a booking's link gets it again at the counter, on the staff's check, recorded and not verified; a guest booking claimed by whoever has its code and checked number; a child's place booked before 0475, or on a number two guardians share, on no account; old coach feeds, the demo, a booking request stopped part-way that the app cannot safely finish left to a person (its venue's managers mark it reviewed), an old opaque retry key for any court sent again after its digest ended booking again; no deadline for a counter refund | 3 / 4 / 5 | Customers, coaches, staff | B150's race of two servers, and a review during recovery, on PostgreSQL; the defaults in force while the owner answers [R6](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) (S52) and [R17](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) (B154, B158); B134 waits on D-4 of the [product redesign audit](../audits/product-redesign-2026-12-10.md); S38, S51 and B203 kept as decided (D14, D19, [ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md)) |
| [All branches at once](#all-branches-at-once): customers, coach pay, accounting, the activity log and each court stay per branch; at most 20 branches; only branches grouped into a business | 2 / 3 / 5 | Businesses with several branches | Built when an owner asks for one of them across branches; the cap rises with a measured report time |
| [A member asking to freeze their membership](#a-member-asking-to-freeze-their-membership): no fee; a request past its first day declined and suspended by hand; the plan's limits as they are when asked; dated freezes only; the venue's alert by email only; no UAT scenario | 5 / 4 | Members and venue managers | Kept as decided; a fee is proposed on the roadmap; a UAT scenario |
| [A message to everyone booked on a session](#a-message-to-everyone-booked-on-a-session): email only, no WhatsApp template; held to the day's limit; a child's other guardians only where they asked for copies; no UAT scenario | 5 / 6 / 4 | Venues running classes and lessons, the people booked | Kept as decided; a WhatsApp version [proposed](roadmap.md); the [email integration](#integrations-awaiting-live-verification-or-a-partner) checked live |
| [An emergency contact for a child](#an-emergency-contact-for-a-child): the guardian's word, the number not checked and the person named not told by MySenam (whether they must be is a PDPA question); one per person, shared by their guardians; showing it not logged; nothing medical held; no UAT scenario | 5 / 7 / 4 | Guardians, venues' staff and coaches | The owner's adviser on notice to the person named; a UAT scenario |
| [What a class says about itself, its ages and the next term](#what-a-class-says-about-itself-its-ages-and-the-next-term): ages are the entrant's word and only the age is kept; the venue's API key cannot queue for a class with ages; only a manager may go past a next term's window, which cannot be changed once set; a guest counts as a current student by the number; the email is the unverified email integration; no UAT scenario | 5 / 2 / 6 / 4 | Families, class customers and venue managers | Changing a window once set; a UAT scenario |
| [Extras added after booking](#extras-added-after-booking): a player's extras go back in full on a late cancellation (decided); no refusal while a payment page is open; no pass, credit or account invoice; no message; no Postgres run or UAT scenario | 5 / 2 / 4 | Customers, open-game players and the desk | Kept as decided; a UAT scenario |
| [Special hours for one date](#special-hours-for-one-date): no cancel-and-refund in the same step; no tool outside the dashboard | 5 | Venue managers | Cancelling with refunds in the same step is the owner's decision |
| [Peak hours per court and lights](#peak-hours-per-court-and-lights): a pass covers the lights (decided); an older booking's receipt says *Lights* with no time (B165); no UAT scenario | 2 / 5 / 4 | Venues with lit or busier courts | Planned on the roadmap; a UAT scenario |
| [What the reporting definitions leave](../features/reporting.md#definitions): cancellations by staff are as complete as the activity log (kept two years; a write that failed is not retried); shared facilities have no programme accounting; not checked in a browser scenario (B183 to B186 fixed) | 3 / 5 / 4 | Venue managers reading reports | Kept as decided (D16); a UAT scenario |
| [Make It Happen and Fill My Empty Courts](#make-it-happen-and-fill-my-empty-courts) (S45, S55, S58, S64, B209 to B211, B216 to B218): a demand band is suppression, not anonymity; a manager may edit the area the band is read for; a player's point can be narrowed down by moving one's own; free time the court's lengths cannot fill, offers only on the hour, each activity counted on its own; no member price; sessions proposed between two people only, the suggested court not held, proposals read in bounds; no browser scenario | 3 / 4 / 5 | Venue managers; players who agreed to share their demand | The defaults in force while the owner answers [R14](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) (S45, S58), [R16](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) (S64), [R10](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) (B209), [R18](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) (B216, B218) and [R19](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) (S55's bound); B211 measured at marketplace size; a browser scenario; B210 kept as decided ([ADR 0111](../architecture/decisions/0111-sessions-proposed-between-two-players.md)) |
| [Grey hints on tinted staff panels](#booking-and-availability-b) (B219): hints and captions that are not a field's label keep `text-slate-500`, under 4.5:1 on a grey or blue tint | 1 | Staff reading on a dim screen | axe's colour check on each staff tab, then those hints in `text-fg-muted` |
| [What the rendered review left](#booking-and-availability-b) (B247 to B253): the sales page's screenshots and tour from before the redesign; the staff day list moving as it loads; staff tables' empty header cells and skipped heading levels; a few dates and times as stored; `/teams` asking for teams when signed out; a door refusal said twice; a demand summary led by a source most bookings lack | 1 / 4 | Venue owners reading the sales page; staff on a tablet; screen-reader users | Each row's next action, then the rendered review again |
| [A hydration error on `/admin` and `/teams`](#the-staging-walk-of-15-december-2026) (B232): React's error 418 now and then while the page loads, its cause not proved | 1 | Staff; players on their teams page | A hydration check in the browser scenarios that names the component, then the fix |
| [Group plans](#booking-and-availability-b) (B182, B213): casual voting, one ballot per browser, is the default the owner kept (an organiser may make a plan verified); *Add to Google Calendar* carries no event identity, so a replaced booking adds a second entry there | 3 / 5 | Organisers and friends of a group plan | B182 kept as decided (the owner's brief, section 8; [ADR 0112](../architecture/decisions/0112-group-plans-voting-modes-calendar-identity-and-retention.md)); a subscribed calendar feed per plan for B213, if wanted |
| [MySenam Edge offline and its keys](#booking-and-availability-b) (B195 to B198, B236): the offline schedule is a snapshot, used only in the boot it was read in; automatic off suspended for four hours after a hold file that cannot be trusted; overlapping meters not declared are summed on the operator's word, and no remainder after sub-meters; Edge cannot tell a gateway's occupancy key from a venue-wide one and takes a rotated key on restart only | 3 / 5 | Venues running MySenam Edge | B195 and B196 kept as decided (D7, [ADR 0107](../architecture/decisions/0107-edge-offline-holds-and-an-on-only-schedule.md)); B197's four hours the default in force while the owner answers [R1](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner); aligned intervals and a tolerance (B198) and a key that names its capability (B236), if wanted; a real gateway against a real server |
| [The next free time on a venue card](#booking-and-availability-b) (B164): none for members-only venues, even to members; a start after midnight belonging to the day before not offered, as checkout refuses it | 3 | Customers | A signed-in member's own request for their members-only venues' times, if wanted |
| [Organise again](../features/matchmaking.md#organise-again): past hosted games on *Games* for 7 days only; the old players counted, not named | 5 | Hosts | Kept as built |
| [The bottom bar on a phone](#booking-and-availability-b) (B167): in a browser without CSS `:has()` it is hidden until a fallback has looked, and not shown without scripts; not measured in a browser | 3 / 4 | Customers on a phone or a narrow tablet | A phone run of `scripts/mobile-audit.mjs` with a slot picked |
| [Nearby discovery, recent searches, groups of customers and the booking button](#nearby-discovery-recent-searches-groups-of-customers-and-the-booking-button) (B172, B173): recent searches seen on a shared device until cleared; a group's bookings under another address not matched; email only and unverified live; no booking page inside a venue's website | 5 / 3 / 6 / 2 / 4 | Customers on shared devices; venue managers sending news; venues with websites | Kept as decided; each row's test; the framed page on the [roadmap](roadmap.md) |
| [Renewal reminders and changed benefits](#booking-and-availability-b) (B169, B170, B224): seven days' notice before a renewal on changed benefits, decided (D13, [ADR 0115](../architecture/decisions/0115-seven-days-notice-before-changed-renewal-benefits.md)), its consumer-law check open; no reason kept for a renewal stopped before migration 0406; a renewal email the outbox delivers late is no notice and is not corrected, and no staff view of the renewal records; a member cannot change their card in MySenam (no Stripe customer portal) | 2 / 6 / 7 | Members, pass holders | A lawyer answers L17 (B169); the Stripe test-mode check (B169, B170); a staff view of renewal records (B224), with [R8](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) open |
| [Support cases and the platform overview](#support-cases-and-the-platform-overview): the support mailbox (hello@mysenam.com) not set up; answers by email do not come back into the app; no attachments; the emails' delivery is the unverified email integration; staff last seen to a day; no UAT scenario | 6 / 5 / 4 | Customers and venues' staff reporting a problem; the platform owner | The owner sets up the mailbox and `MYSENAM_SUPPORT_EMAIL`; reading answers back is proposed on the roadmap; a UAT scenario |
| [Classes included in a membership](#classes-included-in-a-membership): the person's own place session by session (not a term, a pass or a code), the account's own number online, every branch, calendar months with nothing carried over; no UAT scenario | 5 / 4 | Gyms and their members | Kept as decided; a UAT scenario |
| [A manager's week, message previews and class terms](#a-managers-week-message-previews-and-class-terms): a preview is not a delivery check and covers three messages; a series checks hours on each weekday's first date only | 1 / 5 | Venue managers | Kept |
| [Can't come to a class session](#cant-come-to-a-class-session): a place moved by its customer only before the cutoff, once, at the same price, never a pass entry's or a term's (a membership-included one only within its allowance); nothing refunded after the cutoff, a make-up only where the class offers one; a notice keeps the place, and giving one session's place up for the waiting list is for whoever booked a paid place only, nothing refunded | 2 / 7 | Families and class customers | Kept as decided |
| [What a coach teaches](#what-a-coach-teaches): shown, never enforced, no restriction on a coach's lessons; found by language, level, ages and kind of lesson only as said, one activity at a time; no qualification filter; qualifications the venue's word, private details refused by a pattern only; languages from the app's list; set by staff only | 5 | Venues with coaches, their customers | Kept as decided; a qualification filter or an enforceable restriction is the owner's decision |
| [Who owes you](#who-owes-you): the booker's own list on the account page only, for the account's own bookings paid in full in money; the booker's word, never checked; a new list offered on a past booking for 14 days; kept up to 730 days after the booking; not in a browser scenario | 4 / 5 | Bookers who paid for friends | Kept; the retention period and the 14 days are the owner's to change |
| [A family's sessions](#a-familys-sessions): bookings only, not matches or open games; a child's own login has no family view; the reminder copy by email only | 5 | Families | Kept |
| [Live accounting push to Xero](#live-accounting-push): never run against Xero; data goes abroad | 6 / 7 | Venues using Xero | The owner's Xero demo-company check ([Xero](../integrations/xero.md#verifying-against-a-demo-company)); approval of the transfer |
| [Ladders: court time and teams](#ladders-court-time-and-teams): held time shows as unavailable; an agreement or a counter-proposal the other player accepts confirms a hold, an expired or unanswered one is no one's fault and frees the active allowance, only a manager's hold needs confirming (on the ladder screen only); a player's own repeated cancellations pause new holds for 24 hours; no simultaneous courts; lineups do not rate individuals | 5 / 2 | Clubs running ladders | Kept; [roadmap](roadmap.md) proposals |
| [Swiss: acceleration, tie-breaks and performance events](#swiss-acceleration-tie-breaks-and-performance-events): Baku acceleration for chess only, FIDE's text unconfirmed; other accelerated systems and Swiss for events of marks not built | 5 / 8 | Organisers | The owner decides on events of marks and on a flagged round once climbing has begun |
| [Counted performances](#booking-and-availability-b) (bouldering tops and zones) | 8 | Climbing competitions | [Roadmap](roadmap.md) |
| [Exact shared separation on fungible places](#booking-and-availability-b); [gaps across a change of the clocks](#booking-and-availability-b) | 5 / 8 | Shared facilities; a future country with clock changes | Kept: venues needing it exact turn the facility over whole; checked again when such a country is added |
| [Taking one person off a booking has limits](#activities); [benefits by scope have gaps](#activities); [changing a lesson's coach has limits](#activities) | 5 / 6 | Families, clubs, coaching venues | Kept: deliberate restrictions with their reasons; the online parts wait on the gateways' live checks |
| [Guardians recorded by name and number](#activities): notices by WhatsApp only | 6 | Families | The prepared `mysenam_guardian_notice` template submitted and approved, once the WhatsApp account exists |
| [Country names for countries not sold in](#activities); [clock changes](#booking-and-availability-b) (handled, no such country) | 8 | — | When a country is added |
| [Tournament corrections](#booking-and-availability-b) never rewrite a played match; [performance ties](#booking-and-availability-b) wait for the organiser; [official's links](#booking-and-availability-b) are bearer links; [divisions](#booking-and-availability-b) keep players apart by account; [box leagues](#booking-and-availability-b) always have a winner | 5 | Organisers | Kept: each reason is in its section |
| [A proposal holds a day](#booking-and-availability-b); [a booking retried where it really collides](#booking-and-availability-b); [old tables gone](#booking-and-availability-b) | 5 | Hosts; venues | Kept |
| [An operator's own activity](#activities) named in English unless given; [catalogue changes](#activities) take a minute; [`sport` column name](#activities); [integrity check](#activities) window | 5 | Operators | Kept |
| [Sign-offs online rest on the account](#activities); [approval applications](#activities): retention periods provisional pending legal review, the off-site erasure ledger unverified against a real bucket | 5 / 7 / 3 | Climbing, archery and hire venues | A lawyer's review of the periods per activity and jurisdiction |
| [No CSRF token; inline styles](#operations-and-security-s); [refunding to credit](#money-m) by its transaction; [disputes lost in part](#money-m) settled by hand; [negative credit after a chargeback](#accepted) | 5 | — | Kept |
| [Staff moves not asked the house rules; the class page without override or pay-now buttons; overrides not in the bookings export](#booking-and-availability-b) | 3 / 5 | Venues | Kept for now: the activity log carries overrides; the class page's buttons when a venue needs them |
| [The front desk](#the-front-desk): an extension has limits (held for an online payment, an account's overdue block, a paid one at the counter only); *In & paid* checks in, then pays; the number lookup finds bookings only, from the number's start; a note's history in a browser alert; the acceptance scenarios changed but not run | 2 / 4 / 5 | Front desk | The scenarios run on the AI VM with the next release check |
| [Timing tests on one machine; an invitation withdrawn while its email is being sent](#operations-and-security-s) | 5 | Everyone | Kept: equal timing in production is shown only by measuring there; the link is refused either way |
| [MyInvois: cancelling in the portal, no debit or refund notes, buyer details kept, LHDN's rules unverified](#operations-and-security-s) | 6 / 7 | Malaysian venues issuing e-invoices | A MyInvois sandbox check; the statutory period confirmed by the venue's adviser |
| [Doubles partners, your matches and who you play next](#doubles-partners-your-matches-and-who-you-play-next): a partner with their own account for tournaments only, never rated; the matches' calendar feed unchecked with real calendar apps; a ladder booking not attached by itself | 2 / 5 | Doubles players, guardians | Partners in leagues and ladders and the attachment are [roadmap](roadmap.md) rows; the feed checked by subscribing a real calendar to it |
| [Doors and turnstiles](#the-public-api-and-webhooks-for-devices): no real door tried; online only, failing closed (no offline list); a child at the desk; a booking's short code not taken; an entry code does not lapse; a reversal cannot tell whether the person went through, and door events hold no passage or equipment feedback (B191); broad keys made before gateways had their own keep working (B193); the edge's entry client tried against mocked HTTP only | 6 / 5 / 2 | Venues with a door or turnstile, their members | A pilot venue's own turnstile tried against the entry API; the rest kept as decided (ADR 0090; B193 under D12, [ADR 0106](../architecture/decisions/0106-gateway-scoped-credentials.md)) |
| [Deliberately unsupported](#deliberately-unsupported): surge pricing, referral credit, one country per install, storefronts not data separation, software cannot stop tailgating, signed sets prove origin only, off-site copies need a location | 5 | — | Kept |
| [Business-process audit, 6 November 2026: open items](#business-process-audit-6-november-2026-open-items): what is still open, partly fixed or waiting for a decision after the 7 November hardening round (counted in its [record](../audits/hardening-2026-11-07.md#2-what-the-round-did-to-each-remaining-finding)), and what the fixes left | 1 / 2 / 5 / 6 / 7 | Venues, customers, the platform | The remediation order is in the [audit's roadmap](../audits/remediation-roadmap-2026-11-06.md); decisions are the owner's, in the [business decisions](../audits/business-decisions-2026-11-06.md) |

Counted mechanically (each bullet, *Also* paragraph and table row in this
page's lists of open items and its launch tables; one limitation can sit in
two of them): **90 entries at commit `b9666dc`**, when this round of work
began on 24 October 2026, **86 at commit `d7098e7`** after round 6, and
**89 at commit `f4812fa`** after round 7, **101 at commit `9123d3f`** after
round 8, and **102 now**: round 9 closed the operations audit's operator
self-service (X1-5, X1-10, X1-13 to X1-16, X2-15) and the staff alerts left in
English, each closure narrower than the gap it replaced and recorded beside
what it leaves (hours and court rates only from a later date, branches copied
without a court of the other branch's own, test bookings cleared when asked,
counter money owed until handed back), with one new decision for the owner.
Round 8 closed the
two e-invoice decisions, the staff languages and the guest count the owner
decided, and 45 of the round 8 audit's 50 findings (the other five are
[planned](roadmap.md)), and recorded what its new workflows leave
(counter payouts, change alerts, booking links, the cash-up, leaving a waiting
list), each narrower than the gap it replaced, with two new decisions for the
owner, and two gaps in how the suites are run (the date they run on). Closures are recorded with their tests
under [fixed since the audit](#fixed-since-the-audit) (B11, B17–B75, M16–M31 and
S12–S34, found and fixed in the same work) and
[resolved without a number](#resolved-limitations-without-a-number) (132
rows). Others were narrowed rather than closed (staffed hours, phone
identity, languages, clock changes, browser coverage, separation on shared
facilities, approval applications, booking for a child). Some were added,
each narrower than what it replaced or newly found and recorded rather than
left unsaid: the native review of
newly translated text; what the owner's decisions of 25 and 26 October 2026
left when built (exact shared separation on fungible places, gaps across a
change of the clocks, the provisional retention periods); and what building
participants and scanning left (ClamAV's production set-up unverified);
and, from the owner's decisions of 27 October 2026, the limits of taking one
person off a booking, gaps in benefits by scope, guardians recorded by name
and number, the off-site erasure ledger tested against a stand-in only, staff
linking residents to a venue's list without phone checks, and what a waiting
list asks again at the offer, each narrower than what it replaced (the
language of a waiting-list offer's page and of times in Malay emails, found
by the acceptance scenarios, since resolved); and, from the owner's later
decisions of 27 October 2026, what changing a lesson's coach, family
dependants' policy, membership validity and the localised times left, the
counter's checks the owner is to decide, and what the work on account
enumeration found next to it (sign-up says an address is taken; email
invitations cannot be withdrawn, both since resolved), each recorded rather
than left unsaid; and, from the owner's decisions of 28 October 2026, the
eleven closures of round 7 (the counter's checks decided, sign-up,
invitations, the coach difference online, suspension, staff times, the API's
withdrawal, dashboard refunds, cover history, lesson credit, e-invoice
states) beside what they left, each narrower: MyInvois's own limits and
LHDN's rules unverified, two e-invoice questions for the owner (since
decided), staff
messages in the install's first language, and what the counter's policies
leave (staff moves, the class page's buttons, overrides in the export). The owner's decisions of 24 October 2026 (the launch languages,
backups abroad) moved a decision into the launch blockers rather than
closing it: native review is now required, and the transfer steps remain.
Round 10 (5 November 2026) added six sections of accepted restrictions (rosters, launch and tide windows, messages between players, moving classes, lessons and registers, live accounting push, and ladders) and rewrote the Swiss one and one integration row, each beside what the work leaves and none a defect; the count above is as of round 9 and has not been redone. Round 11 (5 November 2026) rewrote the sections for rosters, launch and tide windows, messages between players, moving classes, ladders and Swiss for what the owner decided, and recorded one defect found on the way (B76). Round 12 (5 November 2026) rewrote the sections for messages between players (guardians in conflict, a reported adult not told) and ladders (an agreement counts, expired holds free the allowance) for what the owner decided, and left the owner's questions about conflicting guardians, a reported adult, both players confirming and expired holds out of the open ones. The 6 November 2026 business-process audit's items are in their own section and were not added to this count. In the table above, one row is a defect (B76); two are partly of kind 3 (staff
messages in one language; what the counter's policies leave), and the
e-invoice questions are decisions of kind 7.

## Suspected defects

A new defect gets a row here with its evidence and the test to write before
it is fixed, and moves to *fixed since the audit* with that test.

### Operations and security (S)

| ID | Defect | Evidence | Test to write first | Priority |
| -- | ------ | -------- | ------------------- | -------- |
| S38 | A booking found by its code and phone alone shows its code and the venue's contact, and can ask for the booking's own link to be emailed again to the address already on it (the same answer whether or not they match; at most three a day for a booking and one each 15 minutes, and the `bookingRecovery` limit for an address). Seeing it whole and every change to it (cancelling it or a series' weeks, changing the time, extras, taking somebody off, can't come, make-ups, moving a class place, splitting the cost, renewing, booking again) and its door code need the booking's own signed link (`X-Booking-Link`, or `token` in a change's body) or the signed-in account it is on (`BOOKING_MANAGEMENT_REQUIRED` otherwise): the account's own, its confirmed email's, one the account claimed by its checked number, or a child's place the counter booked through the guardian's relationship ([ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md), [who may do what](../features/booking.md#who-may-do-what-with-a-booking)). A guest with no email who has lost the link, and no account with a checked number, gets it again at the counter, where staff check the person and the re-issue is logged with who and why (S51). The emailed link has not been delivered by a live provider. Booking a weekly series' renewal weeks (`POST /api/bookings` with `renews`) and paying (`POST /api/payments`) still take the code and phone, since they make new bookings or pay, and change or show nothing of the booking | `src/lib/booking-management.ts` (`mayManageBooking`, `mayManageSeries`), `src/lib/booking-recovery.ts`, `src/lib/store.ts` (`ACCOUNT_BOOKING`), `src/app/api/bookings/recover/route.ts` | `tests/booking-phone.test.ts`, `tests/booking-recovery.test.ts`, `tests/series-cancel.test.ts`, `tests/q8a-booking-flows.test.ts`; decided by the owner (D14), kept as decided | P3 |
| S60 | Found investigating the OpenStreetMap warning on staging's map, 15 December 2026. The map's tiles come from OpenStreetMap's public server, run by volunteers for light use with no service commitment, which may throttle or block without notice ([the map](../product/marketplace.md#the-map)). The warning image it sends in place of a tile is an ordinary image, so the map's quiet line (shown only when the script or every tile fails) does not appear for it; a browser or extension set to send no referrer at all still sends none, which the server's policy asks for; the credit is a link just under the map rather than on it (B97). Alternatives are compared, not switched on, in [ADR 0114](../architecture/decisions/0114-map-tiles-from-one-configuration-with-an-origin-only-referrer.md) | `src/lib/map-config.ts` (`OSM_TILES`) | None until a provider is chosen: D-10 of the [product redesign audit](../audits/product-redesign-2026-12-10.md), still to be taken ([R5](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner)) | P3 |
| S51 | Found building the counter's re-issue of a booking's link, 15 December 2026. Staff giving a customer their booking's link again (a QR code shown on the staff screen, or the link emailed to the address on the booking) rest on their own check of the person, which the app records (who, why and how, in the activity log) and does not verify; a member of staff who checks badly hands a booking to the wrong person. The reason is free text of 5 to 200 characters, refused where it looks like an identity number, since no identity document is collected | `src/lib/booking-recovery.ts` (`reissueAtDesk`), `src/app/api/admin/bookings/link/route.ts`, `src/components/admin/BookingLinkReissue.tsx` | `tests/booking-recovery.test.ts` shows what is logged and refused; kept as decided (D14, [ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md)) | P3 |
| S52 | Found building claims by a checked number, 15 December 2026. A guest booking is added to an account by its code and the account's checked phone number (`POST /api/bookings/claim`), with no email and no SMS; whoever holds both, a household sharing one phone or a number's next owner who has the code, gets it on their account, where it stays when the number moves on. A booking naming a participant, or with an email another account has confirmed, is never claimed | `src/lib/booking-recovery.ts` (`claimByCheckedPhone`, `checkedNumber`), `src/app/api/bookings/claim/route.ts` | `tests/booking-recovery.test.ts`; the default in force while the owner answers [R6](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) (recorded in [ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md)) | P3 |
| S71 | Found by the journey walk of 19 December 2026 (VP1). A guest booking is added to a signed-in account by the booking's own signed link (`POST /api/bookings/claim` with `{code, token}`), with no checked number: offered for what the device holds by its link (`src/lib/device-bookings.ts`) and the account does not, and on a booking opened by its link. Whoever holds the link (anybody it was forwarded to, or who used the phone it was booked on) may add it, with its series' other weeks on the booking's number, to their own account, where it stays after the link runs out; they could already see, change and cancel it by the link (S38). Never a booking naming a participant, made with an account, under an email another account has confirmed, or already claimed by another account; one answer for each and for a link that is not the booking's own or has run out; the link is read from the request's body only and never logged; counted in the lookup's limit, as a claim by number is | `src/lib/booking-recovery.ts` (`claimByLink`), `src/app/api/bookings/claim/route.ts`, `src/app/my-booking/MyBookingClient.tsx` | `tests/booking-claim-by-link.test.ts`, `tests/components/device-bookings-signed-in.test.tsx`; decided by the integrator of the walk's fixes, 19 December 2026, as an extension of [ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md) | P3 |
| S53 | Found while building the counter code, 15 December 2026 ([ADR 0110](../architecture/decisions/0110-a-six-digit-counter-code-finds-a-permission-kept-on-the-server.md)). A counter code is six digits: an insider at the venue (its own front desk or manager) gets up to five wrong tries per account and twenty for the venue's staff together in fifteen minutes, so each guess finds a code with a chance of the number open there at that moment in a million, and a code found works only on that customer's booking on their verified number. The other side of the lockout: the venue's own staff can lock its lookups for fifteen minutes by typing wrong codes, on purpose or not (the customer can always cancel). Behind several app instances the counts are each instance's own unless `MYSENAM_RATE_LIMITS=shared` | `src/app/api/admin/counter-promo/route.ts`, `src/lib/rate-limit.ts` (`counterPromoFailures`, `counterPromoVenueFailures`) | `tests/counter-promo.test.ts` (*answers every wrong code alike and locks the account out*); the venue's figure of twenty is the default in force while the owner answers [R9](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner), to be set from a real desk's mistypes | P3 |
| S58 | Found in the demand privacy review of 15 December 2026 ([privacy](../architecture/privacy.md#venues-demand-the-privacy-review)). Fill My Empty Courts reads the demand band for the venue's own area, never one asked for, but a venue's manager may edit the area (`updateVenue`), and the band is then read for the new area, within the venue's 40 readings a day | `src/lib/court-fill.ts` (`venueFor`), `src/lib/court-fill-demand.ts`, `src/lib/store.ts` (`updateVenue`) | The area left editable is the default in force while the owner answers [R14](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner): whether to lock it, or withhold a band for an area the venue has not been listed in for some time | P3 |
| S65 | Found adding preview builds for staging, 16 December 2026 ([ADR 0117](../architecture/decisions/0117-preview-builds-for-staging.md)). The migration runner records each migration by its file name and applies, in name order, every file whose name is not recorded. A migration recorded that the deployed code has no file for is ignored, with no refusal and no warning, its tables, columns and rows kept; a renamed or renumbered file is a new name and runs again: if its SQL cannot run twice it fails and is undone, the new version does not answer and `mysenam-deploy` puts the previous one back; if it can, it runs again without a word, a backfill in it included. Released migrations are never renamed or deleted ([database](../architecture/database.md#migrations)), so this matters where a preview of a draft branch applied migrations later renumbered or dropped: staging, which the owner resets after such a deploy ([staging before a release](../operations/deployment.md#staging-before-a-release)) | `src/lib/db.ts` (`migrate`) | If the owner wants it: a database holding a migration the code lacks, or one name's number changed, is reported when the app starts | P3 |
| S66 | Found reconciling the ChatGPT draft stack, 16 December 2026 ([record](../audits/draft-reconciliation-2026-12-16.md#open-problems)); on the preview branch `claude/preview-stack` only. `/api/venue-discovery`, `/api/venue-quick-fill` and `/api/venue-reverse-fill` answer anybody, rate limited per visitor; once `MYSENAM_GOOGLE_PLACES_API_KEY` or `MYSENAM_GEOAPIFY_API_KEY` is set, each answer can cost a call to Google or Geoapify, so many visitors can run up the bill. Off while neither key is set | That a visitor over a daily total for the install, or one not signing up, is refused before any provider is called | P2 |

Also: an email the mail server accepted is recorded as sent; that is not
proof it reached the inbox (spam folders, a full mailbox, a bounce later).
Bounces are not read back from any provider ([messaging](../integrations/messaging.md)) (P2; a [decision for the owner](#decisions-the-owner-has-to-make)).

Also: without phone checks, residents and members of a private or members-only
venue book online only once staff link their account to their entry on the
venue's list; after migration 0175 every existing entry is unlinked unless
its number is proved ([migration note](../archive/migrations/legacy-installs.md#venue-lists-from-before-migration-0175)).
Phone checks stay recommended, not required (the owner, 27 October 2026):
the access and participants screens say what they enable, what happens
without them and recommend them where a venue relies on numbers; nothing is
switched on by it ([venue operations](../features/venue-operations.md)).

Also: signing up does not say whether an address has an account: it answers
*check your email* for every address and emails either a link to finish or a
notice to sign in ([signing up](../architecture/authentication.md#signing-up)),
and Google sign-in refuses an address Google has not verified in the same
words whether or not an account has it (S25). An account made before
migration 0224 and never given a password by a reset link has no record of
its address being proved, so Google joining it clears its password (P3). An
invitation by email withdrawn at the very moment its email is being sent may
still arrive, with no notice after it; its link is refused all the same (P3).
The tests that show sign-in, password reset and sign-up take as long for an
unknown address use generous bounds on one machine: they show an unknown
address is not systematically faster, not equal timing in production (P3).

Also: an e-invoice already sent to LHDN keeps the names its lines said, as
sent, at LHDN and in its copy here, which is never changed
([MyInvois](../integrations/myinvois.md#states-and-what-never-changes)); one
not yet sent follows its receipt, and no e-invoice line names a participant, child
or coach (the owner, 28 October 2026). The details a customer gave for their
own e-invoice (name, TIN, ID number, email, phone, address) are kept with it
for the statutory period, erasure included, then cleared with the
document's contents ([privacy](../architecture/privacy.md#e-invoice-records)). Coaches' names on lesson
receipts, and receipts naming a participant whom retention deleted rather
than erased, keep those names until the receipt's own retention period;
where a name is cleared by matching it as a word, a matching word elsewhere
on that receipt is cleared too (amounts never change)
([privacy](../architecture/privacy.md)) (P3).

Also: the statutory period for e-invoice records (7 years from issue by
default) is the owner's provisional reading, not legally verified; whether
it should run from the end of the year of assessment is for the venue's
adviser (8 years covers either reading), and the period is not carried in
the erasure ledger, so after a restore the restored copy's period applies
([privacy](../architecture/privacy.md#e-invoice-records)) (P2, legal review).

Also: MyInvois cancelling is done in the portal and reaches MySenam only when
LHDN is asked; MySenam issues no debit or refund notes; staff cannot correct
a buyer's details (the customer asks again); a submission whose
outcome at LHDN is unknown (the server stopping after LHDN was asked, a
timeout, a cut connection, an unreadable or 5xx answer) is shown as needing
verification, never sent again by itself or without the manager's confirmation
that LHDN does not have it, and is reconciled by recording LHDN's identifiers;
which failures leave a document possibly held at LHDN, and the two lookups
used to reconcile it, are assumed from the published API and unchecked
against the sandbox, and a draft marked before migration 0260 has no recorded
claim time or payload (recording it stores LHDN's identifiers only); the LHDN rules followed
(seven days, RM10,000, codes, version 1.0, the 72-hour window) are read from
published guidance and unverified
([MyInvois](../integrations/myinvois.md#what-is-assumed-and-not-verified)) (P3).

Also: a waiting-list offer and claim ask what the booking would ask on the
path the entry was made, paid as a claim is (a refused number, the venue
open, who may book a members-only or private venue, the house rules with the
members' window, the unpaid-bookings limit, no-show strikes and the guest
limit, a members' place covered on its date), and the venue's waiver at the
claim; a class's queue asks what enrolling asks. A place freed while a venue
was unlisted is offered when another place there frees; an offer to a number
refused after it was made holds its place until its claim is refused or it
runs out, and a message about it already sent stays sent (one not yet sent is
withdrawn) ([booking](../features/booking.md#waitlists)) (P3).

Also: bookings made through a venue's API key count towards the limit on
online bookings without an account, as online ones do (the counter's own do
not; recommended to leave the API's out too, the owner's decision); a
members-only venue's membership holder not on its list cannot host a guest,
there is no guest allowance per period and no guest fee, and classes and
waiting lists do not take a host
([booking](../features/booking.md#members-and-residents-guests-at-the-counter-and-through-the-api)) (P3).

Also: a counter payment on a booking the venue cancels with others (a closed
day, an outage, a rain-out, its API key, a class called off) stays uncredited
in the sales journal until staff hand it back or give it as credit, listed as
owed on the day list meanwhile, and an older one needs a manager; a series
moved to another weekday moves within each week's own Monday-to-Sunday week
([payments and credit](../features/payments-and-credit.md),
[booking](../features/booking.md)); a corrected
phone number is not sent a fresh confirmation
([venue operations](../features/venue-operations.md)) (P3).

Also: staff moving a booking are not asked the house rules; class enrolments
at the counter take payment as they are made, and overrides, through the
route only (the class page has no buttons for them); overrides are not in the
bookings export (the activity log carries them); a manager's override reason
is free text kept with the booking
([booking](../features/booking.md#manager-overrides)) (P3).

Also: when a class's places go up by several, the waiting list is offered
one place at a time, as it always is, and the other new places are open to
anyone meanwhile; a change to a class's name or instructor is told by email
only, not WhatsApp, and a change to its price or places tells nobody (the
price holds for those enrolled); a tournament's new name is told to its
entries, a new deadline, fee or text is not; the venue's
alerts for online changes need the `mysenam_venue_booking_change` WhatsApp
template, prepared and not yet submitted to Meta (email works without it)
([programmes](../features/programmes.md), [tournaments](../features/tournaments.md),
[booking alerts](../features/venue-operations.md#booking-alerts)) (P3).

Also: closing an account, like a customer's own cancellation, does not tell
the venue directly (the freed court shows on the schedule and the waiting list
is offered it); a friend's payment page being opened at the gateway at the very
moment the booker re-splits keeps the old share, the money taken counted as
taken ([booking concurrency](../architecture/booking-concurrency.md)) (P3).

Also: a credit note written outside a member of staff's request (a closed
day, an outage, a rain-out) names nobody in the cash-up and shows only in a
manager's whole-day view; receipts and payments from before migration 0234 say
*At the counter* and name nobody; the front desk sells no counter pass until a
manager adds the venue's pass products
([cash-up](../features/payments-and-credit.md#cash-up)) (P3).

Also: a waiting-list offer's message does not say that online payment will be
asked (its WhatsApp template carries the offer's minutes and nothing else; the offer page says it); whoever holds a
booking's link can do what its code and phone allow, until it expires after the
booking ([finding your booking](../features/booking.md)) (P3).

Also: there are
no links to a section inside *Venue details*; the staff day list is ordered
by court, then time; dates show no year; someone who
joined a waiting list by phone alone gets no message with its leave link (its
WhatsApp template would be a new one), and joins at the counter or through the
API get none ([booking](../features/booking.md)) (P3).

Also: a branch started from another's set-up leaves out a court whose main activity
is the other branch's own (named when it is made), and its extras keep the
other branch's stock counts until changed; test bookings are cleared only
when a manager asks, and whether a receipt printed in a test needs anything
at LHDN is for the venue's adviser, and the
manager's answer when clearing a test with a counter payment (real money taken
or not) is their own word, not checked against the till
([marketplace](../product/marketplace.md#test-bookings-before-going-live),
[tenancy](../architecture/tenancy.md#starting-a-branch-from-another)) (P3). Of hours and prices only opening hours and court rates can be set from a
later date (peak windows, holidays, set-length prices, fees, concessions and
membership prices change when saved); once a change applies, earlier periods
are measured against the hours now (the reports' utilisation, as whenever hours
change); narrowing hours looks at confirmed bookings, not classes, blocks or
offers, and is not tested against a booking made at the same moment; the public
venue page shows today's hours, not announced ones
([hours from a date](../features/booking.md#hours-from-a-date)) (P3).

Also: there is no CSRF token, by design: cross-site writes are refused by
`SameSite=Lax` and an `Origin` check ([security](../architecture/security.md#requests-from-another-site)).
The content security policy still allows inline *styles* (a style cannot run
code); scripts need the response's nonce (resolved below).

### Booking and availability (B)

| ID | Defect | Evidence | Test to write first | Priority |
| -- | ------ | -------- | ------------------- | -------- |
| B161 | A promo code goes on a single paid drop-in class place booked online, checked by the shared discount engine and claimed in the enrolment's transaction, which is undone if the code is refused or the fee has changed. A place included in a membership, a whole term, several places enrolled together, a class place enrolled at the counter, a pass and a membership take no code: deferred by the team on 23 November 2026, the owner having delegated it ([roadmap](roadmap.md)) | `src/app/api/classes/promo/route.ts`, `src/app/api/classes/enrol/route.ts`, `src/lib/store.ts` | `tests/classes.test.ts`, `tests/class-allowances.test.ts`; the class form in a browser, and a refund of a discounted place | P3 |
| B162 | Narrowed on 15 December 2026 ([ADR 0110](../architecture/decisions/0110-a-six-digit-counter-code-finds-a-permission-kept-on-the-server.md)): the long encrypted string the desk pasted is gone; the customer shows a six-digit counter code or its QR code, which only finds a permission kept on the server, bound to the venue, the account, the code and the verified number, used only by the member of staff who looked it up and used up once by the booking ([a first-time code at the counter](../features/pricing.md#a-first-time-code-at-the-counter)). What remains, as decided: a first-time code at the counter needs the customer signed in with their current number verified; a booking through a venue's API key, a number not verified, and several bookings at the counter in one request (weekly, several courts, people named, a concession, an account, credit or a pass) take no first-time code; a new account on a new number with no linked history still counts as new. Not yet tried at a real desk: the hand-over, the customer's card on a phone and the scanner reading it with a real camera | `src/lib/counter-promo.ts`, `src/app/api/me/counter-promo/route.ts`, `src/app/api/admin/counter-promo/route.ts`, `src/app/api/quote/route.ts`, `src/app/api/bookings/route.ts`, `src/lib/store.ts` (`applyPromo`), `src/components/CounterPromoCode.tsx`, `src/components/CounterPromoEntry.tsx` | `tests/counter-promo.test.ts`, `tests/components/counter-promo-code.test.tsx`; the hand-over at a real desk, in a browser, with a phone's camera | P3 |
| B163 | A weekly booking's preview gives each date's price ceiling for any-court bookings and whole-booking all-day concessions, refusing a higher price before anything is settled; an off-peak or one-person concession gets no ceiling. A promo name is held at every venue it covers in one statement, so two codes cannot share a name at one venue; codes that already did before migration 0413 keep the name with the one customers were already given | `src/components/BookingBoard.tsx`, `src/lib/store.ts`, `db/migrations/0413_promo_venue_names.sql` | `tests/promo-weeks.test.ts`, `tests/promo-branches.test.ts`, `tests/promo-venue-names-migration.test.ts`; the codes 0413 set aside are listed for the venue's staff, as the owner decided (D15; migration 0506, `tests/promo-set-aside.test.ts`). An off-peak or one-person concession's weekly ceiling needs a finer server preview | P3 |
| B120 | The public privacy notice (`/privacy`) names no cookie: not the sign-in session's, the language's (`ms_lang`, and the language a link carries), or the Play sport preference (`ms_play_sport`, [privacy](../architecture/privacy.md#the-play-sport-cookie)). What it must say about strictly necessary and preference cookies is a legal question for the owner, not settled in code | `src/app/privacy/page.tsx`; the cookies: `src/lib/auth.ts` (`SESSION_COOKIE`), `src/lib/i18n.ts` (`LOCALE_COOKIE`), `src/lib/link-locale.ts`, `src/lib/play-sport-cookie.ts` | The notice names each cookie the site sets, what it holds and how long (`tests/privacy-notice.test.tsx`) | P3 |
| B129 | A coach's calendar subscribed before migration 0392 stops updating until the coach opens their page and subscribes to the new address; events are made again, as their identifiers changed | migration `0392`; `src/lib/coach-schedule.ts`; [programmes](../features/programmes.md) | — (a one-off for links made before 0392; staff may tell their coaches) | P3 |
| B134 | The demo, corrected on 10 December 2026, keeps its waiver, launch window, gym entry, day pass and plan after the venue starts trading (staff change them as any other); its badminton class has one place, a class having no more places than its court; it sets no minimum age on the kayaks, no pool lanes and no lifeguard requirement, which the app either cannot express for hire (a minimum age) or would refuse every swim without (a lifeguard rostered) | `src/lib/demo.ts` | — (a decision on a class's own activity, D-4, and a minimum age on hire, in the roadmap) | P3 |
| B150 | Found while fixing B124, 11 December 2026; narrowed the same day as the owner decided: the app now finishes a stopped booking request where each step is safe (paying from credit or the passes named, the venue's hold from when the booking was made, the booker's waiver, the language) and marks it reconciled ([a request that stopped after booking](../features/booking.md#a-request-that-stopped-after-booking), [ADR 0103](../architecture/decisions/0103-booking-attempts-linked-to-their-bookings.md#amendment-11-december-2026-finishing-a-stopped-request-and-seven-days-to-replay)). What remains is left to a person from the alert (`booking-attempts-stopped`, to the platform owners and by email to the venue's managers, [incident response](../operations/incident-response.md#a-booking-request-stopped-part-way)): a request stopped before its bookings' terms were settled (a coach, extras, a discount, the price check, an account), one with a person's step (payment at the counter, people named, a renewal, a member's guest, an override, a ladder challenge), one with an online payment started for an unpaid booking, one whose hold a number's no-shows or a guest surge would decide, and one from before migration 0397; the venue's managers see each one whose bookings are all at a venue they manage on *Needs attention* and mark it reviewed one at a time, which changes no booking or payment ([the venue's review worklist](../features/booking.md#a-request-that-stopped-after-booking)); one with no linked booking, or with bookings at more than one venue, is the platform owner's, whose *Dealt with* reconciles every one the alert named; news consent ticked on a request the app finished is not recorded. A request quiet two minutes between two of its steps (`ATTEMPT_ABANDONED_MS`) is taken over, and its next step then does nothing (`attemptStep`, [never both](../features/booking.md#a-request-that-stopped-after-booking)); that request is answered `ATTEMPT_BUSY` without its bookings (a retry is answered with the app's). The fence is tested on PGlite, with the pause between steps injected; two servers racing a step under way on Postgres have not been run | `src/lib/booking-attempts.ts` (`recoverStoppedAttempt`, `leftToAPerson`, `ATTEMPT_ABANDONED_MS`), `src/lib/attempt-fence.ts` (`attemptStep`), `src/app/api/bookings/route.ts` | Two servers racing a step under way, and a manager marking one reviewed while it is recovered, on Postgres | P3 |
| B154 | Found while keeping booking attempts seven days (B124), 11 December 2026. A booking request sent again after the retention run deleted its record is refused (`ATTEMPT_KEY_EXPIRED`) where the form's versioned key says it was made more than seven days ago, or where the digest kept of a retired key is still there (two days for a versioned key, 400 for an older opaque one; [a booking sent twice](../features/booking.md#a-booking-sent-twice)). An opaque key from an older page pruned before migration 0410, or sent again after its digest ended, is still a new request: for a chosen court it is refused by its own first booking, but one for any court (`venueId` and `sport`), or for places on a shared session, can book again. A phone whose clock is more than seven days slow, or more than a day fast, makes keys that are refused as soon as they are sent | `src/lib/attempt-key.ts` (`MAX_CLOCK_AHEAD_MS`), `src/lib/privacy.ts` (`ATTEMPT_MARKER_DAYS`), `src/lib/booking-attempts.ts` | `tests/booking-attempt-recovery.test.ts`; a request for any court with an opaque key sent again after its digest ended: the owner decides whether that should be refused | P3 |
| B158 | Found while showing a counter refund's status on My Booking and the account, 12 December 2026 ([what the customer sees of a counter refund](../features/payments-and-credit.md#what-the-customer-sees-of-a-counter-refund)). A booking paid at the counter and cancelled before migration 0346 that no manager has reviewed says the venue has not yet verified whether it was refunded, never that money is owed; one reviewed shows what was returned and the remainder recorded as not returned, without the staff's reason; and a cancellation on My Booking shows its status at once. No date is promised for a counter refund: the counter has no deadline configured | `src/lib/counter-refunds.ts` (`counterRefundStatus`), `src/lib/refund-text.ts` | `tests/counter-refund-status.test.ts`, `tests/historical-counter-refunds.test.ts`; a deadline for counter refunds, if the owner wants one, configured per venue and shown | P3 |
| B164 | Found while building the next free time on venue cards, 12 December 2026; the card's starts were fixed in part on 14 December 2026 (*B164, in part*, under [fixed since the audit](#fixed-since-the-audit)). What is left: a members-only venue's card has no time even for a member signed in (the answer is the same for everybody, and most who see it are not members); and a start after midnight that belongs to the business day before (a venue open until 2 AM, looked at at 12:30 AM) is not offered, as checkout refuses it, so the card gives the first start from the venue's calendar today. Neither says anything untrue: the time said is free, and *View availability* is said where none is | `src/lib/next-free.ts` (`nextFreeTimes`), `tests/next-free.test.ts` (*says nothing for a members-only or private venue*, *does not offer a past business date that checkout cannot book*) | A signed-in member's own request for their members-only venues' times (not the public one), if wanted | P3 |
| B165 | A booking's receipt says *Lights from* the time its quote used, kept with it from migration 0412 on (`bookings.lights_from_min`), and time added keeps its own. A booking made before migration 0412, or extended across two different lights times, says *Lights* with its amount and no time, since the time sold cannot be known. The amount (`bookings.lights_fee`) is always as sold | `src/lib/documents.ts` (`bookingSale`), `src/lib/booking-extensions.ts`, `db/migrations/0412_booking_lights_snapshot.sql` | `tests/court-peak-lights.test.ts`; none: an older booking's time cannot be recovered | P3 |
| B167 | Found while building the bottom bar on a phone, 12 December 2026 ([the bottom bar on a phone](../development/design-system.md#the-bottom-bar-on-a-phone)). The bar gives way to a page's own sheet or action bar, to typing and to a short screen: by CSS `:has()` where the browser has it, otherwise by a fallback in `BottomNav` that watches the page and the focus. In such an older browser the bar stays hidden until that fallback has looked, and without scripts it stays hidden (the header's menu has the same four places). Not measured in a browser: the bar's height at 200% text, the safe area on a phone with a home indicator (the pages do not ask for `viewport-fit=cover`, so `env(safe-area-inset-bottom)` reads 0 and the bar sits at the foot the browser gives the page), and the booking sheet on a real phone; `scripts/mobile-audit.mjs` now checks the bar goes once a slot is picked, but has not been run since | `tests/components/bottom-nav.test.tsx` (classes, the stylesheet's rules in the form Safari 15.4 to 16.3 reads, every bar at `bottom-0` marked, the fallback with an action already open, added late or taken away, typing and a checkbox) | A phone run of `scripts/mobile-audit.mjs` with a slot picked, the bar's height at 200% text, and a browser without `:has()` | Low |
| B169 | A membership renewing by itself takes its plan's changed benefits only where the latest renewal email sent to the account before the provider's own time of payment named exactly those benefits and was sent seven full days or more before it; otherwise the next term keeps the benefits and version it was sold with. Every change counts, better or worse, since a mixed change cannot be called an improvement; a payment time the provider does not give, or gives ahead of the server's clock, is no notice. A member whose renewal emails do not reach them (no address, a bounce, an address changed since) keeps the old benefits term after term. The key of a renewal email that names changed benefits changed with this, so a member already told of a change is told once more. What is charged is not changed; a term with no benefits snapshot cannot be reconstructed. Seven days, counted to the earlier of the payment and the start of the day the new term begins, and treating every change alike are product policy, decided by the owner on 15 December 2026 ([ADR 0115](../architecture/decisions/0115-seven-days-notice-before-changed-renewal-benefits.md)); whether they meet consumer law in Malaysia and Singapore is for a lawyer ([legal review, L17](../operations/legal-review-packet-2026-11-08.md#l17-automatic-renewal-and-changed-membership-benefits)) | `src/lib/membership-renewal-notice.ts`, `src/lib/membership-purchases.ts`, `src/lib/gateways/stripe.ts` | `tests/membership-renewal.test.ts`, `tests/membership-renewal-reminders.test.ts`; against Stripe and a real mailbox, not verified | P3 |
| B170 | Found while building renewal reminders, 12 December 2026 (brief item 13). Why a renewal stopped is kept from migration 0406 on: one stopped before reads *No longer renews by itself*, never *you stopped it* or *the card kept failing*, and gets no *failed* email. That Stripe's `customer.subscription.deleted` says `cancellation_details.reason` `payment_failed` for failed payments is read from its documentation and tested against a stand-in, never a real event | [renewing automatically](../features/pricing.md#renewing-automatically) | The Stripe test-mode check: a subscription whose test card fails until Stripe cancels it, read as *failed* | P3 |
| B172 | Found while building recent searches, 12 December 2026 (brief item 36). The front page's recent searches are kept in the browser (`localStorage`) until cleared, so on a shared or borrowed device the next person sees the activities and places typed before; only the front page's panel records them, not a search changed later on `/search`, `/games` or `/classes` ([recent searches](../features/discovery.md#recent-searches)). Kept on purpose, as the owner's brief of 12 December 2026 (item 36) asked for recent searches kept in the browser, with no account-level history: no day and no phone position is stored, a line under them says they stay on this device, and each can be removed; *Clear all* in one tab (or the site's data cleared) empties the panel in the others, and a page brought back from the browser's cache reads them again | `src/lib/recent-searches.ts`, `src/app/HomeSearch.tsx`; `tests/components/recent-searches.test.tsx` (another tab's clear, a page from the cache); the browser scenario `tests/uat/recent-searches.uat.ts` (two searches, reopened, a separate browser, *Clear all* in two tabs, reload), passed in the release check of `ae39fda` | None: kept as the brief asked | Low |
| B173 | Found while building groups of customers for news, 12 December 2026 (brief item 37). A consenting customer is matched to their bookings by the email address they agreed with or the account it belongs to, and, since 15 December 2026, to a booking with neither an account nor an address made under the number their account has verified now, where no other account holds it verified (`samePerson`, `VERIFIED_KEY` in `src/lib/marketing.ts`; a booking at the counter by phone alone). Still not theirs: a booking under another address of theirs, or their memberships other than by account, so they can be counted as *not back* and sent a *we miss you*; and the bookings made on a number before they verified it count as theirs, though a recycled number's earlier holder made them ([news from venues](../integrations/messaging.md#news-from-venues-marketing-email)) | `tests/marketing-segments.test.ts` (*B173*: matched by a verified number at that venue only; not by an unverified, changed or shared number, nor over a booking under another account or address, nor after consent is withdrawn) | Matching by another address needs proof it is the person's; a recycled number would need the bookings dated after its verification, which would drop true visits made before it | Low |
| B182 | Found reviewing group plans, 15 December 2026; narrowed the same day under the owner's brief (section 8): an organiser can now make a plan verified, one ballot per signed-in account with a confirmed email whatever the browser (migration 0495, [ADR 0112](../architecture/decisions/0112-group-plans-voting-modes-calendar-identity-and-retention.md)). What remains is casual voting, the default the owner chose to keep: a ballot is one per browser, not per person, so anybody with the link can vote again from another browser or a private window, up to the plan's 50 ballots and the vote rate limit of 30 per 10 minutes per address. The plan now says so while the poll is open; the organiser picks the date, and votes book or pay for nothing ([group planning](../features/group-planning.md#voting)) | `src/lib/group-plans.ts` (`voteOnPlan`) | `tests/group-plans.test.ts` (ballot cap; verified voting across two sessions), `tests/components/group-plan-panel.test.tsx` (the casual line) | Low |
| B213 | Found building Save My Game's calendar identity, 15 December 2026. A group plan's calendar entry keeps the plan's identity, so importing a replacement booking's `.ics` replaces the original's in calendars that honour event ids ([ADR 0112](../architecture/decisions/0112-group-plans-voting-modes-calendar-identity-and-retention.md)); but *Add to Google Calendar* is a link that carries no identity, so a friend who added the original that way gets a second entry and must delete the old one by hand (the page says so after a restart), and no calendar is told of a cancellation by itself | `src/lib/group-plan-calendar.ts` (`groupPlanGoogleCalendar`); `tests/group-plans.test.ts` shows the `.ics` identity kept | None until decided: a subscribed calendar feed per plan would update itself, at the cost of another long-lived link | Low |
| B225 | Found splitting the English by page (B181), 15 December 2026. `tests/phrase-parts.test.ts` sees the phrases a client module names: a key written in it, a counted phrase's stem, and the keys a template or a sum begins. A phrase's name that reaches a client component as data (in a server's answer, or a prop from a server component) and that the component does not name itself, by its key or its family, is not seen: if its part is not one the page loads, the browser shows the phrase's name in English and differs from the server's render. None was found when the split was made (every `t()` of a name not written in the module was read: approvals, refusals by code, brackets, levels and the rest name their families); in development the browser's console reports such a phrase ([ADR 0116](../architecture/decisions/0116-english-phrases-in-parts-imported-by-the-modules-that-say-them.md)) | `tests/phrase-parts.test.ts` (`named`), `src/lib/i18n.ts` (`missing`) | A browser run of every page in English with the console's reports counted (an end-to-end check), or the phrases a server sends typed by part | P3 |
| B226 | Found splitting the English by page (B181), 15 December 2026, and left as decided there ([ADR 0116](../architecture/decisions/0116-english-phrases-in-parts-imported-by-the-modules-that-say-them.md)): a page in Malay, Chinese or Tamil fetches that language's phrases for every page at once (every part but the server's, `src/lib/phrases/ms/index.ts` and the others), 380 to 430 kB of source in Malay and Chinese and 970 kB in Tamil, whose script takes more bytes, once and cached, rather than its own parts; and `/venue/[id]` carries every refusal's English (`src/lib/phrases/errors.ts`, 92 kB) because the pass picker writes its explanation from a refusal's code (`errorText`) | `src/lib/i18n-deferred.ts`, `src/components/BookingBoard.tsx`, `tests/page-weight.test.ts` (the reason beside the budgets) | A language's parts fetched with the page's English parts, waiting for each before the module that says it runs; the pass picker's codes named as phrases of the venue's part | P3 |
| B219 | Found fixing B189, 15 December 2026. Small grey hints and captions on staff screens that are not a field's label (`text-slate-500` in a paragraph or span, several hundred places in `src/components/admin`) keep their colour: 4.5:1 or more on white and the page, but under it where one sits on a grey or blue tint (4.35:1 on `slate-100`, 4.47:1 on `brand-50`, 4.15:1 on `brand-100`). Which hints sit on which panel is not known from the source alone | `src/components/admin/*` | axe's *color-contrast* on each staff tab at 390 and 1,280 px, then the hints it finds moved to `text-fg-muted` | P3 |
| B195 | Found while building the offline schedule, 15 December 2026 (owner decision D7). The optional on-only offline schedule is a snapshot of the last successful poll: offline, a booking cancelled or moved after it can still light its court, and one made or moved after it does not light until MySenam answers again (staff use the local control). A restriction of the decided design, kept bounded by the schedule's maximum age (240 minutes by default, at most 720) and by its never switching off ([offline behaviour](../../edge/README.md#loss-of-supervision-and-offline-behaviour), ADR 0107) | `offlineSchedule` in `edge/src/local-state.mjs` | `edge/tests/local-state.test.mjs` (*a schedule is a snapshot*) pins the behaviour; a schedule signed and pushed by MySenam would need a server change | P3 |
| B196 | Found while building the offline schedule, 15 December 2026. The cached schedule is used only in the boot it was read in, with the wall clock having moved as boot time did: after a reboot (a power cut, say) it waits until MySenam is reached again, so a cut that also takes the internet down leaves lights as staff set them. Kept on purpose: a gateway without a battery-backed clock cannot tell the time after a reboot without the network | `plan` in `edge/src/local-state.mjs` | `edge/tests/local-state.test.mjs` (*after a reboot*); trusting a verified hardware clock would need the OS's time-sync status read, not built | P3 |
| B197 | Found while building restart persistence, 15 December 2026. A hold file (`holds.json`) that cannot be trusted (unreadable, wrong checksum or version, dated ahead) suspends automatic off on every output for four hours, since nobody can tell whether a session was in progress; with nothing booked, lights already on can stay on that long unless staff switch them off. Logged and the file kept aside; the bound is fixed, not configured | `holdStore`, `controller` in `edge/src/core.mjs`, `edge/src/local-state.mjs` | `edge/tests/local-state.test.mjs` (*a corrupt or tampered hold file*); the four hours, recorded in ADR 0107, are the default in force while the owner answers [R1](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner) | P3 |
| B198 | Found in the energy review, 15 December 2026 (brief §24). The cost-per-booking report refuses a meter together with one it is declared to include (`includes`), but overlapping meters not declared that way are still summed on the operator's word (`nonOverlappingMetersConfirmed`), and a main meter's remainder after its sub-meters (other loads) is not computed: a report holds the main meter or its sub-meters, not both | `edge/src/energy-cost.mjs` | `edge/tests/energy-cost.test.mjs` (*a meter and a meter it includes*); the remainder needs aligned intervals and a tolerance for meter accuracy | P3 |
| B203 | Found building guardian access, 15 December 2026. A child's place booked at the counter is on the guardian's account only through the relationship recorded when it is booked: exactly one live guardian of the child whose number (on their account, or as the counter's contact) is the booking's. A place booked before migration 0475, or on a number two of the child's guardians share, records none, so it is on no account, and its guardian uses the booking's link, the counter's re-issue, or *Your family's sessions*; nothing is filled in later from matching phone numbers, by design. Another guardian of the child sees the session there and never the booking | `src/lib/participants.ts` (`relationshipOnNumber`, `placeParticipants`), `src/lib/store.ts` (`HELD_THROUGH_RELATIONSHIP`), `db/migrations/0475_booking_access_by_relationship.sql` | `tests/booking-recovery.test.ts`, `tests/booking-access-migration.test.ts`; kept as decided (D19, [ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md)) | P3 |
| B224 | Found while making renewal notices auditable, 15 December 2026 (ADR 0115). A renewal email about changed benefits says the change applies where it is written seven days and an hour or more before the renewal day begins in the venue's time; if the outbox delivers it later than that (retrying a failing mail server), it is no notice, the next term keeps the previous benefits, and only the account page says so: the email is not corrected. Renewals sold and renewal emails written before migration 0505 have no record of what decided them or what was said, and are not reconstructed; the record holds the account's id, not the address the email went to. No screen shows staff the record yet: it is read in the database | `src/lib/membership-renewal-notice.ts`, `src/lib/standing-notices.ts`, `db/migrations/0505_membership_renewal_records.sql` | `tests/membership-renewal-reminders.test.ts` (*a renewal email about changed benefits, and the record of it*); a staff view of a member's renewal record | P3 |
| B206 | Found while building the counter code, 15 December 2026. The six digits are shown once, in the answer that makes them; only their keyed hash is kept. A customer who reloads the venue's page, or opens it on another device, sees no code and presses *Get my counter code* again, which ends the one shown before | `src/lib/counter-promo.ts` (`issueCounterPromo`), `src/components/CounterPromoCode.tsx` | Shown once is the default in force while the owner answers [R9](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner): keep the digits on the customer's device for the code's ten minutes (the browser's session storage), or a new code is enough | P3 |
| B207 | Found while testing the counter code, 15 December 2026. Two counter bookings for the same customer at different times, made at the same moment with the same counter code, both lose the first-time code (each is the other's earlier booking under the first-time rule, and a request that settles at once refuses a refused discount), so the desk books one again; two bookings of the same game at once give it to one. The permission and the first-time key never let both have it | `src/lib/store.ts` (`firstTimeRefusal`, `applyPromo`), `tests/counter-promo.test.ts` (*two bookings at different times at once*) | Both losing it is the default in force while the owner answers [R9](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner): whether two bookings of one request or desk at once should leave one with the code | P3 |
| B191 | Found while building door reversals, 15 December 2026. MySenam never learns whether a person went through a door: no door reports a passage, so the desk's door events show no *confirmed passage*, no *outcome unknown* (the gateway's own judgement), no gateway communication failure and no lock or turnstile feedback, and a reversal is staff's word that the person did not pass (refused only where a later exit, a later pass or a later entry says otherwise) | `src/lib/door-events.ts`, `src/lib/entry-reversals.ts`; `entry_device_events` holds only MySenam's answers | A door or gateway call reporting a passage or its own failures, tried against a real door, once one is chosen | P3 |
| B193 | Found while building gateway credentials, 15 December 2026. The venue's venue-wide occupancy keys and any-door entry keys made before gateways had keys of their own keep working; they are marked *broad* with a note to replace them, and nothing stops or expires them | `src/lib/api-keys.ts` (`broad`), `src/components/admin/IntegrationsPanel.tsx`, `src/components/admin/GatewaysPanel.tsx` | Kept as decided (D12: backward compatible); a date after which a broad key stops, if the owner sets one | P3 |
| B216 | Found in the Fill My Empty Courts rebuild of 15 December 2026 ([ADR 0113](../architecture/decisions/0113-fill-my-empty-courts-by-unused-court-hours.md)). Unused court-hours count each minute a booking a customer could make now would cover, so a free stretch the court's fixed lengths cannot fill exactly counts whole: 90 free minutes on a court that sells only 60-minute bookings starting every 30 count as 1.5 court-hours, of which one can be sold. Rules whose lengths step by their start interval are exact | `src/lib/court-fill-capacity.ts` (`bookableSpans`) | That fixture, with the intended figure decided first | P3 |
| B217 | Found in the same rebuild. Offers start on the hour: a court whose starts are not on the hour (every 90 minutes from midnight) can be given an offer only at those starts that fall on one; its other free time is counted in the unused court-hours but no code is offered for it | `src/lib/court-fill.ts` (`slotFor`) | A court starting every 90 minutes offered at each of its starts, once wanted | P3 |
| B218 | Found in the same rebuild. Each activity's figures are its own: a floor sold for two activities (a futsal pitch over badminton courts, a court offering two activities) is in each activity's unused court-hours, and an offer may be approved for the same time in each, so their uses together can exceed what the floor holds. No court is double booked: each booking still needs its court free | `src/lib/court-fill.ts` | A fixture of a pitch over courts of another activity with an offer in each, with the intended limit decided first | P3 |
| B236 | Found while adopting gateway credentials in Edge, 15 December 2026. MySenam Edge uses a gateway's keys one per job (occupancy reads, the heartbeat, the door client's entry), but: it cannot tell a gateway's occupancy key from a venue-wide one (both `ms_o_`), so its configuration's `credentials` says which, and a mistaken `venue-wide` with a gateway's key only shows as heartbeats refused (`403`, logged as *not accepted*); a rotated key is taken up only when the service restarts with the new value (the old one works 24 hours); the setup wizard does not make keys (a manager does, under *Gateways*); and the offline schedule is still sealed locally with the occupancy key, not signed by MySenam (B195). Not tried on a real gateway against a real server ([Edge's keys](../../edge/README.md#mysenam-keys)) | `cloudKeys` in `edge/src/config.mjs`, `cloudClients` in `edge/src/main.mjs` | `edge/tests/credentials.test.mjs` pins what is built; a key that says what it is for (a server answer naming its capability) would let Edge check, not built | P3 |
| B247 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels). The sales page for venues (`/for-venues`) shows screenshots taken on 6 December, before the product redesign (the old day list, a *no-show?* before a booking starts, which B229 removed), and its tour, demo and capability list say nothing of the counter code, Fill My Empty Courts or reversing a door's admission; nothing it says overclaims (every integration is marked not yet live-verified, the doors' hardware is the venue's) | `src/assets/for-venues/`, `src/components/fit/ProductTour.tsx`, the `gcap.*` phrases | `node scripts/for-venues-shots.mjs` against a demo install, and the tour and capability list brought up to date | P2 |
| B248 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels). The staff dashboard's day list moves as it loads: the panels under the tabs and the search form are pushed down when the day's card and the *Loading…* box arrive (layout shift 0.23 to 0.52 on a tablet at 820 pixels, 0.10 at 1280, none at 390) | `src/app/admin/page.tsx`, the bookings tab's placeholder | Space held for the day's card and the list while they load, then `scripts/mobile-audit.mjs --only perf --pages desk` | P2 |
| B249 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels). Staff tables with a header cell that has no text (*Courts & rates* two, *Credit* three, *Venue details*, *Reports* and *Integrations* one each), an unnamed search form among others on *Credit*, and headings that skip a level (My Booking's *Need help*, the schedule's *The day to the minute*, *Courts*) | The staff tabs named, `src/app/my-booking/` | A name for each such header cell (visually hidden where the column is a control), the form named, the levels corrected; axe then shows none | P3 |
| B250 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels). A few staff screens still write a date or time as stored: an API key's *last used 2026-12-15 5:32 PM*, live occupancy's *05:17 pm* where the rest says *7:00 AM*, and `NoShowMarksPanel` and `QrCheckIn` build a date from the raw value (read in the code, not seen on screen) | `clock.when` in the integrations settings, the live occupancy panel, `NoShowMarksPanel.tsx`, `QrCheckIn.tsx` | Each through `longDate` and the staff clock, with a test like `tests/staff-date-words.test.ts` | P3 |
| B251 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels). Signed out, `/teams` asks `GET /api/teams` on every load to learn that nobody is signed in, and the browser's console shows the 401 | `src/app/teams/page.tsx` (`load`) | Ask only once the page knows somebody is signed in | P3 |
| B252 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels). Each refused row of the desk's door events says why twice, *Unknown code* and then *Code not recognised* | `src/components/admin/DoorEvents.tsx` | One wording per refusal | P3 |
| B253 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels). Reports' demand summary leads with *At the counter brought the most bookings: 6 of 575* when 569 (99%) record no source: true, and misleading | `src/lib/report-answers.ts` | Say first that most bookings record no source, or leave the sentence out until enough do ([reporting definitions](../features/reporting.md#definitions)) | P3 |

Also, in [tournaments](../features/tournaments.md):

- A correction never rewrites a match already played. Where it means the
  wrong competitor went on, the tournament is held under review until a
  manager lets the results stand or replays them; a replay that changes who
  goes on again is a correction, and possibly an issue, of its own (by
  design). Replaying is refused where the right competitor has left or is
  already elsewhere in the main draw's third-place match; in a double
  elimination or a consolation draw both routes of one correction are replayed
  together instead (P3, [ADR 0032](../architecture/decisions/0032-consolation-draws-and-double-elimination.md)).
- Sport templates are common club practice, not federation regulations:
  an event run under a governing body's rules needs its rules checked and
  set before the draw. Counts of tops and zones (bouldering) are built
  ([counted performances](../features/tournaments.md#counted-performances)),
  without a semi-final round (P3).
- Divisions of a competition are added before any draw, and keep a player
  apart only by account: a partner named in
  doubles, or a roster name, is not known to be the same person in two
  divisions. Ages come from dates of birth entrants declare, not checked
  against a document; the level is shown, not enforced; a team's roster is
  names its captain typed, not accounts (P3).
- In a performance event, competitors level for the final's last place wait
  for the organiser's choice; a heat correction that would change who swam a
  final with results is refused, and a re-swim is arranged by hand (P3).
- An official's link is a bearer link: whoever holds it can enter that
  tournament's results until staff withdraw it or the tournament ends
  (P3, by design: officials are often volunteers without an account).
- Box leagues share the competition rules for scores and tables, but are
  still their own engine for seasons, boxes and result states; a league match
  always has a winner. They use the shared rules (`scoreRefusal`,
  `standings`) with their own result functions in `src/lib/leagues.ts`,
  since `recordResult` is bound to knockout progression and corrections; by
  the owner's decision of 27 October 2026 that is the design, and
  `AGENTS.md` says so (P3, by design).

Also, in [open games](../features/matchmaking.md#moving-a-game-to-another-time):

- A proposal waits a day at most (or until the new start, or the
  cancellation cutoff), not a time the venue sets (P3).


Known limits of the [booking time model](../architecture/booking-time-model.md)
(the owner's decisions and the defaults chosen for open questions are listed
there):

- **Measured at marketplace size by hand** ([results](../development/testing.md#results)),
  before and after B12–B14 were fixed; not in CI, so a slower query is
  noticed only when somebody runs it again. `tests/query-plans.test.ts`
  checks the indexes are used, not the timings (P2).
- **A booking is retried where it really collides.** Rows that point at a
  booking are checked at commit (migration 0206), which removed the one
  read unrelated bookings shared (see *fixed since the audit*, B30); a
  booking that still collides with another is run again, and one still in
  conflict after ten tries is refused as busy (`BUSY`, 503 with
  `Retry-After`), never half done. Concurrency is measured on one machine,
  not under production load ([booking concurrency](../architecture/booking-concurrency.md)) (P3).
- **Where the clocks change, the hour of the change is not sold**: a
  booking touching it is refused, a manager's too, and its starts are not
  offered ([booking time model](../architecture/booking-time-model.md#time)).
  No country MySenam is sold in changes its clocks, and
  `tests/time-zones.test.ts` fails if one is added to the region table:
  adding such a country is a decision of its own (P3, by design).
- **Exact shared separation on fungible places is not modelled**: places
  are not told apart, so nothing says which booking follows which on a
  unit. A venue says how a shared facility turns over: per place, its gaps
  and cleaning added up (the default, as before) or the longer of the two
  (a fleet's own turnaround), or the whole facility, kept clear between
  sessions, where separations are shared exactly
  ([shared facilities](../architecture/booking-time-model.md#shared-facilities-how-they-are-turned-over)).
  Per place never sells closer than the rules ask, and can refuse a time a
  per-unit assignment would allow (`tests/shared-turnover.test.ts`) (P3, by
  design: an exact model needs an assignment of bookings to units, which a
  count of places cannot enforce).
- **Gaps across a change of the clocks**: the database measures separation
  in real minutes, the board in minutes on the clock; across a change a
  start could be offered and then refused (P3; no country sold in changes
  its clocks).
- **The old tables are gone** (migration 0091): rolling back the upgrade is
  restoring the backup taken before it
  ([deployment](../operations/deployment.md#upgrading)).

### The front desk

What the counter's one-screen tools ([check in & paid](../features/venue-operations.md#check-in-and-live-crowd-levels),
[a walk-in at the counter](../features/venue-operations.md#a-walk-in-at-the-counter),
[the day list](../features/venue-operations.md#the-day-list),
[more time on a booking](../features/venue-operations.md#more-time-on-a-booking)) do not do:

- **Scanning customers in** ([the scanner](../features/venue-operations.md#scanning-a-customers-qr-code)),
  as accepted on 5 December 2026: the camera needs a secure page (HTTPS) and
  the browser's permission, else the booking code is typed; it checks in
  single bookings (a weekly booking's `SR-` code is not one: scan or type
  that week's own code), not people on an entry with no set time; it takes
  no payment by itself. Reading a code from a camera has been tested with a
  fake camera only, not yet on a real iPhone or Android phone at a desk.
- **What *Extend* does not do**: a booking held for a payment online, or with
  a payment page open, is refused (`EXTEND_SETTLED`); one on an account is
  refused once invoiced, on a closed account, past its limit, or while an
  invoice is overdue past the venue's block, with no override there (a
  manager books the extra time as a booking of its own, with a reason, which
  the court's buffer may not allow straight after it). Part-paid, the time
  added goes on the booker's remainder only, as other players' shares are
  fixed amounts. The time added is priced without the booking's discounts; a
  lesson or class is not extended; no manager goes past the court's rules
  with it; a customer cannot extend a booking themselves online (P2).
- **A paid booking's extension is taken at the counter only**: by cash, QR,
  transfer or card, never online, and its receipt carries the venue's tax as
  it is when the time is added, not the rate the booking was sold at. Moved
  to another time or court afterwards, the booking moves with its extra time
  and a cheaper move's difference goes back on the booking's own payment
  ([a paid booking moved to a cheaper time](../features/payments-and-credit.md#a-paid-booking-moved-to-a-cheaper-time)),
  not on the extension's method. The cancellation dialog's *give back* button
  names the booking's own method; time added by another method goes back by
  its own, as the line above the buttons says (P3).
- **In & paid is two steps on the server**, in one request: checked in, then
  marked paid. A payment refused after the check-in (the booking paid
  meanwhile, say) leaves it checked in and unpaid, said beside the booking
  (P3). The same holds for *Extend* then *paid now*, and for *Check them in
  now* on the counter form, which checks in only the first booking of
  several courts booked together and not a weekly series (P3).
- **The counter's lookup finds by bookings only**: a customer known here
  only by a pass, a membership or credit, never booked under the number, is
  not offered; the number is matched from its start (five digits or more
  anywhere in the number is the day list's search, by Enter). Counted per
  staff account (240 an hour) as the other staff lookups are, in memory per
  process unless shared limits are on (P3).
- **A note's history is still shown in a browser alert** in the day list
  (`window.alert`). Its confirmations (marking a paid booking unpaid, a
  no-show, letting strikes off, a paper waiver, blocking a number, an
  account past its limit) are asked in the page's own dialog; the lapsed
  member's admission and the customer's note are asked in the row (P3).
- **The acceptance scenarios that admit a lapsed member** (*Membership W*,
  and the suspension step of round 7) were changed for the question asked
  in the row and *In & paid*, and have not been run since: they run on the
  AI VM with the next release check (kind 4).
- **Hire kit on a booking of several items is settled per booking, not per
  item** ([equipment hire](../features/venue-operations.md#equipment-hire-and-deposits)):
  the deposit is the resource's figure for each item (decided 22 November
  2026, the owner leaving it to the team), but it is one deposit, one return,
  one condition and one note for all of them. Damage to one kayak of three is
  recorded against the booking, with which one said only in the note, and
  what is kept is limited by the whole deposit; the items cannot come back at
  different times. The deposit is worked out when the kit is handed over: a
  place taken off the booking afterwards does not change what is held (P3).
- **Nobody is reminded that kit is overdue**: *Kit still out* and the
  booking's kit chip mark it *Overdue* for the desk once the booking's end
  has passed, and the desk calls; no message goes to the customer or the
  venue's staff on its own (P3).

### Activities

What the [activity catalogue](../features/activities.md) does not yet do:

- **Basic and specialised activities lack a way they are commonly sold**:
  cycling heats, and choosing a kind within one fleet of boats or boards.
  (Launch and tide windows for water hire and a range officer for each archery
  session are built: [launch and tide windows](#launch-and-tide-windows),
  [rosters and supervision](#rosters-and-supervision).) Each is in the
  [support matrix](../features/activities.md#support-matrix) and the
  [roadmap](roadmap.md); operators see the note as they pick one (P2).
- **Lanes sold by the game and given on arrival** (accepted restrictions):
  a lane is reassigned only to one free for the booking's whole time, so a
  late arrival cannot take a lane free only for what is left; *Add a game*
  works only on a booking nothing is paid towards yet, priced without its
  discounts, as *Extend* on a booking by time is
  ([more time on a booking](../features/venue-operations.md#more-time-on-a-booking)); a waiting list for a
  time, an approval application's slot and a manager's booking outside the
  rules are not offered on such lanes; passes that count time count the
  minutes a game booking holds (untested). Bowling venues sell by the game
  from this release: one that wants to keep selling by time sets the game
  minutes to 0
  ([booking](../features/booking.md#by-the-game-and-a-lane-given-on-arrival)).
- **Entry with no set time** (accepted restrictions): self check-in admits
  only the account holder (children at the desk); its page and its printed
  [poster](../features/venue-operations.md#the-self-check-in-poster) carry no
  secret, so a signed-in customer could check in from elsewhere on their own
  membership or pass (recorded as their own check-in, never as seen by
  staff); the entry desk finds people by phone number, not a scanned code
  (the [scanner](../features/venue-operations.md#scanning-a-customers-qr-code)
  checks in bookings only); a booking made for now is not refused for people already in on
  entry, so the floor can briefly pass its places; the occupancy grid counts
  entries as people and the report's utilisation leaves them out; a plan's
  single activity is set through the route, not the screen; the self
  check-in page shows times in the install's zone; a day pass is valid from
  its first use, not a chosen date
  ([entry](../features/venue-operations.md#entry-with-no-set-time)).
  **Decided (the team's decision of 23 November 2026, [ADR 0090](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md)):**
  the persona review of 22 November 2026 asked whether self check-in in
  unstaffed hours should need an induction, as a door code does. It does now:
  a customer letting themself in on an entry resource, by the check-in page or
  a venue's door, at a time nobody is on the counter, must be inducted at the
  venue (`NBK_INDUCTION`, one shared function); the desk is not asked
  (`tests/entry-devices.test.ts`). A 24-hour gym can now let members in by its
  own turnstile on these rules ([doors and turnstiles](../features/venue-operations.md#doors-and-turnstiles)).
  **Decided (23 November 2026, under the owner's delegation):** entry with no
  set time at a time nobody is on the counter does not ask that the resource is
  marked *unmanned*, as a booking's door code does: the venue's staffed hours
  decide, and outside them only inducted members let themselves in, which is
  the safety the unmanned mark protects.
- **An operator's own activity** is named in English unless they give the
  other languages, and is *basic* until someone reviews whether its
  workflow fits the models (P3).
- **Sign-offs online rest on the customer's account.** A sign-off counts
  online only for the account staff linked it to or one that has proved the
  number; where an install has neither WhatsApp nor SMS to prove numbers
  with, only linked sign-offs work online. At the counter and through the
  venue's API key the number is taken on the staff's or the venue's word.
  A first lesson or registration no longer needs the counter where the
  venue takes applications online ([registering online](../features/activities.md#registering-online-for-approval));
  a coach's lesson is not held with an application (court time is), and is
  booked once approved (P3). Online, every place on such an activity must be
  a named person with a sign-off of their own; unnamed extra places are booked
  at the counter, since one sign-off covers one person.
- **Approval applications are kept for provisional periods**: documents
  90 days after the decision, the review window 30, closed records 365 and
  refused or unscannable documents 7, product policy the owner accepted, not
  legal requirements; the platform owner can change them within bounds, and
  the dashboard and privacy notice say they are provisional until a legal
  review is recorded (per jurisdiction, with the reviewer's role, firm,
  periods covered and a reference to the written advice; recorded by the
  owner, not verified by MySenam), which needs a Malaysian and a Singaporean lawyer's
  answers to the questions in [privacy](../architecture/privacy.md); deleted rows
  stay in backups until those age out (about two weeks) (P3, kind 7).
- **The erasure ledger off-site is tested against a stand-in only**: entries are copied off-site in signed segments within a minute and with every set, and a restore that cannot show the ledger complete (always after losing the server) is not served until acknowledged; an erasure made after its entry last left a lost server (normally under a minute, longer while copies fail, which raises `erasure-ledger-offsite`) is redone by hand; one the restored copy blocks (credit, a pass, a hold) is raised to the owners rather than forced; retention periods an activity shortened after the backup are not in the ledger (the install's, which bound them, are) ([backups](../operations/backups.md#after-a-restore)) (P3).
- **Taking one person off a booking has limits**: shares other players paid
  (a split share or an open game's), each worked out from the whole price,
  refuse it, as does part of a booking paid online that is no deposit of the
  booker's and a payment page open (the booking's or a friend's share); a
  lesson is booked as one with its coach and an open game's players leave the
  game; a class place is withdrawn by cancelling that child's enrolment; a
  credit note on a company or school account waits for the account's next
  invoice, so a closed account with nothing more to invoice keeps it until the
  venue settles it by hand; the notice is an email only (no WhatsApp template); QR self
  check-in and door codes check a booking in as a whole, though the door asks
  for each person's own eligibility ([taking one person off](../features/booking.md#taking-one-person-off-a-booking)) (P3).
- **Benefits by scope have gaps** ([ADR 0025](../architecture/decisions/0025-benefits-and-privileges-by-scope.md)):
  memberships for a participant and family memberships bought online are
  verified only against stand-in gateways (a family membership is held by the
  buying account; a purchase holds its people for 60 minutes, a Stripe page
  closing with the hold and a Billplz bill's late money made or owed back; a
  Stripe Checkout session completed with its payment still processing
  releases the hold at once, and money landing after another purchase for the
  same people is owed back; a refund made in Stripe's own dashboard is
  recorded and raised to staff but changes no membership by itself, and one
  made in Billplz's dashboard is seen only when staff mark it, Billplz
  reporting no refunds); changes of whom a family membership covers
  made before migration 0192 were not recorded, so those terms count only
  whom they cover now; memberships can be suspended for a period and
  reactivated, but a booking at an ordinary venue priced at a member rate
  inside a suspension keeps its price and is not flagged (a booking does not
  record the membership that priced it), and a move or a waiting-list offer
  asks membership before its transaction, so a suspension saved at the same
  instant can miss it (the booking path asks again inside its transaction),
  and a members-only venue's page still invites a suspended member to sign
  in and ask to be linked, though booking tells them it is suspended; a court reserved whole while its booker was
  a member is flagged, not barred, when the membership stops (a booking
  privilege, checked when booked) (P3).
- **Changing a lesson's coach has limits** ([one-to-one coaching](../features/programmes.md#one-to-one-coaching)):
  customers cannot change the coach; lessons paid with a lesson pack, a
  deposit or shares others paid keep their coach (cancel and book again). A
  dearer coach's difference is paid at the counter or, where the venue takes
  payment online, online from the coach-change email or the booking page; it
  counts in the day's expected and outstanding figures, not yet in the month's
  report. Online payment is checked against stand-ins only (P3).
- **Guardians recorded by name and number** agree, withdraw or have their
  number checked by a code staff send to it; where no code can be sent, a
  manager records an in-person agreement, flagged for review and recorded as
  no proof of authority. Their notices go only by WhatsApp to a number a code
  has come back from (the outbox has no SMS channel, and the
  `mysenam_guardian_notice` template is prepared in four languages but not
  submitted to Meta; a notice goes in the language of the code that came back,
  or the install's first language for a guardian confirmed before migration
  0198), otherwise a task
  for the venue (also when a notice is abandoned or reported undelivered). A guardian's relationship and
  authority remain their declaration, reviewed by staff only where an activity
  asks it, never verified ([ADR 0023](../architecture/decisions/0023-participants-apart-from-accounts.md)) (P3).
- **A catalogue change** made on one instance reaches the others within a
  minute (the cache), and the browser on its next page (P3).
- **Country names exist for countries the app is not yet sold in** (sepak
  takraw in Thailand and the Philippines); they take effect only once that
  country is added ([regions](../product/regions-and-tax.md)).
- **The column is still called `sport`** in the database, URLs and the public
  API, for compatibility; it holds any activity
  ([ADR 0011](../architecture/decisions/0011-activities-as-data.md)).
- **The integrity check** looks from yesterday on and lists up to 50 problems
  of each kind ([monitoring](../operations/monitoring.md)).

### Languages

The customer pages, booking messages and refusals are in English, Malay,
Chinese and Tamil ([feature status](../product/feature-status.md)). Not yet:

- **The terms** are in English whatever the customer's language, translated
  once a lawyer has reviewed them (P2). Game, tournament, league and group
  emails are in the player's language, and a company account's invoices in
  the account's; in them, round names ("Semi-final 2"), court names and what
  staff typed stay as written (P3).
- **Not reviewed by a native speaker:** the Malay, Chinese and Tamil wording
  of game, tournament, league and group emails and of company-account
  invoices, and the staff dashboard's Malay and Chinese (machine-assisted)
  (P2).
- **On the staff dashboard**, what the server composes is said in the staff
  language (`src/lib/staff-text.ts`, `srv.` phrases), and refusals by their
  code or their English sentence (`src/lib/staff-i18n/refusals.ts`, said in
  each language by `ms/refusals.ts` and `zh/refusals.ts`). What
  stays as stored: what people typed, provider, gateway and LHDN errors, raw
  exception text, the activity log, records from before migration 0120
  (alerts, credit lines, receipt lines, urgent notices, tournament
  corrections), printed receipts, and holiday names (P3).
- **Not reviewed by a native speaker:** the Tamil dictionary, and the
  built-in activity names in Malay and Chinese (machine-assisted), and the
  times each language is written in (Malay's PG/PTG and Tamil's 24-hour clock,
  from the common locale data) (P2).
- **What staff alerts keep in English:** every email to staff, coaches and
  platform owners is written in the reader's own language
  ([regions](../product/regions-and-tax.md#a-language-of-their-own-for-staff-and-coaches));
  the chat webhook's message stays English, and what an alert quotes as
  stored (what people typed, an error's own text, the activity log's details,
  receipt descriptions, refusals with no translation) stays as stored, with
  the times it was written with (P3).

The launch promises English, Malay, simplified Chinese and Tamil to
customers (the owner, 24 October 2026), so these reviews are a
[launch blocker](#blockers-for-any-launch). The staff dashboard is in
English, Malay and Chinese, not Tamil (the owner, the same day), and its
review is part of the same blocker.

### The venue guide

The public guide, the setup journey, the playbook and the contextual help
([venue guide](../features/venue-guide.md)) describe only what the code and
[feature status](../product/feature-status.md) support. Their limits:

- **Not reviewed by a native speaker:** the Malay and Chinese wording of the
  staff-facing guide, playbook and help (machine-assisted), and the Malay,
  Chinese and Tamil wording of the public guide (`fit.*`, `gcap.*`, `gbt.*`).
  Part of the same [language blocker](#blockers-for-any-launch).
- **Not described, because the app has no such feature:** a staff rota, coach
  attendance registers, and procedures for waiting lists, customer notes,
  waivers, private-hire enquiries and booking alerts. The discover view lists
  what exists; it does not invent the rest.
- **Rendered per request,** never cached across requests or venues, so a
  change shows at once and a busy venue's guide costs a read of its settings.
- **"Branch copied"** is read from the staff log (the copy leaves no column
  of its own), so a log pruned by retention loses it.
- **The public guide is not in a storefront's sitemap,** and its mention of
  Stripe refunds on venue cancellation rests on the Stripe integration row,
  which is unverified against the live service.
- **Online payment in the setup journey is a link** to the payment settings,
  not a step it completes: provider keys are never entered in the guide.
- **A draft with no courts**: its launch-readiness item says there is no
  screen for it, though Courts & rates is where it is fixed, and repeats the
  *Add your courts* step listed above it. The wording is wrong, the facts are
  not.
- **Activity and business pictures** are MySenam's own line drawings, made
  to the [image standard](../development/images.md) and not yet reviewed by a
  designer; any can be replaced without code changes (`npm run glyphs:export`).
- **The sales page** ([the sales page](../features/venue-guide.md#the-sales-page))
  leaves out what the install does not offer (another country's gateway,
  MyInvois outside Malaysia) everywhere: the sales sections, the tailored
  guide of a choice, the type pages and the MCP server's `guide_fit`. The
  filter knows those two cases only (`notOfferedHere`); a step's own words
  that name a provider are held to it by a test for a Singapore install, not
  by the data. The capabilities' outcomes (*why it matters*) are written in
  English and machine-assisted in Malay, Chinese and Tamil, awaiting native
  review; they say what a capability is for, never what it will save or earn,
  and nothing measures whether a venue sees that result. Nothing of the application can be clicked through: the
  [sample venue](../features/venue-guide.md#interactive-sample-venue) is a
  simulation in the browser with six invented court-hours, which shows what
  the roles do but exercises no real screen, rule or role, and has not been
  checked in a browser or with axe; the walkthrough is screenshots of the
  application at a demo venue, and an isolated live demo stays deferred
  ([roadmap](roadmap.md)). It has no dark theme (the application has none). Its ten screens are
  retaken by hand (`scripts/for-venues-shots.mjs`) when the screens they show
  change, so a screen can lag the application until then; they are English
  only, under words in the visitor's language. The staff screens are taken as
  the install's owner, so the day list shows a column of venues a venue's own
  staff do not see, and the cash-up shows the demo's invented payments as *Not
  recorded*, since the demo does not record how they were paid. Its speed is a
  lab measurement on one machine ([the sales page](../features/venue-guide.md#speed-and-accessibility)),
  not field data. Its preview picture for shared links
  ([sharing and search](../features/venue-guide.md#sharing-and-search)) is
  drawn with the one font Next bundles, which writes Latin letters only, in
  its regular weight: it is in the install's first language when that is
  English or Malay and otherwise in English, whatever the visitor reads the
  page in. The previews and the structured data are tested in code, not yet
  checked with a social network's link preview or a search engine's
  rich-results validator; search engines decide for themselves whether to
  show a `FAQPage` or an offer, and Google shows FAQ results only for a few
  kinds of site.
- **The sales page counts** ([counting the sales page](../features/venue-guide.md#counting-the-sales-page))
  are daily totals only, by design: they are fewer than the real visits (a
  browser without script or `sendBeacon`, one asking not to be tracked, and
  visits past the per-address limit from one shared network are not
  counted), a visitor who comes back counts again, and nothing ties a view to
  an application, so the funnel is read step by step, not as people moving
  through it. Sections read, scrolling and time on the page are not counted.
  The beacon has been checked in a simulated browser only.
- **The illustrative examples** on the public guide use a 24-hour
  cancellation cutoff to show a policy; a venue's own default is 2 hours
  ([booking](../features/booking.md)).

### AI assistants (MCP)

The [MCP server](../integrations/mcp.md) answers through the same functions as
the pages and the venue API. Its limits:

- **Not yet tried from a real AI client** (Claude, ChatGPT, Cursor) against a
  public address; the connection examples follow each client's documentation.
- **Signing in from an assistant** (OAuth, `/api/mcp/staff`) is tested only
  against the route handlers. Only public clients with https or loopback
  redirect addresses are accepted, so clients using a custom scheme (Cursor,
  VS Code) and browser-based clients cannot sign in; connectors use the
  install's own address, not a storefront's.
- **A connection has no fixed end:** it lasts while it is refreshed at least
  every 30 days and the person keeps the venue and role. Registered clients
  that never connect are kept.
- **Through an assistant, bookings follow the venue API's limits** (no
  override, no payment) even for managers, and the platform owner acts for
  one venue at a time.
- **Previews of setting changes run the change and roll it back**, which is
  safe only because those routes write nothing outside the database; a route
  added to the tools must keep to that
  ([ADR 0030](../architecture/decisions/0030-oauth-sign-in-for-ai-assistants.md)).
- **A booking preview** cannot say whether the time is still free or allowed
  by the court's rules at that moment; only the confirmed call can.
- **Waiting lists and taking one person off a booking** are in the venue API
  but not offered as tools.
- **`my_bookings` reads the first 1000 bookings** of the dates asked, where
  `GET /api/v1/bookings` pages (`limit`, `after`, `next`); a venue with more in
  31 days is asked for fewer days at a time (P3).
- **Every call through a key is logged,** reads included, so an assistant
  that reads availability often fills the staff log.
- **Customers' details sent to an AI provider** may be processed outside the
  country. They are off by default; a manager who turns them on records the
  venue's choice, which the app does not judge lawful
  ([privacy](../architecture/privacy.md#ai-assistants)).

### The public API and webhooks for devices

What a lights or door controller can rely on is in [for devices](../integrations/external-api.md#for-devices). Its limits:

- **Entry decisions: decided and built.** *Nobody is let in through the API* was the
  rule until the team's decision of 23 November 2026
  ([ADR 0090](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md)):
  a venue's own door, turnstile or gate now asks `POST /api/v1/entry/check` with a
  key that reaches nothing else, and is answered by the self check-in's and the door
  code's own rules ([for devices](../integrations/external-api.md#for-devices)). What
  it leaves:
  - **No real door has been tried.** Tested against MySenam's own functions only;
    no turnstile, gate, scanner or door controller has called it, and a device's
    behaviour when MySenam cannot be reached is the integrator's, documented and
    never observed (kind 6: a pilot venue's hardware).
  - **Online only, failing closed.** No offline allow-list, on purpose: it would put
    members' data on the device. A door with no internet refuses or sends people to
    the desk; per-person lock credentials that work offline wait on a vendor
    ([roadmap](roadmap.md)) (kind 5 / 6).
  - **A child at the desk.** No child pass: no entry code for the login of somebody an
    adult acts for, and a booking naming anybody but its customer is the desk's (kind 5).
  - **A booking's short code is not a credential** at a door, only its QR (the
    check-in token): the short code is printed on receipts and easily guessed (kind 5).
  - **An entry code does not lapse** and a screenshot of it works until the account
    makes a new one; each answer is still the account's own rules at that moment, and
    tailgating and anti-passback are the hardware's (kind 5).
- **MySenam Edge is a pilot no physical equipment has run.** The optional venue-side [Edge controller](../../edge/README.md) polls the occupancy API outbound (the cloud sends nothing to the venue's network) and switches approved ordinary lighting circuits and BMS cooling-demand points through native Shelly, MQTT, Modbus TCP, local REST, narrow BACnet/IP or Home Assistant adapters, each tested against stand-ins only ([hardware compatibility](../../edge/README.md#hardware-compatibility), [commissioning gate](../../edge/VERIFICATION.md)). A cloud outage holds every output as it is, so lights not yet on when a session starts stay off until staff use the local control, unless the venue commissions the optional on-only offline schedule for approved lighting ([ADR 0107](../architecture/decisions/0107-edge-offline-holds-and-an-on-only-schedule.md)): a snapshot (B195) that waits after a reboot (B196) (kind 3). Sessions in progress are remembered across a restart; a corrupt record suspends automatic off for four hours (B197, kind 3). A gateway's own occupancy key reads only the courts it was given ([gateway credentials](../integrations/external-api.md#gateway-credentials)), not the circuits each switches; a venue-wide occupancy key made before keeps working, marked broad (B193); rotation is by hand (kind 5). Traditional Modbus and BACnet/IP are unauthenticated: the isolated network they need is acknowledged in configuration, never verified (kind 5). A BACnet demand persists if the gateway is lost; the BMS's own loss-of-supervision policy must handle it (kind 5). Health reports are self-reported latest cycles with no alerts or history (kind 3). Electricity monitoring, cost per booking and signage are local pilots with no cloud ingestion or dashboard; signed updates are operator-run with one signing key rotated by hand and no unattended or fleet rollout (kind 3).
- **Nothing is sent to a device on the local network,** and webhooks are found by
  - **Recorded before passage.** With `record` an entry is admitted, and a pass's entry
    spent, before anybody goes through. Staff reverse it within 15 minutes from the door
    events, giving back what it spent once; after that they *Check out* an unused entry,
    which gives nothing back. Whether the person went through is never known (B191, kind 2).
  - **A key made for any door answers venue-wide.** Keys made before migration 0460, or
    with *Any door at this venue*, let a request name any of the venue's resources;
    one bound to its door does not (kind 5: give each reader its own bound key).
  - **The edge's [local entry client](../../edge/README.md#local-entry-client)** is
    tested against mocked HTTP only: no controller, reader or door has run it, it
    operates no lock, and smart locks, PINs, turnstiles and commercial access-control
    systems (OSDP, Wiegand, vendor APIs) are not built; what each needs first is
    [listed there](../../edge/README.md#before-a-real-lock-turnstile-or-access-control-system)
    (kind 6).
- **The cloud sends nothing to a device on the local network.** The optional [venue-side lighting bridge](../integrations/external-api.md#venue-side-multi-brand-lighting-bridge) polls outbound and controls approved ordinary lighting circuits through native Shelly, Modbus TCP (with separate feedback and override inputs), generic MQTT, constrained local HTTP/REST, narrow BACnet/IP demand or optional Home Assistant adapters; traditional Modbus requires an isolated network, and direct serial RTU is unsupported; no physical hardware has been verified. The standalone edge package supports opt-in latest-cycle health reporting with explicit registration, and a local guided setup/read-only commissioning CLI, but not historical telemetry, alerts, network discovery, remote provisioning or fleet updates; an offline schedule only switches approved lighting on, and only where commissioned (ADR 0107). Reported health is not proof of actual physical state; runtime tests and commissioning remain outstanding. Optional HVAC demand scheduling uses approved BACnet points only, not direct compressor control or actual equipment runtime; BMS protections, actual occupancy, loss-of-supervision behavior and physical commissioning remain the venue's responsibility. Existing webhooks are found by
  a sweep each scheduler tick, not at the moment of the change: a controller polls
  `GET /bookings` as well (kind 3).
- **A hold that ends without a payment** (staff put the booking on a company or
  school account, which makes it firm) sends no event; the booking's `holdUntil`
  reads null when next asked (P3, kind 3).
- **Lights, the change feed, arrivals and test keys: decided and built** (the team's
  decisions of 23 November 2026, [ADR 0090's amendment](../architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md#amendment-23-november-2026-lights-the-change-feed-and-test-keys);
  [lights and the change feed](../integrations/external-api.md#lights-occupancy-the-change-feed-and-test-keys)).
  A booking's arrival is now an event and `arrivedAt`. What remains:
  - **No real lights controller has been tried.** Occupancy, the feed and the events
    are tested against MySenam's own functions and a stand-in receiver only; what a
    controller switches, when, and what it does when MySenam cannot be reached are the
    integrator's (kind 6: a pilot venue's hardware).
  - **Entries with no set time are not events:** somebody let in on a gym floor is in
    *Here now*, not in the API's events or feed (kind 2).
  - **Addresses added before 23 November 2026 do not get the new events** until a
    manager ticks *Also send arrivals, no-shows and court occupancy* under them, so a
    receiver written for the four booking events is never sent one it does not know
    (kind 5: by design).
  - **The feed gives a read key the booking as it is when read,** not as it was at the
    event (the webhook gives it as it was); the occupancy key's reduced booking is as it
    was (kind 5).
  - **A block staff revise arrives as cancelled and created,** since a revision writes
    the block again (kind 5).
  - **Order in the feed rests on one lock** (`pg_advisory_xact_lock`) taken by every
    writer; tested on PGlite's single connection, not under two schedulers on Postgres
    (kind 3).
  - **A test key reads real customers** as any read and write key does; only what it
    writes is a test. Leftover test bookings at a live venue are now never messaged
    either (the outbox holds back any message about a test booking), as the set-up
    checklist already said; the dashboard's test-booking banner still calls them
    *from setting up* (kind 5).
- **The second signature during a rotation** helps only a receiver that checks
  every `v1`; one that reads only the first must switch to the new secret when the
  key is rotated, or the manager stops the old one before it is changed over. Tested
  against a stand-in receiver only (kind 4).

### Browser scenarios and notices

Observed by the browser scenarios of 4 November 2026. Two things they showed were decided by the owner and
changed (below): team-league notices are not held to the daily cap of eight messages per person
(`MESSAGES_PER_RECIPIENT_PER_DAY`), and on a junior ladder the venue's staff and a child's own guardian see the
child's name as entered while other families see first name and initial. Two more were decided to stay as they
are: a walkover is not listed on a public ladder (it would say who declined or did not turn up; the ranks move
as for any result), and the seven days of an official's link after a climbing event run from the last save to
its rounds, so a correction a manager applies starts them again, with no finish timestamp, which keeps the official
able to see an applied correction's effect and ask for another. Smaller: the day board's error banner after a
refused action is cleared by its 15-second refresh, so it can go before it is read;
a Swiss tournament's recorded seed is shown on no screen; the acceptance server
has no scheduler and its outbox sends 25 messages a run, so what earlier scenarios
leave queued stands ahead of a later sign-up email (the full run on `89bc4b7` failed
*Booking 1* that way); the sign-up step now asks the app to work through its outbox
while it waits (`nudgeOutbox` in `tests/uat/harness.ts`), and a scenario that queues
many drains its venue's queue first (`drainOutbox` in `tests/uat/formats-support.ts`); the scenarios open a dashboard tab with `openDashboardTab` (`tests/uat/harness.ts`), which clicks until the tab is open; the tournament-day scenario
moves the clock of a second server with a stand-in and proves nothing about a
deployed scheduler; the seven-day link expiry, a guardian's authorisation ending
with an event, a report that stands after three days and a forfeit request that
expires after fourteen need the clock and are tested below the browser; and
a swap during a day's first round is refused where the swapped match feeds a
next-round fixture scheduled right after it.

### The staging walk of 15 December 2026

**B232 (open in part). React hydration error 418 now and then on `/admin`, `/teams` and `/search`.** The walk of
build `3cafbeb` saw it about five times (`/admin` twice in about twenty loads, `/teams` twice in four, `/search` once),
each while the page was loading, and a repeat of `/teams` in either time zone showed none. One cause was found and
fixed: the search page and a venue's grid drew the tab's stored choice of who is taking part in their first drawing,
which the server, having no tab, cannot do; they now read it once in the browser and search after it
(`src/components/WhoTakesPart.tsx`; `tests/components/who-takes-part.test.tsx`). Whether that was the walk's `/search`
error is not proved. For `/teams` and `/admin` nothing was reproduced, and these are the candidates still to rule out,
none of them proved: the dashboard's sign-in placeholder reading the address (`window.location.search`) where the server
cannot; `useAddressed` reading the address when its state is first made; `use(loadDictionary)` in `WithDictionary` and
`useStaffT` for a page in a language other than English (a dictionary resolved on one side and not the other); and
`todayISO()` drawn on the search page within moments of midnight. Next step: a hydration check in the browser
scenarios that fails on error 418 and names the component (React's development build), on each of these pages.
The walk's other console errors are fixed (below, *fixed since the audit*).

### Forfeits, officials and ladders

([Team league forfeits](../features/tournaments.md#team-leagues), [officials and
counted results](../features/tournaments.md#counted-performances), [ladders and
court time](../features/tournaments.md#club-ladders).) The owner's decisions of 4
November 2026. Team leagues have no officials, so only captains and staff can
request a forfeit; a forfeit request can be opened only while the fixture is
still to be played; a whole fixture entered as a walkover is treated as a forfeit
for who may enter it; an official's link works for seven days after the climbing event finishes, for
results and correction requests only (the finish day is the last save to the
event's rounds, so a manager's applied correction restarts the seven days; there
is no finish timestamp); the last line of the last group fills the final
by itself (as the dashboard save already does), while making the final from a
qualification round and a tie at the cut stay the organiser's; the messages go
through the outbox (the Email row: unverified).

### Published rankings and public names

([Ratings and rankings](../features/tournaments.md#ratings-and-rankings),
[minors' names](../architecture/privacy.md#minors-names-on-public-pages).) The
owner's decisions of 4 November 2026. Every venue that had a public rankings page
before migration 0275 has it off until its manager publishes it; the number of
counted results before a player is ranked is a venue's (3 to 30, 8 by default),
not a competition's, and earned-level matching never trusts a rating on fewer results than the install
default of 8, so a venue that lowers its number does not lower that bar and one
that raises it does; published pages are not indexed and not in the sitemap; the
provisional section is not on the business-wide board. A minor entered with no age
range and no recorded guardian is shown as the entrant typed the name (ages are
declared, never verified); authorising a child's full name needs a guardian
account that manages them, so a teenager entering alone is always shown short; a
pair with a declared minor in it is shown short whole, so it cannot be authorised;
a name with a particle ("Aina Binti Lim") shortens to "Aina L.", the particle
skipped; a ladder's decided results are public, with names by the rule, and its open challenges are not; the authorisation's
wording and the privacy notice paragraph await the owner's lawyer.

### Consolation draws and double elimination

([Consolation draws and double elimination](../features/tournaments.md#consolation-draws-and-double-elimination),
[ADR 0032](../architecture/decisions/0032-consolation-draws-and-double-elimination.md).)
Accepted restrictions: a consolation draw is for first-round losers of a
straight knockout (a bye holder who loses in round 2 is not in it, it is not
offered after groups; the optional
[feed-in mode](../architecture/decisions/0034-feed-in-consolation-draws.md) takes every loser but the runner-up, from five entries, without the knockout's third-place match, and its places say how late somebody was put out); a
double elimination is not offered after groups; in a double elimination two
players who have met may meet again after losers' round 2 where the shape forces
it (the winners' round's loser against a survivor of a part of the losers'
bracket that holds somebody they beat, the losers' final, the grand final); a
grand-final reset needed again after its time was given back has no court until
a manager gives it one with Move.

### Swiss: acceleration, tie-breaks and performance events

([Swiss](../features/tournaments.md#swiss-tournaments),
[ADR 0038](../architecture/decisions/0038-swiss-acceleration-tie-break-screen-and-performance-swiss.md).)
Accepted restrictions: a Swiss division of a competition schedules each round
into the court time free when it is paired, so a later round can fail to fit if
another division used the time (the round is reported unpaired and the organiser
decides); the Swiss pairing search is bounded at 400,000 steps and reports
unpaired rather than looping; the constant virtual point stays for events set up
with it and is not offered for new ones; FIDE's Baku acceleration is built for chess
only ([ADR 0047](../architecture/decisions/0047-baku-acceleration-for-chess.md)): FIDE's
text was read through a fetch summariser, not verbatim, so its article numbers as cited are
unconfirmed; the pairing under it is the app's own Dutch-style engine, not a FIDE-certified
pairing program; other FIDE accelerated systems and late entries (article 1.3) are not built;
a draw in chess is entered as 1-1, chess is not in the activity catalogue, and halves show
only in Swiss tables; the tie-break
screen changes the table only, never a pairing, and a Swiss tournament's recorded
seed is shown on no screen; Swiss for counted performance events forms groups and
not pairings, has no final built from its rounds and no repeat-avoidance, is not
rated, is not offered to events of marks, has no tournament-day board, and its
refusal texts are English only; after a correction a flagged later round may stay
flagged once climbing has begun (the manager keeps it, with a reason, or regroups
only while nobody has climbed). Pairing messages go through the outbox (the Email
row: unverified). **For the owner:** whether a flagged round may stay flagged once
climbing has begun; whether events of marks need Swiss.

### Ladders: court time and teams

([Club ladders](../features/tournaments.md#club-ladders),
ADRs [0040](../architecture/decisions/0040-ladder-court-time-and-team-ladders.md),
[0048](../architecture/decisions/0048-ladder-hold-limits-and-expiry.md),
[0050](../architecture/decisions/0050-ladder-agreement-counts-and-expired-holds-do-not.md) and
[0051](../architecture/decisions/0051-a-counter-proposal-is-an-agreement-and-expired-holds-are-no-ones-fault.md).)
Accepted restrictions: court time is held for a challenge only where the venue
turns the setting on (off by default, at the owner's request of 5 November); held
time shows as unavailable on the grid, not as a ladder match; the default
limits (8 live holds a ladder, 4 live for a player) count live holds only, so a hold that
expired or was released stops counting at once, and are changed by a manager per venue and
per ladder within the install's bounds (1 to 50 and 1 to 20), and those bounds, the
confirmation window (48 hours, never later than 120 minutes before the start), the
minimum notice, the one extension, and the own-cancellation threshold, window and pause
(6 in 7 days, 24 hours) are install data with a venue setting and a ladder override inside bounds, and the bounds have no screen; a player's limit counts a person
across ladders (the same account, participant or team), never by contact details; a hold
the players' own agreement makes (an exact acceptance, or the other player's acceptance of a
counter-proposal) is confirmed when made, and a manager is the only source of a tentative
hold (a hold where the players agreed none, or a material move), which both players or a
manager confirm, on the ladder screen and API only, with no link in the email; holds made before migration 0290 have
no `held_during` (their blocks are still held by the claims constraint); a hold that
expired is not restored (the players arrange again), and is no one's fault: it counts
against nobody and is recorded in the neutral hold history; only a player's own
cancellation of a capacity-reserving hold counts towards the 24-hour pause, which stops
nothing but creating a new hold by their own act and ends by itself or by a manager's
lifting it; a hold made before migration 0292 carries no attribution (only 0292's tentative
withdrawals were carried over as cancellations); a player who leaves a ladder with a live
hold is not counted as cancelling; withdrawing a confirmed hold counts like withdrawing a
tentative one, since both reserve capacity (a choice of [ADR 0051](../architecture/decisions/0051-a-counter-proposal-is-an-agreement-and-expired-holds-are-no-ones-fault.md), not put to the owner);
a counter-proposal names no court (the court is the deterministic choice when it is
accepted, shown beforehand), a proposal has no expiry apart from the response window, and a
move request lapses by the day, not the hour; on a court-time ladder a client that sends no
proposal revision is refused (`LAD5_REV_NEEDED`, deliberate: the revision is for the API
and the screen sends it); a hold
lost to something else (a court lost to an outage included) is noticed by the scheduler, not at
once, and the system does not hold the court again (the players agree a time again);
cancelling the booking a challenge carries does not bring a released hold back, and a
held time is not held again automatically; the acceptance preview and the concurrency
tests run on PGlite and local Postgres only, with no browser scenario, and the Malay,
Chinese and Tamil wording is machine-assisted; a team match on a ladder is played on one court, game
after game (simultaneous courts are not built); lineups do not rate individuals
(individual ratings from lineups are not built); there is no junior ladder of teams;
a team's eligibility is checked when it joins and when a lineup is named; a ladder
cannot be restarted empty; forfeits on a team ladder are a manager's, confirmed
through a request and never given automatically. Pairing and challenge messages go
through the outbox (the Email row: unverified). Nothing here is open for the owner: the two
questions of [ADR 0050](../architecture/decisions/0050-ladder-agreement-counts-and-expired-holds-do-not.md) (whether a counter-proposal confirms, and whom an expired hold is
charged to) are settled by [ADR 0051](../architecture/decisions/0051-a-counter-proposal-is-an-agreement-and-expired-holds-are-no-ones-fault.md) (see the resolved table below).

### Counted performances

([Counted performances](../features/tournaments.md#counted-performances).)
Accepted restrictions: no semi-final round (the heats-then-final structure is
the stage list); no lead over two routes, speed climbing, flash or bonus scoring,
or per-boulder timing and rotation; judged from the staff dashboard only, since
official pages carry no performance events; the counts are the judge's record,
never verified; counted and marks performance events are never rated (a
ranking of a field has no two-sided result: `RT_PERFORMANCE`); counts are not in
a person's data export, and erasure anonymises the entry with its counts; only
counted events shorten a declared minor's name on the main public page; the
judge's grid has been checked in jsdom, not on a phone.

### Ratings and rankings

([Ratings and rankings](../features/tournaments.md#ratings-and-rankings),
[earned levels](../features/matchmaking.md#earned-levels).) Accepted
restrictions: ratings are per venue, sport and format, with no rating across
venues (a business-wide board lists branches side by side); a doubles partner
typed into an entry (also one who accepted with an account of their own:
[partners](#doubles-partners-your-matches-and-who-you-play-next)), a typed team and somebody entered at the counter without
an account are not rated, and a match with nobody rateable on a side is not
counted; team-league games count for people only when lineups were picked; an
enforced level (a rating band checked at entry) is not built; the constants are
changed in the database (raise `rating_rules.version` and every pool is
recomputed), not from a screen, and their level thresholds are rough until
there is real data; a pool is replayed in full on every change, linear in its
ledger and not measured at marketplace size; a result entered wrongly and never
corrected is rated as entered; casual open games are not rated, since nothing
records a result for them; the Malay, Chinese and Tamil text is
machine-assisted and awaits native review; run by hand on PGlite and a local
Postgres, not in CI.

### Teams and team leagues

([Teams](../features/tournaments.md#teams),
[team leagues](../features/tournaments.md#team-leagues).) Accepted restrictions,
not defects: a team league has no entry fee or payment; one season only, with
no promotion, relegation, play-offs or seeding; a fixture holds one court for
all its games in turn; ties beyond the ranking keys are settled by the order
teams entered; a minor with an account of their own cannot be on a team (a
child is on one through a guardian's account, and a guardian must be a
declared adult); a team's level is shown, not enforced; the staff Tournaments
screen does not list rosters; team retention and the three-day stand of an
unanswered report run at every scheduler tick (idempotent), not once a day;
invitations are by an address or link only, never by looking up a phone number
or account, so nobody can be found by guessing. Team invitations and notices
go through the outbox and were tested against the stand-in only (the Email row of
[integrations awaiting live verification](#integrations-awaiting-live-verification-or-a-partner)). A child's place on a team and who
acts for it ([ADR 0102](../architecture/decisions/0102-a-childs-team-place-is-the-childs.md)) are interim pending legal and
child-safeguarding review (the roadmap's row): what a former guardian's export holds, how long a child nobody acts for is kept on
an active team (until the captain or staff review it, with no deadline) and a former member's place (while the account or the
child's record exists), whether a remaining guardian should confirm an agreement the enrolling one gave, and which restrictions
beyond a paused or staff-ended guardianship should outrank a captain's sight of a child (youth-group restrictions and blocks do not).
Resolving *needs a guardian* uses the existing routes (the captain takes the child off, or a guardian is recorded), with no
review screen of its own; staff are shown each case in *Needs attention* (the owner's decision 6 of 11 December 2026). A captain's
successor becomes captain only by accepting (decision 7): a request to captain has no deadline, and a team left with no captain by its
captain's erasure stays entered in its events (with nobody able to act for its places) until a member accepts or nobody is left to
ask, when it is archived and withdrawn; whether such a team should leave its events sooner is the owner's to decide.

### Tournament day

([Tournament day](../features/tournaments.md#tournament-day).) No alert reaches
staff when a called fixture's wait ends: the board and the official's page show
it. A division's board and rest count are its own: a call that would collide
with another division's match is refused, but that match is not shown. Heats
are not called. Notices name a match in English ("Semi-final 1"). An event with
no age range cannot detect minors, so its live page shows full names unless set
to short. A declared minor is shortened on the tournament's main public page and API as on the live page
([names of minors](../features/tournaments.md#names-of-minors-on-public-pages), `src/lib/public-names.ts`; an earlier
version of this paragraph said the main page showed them in full, which the code and
the documents contradict; corrected on 6 November 2026 after the business-process audit's F13). **Open for the owner:**
an event with no age range, and an entrant with no declared age or guardian, still shows the full name of somebody who typed an age under 18 elsewhere
([audit F13](#business-process-audit-6-november-2026-open-items), DEC-54).

### Doubles partners, your matches and who you play next

([A partner with their own account](../features/tournaments.md#a-partner-with-their-own-account),
[in leagues and ladders](../features/tournaments.md#a-partner-with-their-own-account-in-leagues-and-ladders),
[your matches](../features/tournaments.md#your-matches), [past competitions](../features/tournaments.md#past-competitions), [who you play next](../features/tournaments.md#who-you-play-next).)
Accepted restrictions: a tournament entry a guardian made for a child cannot invite a partner yet (its partner stays the
typed name; a [roadmap](roadmap.md) row — a guardian's **league** place for a child can, by the decision of 22 November
2026). A **junior ladder** invites no partner: its pairs' partners would be children, and a child is never invited as a
partner (kept by decision, 22 November 2026, the owner leaving it to the team's judgement: junior ladders are mostly
singles, the typed name serves a junior pair, and two families agreeing by email is a [roadmap](roadmap.md) proposal); in leagues and ladders the partner who accepts is always a declared adult for themselves (a guardian cannot
accept for a child there, as they can for a tournament pair). **The partner is not rated**: ratings stay as they were, the
entry's or place's account and never a partner ([ratings and rankings](#ratings-and-rankings)); building partner accounts
did not change who is rated. The holder alone pays and withdraws the entry or leaves the league or ladder, a match's
messages stay between the entries' or places' accounts (the partner is not in them), and the venue's staff screens do not
show whether a partner accepted. In a league or ladder the partner answers results only: they get no box-mate's or
opponent's number, and on a ladder they cannot challenge, answer a challenge, agree a time, attach a booking or confirm a
held court (they ask the holder); a partner's report or answer does not email the holder. In a knockout,
**a pairing put right by a correction is told again**: the side whose opponent changed hears of the same match a second
time, with who they now play, rather than keep a name that is no longer true (each match and pairing is told once). Kept by
decision (21 November 2026, the owner leaving it to the team's judgement): a player who was told an opponent is told the
one they now play. *Your matches* lists
no heats of a performance event, and a box league's match has no day until the players arrange it, so it is in neither
a calendar file nor the account's [calendar feed](../features/tournaments.md#a-calendar-feed-of-your-matches). The feed
lists only matches still to play or settle (a settled match leaves it, so a calendar keeps no history of them); its
links are on the install's own address, not a venue's own domain; it has no rate limit of its own, as the staff
calendar's has none (the token is 192 random bits); and it has not been subscribed to from a real calendar app
(Google Calendar, Outlook, a phone), which fetch it from their own servers and refresh it on their own schedule, so how
soon a change shows there is theirs. A ladder challenge's *Book a court* fills in the agreed day, start and length, and the booking
made from it attaches itself once confirmed ([a booking made from *Book a court*](../features/tournaments.md#a-booking-made-from-book-a-court)):
a weekly or several-court booking carries the challenge on its first booking only, a booking made at the counter or
without the link is still attached by its code, and a booking the venue moves after it was attached shows its new time
with nothing re-checked (as for a code). The emails go through the
outbox (the Email row: unverified); the Malay, Chinese and Tamil wording is machine-assisted; tested on PGlite, with no
browser scenario. **Past competitions** gives a group-and-knockout event no overall places, as its page gives none (ADR 0032): the
final's two sides, the knockout round anybody else went out in, or a place in their own group. A ladder season is listed
only once it has ended, from the final order archived then; a place that came off the ladder during a season is listed
for that season without a rank. A former partner keeps the events they played in
([ADR 0098](../architecture/decisions/0098-former-partners-keep-their-history.md)), their share being the matches whose result
was entered while the partnership was live: a match played under it whose result is entered only after it ended is nobody's
share, and partnerships that ended before migration 0389 noted nothing, so they show no history. A block ends a partnership,
but cannot be made from the partnership itself (the holder is never told who accepted): it is made where the two otherwise
met, or the partnership is ended instead. A guardian who no longer acts for a child no longer sees that entry, which keeps a
child's record from an account that no longer acts for them. A tournament
at a venue the account can no longer see is still listed, and its link answers as the page does. Tested on PGlite, with no browser scenario.
**Your record** ([your record](../features/tournaments.md#your-record)) adds up the account's own places only: a child's
competitions are not added up for their guardian (they stay listed one by one), and open games, court bookings and lessons,
which record no result, are not counted; a team league counts the team's matches for each member on it. It is worked out in
the browser from the list, so it is as complete as the list is. Tested with unit and component tests,
with no browser scenario; the Malay, Chinese and Tamil wording is machine-assisted.

### Archiving past claims

Off unless `CLAIMS_ARCHIVE_AFTER_DAYS` is set
([database](../architecture/database.md#archiving-past-claims)). Accepted
restrictions: a block can be placed over court time that has been archived
without an overlap check (it affects no booking); the archive frees disk only
after `VACUUM FULL` or a dump and restore; the index build in migration 0267
locks writes to `claims` once, while it runs; the claim of a booking cancelled
as its claims are split across two batches may keep `active` set in the archive
(cosmetic: nothing reads it); measured once, on a development container, not at
production size.

### Passes sold online

Paid through stand-ins for Stripe and Billplz only, until the gateways' own
live checks pass ([pricing](../features/pricing.md#buying-a-pass-online)).

- **Passes sold online:** two payment pages opened for the same pass at the
  same instant can each be paid and each give a pass; the second is refunded
  by voiding it with money back. At a private venue they are sold only to
  people on its list; at a members-only venue a pass makes nobody a member.

### Travel visits

Between venues that each opt in, with no money between them
([travel visits](../features/venue-operations.md#travel-visits),
[ADR 0087](../architecture/decisions/0087-travel-visits-between-venues.md)).

- **Branches with different numbers:** a visitor's days are counted across
  the host business, and each branch caps them by its own number, so the same
  visitor may be refused at one branch and let in at its sister branch the
  same day.
- **A private venue's number stays stored** while it is private (it counts for
  nothing); its card shows no button to clear it until it is public again.
- **Nothing balances** visits a venue gives against visits its members take.
- **Distance** is straight-line between map pins; a branch with no pin is not
  counted as home.
- **Not checked in a browser** scenario: the desk and its card are tested as components only.

### PostgreSQL 19

Releases are verified on PostgreSQL 19 from 21 November 2026
([ADR 0088](../architecture/decisions/0088-postgresql-19-in-production.md)).

- **The live server is on 16 until its owner moves it** with
  `upgrade-postgres.sh` ([upgrading PostgreSQL](../../deploy/digitalocean/README.md#upgrading-postgresql));
  a release verified on 19 is not verified on 16, so the move should follow
  the first deploy of one closely.
- **The upgrade script is rehearsed, not proven on a Droplet:** its database
  steps were run by hand on the AI VM without systemd (every table the same on
  19, the app connecting, backups on 19, a 16 backup restored into 19, 16 put
  back); the script as a whole, with the app's service and the site's check,
  has not run on a real server.
- **19.0 is the first release of 19,** two days old when adopted; its fixes
  come through unattended-upgrades from the PostgreSQL repository once a
  server is on it.
- **Going back loses what was written on 19:** 16 restarts with its data as at
  the move, and a 19 backup does not restore into 16.
- **Development and tests run PGlite, which is Postgres 18.6;** only the
  Postgres suite checks 19.
- **The app image's pg_dump and pg_restore were Debian's 15** before this
  change, older than the 16 server staging gave them, so backups inside the
  image would have been refused; the image now installs 19's and its build
  fails unless `pg_dump` is 19. Staging has not been run end to end on 19.

### Roll call for a group's games

([Roll call](../features/matchmaking.md#roll-call-for-a-groups-games),
[ADR 0089](../architecture/decisions/0089-roll-call-for-a-groups-games.md).)

- **Not checked in a browser scenario:** the library, the routes' pieces and
  the screens are tested; no acceptance scenario plays a week of answers.
- **Posting it on WhatsApp reaches only the group's members here:** somebody in
  the WhatsApp group who is not a member of the group in MySenam cannot answer
  from the posted address until they join it (a private group's organiser
  invites them by email). Nothing checks who is in the WhatsApp group.
- **Six days, fixed:** each weekly date's roll call goes six days before; a
  host cannot choose another lead.
- **One reminder, by email only:** the host reminds those who have not answered
  once a game, and the reminder goes as any email does (its live delivery is
  the email [integration](#integrations-awaiting-live-verification-or-a-partner));
  there is no WhatsApp or push reminder, and no reminder by itself.

### Finding an opponent

([Finding an opponent](../features/matchmaking.md#finding-an-opponent),
[ADR 0091](../architecture/decisions/0091-finding-an-opponent-for-a-booked-pitch.md).)

- **Decided on 23 November 2026, the owner having delegated it, and built:** the
  booker cancelling late gives the opposing team all of its half back, the venue's
  keep coming out of the booker's own refund up to what the booker paid; an open
  game's note refuses contact details as a listing's does; a team accepted after
  another withdrew gets a share of its own, and a payment landing on the old one
  is owed back to its payer ([finding an opponent](../features/matchmaking.md#finding-an-opponent)).
- **What the venue keeps on a late cancellation is measured on the booking's
  price:** its share of what the booker paid for the court and of the opposing
  team's half. The booker's other payments on the booking (time added, a dearer
  coach, pass entries) are given back in the same proportion as the booker's
  court payment, so a booking with those keeps slightly more or less of them than
  the venue's terms alone would; with the court alone, as a pitch usually is, it
  is exact.
- **Older open-game notes may still hold contact details:** the rule applies when
  a game is opened or its note changed; notes written before 23 November 2026 are
  left as they are, and changing a game's places, share or level does not check
  them. A weekly game carried on copies its newest date's note as it is.
- **A typed team name, not a persistent team; no roster:** a captain types a name
  each time (2 to 40 characters), not checked against [teams](../features/tournaments.md#teams)
  or for being unique; who plays for either side is not recorded. A rude name is
  reported as any player is.
- **The level is a word:** shown and filtered by nothing but the activity, area and
  date; never enforced, never ranked, and no opponent is suggested.
- **Half, or nothing:** the opposing team pays half of what is left to pay or
  nothing; no other proportion, and no share for each of its players.
- **The booking moving is not told by this workflow:** a listing follows its
  booking's time and court; a matched opposing captain sees the new time on the
  Play page but is not emailed about the move by it.
- **Fixed limits:** five listings and ten requests a day per account, besides the
  address limit on the routes; constants, not a venue's setting.
- **Not checked in a browser scenario, nor in parallel on Postgres:** the library,
  the routes and the screens are tested on PGlite; the emails' live delivery is
  the email [integration](#integrations-awaiting-live-verification-or-a-partner)
  and paying the half is the payments one.

### Make It Happen and Fill My Empty Courts

([Make It Happen](../features/matchmaking.md#make-it-happen),
[Fill My Empty Courts](../features/pricing.md#fill-my-empty-courts-a-code-for-an-empty-hour).)

- **S45: the demand band is not a formal anonymity guarantee** (narrowed on
  15 December 2026, [privacy review](../architecture/privacy.md#venues-demand-the-privacy-review)).
  A venue sees a coarse band (10–24, 25–49, 50+) only from ten distinct
  consenting accounts for one fixed bucket (its own area, one activity, one
  date); buckets never overlap, so readings cannot be subtracted; agreements
  enter once a day, together; a venue reads 40 bands a day at most
  (`tests/court-fill.test.ts`, *the privacy of demand*). What remains:
  somebody able to make ten accounts of their own (each a confirmed email and
  the declaration of being 18 or over, both cheap), agreeing a day ahead, can
  still bring a bucket to the threshold and so learn that someone else let a
  request count that day; and since a withdrawal leaves at once (the owner's
  rule), one that takes a bucket across a band's edge shows when it happened to
  somebody watching within the day's readings. Neither names anybody or says
  when they want to play. Nothing here is differential privacy; suppression is
  the default in force while the owner answers [R14](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner), whether more is needed.
- **Make It Happen shows a taste, not every option:** up to four games, classes
  and courts, the courts from one search read in its own limit, and with nothing
  found at most four alternatives (two hours either side, an area within 15 km);
  areas come from the area list only (no point or distance); passes, day passes,
  walk-ins and promotions are not part of it, nor alternatives. A guest's games are only those anybody may
  join; a class's own rules (ages, who, level) are checked on enrolling, so a
  class shown may turn out not to be for the player.
- **B209: sessions are proposed between two people only, each on a request for
  one** ([sessions proposed between two players](../features/matchmaking.md#sessions-proposed-between-two-players),
  [ADR 0111](../architecture/decisions/0111-sessions-proposed-between-two-players.md)).
  A request for two or more is never proposed to anybody, and three or more people
  with compatible requests are not brought together, because the game a proposal
  becomes takes the other by one invitation by name; an existing open game is never
  proposed to two people at once (one that suits is shown instead). Small groups
  would need the game's lifecycle to take a party by invitation first (P3). Two
  people only is the default in force while the owner answers [R10](../audits/refinement-2026-12-15.md#decisions-still-for-the-owner).
- **B210: the court a proposal suggests is not held.** It is court search's free
  court at its price when proposed (lights and fees included); by the time both said
  yes and the proposer books, it may be taken or priced differently (a peak change,
  a promotion ending). The booking page checks again, and the proposer may book
  another court of the activity in the area starting in the hours both are free; the
  price both saw is not promised (P3).
- **B211: proposals are read in bounds.** One ranking reads at most 50 other
  requests (the oldest first) and shows four; the Make It Happen page reads players
  for a person's three soonest requests with proposals on, each a court search.
  Not measured at marketplace size; somebody beyond the bound is not shown that time
  (P3).
- **S55: the reason *Both free to start* shows part of the other's window.** Two
  people with proposals on see the hours their windows share, never either whole
  window, point or contact. Somebody who saves requests with different windows for
  the same day (ten active, ten saves an hour) could narrow down when another
  opted-in adult wants to play that day. Both must have turned proposals on, as
  declared adults with confirmed emails, and blocking ends it; the bound is not
  reviewed for privacy (P3). One request is enough to see a whole window: a
  request from 0:00 to 23:00 shares every hour of the other's, so *Both free to
  start* is then the other's own window (found in the security review of
  15 December 2026).
- **S64: where the other's point is can be found by moving one's own** (found in
  the security review of 15 December 2026). Where both gave a point, a player is
  shown only within the nearer of the two travel distances, with the distance band
  (2, 5, 10, 25 or 50 km). A person may set their own point (to 0.01°, about 1 km)
  and travel distance (down to 1 km) as often as they like (`PUT /api/my/profile`
  has no limit) and reload Make It Happen: whether the other is still shown, and the
  band, then say roughly where the other's point is, to about the kilometre square it
  is kept to, in some tens of tries. The points behind the reasons, which gave the
  distance to about a hundred metres in one try, no longer leave the server (B241).
  Both must have turned proposals on as declared adults; the other is never told.
  Whether a point set or moved while proposals are on should count only from the
  next day, the travel distance be held to the bands, or proposals use the area
  alone, is the owner's decision (P2).
- **Fill My Empty Courts' own limitations** are S58 and B216 to B218 in the tables above.
- **Fill My Empty Courts prices without a member's price or a concession:** an
  hour's price is what anybody is charged; a member pays less, and a code's
  percent comes off what they pay.
- **What a code did is not measured:** the history shows each offer's emails,
  uses and the bookings on it with what they are charged and the discount given,
  and says plainly that a booking on a code might have been made anyway; nothing
  compares hours with and without a code.
- **Not checked in a browser scenario:** the libraries are tested on PGlite
  and on Postgres 19 (the alternatives on PGlite only, and Fill My Empty Courts' suite, rewritten for migration 0500, not yet
  run on PostgreSQL 19); the components of proposals and alternatives
  (`tests/components/session-proposals.test.tsx`) and the staff panel have component
  tests, but the Make It Happen page itself and the save and demand buttons have no
  browser or acceptance test, so the phone layout is checked by class names, not
  rendered at 390 pixels. Handing a code out
  goes through the venue's marketing email, whose live delivery is the email
  [integration](#integrations-awaiting-live-verification-or-a-partner).

### One login for several branches

([One login for several branches](../architecture/tenancy.md#one-login-for-several-branches),
[ADR 0092](../architecture/decisions/0092-one-login-for-several-branches.md).)

- **One branch at a time:** a session works at the branch it chose; to see
  another it switches. Screens across branches stay a business manager's.
- **One business:** a login holds branches of one business only; somebody
  working for two businesses keeps two logins.
- **Read as a whole, the lowest role:** where a page outside the admin routes
  (an AI assistant's consent page, a counter booking on the public pages)
  recognises a login whose session has not chosen a branch, it acts with the
  lowest of its roles at each of its branches; a manager at B who has not
  chosen B is treated as front desk there until they do.
- **"Verified by" in a person's export** (`VERIFIED_BY_ROLE`, `src/lib/participants.ts`)
  names the role the staff member holds now at the venue concerned, not the role
  they held on the day; somebody no longer working there is named by their home
  role.
- **Staff shift calendar:** a person's own feed lists the shifts at every branch they
  work at, each with its branch as the event's place, under one calendar.
- **Invitations are for one branch:** a new person is invited to one branch;
  a business manager gives further branches once the account exists.

### A group organiser's week

([Weekly games](../features/matchmaking.md#weekly-games),
[changing a game](../features/matchmaking.md#changing-a-game-after-it-opens).)

- **A share cannot change once anybody has paid theirs** (or is paying): the
  change is refused, so everybody in a game pays the same share and no payment
  is left at a price the game no longer has. Kept by decision (21 November
  2026, the owner leaving it to the team's judgement): a new share for only
  those not yet paid would have people in one game paying different amounts,
  and a lower one would owe money back to those who paid; the same rule a split
  booking keeps (B54). The host keeps the share, or calls the game off (shares
  refunded by the venue) and opens it again.
- **Carrying a weekly game on is the host's tap:** a new weekly booking at the
  same court and time is offered first, but nothing carries one on by itself,
  and the booking is made and paid as any weekly booking. A booking series
  never gains weeks: the next weeks are always a new weekly booking, whether
  the host books them from the game or renews the weekly booking itself
  ([renewing a weekly booking](#renewing-a-weekly-booking)).
- **Book the next weeks opens the venue page with the time chosen, not booked:**
  if that time is taken, the host picks another as for any booking; once more
  courts are added to the booking, the weeks no longer apply (a weekly booking
  is of one court).
- **A weekly game that ran out is listed for 14 days only** (`RUN_OUT_DAYS`);
  after that the host starts a new weekly game on the next weekly booking, with
  its settings entered again.
- **Not checked in a browser scenario:** the library and the screens are tested;
  no acceptance scenario plays a host's week. The share-change and leaving
  emails go as any email does ([email](#integrations-awaiting-live-verification-or-a-partner)).

### Rosters and supervision

([Who supervises a session](../features/venue-operations.md#who-supervises-a-session),
[ADR 0036](../architecture/decisions/0036-who-supervises-a-session.md).) Accepted
restrictions: court time that is not a booking (a tournament's, a block, an outage)
is not asked, so a venue that runs a tournament on a supervised range rosters for
it by its activity's rule; the weekly pattern has no end date (a change applies from
now, with what it left on the worklist); no message goes to staff or customers about
a roster; roles and rules are not copied when a branch is started from another; a
person on shift is not a capacity, so one person may be on several sessions at once
(a venue wanting one officer per lane asks for as many officers as lanes); a venue's
own role name is English in a customer's refusal (the starters are translated); a
class's instructor who is one of the venue's coaches cannot be named to supervise
another session at the same time (as a lesson's coach cannot), but a coach already
teaching a class is not offered as cover for a session then. Qualification levels ([ADR 0046](../architecture/decisions/0046-strength-of-a-requirement-advisory-windows-and-qualification-levels.md)):
an unqualified person counts for nothing only where the venue requires the qualification or the law does, and a
recommended one counts and is flagged; the level belongs to a role, not to a rule; a *legally required* qualification
is the venue's declaration, recorded with its reference and never verified by MySenam, and its wording awaits a
lawyer's review. **For the owner:** whether a
rule type of one officer for each lane is wanted.

### Launch and tide windows

([Launch and tide windows](../features/booking.md#launch-and-tide-windows-for-water-hire),
[ADR 0037](../architecture/decisions/0037-launch-and-tide-windows.md).) Accepted
restrictions: the window is the hours the venue's own data leave; it is not a
forecast and not a safety system (whether it is safe to go out is the venue's call
on the day, and the screens say so); a tide table is the venue's own, typed or
imported, with station names matched exactly, read at the whole minute with no
allowance for a station's distance from the water; where the table says nothing the
time is closed; a tournament's or league's court time is not held to a window (a
lesson is, as a booking); a venue started from another does not copy its windows;
the Tamil text is unreviewed. A window is advisory unless the venue marks it hard: a
manager of the venue (never the desk, a customer, the venue's API key, another venue's
manager or the platform owner) may book, move or schedule outside an advisory window
with a recorded reason, and nothing overrides a hard one ([ADR
0046](../architecture/decisions/0046-strength-of-a-requirement-advisory-windows-and-qualification-levels.md));
an owner's emergency override is not built (out of scope); the safety flag on a
closure, outage, block or rain-out only names it and changes nothing; the weekly
count of overrides is an alert panel line, not a message; the Malay, Chinese and
Tamil text of the override screens is unreviewed. Moving a booking to
another resource at the same time (`moveBooking`) asks the target's window and refuses
a booking outside it; there is no override on that path (B76, fixed).
**For the owner:** whether the worklist should message customers itself (today staff
decide).

### Messages between players

([Messages between players](../features/player-messages.md),
ADRs [0039](../architecture/decisions/0039-messages-between-players.md),
[0044](../architecture/decisions/0044-supervised-group-messaging-for-minors-and-a-digest.md),
[0049](../architecture/decisions/0049-guardians-in-conflict-and-a-reported-adult-is-not-told.md) and
[0052](../architecture/decisions/0052-youth-messaging-interim-safeguards-pending-legal-review.md).)
Accepted restrictions: youth messaging is off in production until the owner sets
`YOUTH_MESSAGING_LAUNCH_APPROVED=yes` after the launch gate (adults' messaging is
unaffected), and every legal question about it is under [pending legal verification](#youth-messaging-pending-legal-verification),
not repeated here; a player who says they are under 18, or says nothing, has no
messaging outside a supervised youth group; inside one a minor writes only with their
own opt-in, a linked guardian's consent and a supervisor in the thread. Only a
community group can be a youth group; only its organiser admits or removes adults;
staff cannot mute a single member; a guardian's consent is a declared word, never
verified; where guardians disagree, what each guardian may do about the child's messaging
(`decides`, `objects_only` or `none`) is a recorded decision whose restriction takes effect only
when an authorised operator has verified it (an asserted one makes the link unclear; the app
collects no identity or court document and interprets no custody order); an objection made by a guardian is ended only by every
guardian who decides agreeing again or by a safeguarding administrator, and an
`objects_only` guardian's objection by the deciders alone; settling an objection does not
switch messaging on (a guardian who decides still consents); a child with no guardian who
decides has no messaging until a manager records one; an account that says 18 or over but is
a managed child's linked login is treated as an adult for ordinary messaging; the
staff-read exception, the retention periods (60 days after a youth group ended, 30 for
a removed message's words) and the rest hours (22:00 to 07:00) are operational defaults.
A restricted adult can ask for a review again after each decision (one open at a time, rate-limited); an authority decision for a child in no youth group is recorded in the staff activity log only.
The phone and email check is a speed bump, not a guarantee; the notice email goes
through the outbox (the Email row: unverified) and is a trailing digest (a count only,
once per period per conversation, `MESSAGE_DIGEST_HOURS`, 6 hours by default); a guardian's label keeps the child's short name until
retention ends; a team entry's or fixture's seat is the captain's only; reports are
unseen where a venue has no manager; three accounts can between them trigger an
automatic suspension; a suspension is deleted with the account; who has messaging on
can be inferred in a two-person context; there is no browser scenario; the Malay,
Chinese and Tamil wording is machine-assisted, and the youth wording is a machine-assisted
check as well as translation. A reported adult is told nothing and is restricted at once
(a protective restriction behind a neutral line, not a finding; a recorded decision has its own line);
the report's evidence is kept, not deleted by the ordinary job, and held as the privacy document
says (the [evidence classes](../architecture/privacy.md#youth-messaging-evidence)), and erasure
is never refused; the safeguarding notices are not
listed in any outbox screen; a reported adult's other powers as a member of the community
group outside the youth module are not restricted (a group's organiser could still disband
it, say); the reporter's own `reportMessage` answer still says *suspended*. Email delivery of the
notices, including the safeguarding emails to the owners, is the unverified Email row. Nothing
here is open for the owner beyond the legal review in the next section.

### Youth messaging: pending legal verification

([The checklist for a lawyer](../operations/legal-review-youth-messaging.md), [ADR 0052](../architecture/decisions/0052-youth-messaging-interim-safeguards-pending-legal-review.md), amending ADRs
[0049](../architecture/decisions/0049-guardians-in-conflict-and-a-reported-adult-is-not-told.md) and
[0044](../architecture/decisions/0044-supervised-group-messaging-for-minors-and-a-digest.md).)
These are **not defects**. Each is a question of Malaysian law or of child safeguarding that the
software does not answer and that nothing in code settles; each has an **interim, conservative
measure** in force so the question can be asked about something concrete. Their status is
**pending legal verification**, and they are the one place this register records them: the
feature documents link here rather than say it again. **Youth messaging stays off in production**
(`YOUTH_MESSAGING_LAUNCH_APPROVED` unset) **until the [launch gate](../operations/legal-review-youth-messaging.md#launch-gate)**: the written
advice on all eight, the venue-agreement terms, a safeguarding policy and trained safeguarding
contacts at each venue with a group; the owner then sets the variable deliberately. Every period is
operational, every notice wording is provisional, the other languages are machine-assisted, ages
and guardians' agreement are declared words, and no identity or custody document is collected.

| # | Question for the lawyer | Interim measure in force |
| - | ----------------------- | ------------------------ |
| [1](../operations/legal-review-youth-messaging.md#1-guardian-authority-and-conflicting-instructions) | Which guardian's instruction governs when guardians disagree | Any guardian who may object switches a child off; back on only by every guardian who decides, or a safeguarding administrator's settlement and a guardian's own consent; unclear authority keeps it off |
| [2](../operations/legal-review-youth-messaging.md#2-custody-document-verification-who-may-verify-and-to-what-standard) | Who may verify custody or authority, and to what standard | A recorded decision (asserted, verified, disputed, unclear); a restriction counts only when verified by the venue's manager or the owner; standard stored as "interim: pending legal review"; no document collected |
| [3](../operations/legal-review-youth-messaging.md#3-interim-restrictions-on-adults-and-notification-obligations) | What may be done to a reported adult before a finding, and what they are owed | A protective restriction at once, not a finding, no notice of the report, a 7-day review date that escalates to the owners and never lifts or converts by itself |
| [4](../operations/legal-review-youth-messaging.md#4-reporter-confidentiality-and-review-and-appeal-rights) | How far the reporter and report are kept confidential, and what review is owed | Reporter and words reach safeguarding personnel only; a restricted adult can ask for a review from the neutral line, decided by someone who did not apply it; no right promised |
| [5](../operations/legal-review-youth-messaging.md#5-mandatory-reporting-and-safeguarding-escalation) | Whether, to whom and by when an incident must be reported | A moderator's Escalate (safeguarding) tells the owners; static guidance names 999 for immediate danger; nothing is sent to any authority |
| [6](../operations/legal-review-youth-messaging.md#6-evidence-retention-deletion-preservation-and-legal-holds) | How long evidence may or must be kept, and what must be preserved | No invented period: evidence and audit are kept unless the install sets one after advice; active cases are never deleted; owner-only legal holds; a yearly prompt to decide; erasure never refused |
| [7](../operations/legal-review-youth-messaging.md#7-responsibility-between-mysenam-and-venue-operators) | Who is controller or processor, sets policy, verifies and reports | No allocation assumed; venue managers (or the owner) act as safeguarding administrators and the app records who did what |
| [8](../operations/legal-review-youth-messaging.md#8-jurisdictional-differences-malaysia-now-singapore-later) | Differences between Malaysia and, later, Singapore | Nothing invented; nothing in code branches on the country for these rules |

### Moving classes, lessons and registers

([Moving a class](../features/programmes.md#moving-a-class),
[a lesson moved by the venue](../features/programmes.md#a-lesson-moved-by-the-venue),
[attendance registers](../features/programmes.md#attendance-registers),
ADRs [0042](../architecture/decisions/0042-attendance-registers-and-lessons-moved-by-the-venue.md)
and [0043](../architecture/decisions/0043-moving-a-class-and-a-class-coach.md).)
Accepted restrictions: moving a class is a manager's, and the front desk's at its own
venue unless the venue turns that off, a consequential move (one that prices differently,
moves a paid term, is far, long or soon, touches a waiting list or is a second move) waiting
for a manager's approval ([ADR 0045](../architecture/decisions/0045-front-desk-class-moves-with-approval.md));
a request cannot be changed while it waits, only withdrawn by whoever asked (or a manager) and asked again; a move onto
a closed day or out of hours is refused for everyone, as the owner decided (5 November 2026): an exceptional opening is a
reopened day or hours from a date in the venue's scheduling, then a normal move; a one-day-only special-hours exception does not
exist (two changes from a date make one), an optional capability gap ([roadmap](roadmap.md)); a
move is refused whole where a members-only venue's
membership does not cover a new date; the refund window after a move is install data
with no screen for a class (a lesson's is a number in *Lessons and registers*); a
waiting-list person's leave link cannot be resent; a class mover counts a verified check-in (a desk's, or a self check-in staff confirmed; an unconfirmed tap does not count, ADR 0058), not a register mark alone, as attendance
taken, while a lesson with a mark of present or late is not moved; what a coach is paid
for a class is not built (a lesson's hours are the class's hours); a coach's later
change to a class is made only from the worklist; a class is marked by the desk or a
manager unless its instructor is one of the venue's coaches; an open game hosted by
staff has no register; an absent mark does not use up a pass entry; guests are grouped
by name and number in reports; the 730 days a register is kept are provisional. Refunds
online are the payments integrations (against stand-ins) and notices the Email row.
**For the owner:** whether absent should use a pass
entry (as a setting), whether staff-hosted open games need a register; for
an absence the customer tells of online, see
[can't come to a class session](#cant-come-to-a-class-session).

### Can't come to a class session

([Can't come to a class](../features/programmes.md#cant-come-to-a-class).)
Accepted restrictions, each the safe minimum while the owner decides:

- **Moving one's own place: decided limits.** A customer, or a child's live
  guardian, may move a place to another session of the same class from *Can't
  come* ([moving your own place](../features/programmes.md#moving-your-own-place-to-another-session)).
  The owner left the money terms to the team, which decided them on 22 November
  2026; they stand as decided:
  - Off by default, per weekly class, a manager's setting; a one-off session has
    no other session to move to.
  - Before the venue's free-cancellation cutoff only; after it, can't come is the
    notice (and a make-up where the class offers one).
  - The same price per place only; a session at another price is not offered. No
    money moves either way, so nothing is charged or given back.
  - Not for a place paid with a pass entry (spent for that session), part of a
    term's enrolment (sold as one at the term's share off), still held for payment, a
    make-up place, one whose session the venue moved and offered everything back
    for, or one already marked in the register or checked in. Each says why; the
    venue moves or cancels those as before. A place a membership includes moves
    only to a session the same membership includes, with that month's place left.
  - Once per place: a second move is refused, whoever made the first. Staff move
    and cancel as before.
  - The customer's email is the booking's usual "changed, as you asked" message
    with the new calendar invite, sent to whoever booked it even where a
    co-guardian moved it; the venue hears only where it asked for change alerts
    (email delivery is the email integration's, not live-verified).
  - Not in the account's data export as a list of its own (the booking is, at its
    new session); no acceptance (UAT) scenario covers it yet.
- **After the cutoff, nothing is refunded; a make-up only where the class offers
  one.** A notice moves no money: no refund, no pass entry restored, no credit. The
  owner decided on 21 November 2026 that a venue may credit a notified absence with
  a **make-up**, opt-in per weekly class ([make-ups](../features/programmes.md#make-ups)):
  one free place in another session of the same class within the class's days,
  moving no money. A late cancellation where the venue's terms allow one stays the
  card's *Cancel*.
- **Make-ups: decided limits.** The owner left these to the team, which decided
  them on 21 November 2026; they stand as decided:
  - A make-up place cancelled by the venue, or by its customer before the cutoff,
    gives the make-up back (with 7 days from the cancellation where its last day
    has passed); a customer's cancellation after the cutoff loses it. Staff
    cancelling a make-up place count as the venue, even where the customer asked
    them to after the cutoff: the dashboard does not record whose reason it was.
  - An unused make-up lapses when the missed place itself is cancelled and
    refunded, so nobody is both refunded and given a place.
  - Only a weekly class (a series) offers them, and only in its own sessions; a
    class run as separate one-off sessions, or a make-up in another class of the
    same level, is not offered.
  - A co-guardian's notice before the cutoff (when whoever booked it could still
    cancel for a refund) earns no make-up; only a notice past the cutoff does.
  - Only managers turn make-ups on or off for a class.
  - Choosing a session does not ask for the venue's waiver: a person who has not
    agreed to its current version is refused (`WAIVER_NEEDED`) until they agree
    to it, at the counter or with their next enrolment online.
  - Front desk cannot give a make-up by hand, nor see a list of a venue's make-ups
    outstanding; staff see them in each session's roster and register.
  - No acceptance (UAT) scenario covers make-ups yet; they are tested by the lib and
    screen tests named in the feature document.
- **A notice keeps the place.** A notified absence keeps the place, so the
  waiting list is not offered it. Giving it up for somebody else is a separate
  act ([giving up one session's place](../features/programmes.md#giving-up-one-sessions-place)),
  built on the owner's brief of 12 December 2026 (item 23) on the most
  conservative reading, each limit the safe minimum until the owner decides
  otherwise:
  - Only after the cutoff, where the booking's terms allow no cancelling online,
    and only by whoever booked it (for a child's place, signed in and still the
    child's live guardian). A co-guardian who did not book it cannot give it up,
    even for their own child.
  - Only a place paid in full. A place not paid, held for payment or charged to
    an account is refused, since giving it up would cancel what is owed; a place
    at no price (a make-up, a membership's included place, a free class) is
    refused, since a late cancellation of a place nobody paid for counts as a
    strike under the current rules. Whether either should be given up online,
    and whether that should count a strike, is the owner's decision.
  - Nothing is refunded, even if the venue later calls the session off: the
    venue's call-off refunds places still booked, as it does after any late
    cancellation. Whether a place given up should be refunded then is the
    owner's decision.
  - An unused make-up earned by a notice for the session lapses with the place
    (comes back if it is taken back); there is no venue setting to turn giving up
    off for a class or a venue.
  - Taken back only while nobody on the waiting list has been offered it since,
    even if that offer lapsed unclaimed, and while it is still free.
  - Nobody is emailed: the customer sees it on the card, staff in the activity
    log; the class's roster and register show the place as cancelled, not as given
    up. Not in the account's data export as a list of its own (the booking is, as
    cancelled).
  - Exercised on PGlite only, not on the Postgres run; no acceptance (UAT)
    scenario covers it yet.
- **A co-guardian's notice is the customer's word too,** as every guardian's
  declaration is: who gave it is shown to staff, and staff may mark over it.
- **One per booking's places.** A notice covers the places the person giving it
  speaks for on that enrolment, and a customer's own notice no longer stands once
  staff mark over it.

Decided (22 November 2026, the owner leaving it to the team's judgement): a
place a membership [includes](../features/pricing.md#classes-included-in-a-membership),
at no price, moves only to a session the same membership includes on its date,
with a place of that month's allowance left (the place itself not counted);
otherwise it is refused (`PMV_BENEFIT`). Decided (21 November 2026): a make-up place cancelled by the venue, or by
the customer before the cutoff, gives the make-up back
([make-ups](../features/programmes.md#make-ups)). Decided (22 November 2026): a
customer moves their own place before the cutoff, once, at the same price only,
not a pass entry's, a term's or a held place
([moving your own place](../features/programmes.md#moving-your-own-place-to-another-session)).

### A family's sessions

([A family's sessions](../features/booking.md#a-familys-sessions).) Accepted
restrictions: it lists bookings (court time, classes, lessons), not tournament
or league matches or open games, which have their own pages; a child's own
linked login sees its own account, not a family view; the copy of the day-before
reminder goes by email only, to the guardian's proved address, never by WhatsApp
(it would need its own approved template), and only for a reminder written after
the guardian ticked it; the guardian is not told of a change to a booking they did
not make beyond the reminder. Email delivery is the
[email integration](#integrations-awaiting-live-verification-or-a-partner).

### Several courts at once, the week's prices and off-peak codes

([Pricing](../features/pricing.md#several-courts-at-once).)

- **Courts of one main activity:** *Rates for all*, rates from a date and
  taking courts out choose every court whose main activity is the sport; a
  court that only also offers it is changed on its own. Rates from a date for
  another activity go only to the courts that offer it. The setup guide's
  prices step still saves court by court.
- **Courts sharing a floor** are refused when asked for together: taking one
  out already closes the other's time.
- **The week's prices** show a one-hour booking from each row's time at the
  public and member rate. Last-minute prices, concessions, promo codes and a
  membership tier's percentage are left out because they depend on who books
  and when; a resource sold by the game shows none. Checked against
  `quoteFor` in tests, not in a browser.
- **Off-peak promo codes:** the whole booking must lie within the hours; a
  booking that starts inside and runs past the end is refused, not discounted
  in part. A code's days and hours cannot be changed once it is made: withdraw
  it and *Duplicate* it into a new one. The refusal sentences in Malay, Chinese
  and Tamil await native review.
- **Promo codes, first-time and for several branches:** see B161 to
  B163 (classes, passes and memberships take no code; first-time
  codes need an account; what the weekly preview does not cover). The new
  sentences in Malay, Chinese and Tamil (customer and staff) are
  machine-assisted and await native review; *Duplicate*, *First booking only*
  and *Also good at* are tested in jsdom, not in a browser scenario.
- **Screens checked as components only:** the rates table's button, the
  several-courts choices, the grid and the promo code's days and hours are
  tested in jsdom, not in a browser scenario.

### Who has paid, game sizes, equipment for hire and levels

([Splitting the cost](../features/payments-and-credit.md#splitting-the-cost-with-friends),
[how many a game looks for](../features/matchmaking.md#how-many-a-game-looks-for),
[facilities](../features/discovery.md),
[what each level means](../features/matchmaking.md#what-each-level-means).)
Accepted restrictions, decided by the team on 22 November 2026:

- **Who has paid** is shown to the booker only, on their own booking, by its
  code and number. The name is whatever the friend typed when paying: their
  word, never checked. A share whose payment page is open shows *not yet
  paid* until the gateway settles it, which is the
  [payments integration](#integrations-awaiting-live-verification-or-a-partner)
  and is tested against a fake gateway only. Staff screens are unchanged.
- **Game sizes** are the team's starting numbers, kept in the code
  (`gamePlayers` in the catalogue), not set per venue or per operator's own
  activity (those get ten, unless their courts take more per booking). No
  activity's number counts above 30; the database holds splits to 30 ways
  (migration 0367).
- **Equipment for hire** is the venue's own tick of *equipment rental*: it
  says nothing of what kit, for which sport, or its price, and it books
  nothing (rentals on a booking are [extras](../features/payments-and-credit.md#extras-rentals-and-sales-with-a-booking)).
  The home page's chips are checked through the shared list and the venue
  search, not rendered in a test.
- **Level descriptions** are guidance for a self-declared level; there is no
  separate first-time level (beginner includes first-timers), so matching is
  unchanged. A choice's tooltip may not show on a phone; the line under the
  choice does. League, ladder, tournament and team-league levels, set by
  staff, have no descriptions.
- The Malay, Chinese and Tamil wording of all four is machine-assisted and
  unreviewed ([languages](#languages)).

### Live accounting push

([Xero](../integrations/xero.md),
[ADR 0041](../architecture/decisions/0041-live-accounting-push-to-xero.md).) Sales
reach Xero only after the install approves it (`ACCOUNTING_PUSH_APPROVED`), the Xero
developer app is registered and a venue connects and maps its accounts; the adapter has
only ever run against a stand-in, so nothing here is verified until
`scripts/verify-xero.mjs` passes against a Xero demo company. Accepted restrictions:
a booking whose amount changed after it was sent is not sent again (the reconciliation
shows it); contacts follow Xero's name rules and counter customers are one *Walk-in
customers* contact; a credit note for a sale before the start day is left out; a refund
is a payment against its credit note, and a payment from stored credit needs a
liability account that allows payments (unverified); SQL Account and AutoCount remain
exports and QuickBooks has an interface only; the default scopes are unconfirmed
(`XERO_SCOPES` overrides them). Sales data goes abroad to Xero, so it needs the owner's
and a lawyer's approval.

### A manager's week, message previews and class terms

- **The week's figures** ([reporting](../features/reporting.md#reporting)):
  the comparison with the period before is with the days just before of the same
  length, not with the same period a year earlier; the grid of how full each hour
  was covers the courts' floor only (shared facilities are in places, apart).
  *This week* and *last week* count weeks from Monday; a venue cannot start its week
  on another day (by design, 5).
- **Previewing what customers receive**
  ([venue operations](../features/venue-operations.md#previewing-what-customers-receive)):
  the preview shows the words a customer would read, written by the same functions
  as the real messages, for a sample booking; **it is not a check that a message
  is delivered** and sends nothing. Email and WhatsApp stay
  [unverified against the real service](#integrations-awaiting-live-verification-or-a-partner);
  a WhatsApp text previewed is the template as MySenam fills it, not proof Meta has
  approved it. It covers the confirmation, the reminder and a customer's own
  cancellation of one booking: not a weekly series, several courts booked at once,
  a lesson, a class, the venue's cancellation or the receipt (5). A draft venue still
  messages no customer.
- **Classes on several weekdays and the next term**
  ([programmes](../features/programmes.md#classes)): as for a weekly series, the
  opening hours and closures are checked on the first date of each weekday chosen,
  not on every later date (the audit's B14 rest, below); a series is still at most 12
  weeks. *Repeat for next term* is offered for series running or ended in the last
  eight weeks, takes the last session's times and price, and fills in the form only:
  the manager schedules it, and its dates are checked then like any other.

### All branches at once

- **What stays per branch** ([all branches at once](../features/reporting.md#all-branches-at-once)):
  the customer report, coach pay, the accounting connection, the activity log, each
  court's line and the hours of the day are not shown for all branches together;
  the manager chooses a branch for them (2). (Money by month is shown for all
  branches, the branches' months added.)
- **At most 20 branches** in one report or download: each branch is read on its own,
  one after another; a bigger business is asked to choose a branch (3).
- **Only branches grouped into a business** are seen together. On a business's own
  copy whose venues were never grouped under *Venues & staff → Businesses*, the owner
  reads them one at a time until they are (5).
- **The week's grid for all branches** adds each branch's hours in its own local time;
  for branches in different time zones an hour in the grid is not one moment (5).

### Renewing a weekly booking

([Booking](../features/booking.md#renewing-a-weekly-booking).)

- **A renewal is a new weekly booking**, with its own `SR-` code, linked to the
  series it renews (`bookings.renews_series`); the old series never gains weeks.
  It carries the court, weekday, start, length, activity, players, people named
  and a lesson's coach, not extras, promo codes, concessions or a pass or credit
  chosen before: the customer pays as for any new weekly booking.
- **The price shown before renewing is an estimate** at today's rates, week by
  week; the booking route charges what it charges when the renewal is made (no
  `expectedTotal` handshake, as for any weekly booking). Weeks taken meanwhile
  are skipped and not charged.
- **At the counter, a walk-in's series needs a manager**: the front desk renews
  a series booked by a customer account as that account's own (decided 22
  November 2026), but renewing more than one week of a series with no account
  behind it is a weekly booking without the customer's own account
  (`R9_DESK_SERIES`), which a manager books as an assisted booking with a reason
  only where the venue allows it. The customer told that the desk renewed it is
  told by email only; a walk-in's renewal is not written about beyond the
  ordinary confirmation.
- **Signed out** (the email's link), a customer renews one week, or signs in for
  more: a weekly booking needs the customer's own account.
- **Once per series, by email only**: no second reminder, no WhatsApp (no
  approved template), nothing for a series with no address (staff's list says
  so), a series cut short or a suspended venue. A renewal's own end is warned
  about as its own series. The email goes through the outbox like other booking
  mail and is not verified against a real mailbox
  ([integrations](#integrations-awaiting-live-verification-or-a-partner)).
- **When it is offered:** from 14 days before the last week, once the next week
  is inside the days ahead the customer may book (at a venue on the default 14
  days, from 7 days before), until 28 days after it. A series whose last week
  is further off cannot be renewed early.
- **Tested** on PGlite, in jsdom and in a browser (*Renew AW*,
  `tests/uat/round10-money.uat.ts`); not on the Postgres run.

### Bringing customers across

What [bringing your customers across](../features/venue-guide.md#bringing-your-customers-across)
does not do, as decided by the team on 22 November 2026 or found while building it:

- **Children, ages and guardians are not brought across** (decided, 5). A child, their
  age and their guardian's declaration are added through the existing guardian flows,
  as at the counter; a family membership can name only people the venue already knows
  with a guardian on the holder's number, and a plan only for somebody a guardian acts
  for is refused.
- **Stored credit needs the customer's own account** (5, decided 22 November 2026). Credit is held on an
  account ([whose credit it is](../features/payments-and-credit.md#whose-credit-it-is)),
  found by its email as the counter links a sale, never by a number
  ([a phone number is not identity](../architecture/privacy.md#a-phone-number-is-not-identity)).
  A customer without an account has their credit refused in the preview; the venue
  imports it once they have signed up. Holding an opening balance against a number
  until its customer has an account is not built: it would need a way to prove the
  number before the credit is given.
- **Safety agreements are never brought across** (5, decided 22 November 2026). A
  weekly slot for a customer without an account is made as the importing manager's
  assisted booking, the import its recorded reason, whatever the venue's *Manager
  overrides*; but a slot for a number that has not agreed to the venue's waiver, or
  lacks an activity's sign-off, is refused: the customer agrees at the desk first.
  The unpaid-bookings limit (a series counts once) and the house rules apply as at
  the counter.
- **Weekly slots brought across before the venue goes live are test bookings** (5,
  decided 22 November 2026), as every booking made then is
  ([test bookings](../product/marketplace.md#test-bookings-before-going-live)): the
  go-live screen marks them and a manager keeps them as real, all at once if wanted.
- **Opening balances carry no price** (5, decided 22 November 2026). A pass brought forward holds the entries
  left at a price of nothing, since its money was taken before MySenam: voiding it
  with a refund gives back nothing here, and the venue settles any refund by hand.
  How opening balances (credit owed, entries owed) are treated in the venue's books
  is provisional and for the venue's adviser to confirm; nothing here presents it as
  verified ([pricing](../features/pricing.md#passes-and-memberships-brought-across)).
- **Not run on Postgres** (4). The import's tests run on PGlite; the
  all-or-nothing transaction and its savepoints are the same code the booking engine
  uses on both, but the import itself has not been run against Postgres. It is driven
  in a browser by *Import AV* (`tests/uat/round10-money.uat.ts`).
- **A row's own words do not count in the plural** (3). What the preview says of a row
  reads *1 weeks booked* or *1 entries left* where the number is one: the server's row
  phrases have no singular form yet. The import button and the notice after it do
  (B85).

### Classes included in a membership

([Classes included in a membership](../features/pricing.md#classes-included-in-a-membership).)
The team's decisions of 22 November 2026, the owner having left them to it, and
what this version does not do:

- **Only the person's own place, session by session.** A whole term is sold as one
  at its share off and takes no membership's classes; a member joins week by week
  to use them. A make-up place is free already and counts nothing. A pass or a
  promo code is not used on an included place (`MCI_INCLUDED`).
- **Online, the account's own number.** As for a member's price, a guest enrolling
  online is charged the class's price whatever number is typed; at the counter the
  number staff take counts.
- **Every branch.** A membership is a membership of every branch of its business,
  so its classes are included at each, as its member rates are; a plan cannot limit
  its classes to the branch that sold it (an owner question if a business wants it).
- **What counts.** A place counts in the calendar month of its session's date while
  it stands or after a late cancellation; a no-show uses it. Cancelled by the
  customer before the cutoff, by staff (not recorded as a late cancellation) or by
  the venue calling the session off, it goes back. Staff cancelling at the
  customer's request after the cutoff without recording it as late give it back:
  the dashboard does not record whose reason it was.
- **Months are calendar months**, not a month from the day the membership began, and
  an allowance unused in one month does not carry to the next.
- **A session the venue moves** ([moving a class](../features/programmes.md#moving-a-class))
  keeps its included places as they are, even into a month whose allowance is used:
  the move is the venue's, and nothing is charged for it.
- **Classes priced at nothing** include nothing (there is nothing to take off), and a
  session at another price is not one an included place may move to, as for every
  moved place.
- Concurrency is exercised on PGlite only; the browser scenario (*Classes AX*,
  `tests/uat/round10-money.uat.ts`) covers one member's month, not two enrolments at once.

### A member asking to freeze their membership

([A member asks to freeze their membership](../features/pricing.md#a-member-asks-to-freeze-their-membership).)
The team's decisions of 22 November 2026, the owner having left them to it, and
what this version does not do:

- **No fee.** Freezing at the member's request costs nothing; a venue that charges
  for it takes the fee at the counter (a fee asked online is on the
  [roadmap](roadmap.md) as proposed).
- **Days fixed when asked.** A request whose first day has passed before a manager
  decides it is not approved from a later day (`FRZ_PAST`): the manager declines it
  and suspends by hand. Nothing closes a stale request by itself; it waits in the
  queue.
- **The plan's limits as they are.** The shortest and longest freeze are read from the
  membership's plan when the member asks, not kept with the term as its benefits are
  (ADR 0071); a membership on no plan has 7 to 90 days.
- **Dated freezes only.** A member cannot ask for one until further notice, nor change
  an open request (they withdraw it and ask again).
- **Who is told.** The venue's alert address only where it asked to hear of customers'
  changes, by email (not WhatsApp); a manager is not emailed personally. An
  approved request's holder is told by the suspension's own email; delivery is the
  email integration's, not live-verified.
- A subscription is still charged while frozen, as for any suspension
  ([suspending a membership](../features/pricing.md#suspending-a-membership)).
- The browser scenario (*Freeze AY*, `tests/uat/round10-money.uat.ts`) covers asking
  and a manager approving; declining and withdrawing are covered in jsdom only.

### An emergency contact for a child

([An emergency contact for a child](../features/programmes.md#an-emergency-contact-for-a-child).)
The team's decision of 23 November 2026, the owner having left it to them, and
what this version does not do:

- **Nothing medical.** No medical or health details are collected anywhere, and
  there is no free-text field to type them into; the guardian is told to tell the
  coach directly. A coach or the desk learns of a condition only from the family.
- **The guardian's word.** The number is checked only to look like one; nobody
  calls it, and the person named is **not told by MySenam** that their name and
  number are held. Whether the guardian's giving them is enough under the PDPA, or
  the person named must be told, is a legal question for the owner's adviser, not
  settled by this code.
- **One per person, shared.** Any guardian who manages the person may change or
  remove what another gave. When the account that last gave it is erased it is
  deleted, even if another guardian relied on it; a guardian who only ends their
  relationship leaves it in place for the others.
- **Who saw it.** Showing it on a register is not logged (the team's choice: the
  register itself is the record of who may open it).
- **When.** From the start of the session's day until the session ends: a session
  that runs past midnight shows it until its end on the next day; a manager
  marking a register before its day does not see it.
- No acceptance (UAT) scenario covers it yet.

### A message to everyone booked on a session

([A message to everyone booked on a session](../features/programmes.md#a-message-to-everyone-booked-on-a-session).)
The team's decision of 23 November 2026, the owner having delegated it, and what this version does not do:

- **No WhatsApp.** Email only. Free text cannot go in a WhatsApp business message outside a conversation the
  customer opened without a template Meta has approved, and none is prepared; a booking with no email is listed
  to staff to phone instead. A WhatsApp version is [proposed](roadmap.md), not decided.
- **Delivery is the email integration's.** Tested against the outbox and the stand-in transport only; the real
  provider is the unverified email row in [feature status](../product/feature-status.md#integrations).
- **The day's limit.** Each email is held to the day's limit per recipient (8) like any programme email. One
  written off for it is still counted among those the message *went to*, and shows as given up under *Messages*.
- **Guardians.** A child's place reaches the booking's own email, and the child's other guardians only where they
  asked for copies of the child's reminders and their account proved its address: a guardian who did not is not
  written to.
- **What a person typed is sent as written**: nothing checks it is about the session, and a name in it is not found
  by an erasure (the stored message goes after 90 days).
- No acceptance (UAT) scenario covers it yet; the wrapper and the screens in Malay, Chinese and Tamil are
  machine-assisted ([languages](#languages)).

### What a class says about itself, its ages and the next term

([What a class says about itself](../features/programmes.md#what-a-class-says-about-itself),
[current students first](../features/programmes.md#current-students-first-for-the-next-term).)
The team's decisions of 23 November 2026, the owner having delegated them, and what
this version does not do:

- **Ages are the entrant's word.** A date of birth or an adult's tick is never
  checked against anything, and no document is asked; staff at the counter are the
  backstop. Only the age worked out for the session's date is kept, not the date of
  birth, so a later session cannot be re-checked from it: each enrolment asks again.
- **Not checked again.** Changing a class's ages checks nobody already enrolled, and
  a make-up place is not asked (it is a place in a class the person is in already).
- **The venue's API key** carries no declared ages, so it cannot queue anybody for a
  class with ages (`CLASS_AGE_API`); the counter's queue asks staff for what the
  customer declares (decided 23 November 2026).
- **The counter and the window.** During a next term's window only a manager may enrol
  somebody from outside the last term, with a reason, logged (decided 23 November 2026,
  the owner having delegated it); the front desk is refused, as everyone else is.
- **The window is set once**, when the next term is scheduled, from the venue's date
  that day; it cannot be lengthened, shortened or ended early afterwards.
- **Who is a current student.** A child by who they are; the customer by their
  account or by the phone number the booking recorded, so somebody enrolling with a
  current student's number counts as them, as a guest's number identifies them
  elsewhere.
- **The email** goes once per address to bookings that gave one; nobody without an
  address is told, and delivery is the [email integration](#integrations-awaiting-live-verification-or-a-partner),
  not verified against the real service.
- **Levels.** A class that says no level is not found by a level choice; a class for
  all levels is found by every level.
- The venue's page lists up to six classes in the next 14 days.
- No acceptance (UAT) scenario covers them yet; they are tested by the lib and
  screen tests.

### What a coach teaches

([What a coach teaches](../features/programmes.md#what-a-coach-teaches).) The owner's decision on
B142, and what this version does not do:

- **Shown, never enforced.** No lesson is refused, and no coach assigned, by what a coach prefers
  to teach. A venue cannot set a restriction on a coach's lessons (juniors only, say): none is
  built.
- **Found only by what was said.** Customers find coaches by language, level, age group and kind
  of lesson (the owner's decision of 11 December 2026, and the brief of 12 December); a coach the
  venue said nothing of for one is left out of it, never counted as teaching everybody, and the
  page says so. A level, ages and a kind of lesson chosen together must all be said of one
  activity. Specialities and qualifications are not choices (qualification filters are deferred
  by the brief). The age groups are fixed (children up to 12, teens 13–17, adults 18+), and a
  coach's ages match every group they overlap. The coaches' choices are read from the page's
  address as it opens, not written back to it, as the page's other choices.
- **Qualifications are declared, never verified,** shown as *declared by the venue* (its staff
  enter them), as free text with no kinds or grades (by the owner's decision), and apart from the
  roster's qualifications, which neither read nor feed them. Contact details, links and long
  numbers are refused by a pattern (an email address, a link, nine or more digits): a short
  certificate number, or a contact written out in words, passes it, so the staff's form also asks
  for none.
- **Languages** are those on the app's list (`TEACHING_LANGUAGES`: 34 ISO codes, named by the
  browser's or server's language names, so a name can differ slightly between browsers); one not
  on it (Malaysian Sign Language, Kadazan-Dusun, Teochew) can be said only in the specialities line
  until it is added to the list.
- **Set by the venue's staff only,** on the coach's form: not at the coach's own link, so nothing
  is shown as declared by the coach.
- No acceptance (UAT) scenario covers it yet; it is tested by the lib and screen tests.

### Support cases and the platform overview

([Support cases](../operations/pilot-daily-operations.md#support-cases), [platform overview](../operations/pilot-daily-operations.md#platform-overview).)
The team's decisions of 23 November 2026, the owner having delegated them, and what this version does not do:

- **The owner's action: the support mailbox is not set up.** Answers to a case's emails go to `MYSENAM_SUPPORT_EMAIL`
  ([configuration](../development/configuration.md)). **hello@mysenam.com is not set up** as a mailbox anybody
  reads, and the variable is set nowhere. Until both are done the emails ask people to use the form again with their case
  number rather than to reply, since a reply would reach the sending address (`MAIL_FROM`). The owner creates the mailbox,
  names who reads it, and sets the variable.
- **Answers come to the mailbox, not the app.** Nothing reads mail back into a case: whoever reads the mailbox reopens the
  case by hand and adds what was said as a note. Reading answers into the case is
  [proposed](roadmap.md) and not decided.
- **No attachments**, as decided: people describe what they see.
- **Delivery is the email integration's.** *We got your message* and the operator's replies go through the outbox like any
  email; tested against the stand-in transport only, the real provider being the unverified email row in
  [feature status](../product/feature-status.md#integrations). *We got your message* is held to the day's limit per address
  (8); a reply is not.
- **A booking code links a case to whichever booking has it.** Nothing checks the person is that booking's customer: only
  the platform owner sees the link, and nothing goes back to the person.
- **Staff last seen** is written at most once a day per account (it was built to clear away abandoned drafts), so the
  overview's 14-day flag is to a day; it is not a sign-in log. Bookings are counted by when they were made.
- **Nothing measures the response target** (one working day, proposed, not confirmed by the owner), and cases do not
  escalate or remind anybody by themselves.
- Customer wording in Malay, Chinese and Tamil and the staff wording in Malay and Chinese are machine-assisted
  ([languages](#languages)).
- No acceptance (UAT) scenario covers them yet.

### Extras added after booking

([Extras added after booking](../features/payments-and-credit.md#extras-added-after-booking).)
Built as the team decided on 23 November 2026; what follows is kept on purpose
or not yet done:

- **A player's extras go back in full**, when the booking is cancelled (even
  late) or they leave the game before it starts, as their share does: the
  booking's late share applies to the customer's own extras only, since a
  player did not cancel (decided 23 November 2026).
- **No refusal while a payment page is open.** The desk can take a purchase
  whose online page is still open; money that then arrives online is owed back,
  unreceipted (as for any second payment), rather than the desk being asked to
  close the page first as for a coach's difference.
- **Pay to hold does not apply**: an owed purchase holds its rentals until it is
  paid, taken off, or the booking goes, at a venue that holds bookings for
  payment too. Extras on a weekly series are added week by week.
- **A pass or stored credit cannot pay for them**, and a company account's
  booking takes them at the counter, not on its invoice.
- **No message** is sent when extras are added or paid; the receipt is on My
  Booking and the game.
- **Tested** on PGlite, in jsdom, and against a fake gateway; not on the
  Postgres run and with no acceptance scenario; online payment is the
  [payments integration](#integrations-awaiting-live-verification-or-a-partner).

### Special hours for one date

([Special hours for one date](../features/booking.md#special-hours-for-one-date), [ADR 0104](../architecture/decisions/0104-special-hours-for-one-date.md).)
Built from the owner's brief of 12 December 2026; what follows is decided or not yet done:

- **Nothing is cancelled for the manager.** Saving is refused while a booking, lesson or class to be played falls
  outside the new hours; staff move or cancel each on the usual screens first. Cancelling them in the same step,
  as closing a day does, would be a refund decision and is the owner's (not built).
- **No tool outside the dashboard**: the public API and the AI assistants' configuration tools do not set them
  (they answer by them).
- **The preview ignores launch and tide windows**, which narrow whatever the hours are, as on any day.
- **Tested** on PGlite and in jsdom; not on the Postgres run and with no acceptance scenario.

### Peak hours per court and lights

([A court's own peak hours](../features/pricing.md#a-courts-own-peak-hours), [lights](../features/pricing.md#lights).)
Built as the team decided on 23 November 2026; what follows is decided or not
yet done:

- **From a date**, a court's own peak hours and lights fee are set with its
  rates ([prices from a date](../features/pricing.md#prices-from-a-date));
  the venue's peak windows and holidays still change when saved.
- **A pass pays the booking whole, lights included**, as it pays setup and
  cleanup fees (decided 23 November 2026).
- **Time added**: a game added to a booking sold by the game adds no lights.
- **A receipt's *Lights from* time** is the one sold, from migration 0412 on;
  an older booking says *Lights* with no time (B165); the amount is as sold.
- **The weekend's days and the holidays** stay the venue's; a court has no
  holidays of its own.
- **Tested** on PGlite and in jsdom, the dated sets also on Postgres; with no
  acceptance scenario.

### Closing a venue for good

([Closing a venue for good](../product/marketplace.md#closing-a-venue-for-good), [ADR 0093](../architecture/decisions/0093-a-venues-close-down.md).)
Built as the team decided on 25 November 2026; what follows is not done, or is a question:

- **A legal question, not settled in code.** Whether Malaysian consumer law asks more of a venue closing for good than this does:
  a notice period before the closing date (the code accepts any date from today), how soon refunds must be made, and whether
  giving back only the unused whole months of a membership (a month begun is kept) is enough. For a Malaysian lawyer; until
  answered the owner chooses the date and the refunds' timing case by case.
- **Tournament and league fees are not settled by the close-down.** They are listed (paid entries in events ending after the date);
  the entrants are withdrawn with a refund from the tournament or league, then the line is marked settled. Planned on the
  [roadmap](roadmap.md).
- **Memberships: whole months only**, counted from the closing date, as a manager's cancellation gives back; the days left of a month
  begun on or before the date are not refunded.
- **Stored credit refunded in money is recorded, not paid**: a ledger line with the owner's note; no credit note is written and it is
  not in a till's cash-up (how it is treated in the venue's books is for its adviser).
- **Calling a close-down off** is possible only on or before the closing date and while nothing of it is settled or marked
  settled; after that a mistaken one needs a database change. **Renewals it stopped at the gateway are not restarted** when it is
  called off (a cancelled Stripe subscription cannot be revived): they are listed for the owner, and the members renew by hand.
- **The customer notice is sent when the close-down starts**, once per address; a stop between starting and sending is not swept again
  by the scheduler.
- **Bookings after the date stand until the owner settles that line**, and are then cancelled; one with kit still out is left and
  named, for the desk.
- **Tested** on PGlite with stand-ins for Stripe (subscription stop, refunds); not on the Postgres run, with no acceptance scenario,
  and the venue's page notice and closed page in jsdom only. Stopping a subscription and refunding through a gateway are
  `INTEGRATION_VERIFICATION_REQUIRED`.

### Where each booking came from

([Where bookings came from](../features/reporting.md#where-bookings-came-from).)
Built as the team decided on 23 and 25 November 2026; what follows is decided or
not yet done:

- **Only where it is certain.** A booking made from a waiting-list offer, an
  approval, a class enrolment, a weekly booking's renewal or a *book again* link
  records `other`, as does one made online from a page reached with no link
  saying where it came from; bookings made before migration 0386 are *Not
  recorded*. None is guessed.
- **A link passed on keeps its word.** A venue page opened from MySenam's search
  and its address copied to a friend still says `marketplace`; only the links
  MySenam builds say `shared`. A link says where it is from and nothing tracks
  who followed it, so this cannot be told apart.
- **A tag is the venue's to keep clean.** It is checked for its
  shape only; the dashboard asks for a place, never a person.
- **Tested** on PGlite and in jsdom; not on the Postgres run and with no
  acceptance scenario or browser check.

### Who owes you

([Who owes you: your own list](../features/payments-and-credit.md#who-owes-you-your-own-list).)
Built from the owner's brief of 12 December 2026 (item 18); accepted restrictions, each
the conservative reading of the brief:

- **Only on the account page**, signed in, for the account's own bookings (made with it
  or under the address it proved): not on My Booking, the confirmation page or a booking
  made without an account, where nobody signed in owns it.
- **Only a booking paid in full, in money.** Not one still to pay (that is *Split the
  cost*), paid with a pass (no money to share), charged to a company account, or a class
  place. A new list is offered on a past or cancelled booking for 14 days after its date;
  one already kept stays shown.
- **Never on an open game or a booking looking for an opponent**, public or private, so
  never with strangers and never a way round B113. A list made before a game opened is
  put aside, shown unchanged and not editable while the game stands; it comes back if
  the game is called off.
- **The booker's word.** Nothing checks that a friend paid, nothing reminds anybody, and
  a friend is only a typed name: no account, number or email, so nobody on a list is
  found, told or shown anything.
- **A change of price is said, not computed.** The list compares what it shares out with
  the booking's price less what friends paid the venue; a cancellation says the list may
  need updating and does not work out what the venue refunded the booker; taking a new
  amount leaves every friend's share for the booker to adjust.
- **Kept** until the booker deletes it or closes the account, and at most 730 days after
  the booking's date (the period of the names on bookings, `bookingIdentityDays`); a
  shorter period is the owner's to choose.
- **Tested** on PGlite and in jsdom (`tests/share-lists.test.ts`,
  `tests/components/who-owes-you.test.tsx`); not on the Postgres run, and no acceptance
  scenario or browser check. The Malay, Chinese and Tamil wording is machine-assisted
  ([languages](#languages)).

### Nearby discovery, recent searches, groups of customers and the booking button

([Near somewhere](../features/discovery.md#near-somewhere),
[recent searches](../features/discovery.md#recent-searches),
[news from venues](../integrations/messaging.md#news-from-venues-marketing-email),
[booking link](../features/booking.md#your-booking-link-and-qr-poster).)
Built on 12 December 2026 (the owner's brief, items 36, 37 and 39); what follows
is decided or not yet done:

- **A place only when chosen.** Lists are ordered by distance only near a place
  in the address (typed, or the phone's with its permission); nothing guesses
  one. The search panel's place goes to the search it opens; the front page's
  own lists follow the place chosen on its venue list (*Near me* there). Court
  search keeps *Soonest* as its default; game and class lists keep their days
  in order, nearest first within each.
- **Recent searches stay on the device** until cleared (B172);
  none follow an account to another device, on purpose.
- **Groups of customers** are matched by email or account, or by the number an account has verified now for a booking with neither (B173),
  among confirmed consents only. Email only: no WhatsApp or SMS to a group. An
  offer is a promo code the venue makes and names in the words, the same code
  for everyone in the group, never one per person. Opens and clicks are not
  counted. The emails go through the email integration, not verified against
  the real service ([integrations](#integrations-awaiting-live-verification-or-a-partner)).
- **No booking page inside a venue's website.** Every page still refuses to
  be framed; the booking button opens the booking page in a new tab. A framed
  page for a venue's own recorded domain stays planned
  ([roadmap](roadmap.md)). The button's code is not tried on a real website
  builder.
- **Tested** on PGlite and in jsdom (`tests/nearby-discovery.test.ts`,
  `tests/components/recent-searches.test.tsx`, `tests/marketing-segments.test.ts`,
  `tests/components/marketing-segments.test.tsx`, `tests/booking-link.test.ts`,
  `tests/components/venue-links.test.tsx`); not on the Postgres run and with no
  acceptance scenario or browser check.

### The usability review of 19 December 2026

Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026, by reading the
code of each screen and confirming each finding in it. Everything it found is
fixed (its rows in [feature status](../product/feature-status.md) cite their
tests), and its defects B258 to B265, with those found while fixing them, are
under [fixed since the audit](#fixed-since-the-audit). None is open.

### Money (M)

Found in the [commercial-readiness audit](../audits/commercial-readiness-2026-12-18.md)
of 18 December 2026, by reading the code and running a reproduction for each.

| ID | Defect | Evidence | Test to write first | Priority |
| -- | ------ | -------- | ------------------- | -------- |
| M46 | A share handed back on a booking the host paid the rest of with stored credit, with a pass or on a company account leaves it marked paid: nobody owes the share, and the booking's receipt, drawn from it, says the host paid the share too. The money given back on a cancellation is right (credit goes back from what was charged; a pass by its entries; an account by its invoice). Counter and online payments reopen for the share (M33) | `src/lib/games.ts` `unpayShare`; found while fixing M33 | A credit-paid booking, a share handed back, the booking showing the share due and its receipt the credit charged | P2 |
| M34 | Not active: payment deadlines (`GAME_SHARE_DEADLINES_READY` false). A share's deadline is judged by when the callback arrives, not when the gateway says it was paid, so a player who paid on time and whose callback is late is owed back and loses the place | `src/lib/payments.ts` `settleShare`; the deadline check reads `now()` | A callback after the deadline whose paid time is before it, counted | P2 |
| M42 | A booking's receipt is drawn each time it is opened, with the venue's tax name and registration number as they are now, so changing the number or deregistering rewrites receipts already given (a deregistered venue's old receipt reads *Tax invoice* with no number); other sales keep what they were issued with ([audit](../audits/commercial-readiness-2026-12-18.md), TX2) | `src/lib/receipts.ts`, `src/lib/documents.ts` `creditBooking`; reproduced | The registration changed after payment, the old receipt unchanged | P2 |
| M43 | A booking takes its tax rate when it is made, other sales when they are paid: one made before a venue registered and paid after carries no tax. When the tax falls due is the venue's adviser's to say ([audit](../audits/commercial-readiness-2026-12-18.md), TX3) | `db/migrations/0036_tax.sql` trigger; reproduced | Whichever rule is decided, asserted across a registration | P2 |
| M44 | Not active (group-plan recruitment staged). A manager's reconciliation of a converted dispute held for review (`clearRecruitmentDispute`) handles a won result, a loss settled from a refund owed, and a loss of part of the payment still applied as paid or as the deposit; it refuses, and leaves refunds and collection on that payment paused, when the booking changed after the payment was applied (a deposit then a balance paid, cancelled, several bookings), when this dispute's earlier automatic adjustment would need undoing, or while a refund on that payment still waits for the gateway's answer (until it goes through or fails). Nothing on screen clears those; a provider report contradicting a manager's result afterwards reopens the case, and it cannot be reconciled twice | `src/lib/recruitment-disputes.ts` `takeOffBooking`, `clearRecruitmentDispute` | A deposit-then-balance case reconciled with the booking and both receipts consistent, before activation | P1 |

Also: a cancellation by the venue refunds an online payment by itself after
a closed day or a rain-out, but leaves it in *Refunds owed* for staff after a
court taken out of service or a cancelled class; which is intended is with the
owner ([decisions](#decisions-the-owner-has-to-make)) (P2).

Also: a refund made by hand (every Billplz refund) depends on the venue's
staff. MySenam tracks it — the date customers are told, overdue refunds on
the dashboard and in a daily reminder, and the workload month by month
([payments](../features/payments-and-credit.md#refunds-made-by-hand)) — but
cannot make it, and does not collect the customer's bank account, which an
FPX refund needs, so staff may have to ask for it. Refunds paid by DuitNow QR
would stay manual even with HitPay.

Also: refunding to credit has no unique index of its own; it is refunded
once because it runs inside the transaction that claims the cancellation
(`refundBooking` in `src/lib/store.ts`; `tests/refund-recovery.test.ts`).

Also: a refund sent to the gateway is written down as owed first and asked
for after the cancellation commits, since the gateway cannot take part in the
transaction. Refunds are reconciled for every venue; the scheduler finishes
what a crash interrupted — an owed refund never asked for (only where the
venue refunded automatically when it was first owed), a claim with no
answer, a refund the gateway left pending — under the same key, so it is
made once, and tells a venue's staff daily what waits for them
([payments](../features/payments-and-credit.md#refunds-that-are-interrupted)).
A refund the gateway reports failed is owed again, raised by the integrity
check and listed for staff; it is not resent on its own. Verified against a
stand-in for Stripe only; Billplz has no refund API, so its refunds are
always by hand (P2).

Also: the tax treatment of money kept from hire deposits starts from
provisional country defaults that no tax adviser has reviewed. A venue
records its adviser's review in its Tax settings; until it does, every
amount kept is marked provisional in the journal and exports. Recording the
review is a launch requirement, not a software check
([launch checklist](../operations/deployment.md#launch-integration-checklist)) (P1 before
real deductions, at a venue that
[deducts from deposits](#blockers-only-where-a-feature-is-switched-on)).

Also: a dispute on what a venue paid the platform that is lost only *in
part* is reported to the owners and settled by hand; lost in full, the invoice
or pack is owed again (resolved below) (P3).

### Business-process audit, 6 November 2026: open items

What the [business-process audit](../audits/findings-register-2026-11-06.md) found and
the fix round left. Fixed items are under [fixed since the audit](#fixed-since-the-audit);
this lists every finding still open, partly fixed or waiting for a decision, and the
narrower gaps the fix workers noticed while fixing. The audit's numbers (*audit A1* to
*audit H13*) are not the S, B and M numbers of this page; a finding's evidence and
reasoning are in the [findings register](../audits/findings-register-2026-11-06.md)
([E to H](../audits/findings-register-2026-11-06-e-to-h.md)); a question for the owner is
a `DEC-nn` in the [business decisions](../audits/business-decisions-2026-11-06.md); and
what to do first is in the [remediation roadmap](../audits/remediation-roadmap-2026-11-06.md).
Nothing here is a decision. These items are not in the counts above, which were last
made in round 9. Priorities are the auditors'.

#### Open findings and decisions

| Audit finding | What is open | Priority | Kind and next step |
| ------------- | ------------ | -------- | ------------------ |
| audit C2 | A consolidated e-invoice reports a stored-credit sale and the booking it pays: RM130 for RM30 of sales. Whether prepayment is e-invoiced when received is a tax question, unverified | P1 | 7: the venue's or platform's adviser (DEC-19); do not switch e-invoicing on for a venue that sells credit or vouchers meanwhile |
| audit A5 = H8 (rest) | Built (ADR 0093): a venue's close-down. Left: tournament and league entrants withdrawn with their fees by hand, then marked settled; whole months only for a membership; calling a close-down off only before anything is settled, and stopped renewals not restarted; the notice is not swept again after a stop; whether Malaysian consumer law asks more ([closing a venue for good](#closing-a-venue-for-good)) | P2 | 2 and 7: the roadmap; a lawyer |
| audit A4 (rest) | Pass and membership validity is not paused or extended for the time a venue was off; no customer-visible "renewal paused" marker; no "the venue is back" email; the Stripe subscription pause is unverified against real Stripe | P2 | 5 and 6: DEC-02; the Stripe check |
| audit B16 = C12 = D15 | Built (ADR 0067): a paid booking moved cheaper shows the difference first and gives it back the way it was paid. Left for the owner: staff may keep the difference after the cutoff (manager only); the customer is not offered stored credit in the app; a pass-paid booking returns nothing; `moveBooking` (the venue's own court move) still keeps the price; Stripe's refund and Billplz's manual one are not live-checked | P2 | 5: DEC-16 (in part), the payments integration row |
| audit C14 = D14 = H6 | A late cancellation of a pass-paid booking returns whole entries rounded down: the venue keeps 100% where it keeps 25 to 50% from other payers, and the screen states a sum | P2 | 5: DEC-30 |
| audit C15, D21 | Gift vouchers expire after 12 months (not shown as a liability once lapsed) while redeemed credit never does; a voucher cannot be redeemed at the desk | P3 | 7: a lawyer (DEC-23) |
| audit C19 | `settleOnce` (`src/lib/payment-settlement.ts`) now checks the callback's state, collection, bill amount and `paid_amount`, and a redirect against Billplz's bill API; short payments are held and owed back, excess owed back, late payments never revive a booking (ADRs 0065, DEC-14). **Tested against stand-in payloads only.** The fields are as Billplz's published API documents them (fetched 7 November 2026), but whether a bill can be short- or over-paid, and that the live callback carries them, is unverified: **a paid callback without `paid_amount` is held, so online payments must not be offered until the Billplz sandbox check passes** | P1 for the Billplz online payment feature (nothing else) | 6: the Billplz sandbox (`node scripts/verify-integrations.mjs billplz`, bill-fields step added, not run) |
| audit C13 | A credit note and the amount owed back can differ by 1 sen at a half sen (`roundMoney` in JavaScript against SQL `ROUND`). Pinned by `tests/rounding-half-sen.test.ts` (they part only at half-sen products, always by 1 sen); the one-amount replacement is its own change (ADR 0055, ADR 0068) | P3 | 1: left on purpose |
| audit D3 | A kept amount can no longer make the time free (clamped, ADR 0067). Whether a percentage discount should always be recomputed on a move is still open | P3 | 5: DEC-33 |
| audit D8, D9 | A pass cannot be limited to off-peak, days or courts; a pass-paid booking waives the setup fee | P2, P3 | 5: DEC-31, DEC-32 |
| audit D10 (rest) | A pass or membership cannot be corrected at the desk: holder phone, account link, entries (a manager can only extend a pass) | P2 | 2: a migration |
| audit D11, G16 (rest) | Built (ADR 0072): the needs-attention list shows passes, memberships and vouchers ending within 14 days, passes nearly used up and numbers with a strike, and one email goes to the customer for a pass or membership ending and for a recorded no-show. Left: no voucher email (only the buyer's address is held), no second reminder, no late-cancellation strike email, no WhatsApp, no ringgit liability line for pass value and voucher balance, nothing for an account declared under 18 | P3 | 2 and 5: DEC-38 (in part) |
| audit D13 | Strikes, blocks, notes, concession proofs and review slots key on the phone number, which is recycled and shared. Behaviour documented and tested, not changed | P3 | 5: DEC-39 |
| membership cancellation: the term as sold for older memberships | The unused months of a membership sold before migration 0376 are counted on the term its receipt names; where the receipt does not name it, on its end less its suspensions' extension, so days a manager gave back before then count as sold months | P3 | 1 |
| audit D23 | The documentation says a term started on the 31st ends on the last day of February; the code ends it on the 27th | P3 | 5: DEC-37 (rule 9: say which is intended) |
| audit E11 | No coach-absence workflow: no lesson worklist, no bulk reassign, a pack works only with its own coach | P2 | 2 and 5: DEC-46 |
| audit E15 | A term discount is kept for a lone session; full sessions are left out and not named | P3 | 5: DEC-43 |
| audit E19 | Instructor pay for classes is not built | P3 | 2: a [roadmap](roadmap.md) row (coach pay for classes) |
| audit F8 (rest) | A manager cannot escalate an adult-thread report to the owner; the reporter is not told the outcome | P2 | 2 and 5: DEC-48 |
| audit F10 (rest) | A walkover a player reports still stands after 24 hours' silence | P3 | 5: DEC-52 |
| audit F11 | Leaving an open game minutes before the start returns the whole share whatever the venue's cutoff | P3 | 5: DEC-51 |
| audit F12 | A box league's fee paid online or at the counter has no refund trail on a staff removal or a league closed mid-season | P3 | 5: DEC-18 |
| audit F13 | The *Tournament day* section above says the main page names minors in full; the code, the tournaments document and privacy say a declared minor is shortened. The text is corrected; the unknown-age case (an event with no age range and an entrant with no declared age) still shows the full name | P3 | 5: DEC-54 |
| audit F14 | Competition notices are email only; none by WhatsApp for time-critical messages | P3 | 6: the WhatsApp check |
| audit H12 | A staff cancellation, a membership void and a pass void cannot be undone | P3 | 5: DEC-15 |
| audit H13 | The front desk may rain out a whole afternoon (a bulk cancel and refund, a safety closure included) but not close a day | P3 | 5: DEC-08 (documented) |
| audit G20 | The phone code allowance for a number can be burned by anyone; a guest booking is cancelled by whoever holds the typed email; the activity log is kept two years while receipts are kept seven (the WhatsApp double spend is fixed) | P3 | 5: DEC-58, DEC-59 |
| audit B9 = E10 (rest) | Class places are held for payment (ADR 0070). Left: a struck-out number or a guest in a flood could now be offered pay-to-hold as courts are, not done (owner); `holdStrandedBookings` skips class places, so a request that dies between enrolment and hold leaves an unheld unpaid place (B10 for classes) | P3 | 5 |
| audit B12 (rest) | Bookings made before migration 0330 have no stored terms and are cancelled on the venue's current terms; the refund method and strike rules are read live (kept as evidence only); the confirmation email and receipt do not repeat the terms (ADR 0069) | P3 | 5: DEC-09 (built) |
| audit B14 (rest) | An hours narrowing does not list classes (`strandedByHours` reads bookings only); a class series is hour-checked on the first session of each of its weekdays only; launch/tide windows and sign-offs are checked once (ADR 0069) | P3 | 1 |
| audit B15 (rest) | `GET /v1/bookings` and the MCP booking reads show a lapsed hold as unpaid until the next tick (ADR 0066) | P3 | 1 |
| audit A13 (rest) | Keys and webhook addresses made before migration 0312 are the venue's: a key a departed person saw stays valid until a manager rotates it (the removal answer counts them); the calendar feed is one shared address per venue and is not rotated when a manager leaves; hand-over to a named person has a route but the screen offers only take-over and make-it-the-venue's (ADR 0064) | P3 | 1 |
| audit A10 (rest) | A production marketplace refuses to run with staff 2FA off (keeps it on, logs, raises an owner alert) but does not refuse to start; the staging override `MYSENAM_SYNTHETIC_DATA=on` with `MYSENAM_STAFF_2FA=off` is honoured and alerted; the login 2FA limits (10 in 15 minutes per address, 50 an hour per account) are this round's choice (ADR 0064) | P3 | 5: DEC-05 (built) |
| audit A15 (rest) | A draft holding counter money is kept indefinitely; the owner decides it by hand (ADR 0064) | P3 | 5 |
| audit E2 (rest) | Class attendance-register marks of a refused number are not blocked (not an admission) (ADR 0064) | P3 | 5: DEC-40 |
| audit E18 (rest) | The door code is one per resource and cannot be revoked per booking; a cancelled booking is refused the code, but anyone who saw it still knows it. Erasure-cancel of a checked-in booking still cancels on the customer's own terms (ADR 0069) | P3 | 5: DEC-45 (built) |
| audit E16 (rest) | After deploy, coaches with an email get one email for each future lesson they were never told of (ADR 0072) | P3 | 1 |
| audit E17 (rest) | A hire enquiry is not acknowledged to the enquirer (owner decision) (ADR 0066) | P3 | 5 |
| audit F6 (rest) | A mark against an account declared under 18 is not emailed and no guardian is linked; platform-wide marks have no in-app appeal after the owner decides; a host's reason is shown as typed, unmoderated (ADR 0072) | P3 | 5: DEC-50 (built) |
| audit G17 (rest) | Events a webhook missed while its address was off, or for a booking more than 2 days old, are not replayed; redelivery is tested against a stand-in receiver only (ADR 0066) | P3 | 2 |
| audit G18 (rest) | A lost scheduler lease does not cancel work in progress; e-invoicing, document scanning and the accounting push stay in the short unit (ADR 0066) | P3 | 3 |
| audit G19 (rest) | Duplicate free hours granted before migration 0320 are kept and listed by `scripts/reconcile-loyalty.sql` for each venue to decide (ADR 0066) | P3 | 5 |
| audit D6 (rest) | There is no way to give current members a plan improvement; a pass's option label does not show the date it ends (ADR 0071). A member is now told before an automatic renewal that the plan changed (fixed below), and changed benefits wait seven days' notice (B169, ADR 0115) | P3 | 2 and 5 |
| audit D19 (rest) | A plan priced between the member rate and the public price is allowed once confirmed, not clamped to the member rate (ADR 0071) | P3 | 5 |
| audit C18 (rest) | A payment after a hold lapsed is owed back, listed, and told only to a confirmed account address (a guest's typed email is not used; they appear as "no usable contact"); approval bookings keep ADR 0020's revival rule; Billplz refunds stay manual (ADR 0065) | P2 | 5: DEC-14 (built); the Billplz refund route (DEC-24) |
| audit C2 (guard) | Enabling e-invoicing is refused at a venue that has sold credit or a voucher unless the owner acknowledges the stored-value question; a venue already on is not switched off; a venue that starts selling credit after e-invoicing is on is not warned in code ([memo](../operations/einvoice-stored-credit-memo.md)) | P1 | 7 |
| audit G15 (rest) | A late consolidated e-invoice carries a "Late: after <date>" marker; what LHDN makes of it is unverified | P3 | 6 and 7 |
| audit review of sign-up and reset (L2, rest) | Many people behind one venue network count together against the per-address sign-up (5 an hour) and reset (30 an hour) limits, now settings (`MYSENAM_SIGNUPS_PER_ADDRESS_PER_HOUR`, `MYSENAM_RESETS_PER_ADDRESS_PER_HOUR`); the sign-in budget (10 in 10 minutes) is fixed because it guards passwords; sign-in has no per-IP total across accounts (deliberate) (ADR 0073) | P2 | 5 |
| audit review of sign-up and reset (L3, L5, L6) | No password breach or reuse check; no "your password was changed" email; erasing an account needs no password re-entry; the terms state no minimum account age (a legal question for the owner) | P3 | 5 and 7 |
| cross-domain tests: a short Billplz payment on a held class place | The place stays held until the hold ends, then is let go and offered; the short money stays owed whole | P3 | 1 |
| counter refunds: My Booking | My Booking shows what the venue will return at the counter only in the cancel response and the email, not on later visits | P3 | 1 |
| counter refunds: handed over, not recorded | A refund handed over at the counter but never recorded as a payout stays *still owed* on the cash-up and the drawer is over by that amount until it is recorded (ADR 0075) | P3 | 1 |
| operations: the heartbeat line and the digests (what they do not do) | The heartbeat line is seen only while the owner opens the dashboard (an offline app or a stopped scheduler tells nobody: the external uptime monitor on `/api/health` is NOT CONFIGURED); the venue's counter-refund message does not reach a venue with no manager email (the owners' summary names such a venue); neither the venues' message nor the owners' summary counts competition entry fees owed back at the counter (`counter_fee_refunds_owed`); alert, digest and heartbeat delivery are INTEGRATION_VERIFICATION_REQUIRED | P2 | 6 |
| operations: the Email section's 24-hour reading | The owner's *System health* Email section counts the last 24 hours' accepted and failed messages by reading every email row in `messages` on each load (no index on `last_attempt_at`); an index needs a migration. Fine at pilot volume; to watch as the outbox grows (ADR 0079) | P3 | 2 |
| counter refunds: historical records (what they do not do) | A review of a cancellation from before migration 0346 records money handed back earlier or now, never stored credit; a counted day whose till was short because money was never handed back stays as counted (never rewritten); whether to pay a customer who comes forward after a review found too little evidence is the owner's decision; no real venue data has been reviewed yet (ADR 0078) | P3 | 1 |
| counter refunds: staff hand a withdrawn person's money back later or another way | A staff withdrawal at the counter writes its payout at that moment, in the method the booking was paid with; money handed over otherwise makes the drawer over or short with nothing on the sheet to say why. Same for a staff cancellation (ADR 0077) | P3 | 1 (practice) |
| counter refunds: a cheaper coach's difference (owner decision; restricted in the pilot) | A cheaper coach's difference on a lesson paid at the counter (`POST /api/admin/bookings/reschedule` with `coachMoney=adjust`, `applyCoachChange` in `src/lib/lesson-coaches.ts`) writes a credit note at the moment of the change and no owed row and no payout, and the route does not act as the member of staff. The cash-up counts that note as cash leaving the paid-by till on the day of the change, in everybody's sheet and in nobody's own: right only if the difference is handed over at that moment; handed back later, the change day's till reads over and the hand-back day's short with nothing on either sheet to say why; never handed back, the customer (told the venue *will* give it back) is owed money no list shows. Recommended fix for the owner to decide: the existing owed-back mechanism, as a cheaper move does (ADR 0067): an owed row for the change, the credit note and payout written when staff settle it (`settleMoveDifference`'s shape). Until decided, the pilot's operating rule is to choose *keep* for a counter-paid lesson, or hand the difference over at that moment ([daily operations](../operations/pilot-daily-operations.md)); analysis in the [housekeeping record](../audits/final-bounded-housekeeping-2026-11-09.md) | P2 | 5 |
| counter refunds: mark unpaid (owner decision) | `setPaymentStatus(false)` (`src/lib/store.ts`) clears `paid_at`, `paid_via` and who took it, and writes no credit note. A booking's receipt is drawn from `paid_at` (`salesJournal`), so the sale leaves the journal and the cash-up on the day it was paid: on that day before the till is counted it is the undo of a mistaken tick and right; taken back by a manager on a later day it changes a past (possibly counted, exported or e-invoiced) day's sales and expected till, and if money really went back it is a refund with no credit note and no payout. [Payments and credit](../features/payments-and-credit.md) and ADRs 0068 and 0075 say it is a credit note: code and documents disagree and the owner decides which is intended; recommendation in the [housekeeping record](../audits/final-bounded-housekeeping-2026-11-09.md). Until decided, take a payment back on a later day by cancelling or refunding, not by *Mark unpaid* ([daily operations](../operations/pilot-daily-operations.md)) | P2 | 5 |
| backups: what the code does not cover | Photos kept in a `PHOTOS_S3_*` bucket (only their rows), `MYSENAM_SECRET` / `secret.key`, environment variables and private keys, the application image, proxy, TLS and DNS, and anything between nightly backups (no point-in-time recovery) are not in a backup; `verify-offsite --go` backs up an empty in-memory database with no photos, so it exercises neither real data nor the photos archive ([backups](../operations/backups.md)) | P2 | 6 and 5 |
| disk monitoring: what it does not watch | Only the volume holding `MYSENAM_DATA_DIR` is watched (a Postgres data directory or managed database on another volume is not); where the platform cannot answer the state is *unknown* and nothing is alerted; alert delivery by email and webhook is INTEGRATION_VERIFICATION_REQUIRED; an off-site copy streamed without encryption is deliberately not held back on a full disk. A `verify.mjs` that is itself killed or runs out of memory leaves its throwaway Postgres container running (labelled `mysenam.purpose=verify`; nothing reaps it) | P3 | 1 |
| tests: `tests/offsite.test.ts` and an empty photos folder | *Survives a stolen upload key* fails in a fresh checkout whose `data/photos` is empty (it reads the photos archive's file name); it passes here because the folder is populated by earlier runs | P3 | 1 (test) |
| legal: the pilot's documents are not reviewed | Every item of the [legal and tax review packet](../operations/legal-review-packet-2026-11-08.md) (L1 to L16) is NOT REVIEWED; the privacy notice does not name the off-site backup country, encryption or providers though [privacy](../architecture/privacy.md) says it should; the notice's *until spent or expired* for stored credit sits oddly with credit that never expires | P1 for opening to real customers | 7: a lawyer and the venue's tax adviser |
| email: delivery is unverified | `MAIL_DELIVERY_VERIFIED` has never been set against a real provider; configuration valid is not provider reachable is not delivery verified. Bounces and complaints are not read back by the application; there is no operator tool to send a locked-out person a new link by hand (the recovery is *ask again later*, Google sign-in, or the owner reading the abandoned row). Upgrade effect: a production marketplace with no email now refuses sign-up and forgotten-password requests (ADR 0073, [SES checklist](../operations/email-ses-checklist.md)) | P1 until the SES check passes | 6: SES |

#### Left by a fix, or noticed while fixing

Narrower gaps in what the fix round built, recorded rather than left unsaid. Each names
the decision record that states it.

| Audit finding | What is left | Priority |
| ------------- | ------------ | -------- |
| audit B1 | Waiting entries on a closed day stay waiting, silently (not dropped and told: DEC-13); offers withdrawn by a closure are not told; the class mover (`class-moves.ts`) does not re-ask the closure check inside its own transaction (ADR 0053) | P3 |
| audit B10 | The booking's hold is set by the scheduler's sweep, not inside the booking's own transaction (ADR 0054) | P3 |
| audit B13 | The WhatsApp template `mysenam_waitlist_offer` gained a parameter (the offer's minutes) and **must be resubmitted to Meta** before the WhatsApp offer is live-verified; no overnight pause was built; the lapse notice is email only, so a person with only a phone number is not told (ADR 0060) | P2 |
| audit G11 | A series cancellation and a class enrolment owe no recovery row for a lost notice; the sweep's venue-cancel message lacks the reason staff typed (ADR 0056) | P3 |
| audit G13 | Refund notices are email only (WhatsApp needs an approved template); a refund on a payment with no booking (a tournament fee, a share) cannot be told to the customer | P3 |
| audit D1 | A pass cancelled without a refund still forfeits restored entries. A counter-sold pass or membership refund is now a task on the owed-back list; refunds made before migration 0326 are not on it (ADR 0062, ADR 0068) | P3 | 1 |
| audit C6 | A part payment on a company invoice that covers no whole booking is on the invoice's payments, not yet in the sales journal or that day's cash-up; the two agree once paid. The customer's invoice page now shows payments received and the balance. A tax-correct allocation of a part payment is for the adviser and the owner (ADR 0068) | P3 | 5 and 7 |
| audit C11 | The counter payout list is one list (booking, entry fee, pass, membership). Still not on it: a box league's place fee (ADR 0059's open decision), a gift voucher refund and a counter-sale void; the cash-up screen does not show amounts still owed back (ADR 0068) | P3 | 5: DEC-18 |
| audit E3, E4 | A certification's expiry gives no warning to existing bookings; moving a booking into an unstaffed slot does not re-ask the sign-off; the induction note is not in the confirmation email (ADR 0058) | P3 |
| audit F2 | Three accounts can still suspend a person platform-wide (accepted) | P3 |
| audit F3 | Postponing a team-league night is not atomic (ADR 0059) | P3 |
| audit A2 | The email-existence oracle in the linking flows (a pass, a membership, a sign-off, a guardian) remains for live venues, throttled; a customer who has never booked cannot be found at the counter (ADR 0057) | P3 |
| audit G6 | Staff-alert messages naming a customer without a booking link keep the name for the 90-day retention; the payer's name and number on an online payment are anonymised after 730 days, an operational choice and not a statement of what the law requires for payment records (ADR 0057) | P3, 7 |
| audit A8 | Business-level staff log entries written before migration 0301 have no business and stay the platform owner's to read | P3 |
| audit C9, G16 | The liabilities block is provisional: voucher expiry, the pass value estimate and whether held deposits are a liability in the books are for the venue's adviser (ADR 0055) | P3, 7 |
| audit G15 | A consolidated e-invoice made after day 7 of the month: LHDN's timing is unverified, and what a late one means is for the adviser; the retry and catch-up are tested against the stand-in only (ADR 0055) | P3, 6 |
| audit D12 | A membership suspension does not pause collection at the gateway, tell the member at suspension that charges continue, or extend a dated suspension by default (ADR 0062) | P3 |

### Found by release verification, 6 November 2026

The first five full release runs on the AI VM ([testing](../development/testing.md#release-records)) failed on three real defects (two further failures were of tests: the clock, and queries left running past a test). Fixed; the release was then run again.

| Defect | Fixed by | Test |
| ------ | -------- | ---- |
| The add-resources form (courts, lanes, pitches from an activity's template) overwrote what the operator had typed, "How many" included, when the list of activities finished loading afterwards or was loaded again; a slow connection made three courts into one | The template is applied once per activity, and only to fields the operator has not changed | `tests/components/activities-ui.test.tsx` (failed before the fix); `tests/guide-setup-ui.test.tsx` |
| Two ticks that found Xero's access token expired, or refused with a 401, at the same moment could each refresh it: the second saw the old state it had read before the first finished, and took the lease after the first let go | After taking the lease the connection is read again and the token the first tick stored is used; after a 401 the stored token is compared with the one that was refused | `tests/accounting-push.test.ts` (on Postgres it failed in about half of whole-file runs before the fix, 0 of 15 after) |
| When the connection that holds the migration lock was lost before the lock was let go (a server restarting, an administrator ending it), a start that had finished its work failed with "Client has encountered a connection error and is not queryable", as an error nobody was waiting to hear (an unhandled rejection) | The unlock is best effort: the lock belongs to the connection and ends with it, so the work's own result is what the caller gets | `tests/db-connection-lost.test.ts` (failed before the fix with exactly that error) |

One Postgres-suite error was a defect of a test, not of the application: `tests/rating-matchmaking.test.ts` started three database queries and read only some of them, so the rest ran on after the file's teardown had dropped its database, and reopened a connection that was cut (an unhandled error that failed the Postgres step, about one run in four of that file). The test now answers all three inside its helper (0 of 20 runs after, 3 of 12 before).

Run 5 found two more. `src/components/GuardianMessaging.tsx` asked the server for the children when the page opened with no handler for a failed request, so a connection that was down threw an error nobody could hear (an unhandled rejection; it failed the PGlite step when a component test left that request unstubbed); a failed request now leaves the section out, as for a guardian with no child in a youth group (`tests/components/guardian-messaging-offline.test.tsx`, failed before the fix). And `tests/no-enumeration-timing.test.ts` compared what was in the queue and what had been sent a moment after a password-reset reply, which the reply's own background work (by design started on the next turn) can change on a loaded Postgres server; it now compares the awaited work (one statement, either way) and checks the background work once it has settled. It failed once in the full suite and in none of 20 runs alone.

The first complete release run of the 7 November hardening round failed three browser scenarios (`change-time`, `round6` Coaches U, `round8` Late AK) and passed everything else (PGlite 6845 of 6860 with the 15 expected skips; Postgres 16 6861 of 6861; end-to-end 12 of 12): they encoded behaviour the round changed on purpose (the customer's price-first confirmation when changing a booking's time, ADR 0067; the terms a booking was sold on govern it, ADR 0069). The scenarios were corrected, not loosened, and the whole profile run again.

The second complete run (after the three scenarios were corrected) failed three other things, none a product defect that could be reproduced: `tests/no-enumeration-timing.test.ts` counted the sign-up requests still queued after the reply, and on a slow Postgres the background worker had already taken the row (it now reads how many the table's own counter wrote); `tests/team-forfeit-requests.test.ts` expected one refusal for a forfeit request racing the result that decided the season's last fixture, when either of two names for the same condition (*fixture decided*, *season over*) is right depending on which check comes first (it accepts both); and the acceptance scenario `tournament-day` timed out once waiting thirty seconds for the *Tournaments* heading after sign-in (it passed twice when run alone straight afterwards, so the cause was not found: a timing flake of the browser run under load is the best reading, and it is recorded here as unexplained, not as fixed).

The unexplained `tournament-day` timeout of run 2 was investigated in the final operational hardening round from the trace of that run: the click on the *Tournaments* tab was lost (no request was ever sent, the tab never changed) because the dashboard's late panels (the setup checklist and the booking link) shifted the tab bar between mouse-down and mouse-up, a window of about 7 ms; it was reproduced only by forcing the shift between down and up (0 of about 150 plain attempts lost a click), so the natural occurrence is not reproduced. The acceptance helpers now click until the tab is current (`openDashboardTab`, `tests/uat/harness.ts`); confidence about 75% that this was the cause. No product code was defective, though the dashboard still shifts its layout as panels load after *Sign out* appears (a minor wart a person could mis-click as well), and the same bare click remains in `competition.uat.ts`, `formats.uat.ts` and `round5.uat.ts`.

A full PGlite run before the final operational hardening round's release run found two more, neither caused by the round: `tests/qualification-levels.test.ts` picked dates by weekday ("a Tuesday at least 10 days ahead", "12", "13", "14") and on a Sunday in Malaysian time several tests landed on the same day and one booking found its slot taken (it failed the same way on the previously verified commit `c23ca9e` run on that day; a defect of a test, now each test takes days no other has); and `tests/erasure-ledger-restore.test.ts` crashed its restore child process once with an Emscripten error number 51 (no space left on device in WASI) while the VM's disk was at 99% with 489 MB free (7 GB of old browser evidence): it passed twice alone after the space was freed and is recorded as the disk, not the test. The AI VM's writable disk is a fixed allowance; old `artifacts/uat/` folders are removed by hand.

The first complete release run of the final operational hardening round failed one acceptance scenario and passed everything else (PGlite 6939 of 6954 with the 15 expected skips; Postgres 16 6955 of 6955; end-to-end 12 of 12): *Email 4* had a stranger type a new account's address within seconds of that account's own sign-up link and expected the *you already have an account* email, but security mail now has a 60-second cooldown per address (ADR 0073), so none is sent that fast. The scenario now has the stranger type the address a minute later; the product behaviour is the intended one (it is what stops a stranger mailing someone repeatedly). A run killed halfway by a container restart produced no report and counts as nothing.

One acceptance scenario depends on the time of day: *Accounts AG* needs an hour of the day still to come at the venue, which does not exist from 23:00 to midnight Malaysian time, so the release profile waits for midnight before the scenarios (a test of the clock, not of the application; found by run 3 at 23:50).

### Fixed since the audit

IDs are not reused. Each fix came with the test recommended above.

| ID | Fixed by | Test |
| -- | -------- | ---- |
| S67 | E-invoicing through MyInvois was hidden from a Singapore install only on the staff screen: its route and the scheduler's step did not check the country, so a direct call could switch it on and send SGD documents to LHDN. Both refuse outside Malaysia ([audit](../audits/commercial-readiness-2026-12-18.md), TX5) | `tests/einvoice-country.test.ts` |
| M35 | A receipt credited a part at a time (a pass's entries, places taken off) gave back more tax than it carried, each part rounding its own (RM100 at 6% credited in ten parts: RM5.70 of RM5.66); a part now takes the tax on all credited so far less what earlier parts took ([audit](../audits/commercial-readiness-2026-12-18.md), TX1) | `tests/credit-note-tax-parts.test.ts` |
| M36 | A booking on a company account could also be paid online, at the counter, with credit, a pass or as a week of a series, while its invoice still asked the account for it: the venue was paid twice. Each refuses it (`BOOKING_ON_ACCOUNT`) and the screens offer no payment for it ([audit](../audits/commercial-readiness-2026-12-18.md), CR1) | `tests/account-and-part-paid-guards.test.ts` |
| M37 | A pass or stored credit, which pay a booking's whole price, could pay one whose deposit or players' shares were paid online, the deposit kept as well; both refuse it (`BOOKING_PART_PAID`) and the counter takes the rest ([audit](../audits/commercial-readiness-2026-12-18.md), CR2) | `tests/account-and-part-paid-guards.test.ts` |
| M38 | The desk's counter tick took whatever the screen showed though a deposit or share had landed since; it sends the amount shown and a stale one is refused (`COUNTER_AMOUNT_CHANGED`) ([audit](../audits/commercial-readiness-2026-12-18.md), CR3) | `tests/account-and-part-paid-guards.test.ts` |
| M39 | Money paid online for a booking the desk had cancelled, or taken at the counter, first was owed back but the return page thanked the payer for it; it says it is owed back ([audit](../audits/commercial-readiness-2026-12-18.md), CR4) | `tests/billplz-settlement.test.ts` (*CR4*) |
| M40 | A held booking paid at the counter kept its hold time, so a page paid after it told the payer the booking was let go; a counter payment clears the hold ([audit](../audits/commercial-readiness-2026-12-18.md), CR5) | `tests/billplz-settlement.test.ts` (*CR5*) |
| M41 | A tax rate to the hundredth (1.1, 1.09) was refused by float noise in its check ([audit](../audits/commercial-readiness-2026-12-18.md), TX8) | `tests/tax.test.ts` |
| S68 | A coach the venue had stopped (`retireCoach`) kept their private page, record and calendar feed for up to a year, with students' names and numbers (a parent's for a child), though every change at the link already answered *no longer in use*; the link lookup now refuses a stopped coach, and editing the coach again brings the same link back ([audit](../audits/commercial-readiness-2026-12-18.md), VJ2) | `tests/coach-link-retired.test.ts` |
| S69 | Booking creation's 20 an hour per address was shared with joining games, waiting lists, class enrolment, league and tournament entry and league results, so a league night on a venue's Wi-Fi stopped everyone there booking for an hour; each now has a bucket of its own, the two promo checks the security document names still counting in booking's ([audit](../audits/commercial-readiness-2026-12-18.md), PJ3) | `tests/rate-limit-scopes.test.ts` |
| B256 | A booking the desk left unpaid (pay later) at a venue that asks for payment online to hold was held like a customer's and let go when the hold ran out, freeing the court under a walk-in; only a booking made online is held ([audit](../audits/commercial-readiness-2026-12-18.md), VJ1) | `tests/holds.test.ts` |
| B257 | *Book again* and a moved lesson's *cancel with everything back* answered not found for bookings the account lists as its own but did not make itself (a guest booking under its confirmed email, one claimed by its checked number, a child's); both check ownership as the account's cancelling does (`accountHasBooking`) ([audit](../audits/commercial-readiness-2026-12-18.md), PJ1) | `tests/account-booking-again.test.ts` |
| B259 | Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: checking a customer in and marking them paid in one step (*In & paid*) sent no amount, so a share paid after the day list was read was not caught and the old amount was taken. The request now carries the amount the row showed (`expectedCounterCents`), checked by `setPaymentStatus` as on the day list and the scanner; the check-in stands and the payment is refused | `tests/booking-extensions.test.ts` (*In & paid takes only the amount the row showed*), `tests/components/front-desk-day.test.tsx` |
| B258 | Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: on *Court schedule*, tapping a past cell blocked it in one tap, while a blocked cell asked first. A past cell now says the time has passed and blocks only from *Block anyway* | `tests/components/schedule-block-refusal.test.tsx` (*a past cell (B258)*) |
| B260 | Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: the counter sale, the walk-in sheet, the entry desk, the day list and the support form kept their own venue, so they could show another branch than the screens around them. Each now uses the dashboard's venue (`useDashboardVenue`); a venue changed empties the counter's cart and forgets the person found, and *All venues* on the day list is kept in the address | `tests/components/dashboard-usability.test.tsx` (*on the dashboard's venue (B260)*), `tests/components/day-list-kept.test.tsx` (*the day list's venue, the dashboard's (B260)*) |
| B262 | Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: nothing led from a booking on the day list to its customer's credit and passes, so staff opened *Credit* and typed the number again. A booking's *Open in Credit & passes* looks the number up there; the number is held in the page's memory for a minute and used once, never put in the address | `tests/components/day-list-kept.test.tsx` (*a booking's credit and passes (B262)*) |
| B263 | Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: the day list's filters (unpaid, not checked in, court) were lost on changing tab and coming back. They are kept in the address; a booking picked out that a kept filter would hide is shown with its filters taken off | `tests/components/day-list-kept.test.tsx` (*the day list's filters, kept across tabs (B263)*) |
| B264 | Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: refusals saying only a manager may do something named no next step. Each now says *Ask a manager* and where they do it, in English, Malay, Chinese and Tamil (the Tamil wording awaits a native speaker's check, as the [languages](#languages) section says of Tamil) | `tests/manager-refusals-next-step.test.ts` |
| B273 | Found by a phone sweep of the staff dashboard on 19 December 2026 and fixed the same day: on a phone the dashboard's tab chips fill most of the first screen (the bar ended at 648 of 664 px), so choosing a tab changed content below the screen and nothing visibly happened. Choosing one now brings its content into view when the bar ends in the bottom quarter of the screen | `tests/components/dashboard-usability.test.tsx` (*choosing a tab on a phone (B273)*) |
| B274 | Reported by the venue owner on 19 December 2026 and fixed the same day: no password field could show what was typed, so a person on a phone could not check a password before sending it. Every password field is now a `PasswordInput` with a button that shows and hides it; staff sign-in now names its fields for the browser's password manager, and the form for a new colleague's login stops the browser filling in the staff member's own | `tests/components/password-visibility.test.tsx` |
| B275 | Reported by the venue owner on 19 December 2026 and fixed the same day: where no address lookup is configured (as on staging), every map where a pin is put in still offered *Find the address* and then said the address *isn't on the map*, and the platform owner's *Add a venue* had no map at all (and labels only inside its fields, gone once typed in), so the pin could be put in only later behind a small *Move the pin*. The map now knows whether addresses are looked up (`GET /api/geocode?status`) and, where they are not, says to put the pin in by hand; *Add a venue* has labels above its fields and the map, the venue added with its pin; a venue not on the map opens with its map | `tests/components/pin-picker.test.tsx` (*where this install looks no address up*), `tests/applications.test.ts`, `tests/owner-activity-log.test.ts` (*a venue added with its pin*) |
| B276 | Found by the form review of 19 December 2026 and fixed the same day: staff sign-in's two-factor code field, and the panel's once it was on, showed a phone's number pad, which cannot type a recovery code (letters and a dash), so a member of staff who had lost their phone could not sign in from another phone with one. The sign-in has *Use a recovery code instead*, which takes the keyboard, and the panel's field takes it | `tests/components/sign-in-errors.test.tsx` (*a recovery code on the keyboard when asked*), `tests/components/copy-and-codes.test.tsx` |
| B277 | Found by the form review of 19 December 2026 and fixed the same day: pressing Enter in the family picker's fields (another guardian's number, a new child's name or birth year, an adult's email) sent the form the picker sits in (an induction, the waiting list, a sign-off, a counter entry) without the child or the person being added. Enter in them now runs the picker's own Find, Add or Invite and never sends the outer form | `tests/components/staff-forms.test.tsx` (*the participant picker inside another form*) |
| B278 | Found by the form review of 19 December 2026 and fixed the same day: on the dashboard's searchable lists (invoices, vouchers, receipts, credit), emptying the search box left the list filtered until *Find* was pressed, with no way shown to clear it. An emptied box shows everything at once, and *Clear search* shows while a search is applied | `tests/components/staff-forms.test.tsx` (*a counter list's search*) |
| B279 | Found by the form review of 19 December 2026 and fixed the same day: the peak and lights times of *Dated changes* and of a court's own peak hours opened a phone's number pad, which has no `:`, so a time written `HH:MM` could not be typed on a phone (and the lights fee's pad had no decimal point). They are time pickers now, the fee takes decimals | `tests/components/staff-forms.test.tsx` (*peak hours and lights times, typed on a phone*) |
| B280 | Found by the journey walk of 19 December 2026 and fixed the same day: where two-factor is required (every manager on a marketplace), turning it on at the gate before the dashboard never showed the recovery codes. The panel told the page at once, the page swapped the gate for the dashboard, and the codes went with the panel, so a new owner had no way in after losing their phone. The panel now tells the page only when *I have saved them* is pressed. Setting up also gained a link that opens the authenticator app on the same phone, and names two free apps | `tests/components/copy-and-codes.test.tsx` (*keeps the recovery codes on screen until they are put away*) |
| B281 | Found by the journey walk of 19 December 2026 and fixed the same day: a save with no place of its own (facilities, getting here, adding staff on *Branches & staff*) threw the page up to the banner at the top of the tab, 14,700 px from *Add staff* on a phone, and left the message mostly under the sticky header. The message now floats at the foot of the screen and the page stays where it is | `tests/components/dashboard-usability.test.tsx` (*floats its message at the foot of the screen*) |
| B282 | Found by the journey walk of 19 December 2026 and fixed the same day: on a 390 px phone, the home page's three choices put a 36 px icon beside each label and broke the words in the middle (*Boo k a ven ue*). With three, the icon now sits above the label on a phone | `tests/components/home-search.test.tsx` (*puts each icon above its label*) |
| B283 | Found by the journey walk of 19 December 2026 and fixed the same day: confirming a new time for a booking, and the weekly booking's cancel list, wrote dates as stored (*2026-12-30*); they say *Wed, 30 Dec* in the viewer's language | `tests/components/move-money-ui.test.tsx`, `tests/components/q8a-customer-flows.test.tsx` (the series' weeks) |
| B284 | Found by the journey walk of 19 December 2026 and fixed the same day: a guest's booking form offered *Weekly × 2–8*, and the booking was refused only after the details were filled in (*Sign in to book the same slot every week*), with the venue's phone number instead of a sign-in. Signed out, the form now offers the sign-in in the choice's place, coming back to the same slot | `tests/components/tap-targets.test.tsx` (*and to book every week*) |
| B285 | Found by the journey walk of 19 December 2026 and fixed the same day: every refusal on the booking form ended with the venue's number to call, even *Tick at least one person taking part*, which the person puts right in the form. That one no longer sends them to the venue; a refusal from the venue still names its number | `tests/components/people-per-court.test.tsx` (*a refusal the person puts right in the form*) |
| B286 | Found by the journey walk of 19 December 2026 and fixed the same day: on the host's game, *Stop taking players* was one tap, could not be undone, and took every host tool away with it, *Call it off* included. It now asks first; a stopped game offers *Take players again* until the start (refused once started or called off, under the game's row lock, a place freed meanwhile passed to whoever waits) and keeps *Change details*, *Withdraw links* and *Call it off* | `tests/game-reopen.test.ts` (*taking players again*), `tests/components/games-host-usability.test.tsx` (*stopping taking players*) |
| B287 | Found by the journey walk of 19 December 2026 and fixed the same day: a game's link always lasted 72 hours, whatever the matchmaking document said (*what the host chooses, at most 14 days*), and the page said until when as stored, in UTC (*2026-12-22 17:07*). A link now lasts until the game starts (14 days where it is further off) unless the host chooses a day, three days or a week, and says until when in the venue's time and the reader's language | `tests/game-reopen.test.ts` (*how long a game's link lasts*), `tests/components/games-host-usability.test.tsx` (*how long a link lasts*) |
| B288 | Found by the journey walk of 19 December 2026 and fixed the same day: the hosting form's *Players wanted* started at 1 and choosing *Doubles* left it there; *Every week* started unticked on a weekly booking, under *More*; and the level was under *More* too. A format that fixes how many play now sets *Players wanted* (`FORMAT_PLAYERS`, data of the format), a weekly booking starts on *Every week* (or *This date only*) in view, and the format and level are beside the places | `tests/components/games-host-usability.test.tsx` (*the hosting form's starting points*), `tests/game-reopen.test.ts` (*players wanted from the format*) |
| B289 | Found by the journey walk of 19 December 2026 and fixed the same day: passing a new game on took *Manage game*, *Make a link* and *Share*, and the message said only the venue, time and places. *Your game is open* now offers *Share on WhatsApp* and *Copy link* at once (a public game by its own address, a private one by a link made on asking), and the message says the title, sport, venue, date in words and time, level, share and places, with no other token | `tests/components/games-host-usability.test.tsx` (*passing the game on as it opens*) |
| B290 | Found by the journey walk of 19 December 2026 and fixed the same day: the host's game spoke of a *recorded booking balance, not a payout or guaranteed settlement* and the leave dialog of *no additional online share refund*; the money box came before the people asking to join; and *1 of 4 players, host included* sat over *0 in · 0 paid*. The same meaning is now in everyday words, the money folded under the requests, and both counts count the host | `tests/components/games-host-usability.test.tsx` (*the host's card in plain words*) |
| B291 | Found by the journey walk of 19 December 2026 and fixed the same day: opening a weekly game with a group said *your group is invited* while the game said its roll call goes six days before. It now says the group is invited to each date six days before it, and that the first date's invitations have gone only where it is that near | `tests/components/games-host-usability.test.tsx` (*what opening a weekly game with a group says*) |
| B292 | Found by the journey walk of 19 December 2026 and fixed the same day: asking to join from a game's summary replaced the summary with the player's card; after leaving, the game's page said *This game is not in your games.*; and a player's own game was headed *Manage game*. The summary now stays above the card, the page says *You're not in this game now.* with *Ask to join again* where the game was public and taking players, and a player's game is headed by what it is | `tests/components/games-host-usability.test.tsx` (*a player's own card*) |
| B302 | Found by the journey walk of 19 December 2026 and fixed the same day: a guest who booked with only a phone number and then made an account in the same browser lost sight of the booking. Signed in, My Booking said *No upcoming bookings* and no longer listed *Booked on this phone*, and *Add it to my account* by the code refused it (*Check your phone number on your account first*) where no SMS is set up. Signed in, what the device holds by each booking's own link and the account does not is listed as *On this phone, not on your account*, each opening by its link, with *Add to my account* by that link (S71) | `tests/components/device-bookings-signed-in.test.tsx`, `tests/booking-claim-by-link.test.ts` |
| B303 | Found by the journey walk of 19 December 2026 and fixed the same day: a guest who had just booked and then made an account typed their name and phone number again on the page the emailed sign-up link opens, though the device remembered both from the booking. `/register` now starts with them, as the booking form does (only fields still empty, all editable); a device that keeps none, as the venue's counter does, starts blank | `tests/components/register-prefill.test.tsx` |
| B304 | Found by the journey walk of 19 December 2026 and fixed the same day: signed in, Home never showed a customer's next booking on an install that is not a marketplace (one business's own site), though Play did. The next-session card, the compact upcoming preview and the post-session card are now on Home on every install but a storefront, as on Play | `tests/home-next-session.test.ts` |
| B305 | Found by the journey walk of 19 December 2026 and fixed the same day: a search from the front page landed on `/search` with the whole form on top and the results about a screen and a half down on a phone (at 1,246 px of 844); with *All activities* and *Near me* the only answer, *Choose an activity above*, was off screen too. Arriving with a search names its activity in one line with *Change*, the results straight under it; with no activity the page says so above its form; and the front page asks for an activity beside its field before leaving for a court search or a drop-in | `tests/components/search-empty.test.tsx` (*arriving with a search*, *asks for one*), `tests/components/home-search.test.tsx` (*searches near the phone*) |
| B306 | Found by the journey walk of 19 December 2026 and fixed the same day: changing a week of a weekly booking opened the time list at the venue's opening (8 AM) for a booking at 6 PM; the week did not say which of the series it was; and *Cancel whole series* came before the week's own change and cancel. The list folds the times more than two hours earlier behind *Earlier times*, the week says *Week 2 of 8*, and the series' cancel is last. Moving the whole series by the customer is [proposed](roadmap.md) | `tests/components/weekly-week.test.tsx`, `tests/my-booking-series-week.test.ts` |
| B307 | Found by the journey walk of 19 December 2026 and fixed the same day: a cancelled booking never paid still read *RM25 (pay at counter)* on My Booking. It says *Nothing to pay: cancelled* | `tests/components/weekly-week.test.tsx` (*a cancelled booking never paid*) |
| B308 | Found by the journey walk of 19 December 2026 and fixed the same day: *Book again* on a booking dated on or past the last day customers may book looked only at later days within the window, found none, and opened today's grid with nothing picked. It looks at the window's other days, the same weekday first | `tests/book-again-window.test.ts` |
| B309 | Found by the journey walk of 19 December 2026 and fixed the same day: the booking confirmation said *The code and your phone number alone only find it*, which a guest could not act on, and suggested nothing to a guest who would book again. It says *Your code and phone number look the booking up, but cannot change or cancel it: only its link can*, and, signed out on the guest's own phone (never at the counter), suggests an account whose sign-up fills in the name and number this phone remembers | `tests/components/booking-friction.test.tsx` (*B309*) |
| B310 | Found by the journey walk of 19 December 2026 and fixed the same day: My Booking's renewal check shared the booking lookup's 20 per 10 minutes per address, and on a refusal (or a failed server or network) the renewal simply did not appear, so a regular on a club's Wi-Fi was never offered it and never told. The page says *We couldn't check whether this weekly booking can be renewed* with *Check again*; a check by the booking's own signed link counts in a bucket of its own, a lookup by code and number as before | `tests/renew-check-limit.test.ts`, `tests/components/series-renew.test.tsx` (*B310*) |
| B311 | Found by the journey walk of 19 December 2026 and fixed the same day: Account → Coming up listed every week of a weekly booking as a card of its own, so an eight-week booking filled the list and pushed everything else down, and its renewal sat on the last card. A weekly booking of court time is listed once, by its next week with its renewal, the weeks after it folded under it | `tests/components/family-and-cant-come.test.tsx` (*B311*) |
| B312 | Found by the journey walk of 19 December 2026 and fixed the same day: *List your venue* said nothing before sign-up of how managers sign in, so a new owner met the authenticator app only at the first sign-in. Where the install asks managers for a second step, the form now says, under the password, that they sign in with a six-digit code from a free authenticator app on their phone, set up the first time | `tests/guide-public-handoff.test.tsx` (*says before sign-up that managers sign in with a code from a free authenticator app*) |
| B313 | Found by the journey walk of 19 December 2026 and fixed the same day: the venue's map pin could be put down at country zoom, a tap kilometres from the entrance, and Malaysia's map opened over the South China Sea between the peninsula and Borneo. A tap below street level (zoom 15) now zooms in on that spot and says to zoom in and tap the entrance, with no pin; Malaysia's map opens over Peninsular Malaysia. *I'm at the venue* is unchanged | `tests/components/pin-map.test.tsx` (*putting the pin in*) |
| B314 | Found by the journey walk of 19 December 2026 and fixed the same day: the platform owner's *Today* said *Nothing needs you right now* while a venue waited to go live. `GET /api/admin/attention` gives the owner `applicationsWaiting`, and *Today* has a line for it that opens the venue applications | `tests/applications-on-today.test.ts`, `tests/components/today-queues.test.tsx` (*gives the platform owner a line for venues waiting to go live*) |
| B315 | Found by the journey walk of 19 December 2026 and fixed the same day: the set-up checklist's and the guide's test-booking step said booking on the venue's own page shows what customers see, but signed in as staff it gives the counter's booking form; and the test bookings panel said a venue cannot go live with a paid test booking standing even once it was live. Both now say staff get the counter's form, and the going-live sentence is shown only while the venue is a draft | `tests/components/setup-checklist.test.tsx` (*the test booking step*), `tests/components/test-bookings-panel.test.tsx` (*says what holds going live only while the venue is a draft*) |
| B316 | Found by the journey walk of 19 December 2026 and fixed the same day: the cancellation settings offered *Refund it straight away, through Stripe* to a Malaysian venue whose only gateway is Billplz, which cannot refund on its own; and a venue taking payment at the counter had nowhere to tell customers how to pay it. The refund choice is offered only through a gateway the venue can use that refunds, and names those that cannot; a venue's optional *How to pay us* note (migration 0615) is shown on the booking form, the confirmation and My Booking where payment is at the counter, as the venue's words, saying the money goes to the venue directly ([payments and credit](../features/payments-and-credit.md#how-to-pay-the-venue)) | `tests/components/cancel-policy-editor.test.tsx`, `tests/venue-payment-note.test.ts`, `tests/components/booking-sheet-safety.test.tsx` (*how to pay the venue*) |
| B317 | Found by the journey walk of 19 December 2026 and fixed the same day: a venue's page showed managers settings that do nothing yet (*Player payment window: Not active yet*, *Player withdrawal cutoff: Inactive proposal only*, *Recruitment holds (future feature)*) among those setting up a venue needs. They are not shown while not in use, with no gate turned on and what was saved kept; recruitment holds show again once ready or with requests to see through. The sales tax, time zone and calendar feed fold under *Advanced*, open by themselves where one is set | `tests/components/branches-settings-shown.test.tsx` |
| B318 | Found by the journey walk of 19 December 2026 and fixed the same day: nothing in setting up said to fill in the public holidays, priced like the weekend once listed, and the holidays' *Fill in* started on *every state* whatever the address said. The checklist and the guide have an optional holidays step, filled in for the state the address names; *Fill in* starts on that state | `tests/holidays-setup-step.test.ts`, `tests/components/setup-checklist.test.tsx` (*the public holidays step*), `tests/components/peak-holidays-state.test.tsx` |
| B319 | Found by the journey walk of 19 December 2026 and fixed the same day: a venue that had just gone live was told nothing on *Today*, and its booking link card (copy, WhatsApp, the QR poster) was only on the venue's tab. *Today* shows *You're live* with that card in the first 30 days, until *Got it* puts it away on that browser | `tests/components/you-are-live.test.tsx` |
| B320 | Found by the journey walk of 19 December 2026 and fixed the same day: the venue's opening and closing times were cut to *08:00 AN* on a phone, and the platform owner's Approve said why it could not be pressed only in a hover title a phone never shows. Every time field keeps room for the whole time; the reason is said on the page under Approve | `tests/components/clock-field.test.tsx`, `tests/components/applications-panel.test.tsx` (*cannot be approved until every check is ticked*) |
| B321 | Found by the journey walk of 19 December 2026 and fixed the same day: on a phone the courts table was 620 px wide, so each court's peak price, Save and *Rates for all* were off the screen with nothing to say so. Below 640 px each court is a card, every field named over it and Save at its foot; wider, the table as before | `tests/components/courts-table-phone.test.tsx` |
| B322 | Found by the journey walk of 19 December 2026 and fixed the same day: a player could report a tournament result before the match was played, days ahead of its date. A report is now refused before the match's day at the venue (`TN_REPORT_NOT_YET`, the day in words), and the page shows from when instead of the form; a match with no day yet can be reported. An official enters results as staff would, on any day, and staff correct as before | `tests/match-reports.test.ts` (*not before the match is played*), `tests/components/tournament-entry.test.tsx` (*offers no report before the match's day*) |
| B323 | Found by the journey walk of 19 December 2026 and fixed the same day: the staff result buttons named each side by its first word (*Nur* for *Nur Aisyah* and *Nur Iman*), so two sides could look the same. They carry the full names, wrapping where long | `tests/components/tournaments-tab.test.tsx` (*names each side in full on its button*) |
| B324 | Found by the journey walk of 19 December 2026 and fixed the same day: a refusal or confirmation was shown far above the control that caused it: a staff result refusal at the top of the tournament, the schedule form's at the top of *Classes*, an official's and a captain's above the list of matches. Each is now said on the match's row, beside *Schedule*, or on the fixture or match card; an official refused a call for somebody not checked in is told the front desk checks players in (`TD_NOT_HERE_OFFICIAL`) | `tests/components/tournaments-tab.test.tsx` (*shows a refused result on its own row*), `tests/components/tournament-entry.test.tsx` (*shows a refusal on the match's own row*), `tests/components/official-page.test.tsx` (*says a refused call on the match's own card*), `tests/components/classes-terms.test.tsx` (*says a refusal beside the Schedule button*), `tests/tournament-day.test.ts` (*is refused for somebody not checked in*) |
| B325 | Found by the journey walk of 19 December 2026 and fixed the same day: a result was read back with the reporter's points first even where the other side won (*The other side reported Bala won 15-21, 18-21*). Wherever *X won …* is written, the winner's points come first; the staff score field says whose points it takes first; what is stored is unchanged | `tests/components/tournament-entry.test.tsx` (*says a result with the winner's points first*), `tests/components/tournaments-tab.test.tsx` |
| B326 | Found by the journey walk of 19 December 2026 and fixed the same day: staff could not see how many entries owed their fee without counting, the draw did not say so, and the button read *Paid* as if it were a state. The entries list says *2 unpaid · RM60*, each entry has *Mark paid*, the draw's question counts the unpaid entries, and at a venue that takes no payment online the set-up form says a fee is collected at the counter. No reminder to unpaid entries exists ([roadmap](roadmap.md)) | `tests/components/tournaments-tab.test.tsx` (*entry fees not yet paid*, *says that without online payment fees are paid at the counter*) |
| B327 | Found by the journey walk of 19 December 2026 and fixed the same day: a walkover, a retirement or a change of a recorded winner was one click, with nothing said of what it replaced. Each is asked first, and a changed result says what it was (*Was: Siti won 21-15, 21-18.*), with who entered it shown | `tests/components/tournaments-tab.test.tsx` (*asks before a walkover or a retirement*, *asks before overturning a recorded winner*) |
| B328 | Found by the journey walk of 19 December 2026 and fixed the same day: after *Set it up and hold the courts* the form stayed filled and nothing opened, so a second press made a second tournament. The form clears, the new tournament opens and the screen says so; a tournament's, box league's, league of teams' and class's public page has *Copy link* and *Share on WhatsApp* on the staff screen (the address only) | `tests/components/tournaments-tab.test.tsx` (*says it is done and opens the new tournament*), `tests/components/team-forfeit-panel.test.tsx`, `tests/components/desk-sees-what-it-may.test.tsx` (*reads a league forming its season*), `tests/components/classes-terms.test.tsx` |
| B329 | Found by the journey walk of 19 December 2026 and fixed the same day: a tournament refused over bookings said only *2 bookings are already in those hours*. The refusal lists each by date, time and court (the first 20; nobody named) | `tests/tournaments.test.ts` (*will not hold over a booking*), `tests/components/tournaments-tab.test.tsx` (*lists the day, time and court of each booking in the way*) |
| B330 | Found by the journey walk of 19 December 2026 and fixed the same day: a league of teams offered a captain the report form before the fixture's day and then refused it with a stored date above the page; *Start one under My teams* was not a link and stayed after the team was entered; a league opened on the staff screen was lost on reload. The form shows from the fixture's day, the refusal is said beside the fixture in words, *My teams* is a link shown only to a captain with no team to enter, and the league opened is kept in the address (`&teamLeague=`) | `tests/components/teams-ui.test.tsx` (*a league of teams, on and before a fixture's day*), `tests/components/team-forfeit-panel.test.tsx` (*keeps the league opened in the address*) |
| B331 | Found by the journey walk of 19 December 2026 and fixed the same day: competition and class screens wrote dates as stored: the staff match rows and *Now and next*, Swiss and counted rounds, the official's page and its *until*, a team league's season and nights, the class list (*2026-12-22*), its terms and roster, a coach's time off and *link works until 2027-12-20*. Each is written in the reader's language. B250 keeps the other staff screens | `tests/components/tournaments-tab.test.tsx`, `tests/components/tournament-day.test.tsx` (*writes a fixture on another day in words*), `tests/components/official-page.test.tsx`, `tests/components/team-forfeit-panel.test.tsx`, `tests/components/classes-terms.test.tsx`, `tests/components/coaches-choice.test.tsx` (*writes the link's last day and the days off in words*), `tests/components/staff-times.test.tsx` |
| B332 | Found by the journey walk of 19 December 2026 and fixed the same day: smaller things: a template shown by its key; staff rounds called *Knockout round* where the public page says *Semi-finals* and *Final*; who entered a result not shown on its row; *1 members*; after a guardian entered their child the button left read *Enter*, entering themself for a second fee without a word; the coach form's activity and day chips told *on* from *off* by a tint alone; the class table hid places, waiting and buttons off a phone's screen. Each now says what it is: the template's name, the public round names, *Entered by*, *1 member*, *Enter yourself* asked first where it costs a fee, chips pressed and ticked, and each class a card on a phone | `tests/components/tournaments-tab.test.tsx` (*names the template it came from*), `tests/components/teams-ui.test.tsx` (*counts its members*), `tests/components/entering-for-someone.test.tsx` (*offers to enter yourself*), `tests/components/coaches-choice.test.tsx` (*says which activities and days are chosen*), `tests/components/classes-terms.test.tsx` |
| B333 | Found by the journey walk of 19 December 2026 and fixed the same day: the class schedule form left out courts with one place without saying why, and a coach who did not coach the activity was refused without saying how to fix it. The form names the courts left out and what to do, the refusal says to add the activity under *Coaches* or choose another, and each class's page can be shared. A class on a court with a number of places, a whole-term waiting list and a term beyond the next 14 days in the list are [roadmap](roadmap.md) rows | `tests/components/classes-terms.test.tsx` (*names the courts it does not offer*), `tests/class-coaches.test.ts` (*is a coach of this venue*) |
| B293 | Found by the journey walk of organising games of 19 December 2026 and fixed the same day: a friend invited by email to a private group, or to a game, could not accept (*This invitation cannot be used… Ask whoever invited you to send it again*) until they declared 18 or over and switched on *Let any host invite me*, which opens them to every host. Accepting at the account's own confirmed address is now the friend's agreement with that one sender for that one group or game ([ADR 0119](../architecture/decisions/0119-accepting-an-invitation-sent-to-your-own-address-is-agreement.md)); an age not yet said is asked on the invitation page, and an unconfirmed address or a declared minor is told what they can do | `tests/player-invitations.test.ts` (*accepting an invitation sent to your own address*), `tests/components/player-invitation-page.test.tsx` |
| S72 | Found with B293, 19 December 2026 ([ADR 0119](../architecture/decisions/0119-accepting-an-invitation-sent-to-your-own-address-is-agreement.md)). Now allowed: a declared adult accepting an invitation by email sent to their own account's address, when the account has confirmed that address, without opting in to being invited, their *Let any host invite me* and *Let hosts find me* left as they were. Still refused: anybody else's link, a used, replaced, run-out or withdrawn one and a block between the two, all with the one `404 PLAYER_INVITATION_INVALID`; an address the account has not confirmed (`PLAYER_INVITATION_CONFIRM_EMAIL`, where B175 had let a friend's invitation through unconfirmed); a declared minor outside a group both sides agreed to (`PLAYER_INVITATION_UNDER_18`); an adults-only game to anybody not a declared adult | `tests/player-invitations.test.ts` (*refuses somebody else's link in the same words as now*, *answers a block as it answers no invitation at all*, *still refuses a declared minor outside a group*, *asks an unconfirmed address to be confirmed*), `tests/game-pairs.test.ts`, `tests/community.test.ts` |
| B294 | Found by the journey walk of organising games of 19 December 2026 and fixed the same day: a friend arriving signed out from a game's WhatsApp link found *Find a game*, *Host a game* and the code box first, and the shared game with its *Sign in to join* only below them, past the first screen of a phone. The game named in the address is now the first thing under the page's heading | `tests/components/roll-call-screens.test.tsx` (*sees the game and Sign in to join first*) |
| B295 | Found with B294 and fixed the same day: signing up from a game, a group or an invitation, then opening the emailed link in another browser (the phone's mail app opens its own), landed on the homepage, since where the sign-up started was kept only in the first browser's storage; and [authentication](../architecture/authentication.md#signing-up) said another browser went to the account page. The page the sign-up started from now goes with the request and is carried in the emailed link, and the account made, it lands there in any browser (migration 0616) | `tests/registration.test.ts` (*carries where the sign-up was going in its link*), `tests/components/sign-up.test.tsx` (*lands where the sign-up was going*) |
| S73 | Found with B295, 19 December 2026. Now allowed: the emailed sign-up link carries a return path (`&next=`), and the sign-in link in the notice to an address that has an account does too. Still refused: anything that is not a path on this site, checked by sign-in's own `next` check (`customerNext`, lib/safe-path.ts) when the request is taken, again in the database (a leading `/`, at most 500 characters) and again when `/register` reads it: an absolute address, `//host`, a backslash or a control character, however encoded, is dropped and the homepage used | `tests/registration.test.ts` (*only a path on this site*), `tests/components/sign-up.test.tsx` (*and only on this site*) |
| B296 | Found by the journey walk of organising games of 19 December 2026 and fixed the same day: a group plan whose booking had a game told the organiser *To let friends pay their share, split the cost on Manage booking and payments first*, though a booking with a game cannot be split (B112). It now says friends pay their share in the game, with *Open group game* beside it | `tests/components/group-plan-panel.test.tsx` (*booked with a game*) |
| B297 | Found by the journey walk of organising games of 19 December 2026 and fixed the same day: a group plan could not be named, so an organiser's plans all read *Plan badminton with friends*; *Create a date poll* offered only *Open your plan*, the share being one page further; the plan showed *1 player* where the search never asked how many; and `/my-plans` with no plan organised said so without saying where one starts. The organiser may now give a plan a name (one line, 60 characters, no phone number or email address, since anybody with the link reads it; migration 0617), which heads the plan and its `/my-plans` row; *Share on WhatsApp* and *Copy link* are offered as soon as the plan is made; the headcount shows only where it is more than one; and the empty list links to the court search's times | `tests/group-plans.test.ts` (*keeps an optional plan name*), `tests/components/create-group-plan.test.tsx`, `tests/components/group-plan-panel.test.tsx` (*shows a headcount the organiser chose*, *shows only a headcount the organiser chose*) |
| B298 | Found by the journey walk of organising games of 19 December 2026 and fixed the same day: a group's organiser with two invitations by email out saw *invited by email* twice and could not tell which was which, nor see a mistyped address; *Organise a group game* led to `/games` with no group chosen; and a group of one read *1 members*. The organiser now sees the address they typed beside each, they alone (kept sealed, never used to look anybody up or to accept, cleared once accepted or replaced; migration 0618); the link opens `/games/host?group=ID` with the group chosen when it is one of theirs; and the count says *1 member* | `tests/player-invitations.test.ts` (*shows the organiser the address they typed*), `tests/invitation-withdrawals.test.ts` (*withdraws it; only the organiser may*), `tests/components/invitation-withdrawals.test.tsx` (*shows the organiser the address each invitation went to*), `tests/components/roll-call-screens.test.tsx` (*has the group chosen*) |
| B299 | Found by the journey walk of organising games of 19 December 2026 and fixed the same day: a game's emails wrote its date as stored (*2026-12-21*), where a booking's write it in words; and the host was told *Somebody wants to join your game*, with no name, so had to open the game to know whether to answer. The date is now in words with the weekday, in the reader's language, and the host is told who asked (their first name, as the host's own game shows it) with the level they gave for the sport, as their word | `tests/games.test.ts` (*tells the host who asked*) |
| B300 | Found by the journey walk of organising games of 19 December 2026 and fixed the same day: a player let into a game had no way to put it in a calendar or to find the venue from the *You're in* email or their card, though a group plan's booked session had both. Their card now offers *Add to calendar*, *Add to Google Calendar* and *Getting here*, and the email carries the entry and the way there, through `GET /api/games/ID/calendar` for the host and accepted players only (signed out: signing in, then back to the game) | `tests/game-calendar.test.ts`, `tests/games.test.ts` (*gives the player let in the game's calendar entry*), `tests/components/roll-call-screens.test.tsx` (*adds it to a calendar*) |
| B301 | Found by the journey walk of organising games of 19 December 2026 and fixed the same day: a host who renewed the weekly booking under their weekly game had to go back to *My games* and find *Carry it on with* to keep the game going; the booking's confirmation said nothing of it. The confirmation of a weekly booking that a weekly game of theirs would carry on into now asks *Carry on your weekly game?* and carries it on in one tap, by the same rule the list offers it with | `tests/organiser.test.ts` (*is offered to carry on in one tap*), `tests/components/booking-friction.test.tsx` (*asks to carry it on, in one tap*, *carries none on*, *a guest's weekly booking*) |
| B266 | Found by the full test run during the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: the set-up journey's staff card could be sent before it had asked whether this install can email, so where it cannot, an invitation pressed early on a slow connection went without the password it needed and was refused. *Send invitation* now waits for that answer (the form is busy until then), and assumes an emailed invitation if the question fails; the test that waited a fixed tenth of a second, and failed under load, waits for the button | `tests/guide-setup-ui.test.tsx` (*invites staff through the staff route*) |
| B261 | Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: unsaved edits were asked about only for venue details, court rates and the cash-up count, and never on the browser's Back. About forty staff editors now register their edits, a form typed back to what was saved counts as unchanged, and Back and Forward between the dashboard's addresses ask in the site's own dialog without trapping (what is still unregistered is in [feature status](../product/feature-status.md); switching inside two editors was B271) | `tests/components/unsaved-edits.test.tsx` |
| B265 | Found in the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: on the booking grid a cell that cannot be chosen said why only in a tooltip, which a phone never shows. Tapped, it now says why in the page (closed with the venue's reason, past, a class, the launch window, unsupervised, outside the hours, booked), keeping its name for the keyboard and screen readers | `tests/components/booking-grid-access.test.tsx` |
| B271 | Found while fixing B261 on 19 December 2026 and fixed the same day: on *Booking rules* and *Dated changes*, switching the level, the court or the kind of change, or opening a change waiting, replaced what was typed for the one before without asking. Each now asks first in the site's own dialog while the form holds edits, and *Stay here* keeps them | `tests/components/booking-policy-editor.test.tsx` (*asks before another level's settings replace what is typed*), `tests/components/dated-changes.test.tsx` (*asks before another kind of change*) |
| B272 | Found while building the removal of a branch still being set up on 19 December 2026 and fixed the same day: the platform owner could remove one only through `DELETE /api/admin/branches`. The owner's list of businesses now offers *Remove* on a branch still being set up beside another of its business, asked first and decided by the same route | `tests/components/owner-branch-removal.test.tsx` |
| B267 | Found by a phone sweep after the [usability review](../audits/usability-review-2026-12-19.md) of 19 December 2026 and fixed the same day: on customer pages many controls were under 44 px to a finger (the header's name 28, *Near me* 32, fields 34 to 38, sport chips 28, *More* 28, the way back to a list 18), because the 44 px rule for touch covered the staff dashboard only and about ninety customer controls were drawn at a compact height with nothing for touch. The rule now covers every page where the primary pointer is coarse, each compact customer control adds the touch height, and the way back to a list is one `BACK_LINK` | `tests/components/tap-targets.test.tsx` (*gives every customer control drawn at a compact height of its own the touch height too*; *gives every control without a height of its own 44 px*) |
| B268 | Reported by the venue owner on 19 December 2026 and fixed the same day: on a phone, choosing a view in the account page's menu (*Money*, *Family*, …) pulled the page down to the view, because the menu's links were anchors the browser scrolled to. A view chosen now changes without moving the page (the menu comes back to the top only when it had scrolled off), Back returns the last view, and a link to a part inside a view still scrolls there | `tests/components/account-tabs.test.tsx` |
| B269 | Reported by the venue owner on 19 December 2026 and fixed the same day: signing out was only at the foot of the account page's *Settings & data*. The header's name now opens a menu with *Your account* and *Sign out*, and the phone's ☰ menu holds the same two | `tests/components/site-nav.test.tsx`, `tests/components/customer-bits.test.tsx` (*on a wide screen opens a menu with the account and signing out*; *closes the account menu on Escape*) |
| B270 | Found by the same phone sweep and fixed the same day: *Your ratings* signed out was a bare sentence-link with no heading. It now has the page's heading and *Sign in* as a button | `tests/components/tap-targets.test.tsx` (by class; the page has no component test of its own) |
| M45 | A roll call's *in after all* joined a game with a share to pay without the terms the player saw, as internal callers were exempt from the review; every join, leave and share payment now needs the reviewed terms whoever calls, and the page shows the terms beside *in after all* ([audit](../audits/commercial-readiness-2026-12-18.md), RV1) | `tests/roll-call.test.ts` |
| M32 | A payment page opened before a venue removed its online-payment account, connected another gateway or replaced its keys could still be paid, but its callback was answered 400 and never recorded, as it was checked with the account as it is now: the money reached the venue, the booking stayed unpaid, and an expired hold could be let go while paid. The account as it was is now kept 7 days, sealed, for pages opened with it; a venue that says the old keys may have leaked keeps none (owner's decision delegated, 19 December 2026; [audit](../audits/commercial-readiness-2026-12-18.md#owner-decisions), P1-1) | `tests/payment-account-retired.test.ts` |
| M33 | A share handed back on a booking the host had paid the rest of at the counter took the share off the booking but left it paid: nobody owed the share, the booking's receipt said the host had paid it, and a later cancellation gave the host it back at the counter too. The host now owes the share, as online: their counter payment is a part paid on a receipt of its own, dated when it was taken and kept with who took it, and goes back at the counter with the booking (migration 0612; owner's decision delegated, 19 December 2026; [audit](../audits/commercial-readiness-2026-12-18.md#owner-decisions), G3) | `tests/counter-share-handed-back.test.ts` |
| S70 | *Download my data* and *close account* reached only bookings the account made itself, though the account lists, and can cancel, a guest's booking under its confirmed email or one claimed by its checked number: those were left out of the download and stayed booked under the customer's name, number and email, while the dialog said every booking to come is cancelled. Both now take every booking the account lists as its holder's own (`ACCOUNT_OWN_BOOKING`), never one that only shares a phone number; a child's go with the child (owner's go-ahead, 19 December 2026; [audit](../audits/commercial-readiness-2026-12-18.md), PJ2) | `tests/erasure-account-own-bookings.test.ts` |
| S1 | Script-loaded modules import with file extensions | `tests/backup-scripts.test.ts` |
| S2 | Erasure takes the account off waiting lists before deleting it | `tests/privacy.test.ts` |
| S3 | The lease is renewed every minute while a tick runs; each webhook delivery is claimed before it is sent | `tests/scale-out.test.ts`, `tests/public-api.test.ts` |
| S4 | Session expiry is written in `datetime()` form, so it compares to the second | `tests/auth.test.ts` |
| S5 | Wrong passwords for one account are also counted from any address | `tests/login-limits.test.ts` |
| S7 | Sessions keep the SHA-256 of their token; a migration converted those issued | `tests/auth.test.ts` |
| S8 | The retention run deletes phone check codes after a day | `tests/privacy.test.ts` |
| S43 | The public check-in from a booking's QR (`POST /api/checkin`) answers with the first name, time, court and booking code only, no longer the whole booking (number, email, price, payment, notes) to whoever holds the QR | `tests/entry-devices.test.ts` |
| S44 | An exit at a door that is not the venue's closes nothing instead of every open entry at the venue, and a booking's QR exit at another court closes nothing; an entry key can be bound to one door on the server (migration 0460), so a key copied off one reader lets nobody in through another | `tests/entry-devices.test.ts` |
| S46 | Withdrawing is never refused by a rate limit: stopping a group plan's emails, taking its pay link off, removing a saved Make It Happen request and withdrawing it from venues' demand were counted in the same hourly allowance as turning them on, so after ten changes in an hour a person could not withdraw; now only turning on is counted ([rate limiting](../architecture/security.md#rate-limiting)) | `tests/group-plans.test.ts`, `tests/play-intents.test.ts` |
| S47 | The error log, its alerts and Sentry kept a page's path with a link's secret in it (a group plan's `/plan/<token>`, a split's, a booking's check-in QR, a coach's link, a calendar feed's address), so whoever reads the log could open them; such a segment is now kept as `[token]` | `tests/error-log.test.ts` |
| S48 | A signed-in booking lookup without a phone (`GET /api/bookings?code=`) answered *Booking not found.* for a code that exists but is another's and *Booking not found. Check the code and phone number.* for one that does not, so a signed-in account could learn which codes exist; both are now the same answer with the same headers | `tests/booking-phone.test.ts` (*answers a signed-in lookup without a phone the same…*) |
| S63 | Found in the security review of 15 December 2026. Staff's counter-code lookups (`POST /api/admin/counter-promo`) checked the wrong-code lockout before a lookup and counted the wrong code after it, so lookups sent at once all passed the check: one staff account could try a hundred and twenty codes in a burst, not five, and the venue's staff more than twenty. Each lookup is now counted as a wrong one before it is made and given back when it is not (`forgiveFor`), so a burst gets no more than the five and the twenty | `tests/counter-promo.test.ts` (*holds wrong codes sent all at once to the same five an account and twenty a venue*), `tests/scale-out.test.ts` (*give back a use counted before an attempt that was not a failure*) |
| S6 | Documented: several instances share one `MYSENAM_SECRET` ([architecture](../architecture/overview.md#more-than-one-instance)) | — (configuration) |
| B1 | Big courts sharing a part shadow each other, and their blocks carry; migration 0087 | `tests/court-links.test.ts` |
| B2 | Search, any court, the move picker, moving and rescheduling count waiting-list offers through one function | `tests/waitlist.test.ts` |
| B3 | Choosing a place counts blocked places as well as offers | `tests/waitlist.test.ts` |
| B4 | An outage is saved in a transaction that re-checks; classes on linked courts are listed; tournament clashes are re-checked in theirs | `tests/outages.test.ts`, `tests/court-links.test.ts` |
| B5 | Court time is exact intervals under one database constraint, so bookings of any length meet correctly ([ADR 0010](../architecture/decisions/0010-interval-booking.md); first fixed by half-hour rows under ADR 0009) | `tests/intervals.test.ts` |
| B6 | Search and the waiting list take as long a booking as the court allows | `tests/booking-lengths.test.ts` |
| B7 | Moving and rescheduling check blocks, classes and offers inside their transaction | `tests/move.test.ts` (guards the outcome; the race is not forced) |
| B8 | A group booking is one transaction | `tests/group-bookings.test.ts` |
| M1 | A handed-back share leaves the booker owing it; what they paid online gets its own receipt, dated when paid | `tests/games.test.ts` |
| M2 | A lost dispute takes back only what went back, and unwinds deposits and parts paid | `tests/stripe-disputes.test.ts` |
| M4 | A lost dispute is claimed once, in the transaction that acts on it | `tests/stripe-disputes.test.ts` |
| M3 | Marking a series paid at the counter is one statement that skips weeks already paid | `tests/series-payment.test.ts` |
| M5 | The set-up text is built from the events the webhook handles | `tests/stripe-disputes.test.ts` |
| M6 | A booking that stops being paid keeps its receipt, dated when paid | `tests/stripe-disputes.test.ts` |
| M7 | A receipt covering several bookings is credited one booking's part at a time, never past its total | `tests/deposits.test.ts` |
| M8 | A refund as credit goes into the pot the credit scope names | `tests/auto-refunds.test.ts` |
| M9 | A Stripe refund is claimed before Stripe is asked, so a hand mark or second click cannot send it twice; an interrupted one is asked again under its key | `tests/stripe-refunds.test.ts` |
| M10 | Disputes on the platform's own Stripe account are recorded and put to the platform owners | `tests/stripe-disputes.test.ts` |
| M11 | A deposit charged back after the rest was paid at the counter leaves the booking owing the deposit's part | `tests/stripe-disputes.test.ts` |
| S9 | Tournament, league and open-game emails are queued in the outbox with the change that causes them, so they are retried, capped and listed like any other message. The emails to staff and applicants it also named became S11, fixed below | `tests/outbox.test.ts` |
| S10 | Photos kept on the server's disk go into an archive beside each snapshot, checked before it is kept, pruned and copied off-site with it, and put back by the restore | `tests/backup.test.ts`, `tests/backup-scripts.test.ts`, `tests/offsite.test.ts` |
| B9 | A group result put right fills the knockout again while none of it has been played; once a match in it has, a change to who is in it is refused | `tests/tournaments.test.ts` |
| B10 | A withdrawal after the draw gives walkovers for the matches left, keeps the results already played where the tournament's rules say they stand (the entrant is flagged and does not go through, not put last), refills a knockout not yet played, and settles later rounds as soon as the opponent is known | `tests/tournaments.test.ts` |
| B12 | Claims are read court by court with indexes on the court or space and the end of the claim (migration 0094), in two queries for any number of courts; at 400 venues a search near a point takes 98 ms (p50), not 2.4 s ([results](../development/testing.md#results)) | `tests/query-plans.test.ts`, `tests/contention.test.ts` |
| B13 | Independent bookings no longer read each other's claims, expired offers are let go only when a claim conflicts, and retries back off; a booking that still cannot finish is refused as busy (503), never a 500 | `tests/contention.test.ts`, `tests/db.test.ts` |
| B15 | The admin route passes who enters a tournament's results; before, one set up for the players' results from the dashboard was saved as staff's. Found and fixed in the same change | `tests/fixtures.test.ts` |
| B16 | Joining an open game, and a host accepting a player, counted the places and then wrote, with nothing between: on Postgres six people joining a one-place game at once were all let in. Every change that takes or frees a place now runs in one transaction that locks the game's row first. Found and fixed in the same change | `tests/matchmaking.test.ts` ("lets exactly one of many people joining at once") |
| B17 | *My booking* offered free times for a booking already inside the venue's change cut-off, then refused only once the customer picked one; now no time is offered and it says why (`customerChangeRefusal`, `GET /api/bookings/reschedule` answers 409). Found by the browser scenario *Change time 2* | `tests/reschedule.test.ts` ("offer a customer no times once the booking is inside the cutoff"), `tests/uat/change-time.uat.ts` |
| B14 | A booking takes advisory locks on its spaces, shared courts and coach, in one order, before claiming, so racing bookings queue rather than deadlock | `tests/contention.test.ts`, `tests/concurrency.test.ts` |
| B11 | Utilisation measures the courts' floor once: each piece sellable on its own is a unit, in use whenever any booking covers it (as the court or the pitch over it) and out where a block or outage covers it; the pitch's own space is not more floor. Each court also shows its hours in use; takings per hour of floor are given beside ([reporting](../features/reporting.md)) | `tests/reports-floor.test.ts`, `tests/court-links.test.ts` |
| M12 | A fee paid online for something already paid (a tournament entry, a WhatsApp pack, a platform invoice) is recorded as owed back, with no second receipt or revenue, and refunded once through the gateway or marked refunded | `tests/tournaments.test.ts`, `tests/billing.test.ts`, `tests/whatsapp-usage.test.ts` |
| M13 | Money kept from a hire deposit is a receipted counter sale per reason linked to the hire, taxed by its reason's nature and the venue's tax settings, under its own heading in the takings, the journal and exports ([venue operations](../features/venue-operations.md#money-kept-from-a-deposit)) | `tests/hire.test.ts` |
| M14 | Credit reports give what customers hold and what customers below nothing owe, apart and never netted; the two together equal the ledger | `tests/wallet.test.ts` |
| M15 | A cancellation and its refunds are one transaction; a refund sent to the gateway is owed first, and one unanswered or overdue is raised by the integrity check and listed for staff | `tests/refund-recovery.test.ts` |
| S11 | Emails to applicants, password reset links, alerts to the platform's owners and a venue's staff, and WhatsApp credit alerts go through the outbox: retried with backoff, listed for the platform's owners, given up unsent once a reset link has run out, and a reset link is not kept after it goes | `tests/platform-messages.test.ts`, `tests/applications.test.ts`, `tests/password-reset.test.ts` |
| S12 | An account's *My waiting lists* listed every place queued on the account's phone number, proved or only typed in, so registering with somebody's number showed where and when they were queuing. Now the places the account joined, or on its proved number. Found and fixed in the same change | `tests/member-identity.test.ts` ("a number on an account's own lists") |
| S13 | A members-only venue or tournament let in any account whose typed number matched a member's. Now only the account the membership is linked to, or whose number it is, proved. Found and fixed in the same change | `tests/member-identity.test.ts` |
| S14 | A password reset or address-confirmation email was marked sent, and its link wiped, in two statements: a server stopping between them (and, for a moment, any reader) kept a sent message with a working link in the database and its backups. Found by a full run on Postgres; now one statement | `tests/platform-messages.test.ts` |
| S15 | Saving a venue's details left the set-up checklist and the go-live banner showing what was missing until the tab changed; both now refresh on save. Found by the browser scenario *Venue 1* | `tests/components/setup-checklist.test.tsx`, `tests/uat/venue-setup.uat.ts` |
| S16 | A coach's private link was kept in the database as it was given, with no end: a copy of the database opened every coach's page and changed their hours. Now only its hash is kept, it is shown once when made and lapses after a year, links already given keep working by their hash (migration 0137), and each change made at the link is in the activity log under the coach's name. Found in the review of instructor links | `tests/coaching-two.test.ts`, `tests/coach-link-migration.test.ts`, `tests/coach-self.test.ts` |
| B18 | A competition's draw scheduled each division around the others' matches by the players already in them, so a final or third-place match still to be decided counted as nobody's: a player in two divisions could be put on court in one at the time of a final they could reach in the other. A side still to be decided now counts as everybody who could still reach it, in the draw and when a fixture is moved or replayed. Found writing the tournament browser scenarios | `tests/divisions.test.ts` |
| S17 | A child's unstaffed access rested on the adult's induction: inductions were one per venue and phone number, staff could record one only for the number's holder, and the door checked the booking's number, so a child (or a sibling) booked on a parent's number opened on the parent's induction. Inductions now belong to the person inducted, the number holder's own or a participant's; the door asks for each person taking part; older family inductions stay the number holder's, flagged where ambiguous, and are given to a participant only by a manager with a reason ([ADR 0023](../architecture/decisions/0023-participants-apart-from-accounts.md)). Found investigating the owner's report | `tests/participants.test.ts`, `tests/participants-migration.test.ts`, `tests/guardian-applications.test.ts` |
| B19 | The staff bookings tab could show one day's list under another day's heading: a slower answer for an earlier date overwrote the newer one, so it read *No bookings* over a day that had them. Stale answers are now dropped. Found by the acceptance scenarios (*Participants C*, and *Change time 1* and *3* in two runs) | `tests/components/bookings-tab.test.tsx` |
| B20 | Bookings and class enrolments made by staff at the counter for a members-only venue were refused with `MEMBERS_SIGN_IN`, though staff book anyone at the counter; now the account check does not apply at the counter, and every participant is still checked for their own membership | `tests/membership-scope.test.ts` ("the counter and the venue's own system are held to it too") |
| B21 | The Reports tab could show one venue's figures under another's name: a late answer for the venue shown first overwrote the venue just chosen (also the activity log and coach payouts); stale answers are now dropped | `tests/components/reports-venue-switch.test.tsx` |
| B22 | At the counter, one person's concession proof could be marked seen but never remembered (no "until when" was sent), so every visit asked again; the dashboard now offers next visit, month end, year end or 12 months, as for a booking-wide concession | `tests/components/bookings-tab.test.tsx`, `tests/uat/round4.uat.ts` (Places L) |
| B23 | The Occupancy grid ignored places taken out of service: a partial block counted nothing, a whole block on a shared facility counted only its hours, the percentage never subtracted blocks, and it used the venue's usual hours rather than the day's, closed days counting as sellable; now blocks count by places and the percentage is of what that day could sell | `tests/partial-blocks.test.ts`, `tests/components/occupancy-tab.test.tsx` |
| B24 | The Occupancy grid's venue total added every court's line, counting a pitch's floor again for each court under it and blending shared facilities' places with the courts; each day now has two totals measured as the period report measures that day (the courts' floor once, shared facilities apart) | `tests/occupancy-totals.test.ts`, `tests/components/occupancy-tab.test.tsx` |
| B25 | The period report counted a booking on a shared facility as one place whatever its players, so shared facilities' utilisation and hours (by court, in all, by activity, by month and by hour) were under-counted; they now count each booking's places | `tests/occupancy-totals.test.ts` |
| B26 | On a new Postgres install with several servers starting at once, seeding the starter venues ran after the migration lock in a serializable transaction without retry, so one server's start failed with a serialization error; seeding now runs under the lock | `tests/migration-lock.test.ts` |
| S19 | A members-only or private venue's access list let in any account whose typed number was on it, where the install had no phone checks; an entry now counts online only for the account staff (or the inviting resident, by the guest's account email) linked it to, or an account that has proved the number; the counter is unchanged | `tests/access-accounts.test.ts` |
| B27 | A number the venue refused after it joined a waiting list was still offered a place, and the claim booked it; the refused-number rule and the venue being open are now asked again at the offer and the claim on every channel | `tests/waitlist-recheck.test.ts` |
| B28 | A league result could be overwritten or confirmed stale: report, confirm and staff decisions read the match and then wrote it by id, so a correction racing a confirmation or decision could turn a settled result back to reported, and a confirmation confirmed whatever score was there; now one transaction on the locked row against a version the database moves on every change (migration 0177), stale answers refused | `tests/league-results-race.test.ts`, `tests/competition-entrants.test.ts` |
| M16 | A person's concession and a promo code combined through the API only (the form and the counter allowed one): by the owner's decision of 27 October 2026, one rule on every path (the venue's stacking setting, one discount at a time by default, and whether the code combines), one order and rounding, each place's share of a code recorded and given back exactly on a withdrawal; a limited code's last use held by the database | `tests/discount-stacking.test.ts`, `tests/components/booking-form-discounts.test.tsx` |
| M17 | A percentage promo code was rounded half up before the documented round-down (15% of RM10.05 gave RM1.51) | `tests/discount-stacking.test.ts` |
| S20 | A participant whose only link to a venue was a concession proof, a membership or a pass sold there was not known to that venue, so its staff could not find or act on them; those links now make them known to that venue and its business's branches only | `tests/participants-known-links.test.ts` |
| B29 | Where the site could not check phone numbers, staff and guardians were still offered a code for a guardian recorded by name and number to take their relationship over, which could never succeed (the account must prove the recorded number); the code is now neither offered nor made there, and staff are told to invite the account as another guardian | `tests/guardian-contact.test.ts` |
| B30 | Independent bookings retried each other under load: a claim (and every row pointing at a booking) checked its booking as it was written, reading the page of the bookings index every new booking goes to and keeping that read, so three unrelated bookings in a row made the middle one a pivot; on a loaded machine the retries came in runs (36 for 24 bookings on different courts of one venue in a full Postgres run, every booking made). Rows pointing at a booking are now checked at commit (migration 0206) | `tests/booking-references-deferred.test.ts` (on Postgres, the old order of events cancels the middle booking every time; now all three commit), `tests/contention.test.ts` |
| B31 | A guardian relationship made by a manager's exception stayed on the managers' reminders after it was reviewed on its review date before 08:00 in Malaysia: the review's date was taken in the database's UTC, not the install's | `tests/guardian-contact.test.ts` ("a review made early on the review date…") |
| B32 | A booking made through the venue's API key was not asked what the counter asks of the number: a number the venue had refused could be booked, and the house rules, the unpaid-bookings limit and no-show strikes were not applied, although the API's own waiting-list join refused that number | `tests/benefits-paths.test.ts` |
| B33 | An offer of a waiting-list place made before the venue refused the number could still be written to the outbox and sent to that number afterwards; unsent offer messages are now withdrawn when the number is refused | `tests/benefits-paths.test.ts` |
| B34 | A customer moving a booking got the members' longer booking window from the number typed on the booking alone, so a guest or another account booking on a member's number could move into it; a move is now asked the window with the booking's account and online trust | `tests/membership-validity.test.ts` ("a member books further ahead…") |
| B35 | Withdrawing a company account's invoice while a booking on it was being changed could deadlock: the invoice's delete cascaded onto bookings another transaction held; the invoice now locks its bookings first | `tests/place-withdrawals-money.test.ts` ("a withdrawal racing the month's invoice…", Postgres) |
| B36 | A review of the retention periods dated the day they were changed was refused as "before the periods were last changed" when the change was made between midnight and 08:00 in Malaysia: the change's date was its UTC date | `tests/retention-policy.test.ts` ("judge a review's date against the day the periods changed where the install is…") |
| B37 | A receipt's and a platform invoice's paid date was printed as the UTC date of the payment, so one paid between midnight and 08:00 in Malaysia showed the day before; both now show the install's date | `tests/receipts.test.ts` (unchanged; the date is `localDateOf`, tested in `tests/time.test.ts`) |
| B38 | Two places nobody was named on, taken off one booking held by a deposit paid online, shared one deposit credit note's key: the second credit note was not written though the refund owed went up; the key is now the withdrawal | `tests/receipt-names.test.ts` ("a deposit's part credited for places nobody was named on") |
| M18 | The venue's API key booked with no discount at all, though ADR 0025 and the pricing document said every path took them; it now takes `concessionId`, `placeConcessions` and `promoCode` through the one calculation the form and the counter use | `tests/benefits-paths.test.ts` |
| S21 | A resident inviting a guest by email could learn whether an account held that address (`GUEST_ACCOUNT_UNKNOWN`, and an entry linked at once); the address is now never looked up, a single-use, hashed, expiring invitation is emailed either way, and it links only its entry to the account that accepts it signed in with that address | `tests/guest-invitations.test.ts`, `tests/components/guest-invitations.test.tsx` |
| S22 | Inviting a player to a game or a group by email revealed whether the address had an account (the host's or organiser's roster named them at once, the daily invite counter counted only real accounts, and an email was queued only for one), and sign-in and password reset answered measurably faster for an unknown address; invitations are now emailed either way and accepted signed in, every attempt counts, and sign-in and reset do the same work either way | `tests/player-invitations.test.ts`, `tests/no-enumeration-timing.test.ts` |
| S23 | Receipts and credit notes kept the names of whom their lines were for (a guardian's children, a child taken off a booking, a family membership's dependants) after the retention period and after an erasure, and a participant's erasure did not reach receipts; names are now kept apart from a line's words and cleared by retention, account erasure and participant erasure (older lines by their known shapes and the names known for the receipt), and again after a restore | `tests/receipt-names.test.ts` |
| S24 | A Postgres connection cut while a transaction held it (the server restarting, an administrator ending it) raised an error nobody listened for, which stops a Node process; such a connection now fails only its transaction and is thrown away. Found by the full Postgres suite, where a test database dropped under a background password-reset run did it | `tests/db-connection-lost.test.ts` (Postgres) |
| S18 | The platform owner's notice after having a document scanned again always said it was put back in quarantine, whatever the scan then found; it now says whether it passed, was refused or still could not be scanned | `tests/components/document-policy.test.tsx` |
| B39 | A dearer coach's difference still owed stayed owed when the lesson was given to another coach again, and the new change's terms ignored it: giving it back to the first coach refunded RM20 while RM20 was still owed; a difference still owed now ends with the next change, whose terms count from what the customer paid for | `tests/coach-difference-online.test.ts` |
| B40 | A booking checked a members-only venue's eligibility before its transaction, so a membership suspended or cancelled while it was being made could leave a confirmed members' place neither refused nor flagged; the check is asked again inside the booking's transaction. Found by the suspension race test | `tests/membership-suspensions.test.ts` ("suspending while somebody books", Postgres) |
| M19 | *Send again* on an e-invoice LHDN had found invalid set it back to a draft and sent the same record again, overwriting the stored document, its submission and document IDs and when it was sent, so the record of what LHDN held was lost; a document that reached LHDN is now never changed or deleted (a database trigger), and a correction is a replacement under its own number | `tests/einvoice-records.test.ts` |
| M20 | E-invoicing could invoice a sale twice or name the wrong document: a customer's own e-invoice that failed let its receipt into the month's consolidated one, and sending it again invoiced the sale twice; a large sale whose own e-invoice failed or was refused could go into the consolidated one; a credit note could name a document not yet valid or found invalid, or be dropped against an invalid consolidated one; LHDN's *Cancelled* answer was ignored. Each now follows what the consolidated document records it carried and what LHDN last said | `tests/einvoice-records.test.ts` |
| M21 | Credit waiting on a closed company or school account could be paid back only outside the app, with no record, and could still come off a later invoice, refunding it twice; a manager now records it paid back by hand, after which no invoice takes it, and closed accounts with credit waiting stay listed | `tests/account-credit-settled.test.ts` (with an invoice racing it, Postgres) |
| S25 | Google sign-in with an address Google had not verified answered "An account with this email already exists" only where one did, telling anybody whether an address had an account; every unverified address is now refused in the same words and nothing is made. Found by the sign-up work | `tests/sign-in.test.ts` |
| B41 | The venue's API key was not held to no-show strikes or the guest limit where the venue took payment online: the booking was made neither held nor paid, where online it would have been held until paid; the API now refuses it | `tests/same-policies.test.ts` |
| B42 | The counter, and waiting-list entries made at the counter, treated a member's number as a non-member's for the members' longer booking window, so they were always refused `LIMIT_AHEAD_MEMBERS`; the number on staff's word now gets the member's window | `tests/same-policies.test.ts` |
| B43 | A number struck out for no-shows could get a class place through a waiting-list claim (held until paid), though enrolling directly refused it; a class place cannot be held, so the claim is refused as enrolling is | `tests/same-policies.test.ts` |
| B44 | Chinese times drawn in the browser read on the 24-hour clock ("18:41") where the server wrote 下午6:41: Chromium has no data for `zh-Hans-MY` and falls back to a 24-hour default; the shared formatter now asks for the 12-hour clock for Chinese. Found by the acceptance scenarios (*Times AE*) | `tests/staff-times.test.ts`, `tests/uat/round7.uat.ts` (Times AE) |
| B45 | A member whose membership was suspended today was refused at a members-only venue as a non-member ("ask the venue how to join") rather than told it is suspended; the refusal now gives the suspension and its date. Found by the acceptance scenarios (*Suspension AD*) | `tests/membership-suspensions.test.ts`, `tests/uat/round7.uat.ts` (Suspension AD) |
| B46 | The front desk opening *Venue details* was shown "Front-desk accounts cannot change this" without doing anything: the online payments panel asked for the venue's payment account and hold policy, both a manager's; the desk now sees the payments only. Found by the acceptance scenarios | `tests/components/online-payments-desk.test.tsx` |
| B47 | Two guest invitations at once from one resident could both pass the venue's guest allowance and go one over: the running guests were counted in a transaction that locked nothing; the host's list entry is now locked first, on every path | `tests/guest-counting.test.ts` ("two guests registered for one host at once") |
| M22 | Staff cancelling a booking paid at the counter wrote a full refund in the way it was paid, with no record that the money was handed back, no choice of credit or keeping the venue's late share, and the front desk could do it for a payment taken on any earlier day; staff now choose the outcome after a preview, a counter payout is recorded with who paid it out, and a payment from an earlier day is a manager's to give back. Found by the round 8 audit | `tests/counter-refunds.test.ts` (PGlite and Postgres) |
| S26 | The install's two-factor requirement was enforced only on the dashboard's routes: the counter's booking and class enrolment, availability, previews of venues not yet open and the platform invoice page recognised a staff session without it, so a password alone could book past the rules and mark bookings paid at the counter; every path that treats a request as staff now passes the same gate, and asking for a staff power while held answers `TWO_FACTOR_REQUIRED`. Found by the round 8 audit | `tests/staff-two-factor-gate.test.ts` |
| S27 | A venue's staff calendar feed address, which lists customers' names and numbers, was stored as it was given and never expired; it is now kept as a hash (migration 0240, existing addresses working by their hash) with a copy sealed with the install's secret for staff to copy again, and lapses after a year. Found by the round 8 audit | `tests/calendar-feed-hash.test.ts` |
| B48 | Names and emails on bookings, class places, waiting lists and sign-up had no length limit (a 20,000-character name was stored); names are capped at 100 characters and emails at 254 on every path and in the store | `tests/contact-lengths.test.ts` |
| B49 | 29 route handlers answered 500 to a JSON body that was not an object (`null`, a list, a number); they now answer 400, and a test sends every writing handler such bodies | `tests/bad-bodies.test.ts` |
| B50 | The date a refund was due by, the date it was made and a customer's receipt dates were UTC dates, a day early before 08:00 in Malaysia; they are the venue's calendar dates | `tests/refund-local-date.test.ts`, `tests/manual-refunds.test.ts` |
| S28 | Closing a day, cancelling a class, a rain-out and a court taken out of service cancelled bookings and enrolments with no entry for each in the activity log, and about thirty staff write routes (class scheduling, blocks, hire deposits kept, extras, notices, inductions, go-live, tournaments, competitions, leagues and their fees, messages sent again, WhatsApp settings, photos, a venue suspended by the platform) wrote none; each now does, and a source check fails for any admin write handler that logs nothing and is not allowed with a reason. Found by the round 8 audit | `tests/staff-log-coverage.test.ts`, `tests/activity-log-coverage.test.ts` |
| S29 | The staff activity log, alerts and error reports caught every failure of their own write, a serialization failure included: on Postgres the transaction they sat in was left aborted rather than run again, so its next statement failed (a membership suspended while somebody booked a day inside it answered with an error) | `tests/aside-writes.test.ts` (also on Postgres), `tests/membership-suspensions.test.ts` |
| S30 | Ticking off or hiding a venue's set-up checklist was not refused to the front desk by the server (the desk was not shown it); `POST /api/admin/setup` is a manager's | `tests/roles.test.ts` |
| S31 | Clearing a test booking that had real counter cash wrote its credit note with nobody named handing the money back, no payout and no owed record, and the cash-up omitted the receipt, so real money could vanish from the financial records; a test left standing at a live venue was left out of the consolidated e-invoice; now: the manager says whether real money was taken (declared synthetic, or owed back and settled by a named person); the cash-up shows tests in a block of its own; a payment once the venue is live makes a test real; a paid test standing at a live venue goes in the e-invoice | `tests/test-bookings-money.test.ts`, `tests/test-bookings.test.ts` |
| S32 | The email check reported a domain's DMARC and SPF records missing when its DNS lookups could not be made at all (raw DNS is refused from the cloud environment it runs in), and did not notice two DMARC records, which a receiver ignores | The records are read over DNS over HTTPS, a lookup that cannot be made is reported as such, and more than one DMARC record fails | `scripts/verify-integrations.mjs` (run against the owner's domain on 31 October 2026) |
| S33 | The suites were not hermetic: in an environment holding real test credentials (email, SES, WhatsApp), tests that sign somebody up queued, and tried to send, real messages, and two of them failed for it | Every provider credential and address is removed from the process the tests run in and from the browser suites' server; a test sets the one it needs | `tests/setup-env.ts`, `tests/applications.test.ts` and `tests/branch-copy.test.ts` with the credentials present |
| S34 | Saving only the cancellation cutoff in a venue's details ticked the setup checklist's *opening hours checked* step, so the hours were recorded as looked at when nobody had | Only a save that changes the venue's details or hours records them as checked | `tests/setup.test.ts` |
| S35 | The deploy built each version on the server, and on the 2 GB Droplet the kit recommends the build of `f7ebe5f` was killed by the out-of-memory killer on 3 December 2026 (it peaks at 5.1 GB across its processes, 3.1 GB at the leanest that works); it also meant the version that ran was not the build the release verification tested. The release run now packs its build, `scripts/publish-build.mjs` publishes it, and `mysenam-deploy` fetches and checks it instead of building ([ADR 0094](../architecture/decisions/0094-deploy-the-build-the-release-verification-tested.md)); a commit with no published build is still built on the server | `tests/tested-build.test.ts` |
| S36 | `upgrade-postgres.sh` moved only a PostgreSQL 16 cluster (Ubuntu 24.04's own): on a server running 17 it stopped at its first check, on 4 December 2026, changing nothing. It now moves whichever older version holds the database on port 5432, and checks before changing anything that apt.postgresql.org serves the server's Ubuntu release | Rehearsed by hand from 17 in an Ubuntu 24.04 container (the move, a second run, and putting 17 back when the app fails), then run on the production Droplet from 17 on 4 December 2026; no automated test, as for the rest of the script (see its row in [feature status](../product/feature-status.md)) |
| B51 | The schedule listed a day's neighbours' bookings that only touched it (zero-minute rows at midnight) and showed an after-midnight booking under the following day; it now lists only what overlaps the day's own window, the evening's late hours with the evening | `tests/schedule-own-day.test.ts` |
| B52 | Twelve kinds of activity-log entry (tournament rules, results and corrections, league results and joining) had no label and showed their raw names; they are labelled in every staff language, and the label test reads every way an action is chosen | `tests/activity-labels.test.ts` |
| M23 | A tournament's entry fee was read from the tournament at payment and on the counter receipt, so changing the fee would have repriced entries already made; each entry keeps its own fee (migration 0238, backfilled) | `tests/tournament-changes.test.ts` |
| M24 | Closing an account cancelled its paid upcoming bookings with no refund, credit note or waiting-list offer, and also cancelled bookings played earlier that day; each is now cancelled on the customer's own terms through the one cancellation path, online money sent back or listed as owed (never to credit, the account being gone), and the erasure refused where it would give back stored credit. Found by the round 8 audit | `tests/erasure-money.test.ts` |
| M25 | Voiding a pass, or a membership without money back, wrote a credit note for the whole sale; voiding is no longer a refund, and money back (for a pass, its unused part only) is a choice of its own | `tests/void-credit-notes.test.ts`, `tests/receipts.test.ts` |
| M26 | A company or school account's booking cancelled after its invoice stayed charged with no credit note, and the account's amount owing disagreed with its invoices; the cancellation is credited to the account against the invoice once (migration 0242), and owing is what the unpaid invoices say | `tests/account-cancellations.test.ts` |
| M27 | Late-cancellation fees kept were missing from the period report's collected figure and its tax, which drifted a cent from the journal; the report and the journal now count them with the same SQL, and a late fee's tax is worked out on the fee itself | `tests/late-cancel-report.test.ts` |
| M28 | The sales journal subtracted the credit note of a cancelled booking paid with a pass without ever having counted it as a sale (the pass was), understating takings; such credit notes are left out | `tests/void-credit-notes.test.ts` |
| M29 | A counter payment on a booking the venue cancelled with others (a closed day, an outage, a rain-out, its API key, a class called off) was credited at once with nobody named, and counted in that day's cash-up as cash given back that never left the till; now owed back and settled by a named person, the credit note and the payout in the cash-up of the day it is handed back | `tests/counter-owed.test.ts` (also on Postgres) |
| M30 | Changing an operator's own activity answered 403 *not allowed* for every refusal, a name too long or a bad picture among them, so a manager was told they could not change what they could | 403 only for what is not theirs, 404 for not found, 400 for bad input | `tests/activity-pictures.test.ts` |
| M31 | A chargeback lost on a membership bought online voided the membership but left its receipt uncredited: the credit was looked for under the payment, while the receipt is the membership's own | Credited on the membership's receipt for what went back, as a pass's is | `tests/membership-purchases.test.ts` |
| B53 | Entries made at once could overfill a tournament, and a division's cap or a league join could race (two joins of one player hit a database error); entries are counted and taken under the tournament's (and competition's) lock, league joins under the league's | `tests/entry-races.test.ts` |
| B54 | Two first splits of one booking at once failed with a database error, and a re-split while a friend was paying left a paid share at the old amount; splitting runs under the booking's lock and a re-split is refused while a share is paid or being paid | `tests/split-races.test.ts` |
| B55 | The schedule kept no track of which answer it was waiting for: an answer for a day or venue left a moment before could arrive late and show under the one now chosen; a late answer is dropped | `tests/components/staff-place.test.tsx` |
| B56 | Claiming a waiting-list offer read the entry without locking it, so a claim and the entry being left or turned down at the same moment could both go through; the entry is locked by each | `tests/waitlist-leave.test.ts` |
| B57 | On a phone, *Renew or buy a membership* in the booking form opened the venue's plans under the booking sheet, which stayed open over them, so *Join* could not be tapped; following the link closes the form. Found by the acceptance scenarios (*Membership W*) | `tests/components/booking-dialogs.test.tsx`, `tests/uat/round6.uat.ts` (Membership W) |
| B58 | A court given back late with all of it kept told the customer "the rest goes back the way you paid" when nothing does; it now says nothing is refunded | `tests/components/q8a-customer-flows.test.tsx`, `tests/uat/round8.uat.ts` (Late AK) |
| B59 | Removing a member of staff who had recorded an induction, sold a membership or a pass, made a promo code or given credit at the counter (or an owner who had decided a venue application) failed with a server error: six links from the first migration had no rule for a removed account; they now keep the record and drop the link (migration 0251), the activity log keeping the name | `tests/staff-accounts.test.ts` |
| B60 | The front desk could not open the sections of *Venue details* it is shown read-only (Facilities, Photos, Extras, WhatsApp, Who it is for, House rules, Manager overrides, Waiver, Notices), so it could not read the access list, the house rules or the waiver: the buttons that open them were inside the disabled, button-hiding read-only area. Each now keeps its opening button outside and only what opens read-only. Found by the acceptance scenarios (*Invitations AA*) | `tests/components/desk-sees-what-it-may.test.tsx` (also on Postgres), `tests/uat/round7.uat.ts` (Invitations AA) |
| B61 | Booking rules that narrowed a court's (or a sport's, the venue's or the business's) hours from today saved without looking at bookings already made, leaving them outside the hours; the change is now refused while any would fall outside, every one listed, as narrowing from a date is | `tests/dated-changes.test.ts` |
| B62 | The hours-from-a-date form named its fields *Opens* and *Closes*, as the usual hours do, so a screen reader heard two of each on the same page; they are named for the date they apply from. Found by the acceptance scenarios (*Venue 1*) | `tests/uat/venue-setup.uat.ts` (Venue 1) |
| B63 | The front desk was shown the Tournaments and Leagues tabs' set-up forms and buttons, which the server refuses it (creating, calling off, the draw, rules, seasons, a correction's knock-on), and offered moving a fixture, a correction once the knockout had moved on and disqualifying, which the routes refuse it; now hidden, or shown read-only, the desk's own entries, check-in, payments, officials and results kept | `tests/components/desk-sees-what-it-may.test.tsx`, `tests/components/tournaments-tab.test.tsx` |
| B64 | The set-up journey's cancellation card showed an unfilled `{late}` where the sentence about what happens after the cutoff belonged (English, Malay and Chinese) | The phrase names the value the card passes (`{keep}`); the card is checked for any `{name}` left in its text | `tests/guide-setup-ui.test.tsx` |
| B65 | A cancellation review's time was shown as the stored UTC timestamp, a day early or late for a venue in Kuala Lumpur | Shown on the venue's own clock like other staff moments | `tests/components/guide-tab.test.tsx` |
| B66 | Moving a tournament fixture onto a slot that straddled time just given back and time still held was refused (*not free for all of…*), because the check wanted one block spanning the whole slot | Blocks that run on into each other cover it; the check is still made under the court locks | `tests/tournament-day.test.ts` |
| B67 | In a performance event of marks, a heat correction once the final was filled looked like a change of the final's field (the ranking it compared against left out everyone already in the final): refused if the final had results, deleted and refilled otherwise, against the documented rule | The heats' own ranking is compared, so only a change of who would swim the final counts | `tests/counted-performances.test.ts` |
| B68 | Replaying a knockout match left the opponent who had beaten the wrong competitor in the next match while their own match was replayed, so they were in two matches still to play | The places a replayed match fed that are still to play are emptied whoever they hold; nothing that was played changes | `tests/double-elimination.test.ts` and `tests/consolation.test.ts` (the replay tests) |
| B69 | `recordResult` took no row lock on the tournament, so two results could interleave with a leaver or a fixture move | One change to a tournament's results and fixtures at a time, as moves and leavers already were | `tests/double-elimination.test.ts` (concurrent result and move, on Postgres) |
| B70 | Calling a fixture, sending it to another court or moving it, while a booking took the same minutes, could end in the database's overlap error instead of a refusal: the change's own transaction cannot go on after it, so the retry meant for it never ran. Found by the full Postgres run, where it failed three times in four under load | The change is refused whole (*a booking or a block took that time just now*) and undone, for a call, a swap and a move | `tests/tournament-day.test.ts` (B70, the refusal made deterministic; the race itself, which no longer ends in an error) |
| B71 | Creating a Swiss tournament with no explicit rules wrote its Swiss settings into the shared template's rules object, so every later non-Swiss tournament made from that template in the same process was refused with *Swiss settings are for a Swiss event* until restart | `createTournament` works on a copy of the parsed rules | `tests/public-names.test.ts` (creating events) |
| B72 | On the tournament page a refusal to enter (for example *this is for ages 18 to 40*) was shown in a plain block, so a screen reader would not announce it | It is an alert | `tests/components/tournament-entry.test.tsx` and the browser scenario *Teams 3* |
| B73 | The public team-league table had no cell spacing, so on a phone its columns ran together ("11 002 1") | The cells are spaced | `tests/uat/team-leagues.uat.ts` (seen in the phone screenshot; no unit test, the fault is visual) |
| B74 | A finished climbing event's dashboard page hid the officials' correction requests, so a manager could not preview, apply or decline one sent in the seven days after the finish | A finished counted event shows the requests, and only them | `tests/components/counted-grid.test.tsx` and the browser scenario *Climbing A* |
| B75 | Refusing a heat correction that would change a climbing final with results said *arrange a re-swim by hand* | It says *re-climb* for counted events | `tests/counted-performances.test.ts` |
| B76 | Moving a booking to another resource at the same time (`moveBooking`) did not ask the target resource's launch or tide window, so a booking could be moved onto a resource whose window was closed then, past a hard window too | It asks the target's window and refuses (`LAUNCH_*`); a manager's override is not offered on a move | `tests/advisory-windows.test.ts` |
| B77 | The period report's *how full* figure, each court's line and the occupancy grid measured what could be sold against the venue's hours, while the week grid took each court's own, so a court with shorter hours of its own read emptier than it was and the two disagreed; `measureUse` now takes each court's own hours as the grid does | `tests/reports-week-grid.test.ts` (*measures the figures at the top by each court's own hours too*) |
| B78 | At the counter, when a number with strikes was refused, *Take payment now* asked how it was paid with a select that started on **Cash**, so *Book, paid now* pressed without changing it recorded cash; the select now starts with no method chosen and *Book, paid now* waits until staff choose one, as the counter form's *Book & paid* buttons do | `tests/components/counter-overrides.test.tsx` |
| B79 | *Your matches* gave the day a league's, ladder's or team fixture's reported result stands by as the report's date in UTC plus three days, so a report made between midnight and 8 am in Malaysia showed a day early; it is now the venue's date three days after the report's moment. | `tests/my-matches.test.ts` |
| B80 | The *Activity* select on *Add courts, lanes, bays or a facility* sat inside its label, so a browser named it by the label and the activity chosen ("Activity Badminton"), and a screen reader read both; the label now points at the select, which is named *Activity* alone | `tests/components/activities-ui.test.tsx`, `tests/uat/venue-setup.uat.ts` |
| B81 | A webhook's booking was not the booking as the API gives it, though `src/lib/webhooks.ts` said it was: it lacked `startsAt`, `endsAt`, `players`, `games` and `participants`, so a receiver worked out the instants itself | Webhooks send the booking made by the API's own function (`apiBookingsOf`), every earlier field kept | `tests/api-devices.test.ts` |
| B82 | `GET /api/v1/bookings` stopped at 1000 bookings with nothing to say so, and read each booking in several queries of its own | Pages with `limit`, `after` and `next`, by court and status, in the same few queries per page | `tests/api-devices.test.ts` |
| B83 | On a court offering several activities the API gave a booking's `sport` as the court's first activity, while webhooks gave the one booked | Both give the activity booked | `tests/api-devices.test.ts` |
| B84 | What the activity catalogue keeps in the code and not in the `activities` table was lost once the table was read (on the server, and in the browser, which is handed the server's list): whether an activity is usually sold as entry (`entrySuited`), so search did not open on walking in for a gym, climbing or bouldering, and the booking-rules editor did not offer entry for them, as [discovery](../features/discovery.md) and [activities](../features/activities.md) describe. Found while adding the activities' game sizes, which would have been lost the same way; a built-in read from the table now keeps both (`src/lib/activities.ts`) | `tests/activities.test.ts` (*holds every built-in*) |
| B85 | *Bring your customers across* said *Import 1 rows* and *Brought across: 1 rows. 1 were already here.* for a single row: the button and the notice now count in the singular for one (*Import 1 row*, *1 was already here*). Found by the acceptance scenario *Import AV* | `tests/components/customer-import.test.tsx`, `tests/uat/round10-money.uat.ts` |
| B86 | `POST` and `DELETE /api/admin/accounts/bookers` passed an account id that is not a number straight to the database, which answered with an error (500) instead of a refusal; both now refuse it with 400 *accountId is required* | `tests/accounts.test.ts` |
| B87 | Found by the acceptance scenario *Opponent AU*. Once the opposing team had paid its half of a booking listed *they pay half the court*, the listing read the half as half of what was left (RM20 of an RM80 booking, the RM40 paid), and My Booking's *Split the cost* showed the booker the opposing team's share as her own split, with its link to *send to your friends* and the ways to choose, though the booker's own split waits while the listing is open or matched | A matched listing's half is the share fixed on acceptance; the booker's split route answers `waits: "opponent"` and the panel shows nothing while an opposing team pays half (`src/lib/opponents.ts`, `src/lib/splits.ts` `bookerSplit`, `src/components/SplitCost.tsx`) | `tests/opponents.test.ts` (*they pay half*), `tests/components/split-shares.test.tsx`, `tests/uat/round10-people.uat.ts` (*Opponent AU*) |
| B88 | Found by the acceptance scenario *Coach pay AT*. The coach's *What you are owed* said *Still to come: 1 lessons, … not owed until they happen* for a single lesson | Said in the singular for one, in each language (`coachpage.owedScheduled_one`/`_other`, `src/app/coach/[token]/page.tsx`) | `tests/coach-record.test.ts` (*one lesson still to come in the singular*), `tests/uat/round10-people.uat.ts` (*Coach pay AT*) |
| B89 | On the booking form, with several courts booked together and a concession for the whole booking, the other courts' prices were shown with the concession taken off their lights (and setup and cleanup fees) too, and each court's concession unrounded, so the total shown could differ from what the booking was charged. The form now prices each court by the same function as the server's concession (`priceWithConcession`, `concessionOff` in `src/lib/pricing.ts`): off the court time alone, rounded as charged, fees and lights in full | `tests/components/court-peak-lights.test.tsx` (*several courts, a concession and lights after the start*) |
| B90 | Found by the acceptance scenario *First day BB*. Clearing (or keeping) a venue's test bookings from the go-live banner left the day list and the court schedule as they were: the cleared test still showed unpaid, with its price under *Outstanding*, until the page was reloaded, and once the last test was dealt with the panel went and its *n test bookings cleared* with it, so the manager was told nothing. The banner now says what was done where the panel was (`role="status"`), and the day list and schedule read themselves again at once (`bookingsChanged`, `src/components/admin/place.tsx`; `src/components/admin/GoLiveBanner.tsx`) | `tests/components/test-bookings-panel.test.tsx` (*B90*), `tests/uat/first-day.uat.ts` (*First day BB*) |
| B91 | Found by the acceptance scenario *First day BD*. *Add staff* under *Branches & staff* started on *Manager (every branch)*, so a business's manager who typed a name and an email and pressed *Add staff* for the counter made a manager of the whole business, with its money, refunds and staff. A business with one branch now starts on that branch's front desk; with several it still starts on the business, for the manager to choose (`src/components/admin/StaffAccounts.tsx`) | `tests/components/staff-accounts-form.test.tsx`, `tests/uat/first-day.uat.ts` (*First day BD*) |
| B92 | Found by the acceptance scenario *First day BB*. The set-up checklist and the guide's set-up journey sent a business's manager (every venue signed up on the marketplace) to *Venue details*, a tab their tab bar calls *Branches & staff*: the checklist's buttons, its steps' words, the journey's *Open …* links and its explanations of the hours, online payment and e-invoicing. They now name the tab as the signed-in account's tab bar does (`TabNamesProvider`, `src/components/admin/TabNames.tsx`; the phrases take `{place}`) | `tests/components/setup-checklist-forms.test.tsx` (*B92*), `tests/uat/first-day.uat.ts` (*First day BB*), `tests/uat/venue-setup.uat.ts` (*Venue 1*) |
| B93 | Found by the acceptance scenario *First day BC*. A venue open round the clock (midnight to midnight) was shown on its page as *Open daily 12:00 AM – 12:00 AM*, which reads as no hours at all; it is said *Open 24 hours, every day* (a weekday line *24 hours*), in each customer language, and in the page's description (`allDay`, `src/lib/week-hours.ts`; `src/app/venue/[id]/page.tsx`) | `tests/week-hours.test.ts` (*B93*), `tests/uat/first-day.uat.ts` (*First day BB*, *BC*) |
| B94 | Found by the acceptance scenarios *First day BB* and *BE*. On a phone, four of the dashboard's screens were wider than the screen, so the phone's browser zoomed the whole page out (and a tap could land on the wrong control): *Branches & staff* (the API key's scope select), *Courts & rates* (the review level of approvals, the tide table's file), *Credit & passes* (the company account form, and the cash-up's tables, the till's 114 px too wide). Each now keeps within the screen, the tables scrolling inside it (`IntegrationsPanel.tsx`, `ApprovalsPanel.tsx`, `LaunchWindowsPanel.tsx`, `AccountsPanel.tsx`, `CashUpSheet.tsx`). The harness's `fitsScreen` compared with the window, which a phone widens to such a page, so it did not catch them; it now compares with the device's own viewport (`tests/uat/harness.ts`) | `tests/components/cash-up-refunds.test.tsx` (*B94*), `tests/components/integrations-panel.test.tsx`, `tests/uat/first-day.uat.ts` (every tab on a phone, *First day BB*; the cash-up, *BE*) |
| B105 | Found when the acceptance harness's `fitsScreen` was made to compare with the device's own viewport (it compared with the window, which a phone widens to a page wider than the screen), by *Climbing A*. An official's results page at their link was 293 px wider than a phone: the counted grid's visually hidden *result* heading, placed absolutely, sat at the far end of the table inside a scroller that was not positioned, so it widened the page instead of scrolling with the table, and the phone's browser zoomed the whole page out. The scroller is positioned now (`src/components/admin/CountedGrid.tsx`, the official's page and the dashboard alike). Every other acceptance scenario that checks a page's width passed the stricter check | `tests/components/counted-grid.test.tsx` (*B105*), `tests/uat/climbing.uat.ts` (*Climbing A*) |
| B106 | Seen by hand on the customer screens at phone width, 4 December 2026, and fixed the next day. The booking sheet always showed the promo-code and pass fields, pushing *Book* down on a phone for the many who have neither: they now fold behind *Have a promo code or a pass?*, open for an account holding a pass that pays there and once either is typed | `tests/components/booking-dialogs.test.tsx` |
| B107 | Seen by hand on the customer screens at phone width, 4 December 2026, and fixed the next day. The booking grid's key drew its colours as small outlined squares that read as checkboxes: each is now a small cell like the grid's own, wider than tall, with what the cell shows inside | `tests/components/booking-dialogs.test.tsx` |
| B108 | Seen by hand on the customer screens at phone width, 4 December 2026, and fixed the next day. On a venue's page on a phone, a facility's *from RM…/hr* wrapped under its name when the details were long: the price now keeps the right of the first line and the details wrap beside it | `tests/components/dates-and-cards.test.tsx` |
| B109 | Seen by hand on the customer screens at phone width, 4 December 2026, and fixed the next day. Date fields are the browser's own and showed its order (*12/05/2026* in an English-US browser): every customer date field now writes the date chosen beside it in the site's language, with its year | `tests/components/dates-and-cards.test.tsx` |
| B110 | Seen by hand on the customer screens at phone width, 4 December 2026, and fixed the next day. The classes page's cards left much empty space on a phone (a wide time column, the price and *Enrol* at the left): the time column is narrower and the price and *Enrol* share the card's foot, the button at the right | `tests/components/dates-and-cards.test.tsx` |
| B111 | Found by the Play audit of 6 December 2026, and fixed the same day. The public list of leagues of teams (`publicTeamLeagues`, `/team-leagues`, `GET /api/team-leagues`) did not follow the venue rule every other public list follows (`listRule`), so leagues at private, unpublished, suspended or closed venues were listed; and a storefront with no venues listed every league instead of none. It follows the rule now, and lists nothing for a storefront with no venues | `tests/competition-lists.test.ts` (*B111*) |
| B112 | Found by the Play redesign's audit, 6 December 2026, and fixed the same day. A split refused a booking with a game (`splitBar`), but opening a game did not refuse a booking already split with friends, so one court could be paid towards twice over, by the split's friends and by the game's players. Opening a game now refuses it, `409 GAME_BOOKING_SPLIT` (*That booking is split with friends already, so it cannot also be an open game.*), and such a booking is not offered to open (`hostableBookings`, `src/lib/games.ts`) | `tests/games-play.test.ts` (*B112*) |
| B123 | Found while building the Play hub, 6 December 2026, and fixed the same day. On the hub the competition cards' names were second-level headings, as on the competition lists, so under the hub's own sections they read to a screen reader as sections beside them. A card now takes its heading level (`heading` on `CompetitionCardFrame` and the four cards): on the hub a tournament's or ladder's name is a third-level heading, a league's a fourth, under *Box leagues* or *Team leagues* | `src/components/competitions/shared.tsx`, `src/components/play/PlayDiscovery.tsx` | `tests/components/play-hub.test.tsx` |
| B121 | Fixed with the product redesign, 10 December 2026: Play counts open games by sport and by day in the database, leaving out games already started, and reads a few of the chosen sport's (or a fair share of each sport's) games, so a sport whose games all come after the 200th keeps its chip and shows its games | `tests/open-game-counts.test.ts` |
| B127 | Fixed with classes and coaching and search by venue, 11 December 2026. *Book a court to host* on `/games`, with no venue booked for that sport before, leads to court search with the wish to host (`/search?host=1`); search keeps it in its address and carries it on every time it offers, so the booking's confirmation leads on to hosting as it does from the venue last booked | `tests/components/games-screens.test.tsx`, `tests/components/search-by-venue.test.tsx`, `tests/components/booking-friction.test.tsx` |
| B128 | Fixed the same day: with an activity chosen, the front page's places to drop in are that activity's own, up to four (`dropInOffer` with `sport`), not those of the top four for all activities filtered | `tests/drop-in-offer.test.ts` (*B128*) |
| B133 | Fixed the same day: the booking sheet, the classes page's enrolment form and a coach's booking form take the page's one answer to who is signed in (`src/components/signed-in.ts`), the header's, rather than asking again | `tests/components/requests-on-load.test.tsx` (*B133*) |
| B135 | Fixed the same day: every venue sales page writes a fee in the site's one money format (`money`, a whole amount without decimals: *RM30*, but *RM19.90*): `/pricing`, the sales page's hero, the fee estimator and the go-live banner | `tests/for-venues-sales.test.tsx` (*B135*), `tests/components/go-live-offer.test.tsx` |
| B136 | Fixed the same day: a ladder's join form, for somebody who manages people, chooses nobody until asked and sends nothing until somebody is chosen, as tournament and box-league entry do (FAM-13); with only the account holder to enter, it asks nothing | `tests/components/ladder-player-page.test.tsx` (*B136*) |
| B137 | Found by the measurements after the product redesign, 10 December 2026, and fixed on 11 December 2026: the account page and the dashboard on a tablet shifted their layout above the 0.1 that counts as good, as their parts arrived. An account page section now keeps its place after its detail is drawn, until the detail reaches it or has stayed still for 1.5 s (`SETTLE_MS`), and the dashboard keeps *Today*'s place with a placeholder drawn as *Today* is while the day list's script arrives and the day is read (`TodayPlaceholder`). Measured on a local production build of `088fe51` with synthetic data, headless Chromium, unthrottled, three runs each, all alike (before → after): the account page 0.135 → 0.004 on a desktop; the dashboard 0.091 → 0.073 on a desktop and 0.110 → 0.084 on a 1,024 px tablet, the desk's 0.154 → 0.091; a venue's page 0.002, the front page 0. Not measured on a real phone or a slow network; what remains on the dashboard is the two-factor notice and the day's search row settling as it loads | `tests/components/account-hub.test.tsx` (*B137*), `tests/components/today-overview.test.tsx` (*B137*) |
| B138 | Fixed the same day: a box league's page heads a season with its days in words (`dateRange`, as the competition cards write them) | `tests/components/competition-matches.test.tsx` (*B138*) |
| S37 | Found by the product redesign audit and fixed the same day, 10 December 2026: a coach's emails for a new, cancelled or moved lesson no longer carry the booking code, which with the booker's number opened and cancelled the booking | `tests/coach-email-no-code.test.ts` |
| B132 | Fixed with the customer screens' move to the page's own dialogs, 11 December 2026: the family section asks for a reason to refuse a request to act for a child, and for a report's notes, in the page's own text dialog (`useAskText`), named by what it does; the reason stays optional and an empty report is still not sent. No customer screen calls the browser's `confirm()` or `prompt()` | `tests/components/guardian-requests.test.tsx`, `tests/no-native-dialogs-customer.test.ts` |
| B126 | Fixed while building the agenda, 11 December 2026: *Your competitions* on Play lists a team's place in a league of teams (a child's only while the account still acts for the child) and a pair's entry or place the account partners, marked *As partner* without the holder's name and with no challenge offered; the places, competitions, boxes and ladder standings are read in a fixed number of queries however many places there are (`tournamentsByIds`, `leaguesByIds`, `teamLeaguesByIds`, `placeStandings`), not each competition through its own function | `tests/play-dashboard.test.ts` (*lists a team in a league of teams and a pair's places … (B126)*: the reads counted, the same for one place of each kind as for several) |
| S39 | Found by the product redesign audit (OPS-17), and fixed on 11 December 2026: the three staff routes that look a booking up by its id (`waiver/sign`, `concessions/check`, `accounts/charge`) answer another venue's booking 404 *Booking not found.*, as for an unknown id (`denyBookingVenue`), writing and logging nothing, so a manager is no longer told the id exists elsewhere | `tests/booking-id-other-venue.test.ts`, `tests/accounts.test.ts` |
| B125 | Found by the product redesign, and fixed on 11 December 2026: the booking sheet's weekly series total, and how many weeks credit covers, are the server's quote for each week's own date (`GET /api/quote?weeks=N`, `quoteFor` per date, as `createBookingSeries` charges), not this week's price times the weeks; credit covers whole weeks in date order as the wallet pays them (`creditOverWeeks`) | `tests/series-quote.test.ts`, `tests/components/booking-sheet-safety.test.tsx` |
| B130 | Found by the product redesign, and fixed on 11 December 2026: a block refused over what is on the court names the classes and outages in its way as well as the bookings (`BLOCKED_IN_THE_WAY`, with `classes` and `outages`), and a partial block names the classes and outages it went around | `tests/block-over-booking.test.ts`, `tests/components/schedule-block-refusal.test.tsx` |
| B131 | Found by the product redesign, and fixed on 11 December 2026: every staff date field that records an entry shows its date in words beside it (`StaffDateWords`), across the dashboard's panels; the week picker on the price grid, which moves between weeks, is the one left as it is. Giving a held venue time asks its date in a date field in the page's own dialog, no longer as typed text | `tests/staff-date-words.test.ts`, `tests/components/ui-foundation.test.tsx` |
| S41 | Found while building the agenda, and fixed on 11 December 2026; the model settled the same day by the owner ([ADR 0102](../architecture/decisions/0102-a-childs-team-place-is-the-childs.md)). A child's place on a team is the child's; who may see and act for it is any account that acts for the child **now** (`ACTS_FOR`), whoever enrolled them, through one check, `TEAM_MEMBER_FOR` in `src/lib/participants.ts`, used by every read and action of a member or a child's guardian: its teams and a team's page and history (`myMembers`, `myTeams` in `src/lib/teams.ts`), *Your matches* and its calendar feed, team ratings, a league of teams' roster and lineups (`teamLeagueDetail`), the team's messages (`teamContext`, `candidateContexts`, `lockSeat`), the agenda, Play and past competitions; declaring for the child and taking them off. Every such account is emailed (`tellMember`, `actingAccounts`) and a private venue's list is checked against them. A guardian whose relationship is revoked or paused sees and does nothing as the child's from that moment, even the one who enrolled them (`acting_user_id` and `agreed_at` stay as the enrolment's record, with `team.joined`, `team.left` and `team.removed` in the child's history); another guardian, or one added later, carries on; nothing (no fee, payment or contract exists on a team) passes to anybody. A child nobody acts for stays on the team, marked *needs a guardian* to the captain and to staff on a league's roster, picked for nothing new (`TM_MEMBER_NO_GUARDIAN`), and kept by retention (`unusedParticipantsWhere`) and by their guardian's erasure (`eraseGuardian`) while on an active team. Erasing an enrolling guardian's account no longer takes a child off (`forgetTeamsOfUser`). A former guardian's export holds their own acts only (`teamsExport`: when they enrolled a child, the team as named then, when they agreed, when they took a child off), never the child's name, declared facts, later activity or current team, with nothing deleted. A captain gets no participant's id, and a captain whose own guardianship of a child is paused for review or was ended by staff sees that child as *a junior player* in the team, a league's and ladder's rosters and lineups, refusals and emails (`restrictedFrom`). **Decided on 11 December 2026** (owner decisions 5 to 7, ADR 0102's note): these protections are approved as the operating rule; a former guardian keeps their own historical acts and never the child's current information; a captain sees the minimum roster management needs (the child's name, whether facts were declared, the member's id their actions name; no participant id, date of birth, gender or guardian details), so refusals and a tournament entry's roster name a child only to the team's current captain and the child's guardians (`namesAsSeenBy`, `entryRosterAsSeenBy`); a child nobody acts for is a line in *Needs attention* (`childrenWithoutGuardian`), no new subsystem; and a captain's successor must accept (migration 0398). **Still for legal and child-safeguarding review** (the roadmap's row): whether these rules are lawful and sufficient, both retention periods, the former guardian's export, whether a remaining guardian should confirm the enrolling guardian's agreement, and which other restrictions should outrank a captain's sight | `tests/team-guardian-succession.test.ts`, `tests/former-guardian-teams.test.ts` (PGlite and PostgreSQL 19), `tests/captain-sees-minimum.test.ts`, `tests/team-no-guardian-attention.test.ts`, `tests/team-captaincy-accepted.test.ts` |
| S42 | Found while fixing S41, and fixed on 11 December 2026 ([ADR 0102](../architecture/decisions/0102-a-childs-team-place-is-the-childs.md)): an account's data export no longer lists a child it no longer acts for under the tournament entries, box-league places and ladder places it made for them. Each such entry is kept as the account's own act (`competitionEntriesExport` in `src/lib/privacy.ts`): which event, the venue, when it entered or joined, when it paid and, for a tournament, when it agreed as guardian; never the child's name as entered, declared date of birth, status, box, finish, rank or challenges. Entries for a child it still acts for, and its own, are listed whole, and nothing is deleted to keep the child out | `tests/former-guardian-entries-export.test.ts` |
| B118 | Decided by the owner and fixed on 11 December 2026 ([ADR 0102](../architecture/decisions/0102-a-childs-team-place-is-the-childs.md), point 8): a former member keeps their own historical participation and results, without current team-management permissions. A member who left or was taken off (or a guardian acting now for a child who was) reads the team's history for the days they were on it, results only (`teamHistory`, `former`), and the team's page shows them its name, sport and that history (`teamView`), no roster, messages or management; *Past competitions* lists the team-league and ladder seasons of a member who left or was taken off. The housekeeping no longer deletes their row: a year after leaving it clears what they declared for events and keeps the place, as the link their history needs (`teamHousekeeping`); its lifetime is in the legal review | `tests/teams.test.ts` (*B118*, and the housekeeping), `tests/past-competitions.test.ts` (*B118*) |
| B124 | Found while building safe retries, and fixed in two steps on 11 December 2026, the second as the owner decided ([ADR 0103](../architecture/decisions/0103-booking-attempts-linked-to-their-bookings.md)). A request that died after claiming a booking attempt's key answered *busy* until the two-day clean-up, and one that died after booking left its key *busy*, unreconciled, until the record was deleted, after which the key could book again. Now each booking is linked to its attempt (`booking_attempt_bookings`, migration 0394) in the transaction that makes it, under the claim token's fence (migration 0393, `lib/attempt-fence.ts`), and a retry reads what was made from those links: completed (answered, or finished with its answer lost: answered again, rebuilt from the links, a week not made named as skipped), processing (`ATTEMPT_BUSY`), failed (nothing stands: taken over and booked once, the first request booking nothing more), partial (`ATTEMPT_PARTIAL`: which bookings stand and which dates were not booked, never *done*) and unresolved (`ATTEMPT_UNRESOLVED`: every booking made, the steps after it not known to be done). Partial and unresolved attempts are finished by the app where each step is safe, otherwise flagged and told to the owners (`booking-attempts-stopped`) and the venue's managers by the scheduler or the retry (B150); as the owner decided the same day, answered and finished attempts are answered again for seven days, and a stopped one is kept until it is reconciled (then seven days more, and at least until the day after its last date); nothing is booked, charged or spent again under their key. The same key with other material choices is refused (`ATTEMPT_KEY_REUSED`). A key with a booking linked is no longer given back when the request fails after booking | `tests/booking-attempts.test.ts` (*a request that dies after claiming its key (B124)*), `tests/booking-attempt-recovery.test.ts` (every case: the link written with the booking or neither, the process killed after booking, the answer that cannot be stored, several servers, a weekly booking and several courts stopped part-way, a pass and credit already taken, the same key with other choices; *left to a person*; *the clean-up (B124: seven days to replay, a stopped one kept until reconciled)*), `tests/booking-attempts.test.ts` (*kept seven days (B124)*) |
| B140 | Fixed on 11 December 2026: the booking sheet's weekly button says what the weeks come to, each at its own date's price as the server quotes it (*Book 4 weeks · RM80 in all*), never the first week's price a week; while the weeks are being priced, or where a pass pays for them, it names the weeks alone | `tests/components/booking-sheet-safety.test.tsx` (*B140*) |
| B141 | Fixed on 11 December 2026, and its policy set by the owner the same day: a card's price depends on what was asked ([prices on a card](../features/discovery.md#prices-on-a-card)). The owner's decision, approved 11 December 2026: *"Approve From pricing on general venue discovery cards. Actual availability searches must reflect available prices."* With no date or time, a venue card says each activity's lowest configured rate as a starting price, always *From* in its own unit and in every language (*From RM12 a court-hour*, `startingPriceText`). A court search card, for a date and a time, says the lowest price among the times actually free for what was asked, each the server's price for that slot, length and people as `/api/quote` prices it (peak and off-peak), in the activity's unit and for the length asked (`lowestFree`, `slotPriceText`): a resource taken then is never its price, and the venue-wide price the search used to send (`activityPrice`) is gone. B141 was court-search pricing; classes and coaching were reviewed with it: a class card says the class's own configured fee for a place (on the front page now with its unit, *RM30 a person*), and a coaching card labels the coach's fee as theirs with the court or space said apart from it. Pricing rules and checkout's quote are unchanged | `tests/search-groups.test.ts` (*B141*: the cheapest court taken, the next one's price; peak; equal to the quote, by court and for any court), `tests/activity-prices.test.ts` (*B141*: units and lengths), `tests/components/search-by-venue.test.tsx` (*B141*), `tests/components/home-venues.test.tsx` (*B141*: *From* in all four languages), `tests/components/classes-coaching.test.tsx` |
| B142 | Fixed on 11 December 2026: the coaching list on *Classes and coaching* is paged, 60 at a time: `GET /api/coaches` says how many match (`total`) and where the next page starts (`next`, asked as `from=`), and *Show more coaches* adds the next page under those shown; the jump at the top counts every coach that matches. On the owner's decision, a venue may say what each coach prefers to teach, per activity (levels, ages, kinds of lesson, specialities, qualifications) and the languages they teach in (migration 0396, [what a coach teaches](../features/programmes.md#what-a-coach-teaches)): optional, shown on the coach's card only where said (never *all levels*), and never enforced, no lesson refused or coach assigned by it. The owner's second decision, approved 11 December 2026: *"Display optional coach qualifications as declared by the coach or venue. Do not introduce a qualification verification system or advanced qualification taxonomy. Support practical filters for teaching languages, levels and age groups using the existing structured information. Unknown information must remain unknown."* Done: qualifications shown as free text *as declared by the venue (not verified)*, since the venue's staff enter them (nothing is entered at the coach's own link), none where none were declared, with no verification or kinds of qualification, and a save holding an email address, a link or nine or more digits refused so that no contact or certificate number reaches customers; *Classes and coaching* and `GET /api/coaches` find coaches by language, level, age group (children up to 12, teens 13–17, adults 18+) and kind of lesson (one-to-one, two or three, groups), applied and counted in the database before the page is cut as B147's choices are, each value counted with the other choices; a level, ages and a kind of lesson chosen together must all be said of one activity, with an activity chosen or not (a coach of beginner badminton and advanced tennis is no coach of advanced badminton); a coach with nothing said is never found by one, the page says so, and *Clear these choices* lets go of them all ([finding coaching](../features/programmes.md#finding-coaching)). The languages a coach teaches in are any on the app's list of ISO codes (34, the app's four first; migration 0401 holds only the codes' shape), named in the reader's language and found by the same choice. Left as the decisions leave them: qualifications are set by the venue's staff only, specialities and qualifications are not choices, and the coaches' choices are not written back to the page's address | `tests/coach-finder.test.ts` (*B142*; *B147*: by language, level, ages and kind of lesson past the 500th and the 1,000th), `tests/coach-teaching.test.ts`, `tests/components/classes-coaching.test.tsx` (*B142*), `tests/components/coaches-choice.test.tsx` (*B142*) |
| B143 | Fixed on 11 December 2026: with no class to come but coaches to show, *Classes and coaching* says so for coaching (*No classes coming up, but the coaches below give lessons.*, for an activity chosen too), with *See the coaches*, in English, Malay, Chinese and Tamil; with neither, it still says no classes are coming | `tests/components/classes-coaching.test.tsx` (*B143*) |
| B144 | Fixed on 11 December 2026: a family's session carries its coach where it is a lesson (`FamilySession.coachName`), so a child's lesson the other guardian booked shows on the agenda as a lesson with its coach, as on the booker's own, and in the family's sessions as *Lesson with {coach} · {court}*. On the owner's decision, the coach's name as the venue shows it goes to every guardian who acts for the child now, whichever booked it; the guardianship is read at every access (revoked, paused or archived shows nothing, and a paused one shows again once confirmed), and the answer carries nothing of the other guardian's account, their other bookings (their own court or their own lesson with the same coach), the booking's code, price or payment, or the coach's contact details ([a family's sessions](../features/booking.md#a-familys-sessions)) | `tests/agenda-reads.test.ts` (*B144*, both: revoked, paused and archived each re-read), `tests/components/family-and-cant-come.test.tsx` (*B144*) |
| B98 | Found by the mobile audit of 25 November 2026, and fixed on 11 December 2026: *My Booking* was drawn in the browser, its booking shown only after the JavaScript and its request (about 4 s on the lab profile). It is now drawn on the server for each request (`src/app/my-booking/page.tsx`, `src/lib/my-booking-view.ts`): the booking where the request proves it may be shown, by the booking's own link or by the signed-in account whose booking it is, and the account's bookings for an account; anybody else gets the lookup by code and phone, the same for a booking that exists as for one that does not, nothing of the booking in the HTML. Never cached and sending no referrer (`Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`; [security](../architecture/security.md#response-headers)). The audit's other requests on load went before: the venue page's map loads Leaflet and its tiles only once it comes within a screen of being seen (`src/components/PinMap.tsx`); the dashboard asks the venue's waiting applications once for its two panels (`src/lib/shared-get.ts`); a venue's page reads its booking terms once for every form it opens (`useTermsMemo`, `src/components/BookingTermsNotice.tsx`); every page names the site's icon for the browser's tab (`/app-icon/192`), so no `/favicon.ico` is asked for. Measured on a build on 11 December 2026 (`scripts/mobile-audit.mjs --only perf --pages myBookingLink,myBookingSignedIn`, the lab phone profile, median of three): from its link and signed in, the booking is in the first paint at 1.3 s and the page answers a tap at 2.9 s (4.1 and 4.0 s in the audit), 321 kB of JavaScript sent (417), one request deep | `tests/my-booking-server.test.tsx`, `tests/components/requests-on-load.test.tsx` (*B98*), `tests/components/q8a-customer-flows.test.tsx`, `tests/site-icon.test.ts` |
| B97 | Asked on 11 December 2026 and measured the same day: on a touch screen every staff control is a 44 px target, and with a mouse the staff density (28 to 36 px) is kept. Where the primary pointer is coarse (`pointer-coarse`), a control drawn at a compact height of its own carries `STAFF_TAP` or `STAFF_TAP_ICON` (`src/components/ui/Button.tsx`); every other staff control takes 44 px from the dashboard's rule in `src/app/globals.css` (`data-staff-surface`); the help tip is drawn 44 px on touch, with an invisible 44 px target (`TAP_HALO`) for a hybrid's secondary touch screen; a receipt's link in a table, the site's footer links and the language buttons grow on touch too ([design system](../development/design-system.md#buttons)). Measured by `scripts/measure-staff-targets.mjs` on a build with synthetic data, twelve tabs and the walk-in sheet: on a phone (390 × 844) and tablets (1024 × 768, 820 × 1180) no control a person taps is under 44 px and no two targets overlap, *Skip to content* (drawn only on keyboard focus) aside; on a desktop with a mouse the heights are the same as before. A link inline in a line of text is left as it is (exempt in WCAG 2.5.8) | `tests/components/tap-targets.test.tsx`, `tests/measure-staff-targets.test.ts`, and the measurement ([design system](../development/design-system.md#buttons)) |
| B139 | Found while building the staff booking sheet, and fixed on 11 December 2026: `POST /api/bookings` knows the venue's own staff (a valid staff session, past two-factor, that reaches the venue booked) before it counts, and counts them per staff account (`staffBooking`, 300 an hour) and under a ceiling for the venue (`venueBooking`, 1,000 an hour), never by the address a counter shares; customers, nobody signed in, a forged or expired staff cookie and another venue's staff keep the 20 an hour per address, which staff bookings no longer use up ([security](../architecture/security.md#rate-limiting)). The owner confirmed the two staff numbers on 11 December 2026, to stay until actual usage shows a problem. Class enrolments, waiting-list and game requests still count per address (`booking`), as before | `tests/staff-booking-limits.test.ts` |
| B147 | Found while paging the coaching list, and fixed on 11 December 2026: `publicCoaches` read at most 500 coaches before the activity and area were chosen, so past 500 active coaches in reach the rest were neither listed nor counted. `findCoaches` (`src/lib/coach-finder.ts`) now applies every choice in the database (active, the venues customers may reach, a known activity, the distance, the day, the activity, the area) before it cuts a page of 60 in a fixed order with the coach's id last, and counts the total and each chip there; five reads however many coaches, the court's starting price (B148) among them ([finding coaching](../features/programmes.md#finding-coaching)) | `tests/coach-finder.test.ts` (*B147*: 1,200 coaches on PGlite and PostgreSQL) |
| B148 | Found while setting B141's policy, and fixed on 11 December 2026: a coaching card on *Classes and coaching* said the coach's fee and that the court or space is on top, but not what it costs, as `GET /api/coaches` carried no court price. Each coach now carries `court`, the venue's lowest configured rate for the activity (the one chosen, else the coach's first), worked out as the venue's card works it out (`activityPrices`) from one read of the page's venues' courts, and the card says it as a starting price beside the fee (*+ court or space: from RM15 a court-hour*); where the venue books no court or space for the activity, it says the court is on top at its own price ([prices on a card](../features/discovery.md#prices-on-a-card)) | `tests/coach-finder.test.ts` (*B148*), `tests/components/classes-coaching.test.tsx` (*B148*) |
| B146 | Fixed on 11 December 2026: marking an error fixed, the setup checklist's *details checked* and *dismiss*, and clearing a system alert show a refusal on the page, under what was refused, as well as saying it: one message, from `t.err`, is both the line shown and what `useAnnounce` says through the announcer, and the line is not a live region of its own, so it is said once ([announcing](../development/design-system.md#announcing)). No other staff screen announced a refusal without showing it | `tests/components/staff-announcements.test.tsx` (*a refusal shown as well as said (B146)*) |
| B145 | Found by the product redesign, and fixed on 11 December 2026: *Your matches*, Play's competition items and the calendar feed no longer read each competition with an open match of the account's through its own detail. Which matches are the account's stays `src/lib/my-sides.ts`'s one answer (box leagues' open matches now read there too, `openLeagueMatchesOf`, where each league was read one by one); what each card shows is read for those matches only, all competitions of a kind together: the other side by the competitions' own naming rules, made to name several events at once (`publicEntryNames` and `authorisedParticipantsOf` in `src/lib/public-names.ts`, which `namedForThePublic` and `authorisedParticipants` now use too; `publicLeagueNamesOf`; `shownPlayers`), a tournament's waiting reports (`openReportsOf`), a challenge's booking and court hold, and a reported result's day on the venue's clock (the zone read with the match, where it was kept for the life of the process). Each kind is read in a fixed number of queries (tournaments 12, box leagues 9, ladders 15, leagues of teams 10, for an account with that kind only) where before 50 competitions took 357 to 1,058; the lab measurement is in [the feature document](../features/tournaments.md#what-your-matches-reads-measured). The answer is checked against each competition's own detail for every account of a rich fixture (own, a child's, a pair partnered, an authorised full name, a former guardian) | `tests/my-matches-reads.test.ts` (PGlite and PostgreSQL 19), `tests/my-matches.test.ts`, `tests/agenda-reads.test.ts` |
| B149 | Found while batching the reads of *Your matches* (B145), and decided by the owner and fixed on 11 December 2026: a match between two sides one account answers for (a guardian's two children, or the account and a child of its own) is listed once, in every kind of competition, where a ladder challenge was listed once for each child and a tournament, box-league or team-league match for neither. It is listed for the side the account holds before one it partners, its own before a child's, else the first-named (in a league of teams, the team it captains), marked *Both sides yours*, with the other side in `alsoFor` and named in full where it is a child of the account's (`sidesOf`, `src/lib/my-matches.ts`); *Play* has it once, naming each child, and the agenda once with both, as before. Confirmation is unchanged: where the competition takes neither side's report or answer from that account, the match says the venue settles it (`venue`); a captain still reports for their own team and the other captain confirms. Each kind is still read in the same number of queries however many such matches; nobody else's view changed ([your matches](../features/tournaments.md#your-matches)). Two paths the fix found where one account can still settle such a match are B156 | `tests/my-matches-reads.test.ts` (*a match between two sides one account answers for (B149)*, and *reads a guardian's matches between their own two children (B149)*), `tests/components/competition-matches.test.tsx` (*B149*) |
| B115 | Found while building the competition cards, 6 December 2026, and fixed on 11 December 2026: the detail pages write every date in the visitor's language as the cards do (`cardDate`, `shortDate`): a tournament's days and hours (one line for a one-day event), its eligibility line (ages on, entries close), its share message, its matches and the live board's times, and a team league's season and match nights; the box league's season line already was | `tests/components/tournament-entry.test.tsx` (*writes every date on the page in the visitor's language, never as stored (B115)*, and *Entries close Sat, 28 Nov* on the eligibility line) |
| B116 | Fixed on 11 December 2026: a competition's status counts days in its venue's own time zone, as entering does. Each tournament, box league, team league and ladder carries its venue's zone (`venueZoneOf`); the cards, the detail pages and their descriptions use that venue's today (`venueToday`), and the lists' *entries open*, *close soon* and *places left* filters compare with each venue's own day in SQL (`venueDaySql`, `src/lib/zones.ts`). Display only, as before: entering still decides | `tests/competition-status.test.ts` (*the day a status is counted from: the venue's, in its own time zone (B116)*), `tests/competition-filters.test.tsx` (*status from the venue's own day (B116)*: the last day for entries in UTC and after midnight in Asia/Kuala_Lumpur, in the list, its filters and its cards) |
| B117 | Fixed on 11 December 2026: a tournament's page shows the status its card shows (`tournamentStatus`, so *Entries close soon*, *Full: waiting list open* and *In progress* too), offers *Enter* only while that status takes entries (entering itself still decides, `enterLocked`), and its WhatsApp message says entries are open only then (`tournamentShareText`); a team league's page likewise shows its card's status and offers entering only while it takes teams | `tests/components/tournament-entry.test.tsx` (*the page, its share message and its card say the same status, counted on the venue's day (B116, B117)*) |
| B113 | Decided by the owner and fixed on 11 December 2026: the venue-direct model is kept, and with no supported way to settle a share once the court is paid, a court already paid in full takes no shares through the app. A game with a share is refused on a booking paid in full (`GAME_COURT_PAID`); once a game's booking is paid in full, a share not yet started is refused before any payment is begun (`SHARE_COURT_PAID`, *The court is paid already, so this game takes no shares: you have nothing to pay for it.*), the share changes only to nothing, and the game's card, summary, the player's own game, the host's glance, *Your play* and its emails say shares are closed because the court is paid, in English, Malay, Chinese and Tamil; nothing tells a player to pay the host. A share already paid follows the owed-back rule ([open games](../features/matchmaking.md#hosting-and-joining)). On 11 December 2026 the owner kept this restriction on paid shares for bookings paid in full and deferred the more complicated settlement model ([roadmap](roadmap.md)) | `tests/games.test.ts`, `tests/play-dashboard.test.ts`, `tests/components/games-play.test.tsx`, `tests/components/games-screens.test.tsx` (each *B113*) |
| B114 | Decided by the owner and fixed on 11 December 2026: on a booking sold by the place (a resource with places), a game looks only for the places the booking holds beyond the host's own, each player taking one of them under the game's row lock; a booking of one place opens none (`GAME_ONE_PLACE`, and is not offered for hosting), more than it holds is refused (`GAME_PLACES_HELD`), the game is opened under the booking's row lock and the booking cannot give up places while it has a game. Such activities stay sports on `/games`, since such games can exist ([how many a game looks for](../features/matchmaking.md#how-many-a-game-looks-for)) | `tests/places-per-booking.test.ts` (*B114*) |
| B151 | Found while deciding B114, and decided by the owner and fixed on 11 December 2026: on a court priced per player (`perPlayer`), a game has at most the players the booking was priced for, the host included, so it looks for the rest (`gameSpotsOn`); a booking for the host alone opens none (`GAME_ONE_PLAYER`, and is not offered for hosting), more asked for on opening or resizing a game is refused (`GAME_PLAYERS_BOOKED`), and every place is taken under the game's row lock against the booking's players (`lockPlaces`), the card and list counting no more. Charges are never raised: nobody joining is added to or priced on the booking. A game opened before the rule with more keeps everybody already in it and takes nobody more while the booking's players are in; the remainder, fixed the same day: such a game is shown to its host under *Your games*, with *Set its places to n* where everybody in fits (`fitGameToBooking`, refused with `GAME_OVER_BOOKED` while more are in), and to the venue's staff in *Needs attention* (`overCapGames`), nobody removed and nothing charged; no change to a booking raises its players (the only one that changes them, taking people off, lowers them and is refused on a booking with a game), so no fresh quote is needed and the cap stays; a court booked whole is unchanged ([how many a game looks for](../features/matchmaking.md#how-many-a-game-looks-for)) | `tests/places-per-booking.test.ts` (*B151*), `tests/components/game-details-ui.test.tsx` (the host's note and the staff block) |
| B157 | Found by the acceptance scenario *Support AR* and fixed on 12 December 2026: in the platform owner's support queue (`src/components/admin/SupportQueue.tsx`), a reply emailed from the Open tab reloads that tab; if the owner opened *Waiting for them* before that reload answered, its late answer (no open cases) replaced the Waiting list, so the tab said one case and listed none. Only the latest read is shown now | `tests/components/support.test.tsx` (*the UAT Support AR race*) |
| B174 | Found while taking screenshots of the round's screens and fixed on 12 December 2026: on a phone, the games page (`/games`) of a customer with a court booked scrolled sideways, 519 pixels wide on a 390-pixel screen, because the *Host a game* form's booking picker took the width of its longest choice (venue, court, day and hour). The picker now shrinks to the screen (`src/app/games/GamesClient.tsx`) | `tests/uat/matchmaking.uat.ts` scenario A checks the page fits a phone's width before opening the game |
| B177 | Found by the release check of 12 December 2026 and fixed the same day: the private *Who owes you* list's `PUT` and `PATCH /api/my/who-owes/[bookingId]` answered a body that was JSON but not an object (`null`) with a 500, where every other handler answers 400. They now read the body with `readJsonObject` (`src/lib/api.ts`) | `tests/bad-bodies.test.ts` |
| B119 | Fixed on 11 December 2026: the groups a member is offered on `/games` (the roll call's group, *Invite a group* on a hosted game) are read by their own membership (`GET /api/groups?mine=1`, `myGroups`), never sifted from the first page of every public group, so an older group of theirs is offered however many newer public groups there are | `tests/community.test.ts`, `tests/components/roll-call-screens.test.tsx` (each *B119*, with 31 newer public groups) |
| B122 | Decided by the owner and fixed on 11 December 2026, changing D2: the sport Play and `/games` open on is each activity's own (games from the person's games and court bookings, tournaments from their entries, leagues and ladders from their places), then their play of every activity together, then the sport last chosen by hand, then all sports ([the sport Play and Games open on](../features/matchmaking.md#the-sport-play-and-games-open-on)) | `tests/sport-preference.test.ts`, `tests/components/play-hub.test.tsx` (each *B122*) |
| B95 | Found by the mobile audit of 25 November 2026: the staff dashboard was heavy on a tablet over mobile data (1,344 kB of JavaScript compressed, ready for a tap after about 10 s on the lab profile). Each tab other than the day list has loaded when opened since 10 December 2026 (`tests/dashboard-split.test.ts`); since 11 December 2026 the dashboard carries the staff dictionaries in English alone, and its Malay or Chinese comes as a chunk of its own when the dashboard is read in it (`src/lib/staff-i18n/deferred.ts`, `load.ts`), a staff screen waiting for it rather than being drawn in English first. The server's refusals are in one file for both languages, so either language's chunk brings both. Not measured again on a build | `tests/page-weight.test.ts` (*the staff dashboard's Malay and Chinese*), `tests/components/deferred-language.test.tsx` |
| B96 | Found by the mobile audit of 25 November 2026, and fixed on 11 December 2026: every customer page sent the English and Malay dictionaries together. Malay is now a file of its own (`src/lib/i18n-ms.ts`) fetched like Chinese and Tamil, only by a page in Malay, which waits for it before it hydrates; the server renders in Malay as before. Not measured again on a build | `tests/page-weight.test.ts` (*the Malay, Chinese and Tamil dictionaries*, *each main route's first load*), `tests/components/deferred-language.test.tsx` |
| B152 | Found while measuring B98, and fixed on 11 December 2026 as the owner decided (decision 4: remove phone numbers from booking request URLs, including the original booking lookup and extras endpoints, preserving existing authorisation and rate limiting). No request a customer's page makes carries the phone in its address: every read by code (`GET /api/bookings`, `/extras`, `/makeups`, `/withdraw`, `/absence`, `/move-place`, `/reschedule`, `/again`, `/renew`) sends it in the `X-Booking-Phone` header through one helper (`src/lib/booking-phone.ts`), a change in its body as before; the routes read it from that header only, so a `phone=` in the address is answered as no number. The same code-and-phone match, booking link, account and lookup limit apply; what they answer with a booking is `Cache-Control: private, no-store`; nothing logs the header ([security](../architecture/security.md#a-bookings-phone-never-in-an-address)). Staff routes that do the same are B153 | `tests/booking-phone.test.ts`, the routes' own tests (`tests/q8a-booking-flows.test.ts`, `tests/extras-after-booking.test.ts`, `tests/class-makeups.test.ts`, `tests/class-place-moves.test.ts`, `tests/absence-notices.test.ts`, `tests/series-renewal.test.ts`, `tests/reschedule.test.ts`), the pages' (`tests/components/add-extras.test.tsx`, `tests/components/q8a-customer-flows.test.tsx`, `tests/components/withdraw-people.test.tsx`, `tests/components/class-makeups.test.tsx`, `tests/components/class-place-moves.test.tsx`, `tests/components/family-and-cant-come.test.tsx`, `tests/components/series-renew.test.tsx`) |
| S40 | Found while updating the acceptance scenarios after the product redesign (10 December 2026), and fixed on 15 December 2026: a box league's emails to each side about a place (`tellPlace`: the venue's decision, a void or a clearance, a result reported, the season's start) named every place as entered, so the other family read a declared minor's full name. The account holding a place now reads its own places in full (both, where it acts for both sides) and every other place by the public rule; it is told only while it acts for the child; a partner reads all by the rule | `tests/public-names.test.ts` (*names the other family's child by the public rule in decisions*), `tests/my-matches-reads.test.ts` (S40 case); scenario *Competition S* in `tests/uat/round5.uat.ts` changed to match, not run |
| B153 | Found while fixing B152, 11 December 2026, and fixed on 15 December 2026 as the owner decided that day (customer phone numbers out of staff request addresses; D4 in the [refinement tracker](../audits/refinement-2026-12-15.md#owner-decisions)), in the same way as B152: the staff dashboard's counter customer lookup, participants by a guardian's number, a customer's note history, the personal data export and entry with no set time send the number in `X-Booking-Phone` (`withBookingPhone`), and taking a booker off a company account in the `DELETE` body; each route reads it from there only, so a `phone=` in the address is answered as no number. The export is fetched and saved from the answer (`DataRequestPanel`), not followed as a link, so the browser's history holds no number. Answers are `private, no-store`; staff scope, the lookup limit and the activity log are as before; the source scan covers staff pages too | `tests/booking-phone.test.ts` (*staff customer phone privacy*, the scan), `tests/counter-lookup.test.ts`, `tests/customer-notes.test.ts`, `tests/entries.test.ts`, `tests/participants.test.ts`, `tests/guardian-contact.test.ts`, `tests/travel-visits.test.ts`, `tests/components/data-request-panel.test.tsx`, `tests/components/counter-walk-in.test.tsx`, `tests/components/walk-in-sheet.test.tsx`, `tests/components/counter-guardian-picker.test.tsx`, `tests/components/travel-visits-desk.test.tsx`, `tests/components/waitlist-join.test.tsx` |
| B156 | Found while fixing B149, 11 December 2026, and fixed on 15 December 2026 as the owner decided that day (such challenges and forfeit reports are refused, not arranged by the venue; D2 in the [refinement tracker](../audits/refinement-2026-12-15.md#owner-decisions)): one account's act never decides a result with no answer from the other side. A ladder challenge between two places one account answers for (a guardian's two children, a captain of two teams) is refused (`LD_SHARED_ACCOUNT`) and not offered on the ladder page; one already made lapses on its last day without a forfeit, and a result reported on it never stands by itself (`ladderHousekeeping`), so the venue's staff decide it. Accepting a team's captaincy that would make one account captain two teams entered in a team league forming or being played is refused (`TL_CAPTAIN_TWICE`, `answerCaptainProposal`); where one account already captains both sides of a fixture it acts for neither (`sideOfCaptain`) and a report does not stand by itself (`teamLeagueHousekeeping`). Settled results are not changed | `tests/ladders.test.ts` (*a guardian acts*), `tests/my-matches-reads.test.ts` (B156 cases), `tests/team-captaincy-accepted.test.ts` |
| B159 | Found while building special hours for one date, 12 December 2026, and fixed on 15 December 2026: a court's own hours changed from a date, or its booking rules' hours, could make the evening before a court's special date run past its opening (or the special date's late hours past the next morning), so one moment was on two days for that court. Every hours edit (the usual hours, hours from a date, a court's own hours from a date, booking rules' hours, special hours saved or removed) now reads every court's special dates from today on before and after it, in its own serializable transaction, booked or not, and is refused, naming the court, where an evening would run past the next morning or further than it did (`guardHoursEdit` in `src/lib/outages.ts`, `specialHoursOverlaps` in `src/lib/date-hours.ts`); saving a venue's details without its hours checks none of it | `tests/date-hours.test.ts` (*hours edits must preserve special-date boundaries and outages*) |
| B160 | Found while building special hours for one date, 12 December 2026, and fixed on 15 December 2026 as the owner decided that day (newly opened hours stay closed for the outage rather than the hours change being refused; D3 in the [refinement tracker](../audits/refinement-2026-12-15.md#owner-decisions)): late hours (past midnight) opened on the last day of a court's outage after it was made (special hours, hours from a date, the usual hours) were not claimed by the outage and could be sold. The outage now takes the late hours an edit opens, in the edit's own transaction, as it takes them when the court is taken out (`claimNewOutageGaps` in `src/lib/outages.ts`); nothing is cancelled, since time opened only now holds nothing sold, and the edit is refused if anything else already holds it. Late hours an older outage was already missing stay on the repair worklist (`repairLateHours`) | `tests/date-hours.test.ts` (*gives late hours opened on an outage's last day to the outage*) |
| B166 | Found while building *Organise again*, 11 December 2026, and fixed on 15 December 2026: a weekly game opened from an old one now offers the same box, and the old game's players who came are invited, by the ordinary rules and limit, to its first game only; members of the group given each week's roll call get that roll call instead; later weeks copy no invitations, and a refused second try invites nobody (`POST /api/games/series` with `inviteFrom`, `invitePrevious`). The host is told how many were invited. `/games` lists a past hosted game for seven days, as before | `tests/organise-again.test.ts` (*B166*), `tests/components/game-details-ui.test.tsx` |
| B171 | Found while building day passes in search, 12 December 2026 (brief item 38), and fixed on 15 December 2026: search's *Walk in* card lists every day pass the venue sells online for the activity, cheapest first, each with how it is used and its own link; the front page's *Drop in* card names the one day pass, or, where there are several, how many and the lowest price, choosing none for the customer (a child's or a weekend's may be the cheapest); a link to one pass shows it first and marked on the venue page's passes, kept through signing in and adding a phone number; nothing is bought or reserved before *Buy* on the venue's page, which checks everything again | `tests/drop-in-offer.test.ts`, `tests/components/search-shape.test.tsx`, `tests/components/day-pass-discovery.test.tsx` |
| B175 | Found while building joining with a friend, 12 December 2026, and fixed on 15 December 2026 as the owner decided that day (explicit friend consent with the existing safeguarding; D1 in the [refinement tracker](../audits/refinement-2026-12-15.md#owner-decisions)): a declared adult who signs in with the address a declared adult's *Join with a friend* invitation was sent to and accepts it has agreed to that invitation, so the rule on who may be invited (played with, in a group, findable or invitable) is not asked of it; their findability and invitation settings are unchanged, and blocks, the game's rule on who may join, adults only and a child only within a group both belong to apply as before (`acceptGameInvitation`) | `tests/game-pairs.test.ts` |
| B176 | Found while building joining with a friend, 12 December 2026, and fixed on 15 December 2026: a friend's acceptance the rules refuse (not somebody the player may invite, blocked, the game's rule on who may join, a declined or removed player) now ends the invitation and passes the kept place on at once, under the game's lock, and the player is not told why; a missing phone check or a move being decided leaves it to try again. A game moved to another time moves a live friend's invitation to the new start, never past 24 hours from when it was sent, and never revives one that ran out, was withdrawn or used (`gameTimeChanged`) | `tests/game-pairs.test.ts` |
| B179 | Found by the Edge review and fixed on 15 December 2026: the Edge scheduler read a circuit back once, straight after commanding it, so an MQTT or Home Assistant device that reported its new state a moment later was a fault for the cycle. Each adapter now has bounded read-back settling (`readBackDelaysMs`: at most three waits of 100 ms to 5 s, 8 s in all; Home Assistant and MQTT 1 s and 2 s by default, the others none); before each later read the cycle's time bound and the manual override are checked again, an override switched on meanwhile ends it as an override, and the command is never sent again; the log names the command as submitted or acknowledged and the result as confirmed by device state or independent feedback, not confirmed or unknown (a fault) | `edge/tests/read-back.test.mjs` (slow device, late response, timeout, stale MQTT feedback, override during settling, the cycle's bound, isolation between circuits), through `tests/edge-package.test.ts` |
| B180 | Found by the Edge review and fixed on 15 December 2026: an Edge update interrupted between staging and recording left a release directory that blocked installing the same bundle again. Each release directory now keeps its signed manifest; a retry reuses a staged directory only if it matches that manifest exactly (files, sizes, SHA-256, ownership, no links or extras), says *already installed* if the state was recorded, and otherwise refuses naming the directory; the lock records its installer's process and boot, and `recover --no-installer-running` clears a dead lock and temporary files, never a release; `active-path` and `rollback` refuse a release changed on disk | `edge/tests/update-install.test.mjs` (killed at the lock, mid-staging, after staging, with the state's temporary file written and after recording; tampered, extra, missing, linked and writable files refused; recover refused while the installer lives; rollback to a changed release refused), through `tests/edge-package.test.ts` |
| B214 | Found on the staging walk of build `3cafbeb`, 15 December 2026, and fixed the same day: a friend's view of a booked group plan left out the venue's address, which the plan's document says it shows; the booked game now leads the page with venue, court, date, time, address and *How to get there* (the venue page's arrival details) | `tests/components/group-plan-panel.test.tsx`, `tests/group-plans.test.ts` |
| B215 | Found on the staging walk of build `3cafbeb`, 15 December 2026, and fixed the same day: after a restart on one of a plan's dates a single kept vote read *1 original votes*; the count is now a counted phrase in all four languages (*1 original vote*), as the plan's other counts are | `tests/components/group-plan-panel.test.tsx`, `tests/i18n.test.ts` |
| B223 | Found while making migration 0413's reconciliation auditable (the owner's decision D15), and fixed on 15 December 2026: where two codes of one name covered a branch, taking that branch off the code holding its name freed the name, though the other code still covering it was the one a customer typing it was given, so a third code could take the name there again. The name now passes, in the same statement, to the code the branch resolves it to (its own, then the oldest); migration 0506 gives back any name so freed, records every code 0413 set aside with its earlier uses at that branch, and staff see each beside the code (`setAsideNames`, `src/lib/promo-names.ts`). No code, branch, use or booking is changed | `tests/promo-name-reconciliation-migration.test.ts`, `tests/promo-set-aside.test.ts`, `tests/components/promo-set-aside.test.tsx` |
| B178 | Found in the access review, 15 December 2026, and fixed the same day as the owner decided (D10, [ADR 0105](../architecture/decisions/0105-door-admission-reversal-and-suspension-kinds.md)): a door's admission the person could not use is reversed by the venue's desk or a manager within 15 minutes, from the door events, with a reason from a list; exactly what it spent comes back once (a pass's entry, a day pass's day, a travel visit's day), the entry closes as `reversed` and stops counting, and it is refused where a later exit, pass or entry says the person was in; under the entry's row lock and a unique reversal, a repeat or a concurrent second gives nothing back again; logged | `tests/entry-reversals.test.ts` |
| B99 | Fixed on 14 December 2026: a taken or unavailable grid cell that cannot be queued for is named to a screen reader by its row, time and why it cannot be booked, the any-court row too, and a cell that can be queued for keeps its waiting-list action (`src/components/BookingBoard.tsx`) | `tests/components/booking-grid-access.test.tsx` |
| B221 | Found investigating the OpenStreetMap warning on staging's map, and fixed on 15 December 2026: a page that sends no referrer (My Booking, a group plan, a split, a check-in QR page, *My plans* and *Make it happen* by the header; sign-up, password reset and the invitations by a meta tag) keeps that policy for the document, so after moving on within the site (the menu's *List your venue*, a venue's page) the map's tiles were asked for with no `Referer`, which OpenStreetMap's usage policy asks browsers to send. Each tile now names its own policy, `strict-origin`: the site's origin and nothing else ([ADR 0114](../architecture/decisions/0114-map-tiles-from-one-configuration-with-an-origin-only-referrer.md)). Not confirmed as the cause of the staging warning | `tests/e2e/map-tiles.e2e.ts` (in Chromium with Leaflet: no referrer without the option, the origin only with it, after a meta tag and after a header), `tests/components/pin-map.test.tsx`, `tests/map-config.test.ts` |
| B222 | Found investigating the OpenStreetMap warning on staging's map, and fixed on 15 December 2026: the acceptance scenarios, the end-to-end tests and the audit and screenshot scripts opened pages with the map in fresh headless Chromium contexts, empty caches each time, and nothing stopped their tiles reaching OpenStreetMap's volunteer-run server, whose policy names headless bots among the traffic it blocks. Every context and page they open now answers tile requests with a local grey tile and lets none through (`scripts/lib/local-tiles.mjs`) | `tests/map-config.test.ts` (*browser suites and scripts answer the tiles themselves*: the stand-in, the wrapped browser, and every file that launches Chromium) |
| B190 | Found in the release check of 15 December 2026 (acceptance scenario *Participants A*), decided by the owner (D19) and fixed on 15 December 2026: a child's place the counter books on the number of exactly one of the child's live guardians records that relationship (`booking_participants.via_guardian_id`, migration 0475), and the booking is then on that guardian's account (`ACCOUNT_BOOKING`), with its door code, changes and cancellation, refunds going back the way it was paid; revoking, suspending or archiving the relationship takes it off. A shared phone alone gives nothing, and another guardian, or another adult with the same number, gets nothing ([ADR 0109](../architecture/decisions/0109-booking-recovery-and-guardian-access.md); what is left is B203) | `tests/booking-recovery.test.ts`, `tests/booking-access-migration.test.ts` |
| B183 | Found in the reporting review of 14 December 2026 and fixed on 15 December 2026 as the owner decided (D16, [ADR 0108](../architecture/decisions/0108-one-definition-per-report-term.md)): an unpaid hold still running is neither booked, owed, collected nor confirmed; the headline shows it apart (*held for payment now*) and the capacity account counts its slot as reserved; one run out counts with the holds let go, before the sweep reaches it, so the money reads the same during a hold and after (`standingBooking`, `runningHold`, `lapsedHold` in `src/lib/report-definitions.ts`) | `tests/report-definitions.test.ts` (*money: an unpaid hold is never booked, owed or collected*) |
| B184 | Found in the reporting review of 14 December 2026 and fixed on 15 December 2026: `competitionAttendanceReport`'s SQL is tested against a database, with entries and withdrawals, no-shows, cancelled and void fixtures, several competitions of each kind in and out of the period, and another venue's identical data left out | `tests/competition-report.test.ts` |
| B185 | Found in the reporting review of 14 December 2026 and fixed on 15 December 2026 as the owner decided (D16): in-use hours are clipped to each piece of floor's open hours (special hours and hours from a date included), so no court reads over 100%; a staff booking outside them is counted apart (*outside opening hours*); a class session's time, with or without enrolments, and a competition's court booking are programme capacity, neither sellable nor paid utilisation (`measureUse` in `src/lib/reports.ts`) | `tests/report-definitions.test.ts` (*capacity: every court-floor hour accounted for once*) |
| B186 | Found in the reporting review of 14 December 2026 and fixed on 15 December 2026: the *hours sold by time of day* chart, its busiest-hour line and its table label an hour past midnight *1:00 AM +1*, as the week grid does, with a note saying what *+1* means | `tests/components/report-answers.test.tsx` (*marks hours past midnight +1*, *the week grid past midnight*) |
| B227 | Found by the staging walk of 15 December 2026 and fixed the same day: the *Test accounts* card made its games, Nadia's request, the tournament and the box league once, at dates that then passed, so a walk a few days later found nothing to come. Every press now keeps them current: a fresh game for Hafiz and Siti where theirs has started or been cancelled (with Nadia's request to join his), a fresh tournament where the last has closed its entries, a fresh league where the last has started; while one is still to come nothing is made twice (`keepCurrent` in `src/lib/personas.ts`) | `tests/personas.test.ts` (*pressed again weeks later*, the clock moved on four weeks) |
| B228 | Found by the staging walk of 15 December 2026 and fixed the same day: on `/games`, a game that had started still offered *Accept*, *Decline* and *Stop the game*, which the server refuses, and was listed among the player's games to come or waiting. It now says *This game has started*, offers no answer, says a request left unanswered was not answered before the start, and is folded with the past games | `tests/components/games-screens.test.tsx` (*offers nothing the server would refuse on a game that has started*) |
| B229 | Found by the staging walk of 15 December 2026 and fixed the same day: the day list offered *No-show?* on a booking not yet started (the server refuses it), and its question named a menu that is not there (*Venues & staff → Cancellations*). It is offered from the booking's start, and the question names the tab as the account's menu shows it | `tests/components/bookings-tab.test.tsx` (*offers no-show only once the booking has started*, *names where strikes are counted*) |
| B230 | Found by the staging walk of 15 December 2026 and fixed the same day: dates were shown as ISO dates (`2026-12-29`) on the day list's empty day, the tournaments and leagues lists, staff promo codes, a team's invitations, history and fixtures, and the coach's private page and time off. They are in words through `longDate` (`src/lib/region.ts`) | `tests/components/staff-dates-in-words.test.tsx`, `tests/components/teams-ui.test.tsx`, `tests/coach-record.test.ts` |
| B231 | Found by the staging walk of 15 December 2026 and fixed the same day: an invitation to a team by email could only be opened from the email's link, so an invitee signed in on another device saw nothing waiting. It is now listed on the invitee's `/teams` page, for an account whose confirmed address is the one it went to, and accepted there by the same rules (both sides agree, a declared adult, a child only through a guardian's account) ([teams](../features/tournaments.md#teams)) | `tests/teams.test.ts` (*by email waits on the invitee's own teams page*, *list the invitations by email waiting for an account*), `tests/components/teams-ui.test.tsx` |
| B232, in part | Found by the staging walk of 15 December 2026 and fixed the same day, except the hydration errors still open ([above](#the-staging-walk-of-15-december-2026)): the organiser's group page logged a `409` from `GET /api/groups/:id/youth` on every load while youth messaging is off (now `200` with `enabled: false`; still `404` to anybody else, and changing anything still `409`); signed-out pages asked `/api/opponents` and `/api/my/people` and logged `401`s (they no longer ask); the search page drew a stored choice of who is taking part on its first drawing | `tests/youth-interim-safeguards.test.ts`, `tests/components/who-takes-part.test.tsx`, `tests/components/opponents.test.tsx` |
| B187 | Found in the UI review, 15 December 2026, and fixed the same day: a wide table or code sample that scrolled sideways in its box could not be reached from the keyboard and had no name. Every such box on the staff screens (and the two lists held to a height, the import preview and an access list), and every customer page's wide table (standings, a tournament's results, groups and brackets, rankings, the privacy notice's table, past bookings), is now a `ScrollRegion` (`src/components/ui/ScrollRegion.tsx`): while what it holds overflows, measured on every change of size, it is a keyboard stop (arrow keys scroll it) and a region named by the table's caption or heading, with the focus ring; while it fits it is neither; the table is left as it is ([design system](../development/design-system.md#tables-that-scroll)). Checked in jsdom with the sizes given (axe's ARIA rules included); axe's *scrollable-region-focusable* needs a browser's layout, so a run at 390 px is the release's | `tests/components/scroll-region.test.tsx`, `tests/accessibility-rules.test.ts` (*boxes that scroll*) |
| B188 | Found in the UI review, 15 December 2026, and fixed the same day as the owner decided (D18): a schedule cell that draws a count or a booking's code is named with it first, then court, time and state (*0/25 — Court 1, 3:00 PM, 0 of 25 places taken*), so a voice-control user saying what they see reaches it (WCAG 2.5.3), and OPS-13's context is kept; a sign (·, ½, ⛔, —) is not said ([blocking time](../features/venue-operations.md#blocking-time-on-the-court-schedule)). In English, Malay and Chinese; checked on the rendered schedule in jsdom by the word test axe's *label-content-name-mismatch* uses, axe's rule itself needing a browser | `tests/components/schedule-cell-names.test.tsx`, `tests/components/schedule-block-refusal.test.tsx` |
| B189 | Found in the UI review, 15 December 2026, and fixed the same day: small grey field labels on staff forms fell under 4.5:1 where they sat on a tinted panel. Every `label` and `legend` on the staff screens is in the muted ink (`text-fg-muted`, the existing role token), at least 6:1 on every pale ground the staff screens draw; no colour added ([design system](../development/design-system.md#forms)). Captions and hints in paragraphs and spans (`text-xs text-slate-500` outside a label) are unchanged, B219 | `tests/accessibility-rules.test.ts` (*field labels on staff screens*) |
| B192 | Found while building suspension kinds, 15 December 2026, and fixed the same day: the email customers get when a venue is suspended said passes, memberships and credit could not be used until it was back, which since [ADR 0105](../architecture/decisions/0105-door-admission-reversal-and-suspension-kinds.md) is true only under a security suspension. The email now says what the suspension's kind does: under a hold for an unpaid invoice or an administrative suspension, bookings, passes and memberships still let the customer in and only stored credit waits; under a security suspension nobody is let in at the doors or desk and passes, memberships and credit wait. A suspension made security after its customers were told is told again, once (`venues.suspension_told_kind`, migration 0515). The Malay, Chinese and Tamil wording is machine-assisted, not reviewed by a native speaker ([languages](#languages)) | `tests/venue-suspension-effects.test.ts` (*B192: the notice says what the suspension's kind does at the door*: each kind in all four languages, told again when made security) |
| B237 | Found following up the staging walk's no-show fix (B229), 15 December 2026, and fixed the same day: on the desk, the mark for one person a booking names cycled through *no-show* before the booking had started, and from *arrived* to *no-show*, both of which the server refuses (`markPlace`: not before the start, never for somebody checked in). Pressing a person now marks them arrived or clears what was recorded, and *no-show?* beside somebody not yet marked is offered only from the booking's start ([person by person](../features/venue-operations.md#check-in-and-live-crowd-levels)) | `tests/components/bookings-tab.test.tsx` (*who came, person by person*), `tests/participant-bookings.test.ts` (the server's refusals) |
| B238 | Found on the staging walk's follow-up, 15 December 2026, and fixed the same day: an invitation to a team shown in the app (B231) had no *Decline*, so it could only be left to run out. An invitation by email is declined on the invitee's `/teams` page or its invitation page, by that account only, never rate-limited, closed and recorded as declined by whom and when (migration 0516); a shared link is not declined ([teams](../features/tournaments.md#teams)) | `tests/teams.test.ts` (*by email is declined by the invitee alone*, *declines an invitation by email through the route*), `tests/components/teams-ui.test.tsx` (*declines an invitation waiting for the account*) |
| B212 | Found building sessions proposed between two players, 15 December 2026, and fixed the same day: simultaneous proposals and answers were raced on PGlite only, where one transaction runs at a time. They are also raced on PostgreSQL, each call on its own connection, held at the row lock it needs by another connection until every one is waiting, then let go together: two proposing to each other make one agreed proposal, six yeses at once one yes told once, a yes and a no at once one of them. Postgres-only (`skipIf` without `TEST_DATABASE_URL`, listed in `scripts/lib/expected-skips.mjs`), so the release check's PostgreSQL stage runs them | `tests/session-proposals.test.ts` (*at the same moment (B212)*) |
| B239 | Found by inspection while fixing B212, 15 December 2026, and fixed the same day: a person's proposal limits (five a day, three waiting) were counted before the transaction that inserts, so two proposals by one person at once, to two people, both passed on the same count (shown failing on PGlite and on PostgreSQL before the fix). They are counted again inside that serializable transaction, after the request's row lock ([ADR 0111](../architecture/decisions/0111-sessions-proposed-between-two-players.md)) | `tests/session-proposals.test.ts` (*lets one person's two proposals at once past the open limit only once*, and its PostgreSQL twin) |
| B241 | Found in the security review of 15 December 2026 and fixed the same day: the players shown for a request with proposals on, and each proposal, carried every reason's points and the total score to the browser (the page hands the player to a client component whole), and the points for being close are worked from the exact distance between the two points, so a stranger who set their own travel distance small could read how far away the other's point is to about a hundred metres from one page. The reasons now leave the server as the rule met and the band (`shownReasons`, `src/lib/session-proposals.ts`), on the page, on the proposal kept and in its view; the ranking keeps the points ([sessions proposed between two players](../features/matchmaking.md#sessions-proposed-between-two-players)). What moving one's own point still tells is S64 | `tests/session-proposals.test.ts` (*says how far apart only as a band*) |
| B242 | Found in the security review of 15 December 2026 and fixed the same day: MySenam Edge counted every `TypeError` from a snapshot as an unreachable MySenam, so a reply of 200 whose JSON was `null` (reading it throws a `TypeError` of its own) let the optional offline schedule switch lighting on, where [ADR 0107](../architecture/decisions/0107-edge-offline-holds-and-an-on-only-schedule.md) says a malformed reply uses nothing. Only Node's network failure (`fetch failed`), a timeout or a server error counts as unreachable now (`edge/src/core.mjs`, `snapshotFailure`) | `edge/tests/local-state.test.mjs` (*only a network failure, a timeout or a server error counts as unreachable*) |
| B243 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels), and fixed the same day: at the counter the six-digit counter code could not be checked. The desk's field was a form of its own inside the booking form, which the HTML parser drops, so pressing *Check code* (or Enter) sent the booking page itself and the code was never asked about; the component's test rendered it alone. It is a group now, Enter and the button check the code and go no further | `tests/components/counter-promo-code.test.tsx` (*inside the booking form, as on the counter's booking sheet…*; it fails on the earlier component) |
| B244 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels), and fixed the same day: on a phone the venue page in Malay was 24 pixels too wide, its facility price (*dari RM12 sejam bagi setiap gelanggang*) held on one line squeezing the details to a word a line. The price stays on one line from `sm` up and wraps within half the row on a phone | `tests/components/dates-and-cards.test.tsx` (*keep each price at the right…*) |
| B245 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels), and fixed the same day: the heart on a venue's page for somebody signed out was named *Log masuk untuk menyimpan …* in Malay beside the visible *Simpan*, so voice control could not reach it by what it shows (WCAG 2.5.3). Its Malay name starts with *Simpan* now, and each such pair is checked in every language | `tests/label-in-name.test.ts` |
| B246 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels), and fixed the same day: the court schedule's past hours wrote their count (*0/25*) in pale grey on a pale ground, 1.42:1, and being buttons they count. They are in the muted ink now, as the staff labels are (B189) | `src/components/admin/ScheduleTab.tsx`; the colour checked on the pale grounds by `tests/accessibility-rules.test.ts` |
| B254 | Found in the rendered review of 15 December 2026 (a production build, synthetic data, 1280 and 390 pixels), and fixed the same day: the printable self check-in poster's first step said to type the address *below*, which is above the steps; *above* now, in the four languages | the poster's phrases (`pst.step1`) |
| B255 | Found reconciling the ChatGPT draft stack, 16 December 2026 ([record](../audits/draft-reconciliation-2026-12-16.md#open-problems)), and fixed the same day, on the preview branch `claude/preview-stack` only: the front page's first load carried 380 kB of the application's own source against its budget of 365, the drafts' cards for a signed-in customer and their phrases. The four cards only a signed-in customer is shown (next session, what is still coming up, the session just played, saved discovery) are rendered on the server as before and their scripts fetched only when one is on the page: 350 kB, the budget not raised | `tests/page-weight.test.ts` |
| B168 | Found while building renewal reminders, 12 December 2026 (brief item 13), and fixed on 14 December 2026 (migration `0414_resumed_membership_billing.sql`): a renewal *not paid yet* was inferred two days after a term ended, so after a venue's suspension was lifted a renewing member could be told it was unpaid while Stripe's next charge was only later. A subscription resumed after a suspension keeps the provider's next billing date where it gives one (`resumed_at`, `next_billing_at`); before that date and the grace after it the renewal is not said to be unpaid, and the account shows the date, or says it is not confirmed where the provider gives none, sending no *not paid* reminder for that term ([where a renewal stands](../features/pricing.md#where-a-renewal-stands); `src/lib/membership-renewals.ts`). Resumes from before migration 0414 are not reconstructed; the member still cannot change their card in MySenam (there is no Stripe customer portal) and is sent to the venue; against Stripe itself not verified ([integrations](#integrations-awaiting-live-verification-or-a-partner)) | `tests/membership-renewal-reminders.test.ts` (*does not infer an unpaid renewal before the resumed billing date, or when that date is unknown (B168)*) |
| B164, in part | Found while building the next free time on venue cards, 12 December 2026, and fixed in part on 14 December 2026: a card said the earliest start court search offers, which spaces starts (an hour's booking on the hour), so a court free from 6:30 PM for an hour was said as *7:00 PM* though the venue's own board offers 6:30. The card now looks at each publicly bookable resource's own first start the board offers before choosing the venue's, the hours past midnight that end a late venue's business day among them, passing over a resource that needs a sign-off or a certification, and never offers a start on a business day already past, which checkout refuses; ordinary search keeps its cadence ([the next free time on a card](../features/discovery.md#the-next-free-time-on-a-card), `src/lib/next-free.ts`). What is left is B164 [above](#booking-and-availability-b) | `tests/next-free.test.ts` (the three *B164* tests: *finds a half-hour board start without changing ordinary search cadence*, *excludes restricted resources before picking the venue's earliest public start*, *does not offer a past business date that checkout cannot book*) |
| B181 | Found reviewing the guardrail tests, 15 December 2026, and fixed the same day ([ADR 0116](../architecture/decisions/0116-english-phrases-in-parts-imported-by-the-modules-that-say-them.md)): every customer page's first load carried the whole English customer dictionary (`src/lib/i18n.ts`, about 570 kB of source, 70% of the home page's own), phrases only the server says among them, and the budgets of six routes had been raised for it. The English is now in parts by page area (`src/lib/phrases/`), each imported by the client modules that say it; the browser's bundle carries `common.ts` and the parts a page's modules import, and the server's part in no language. Measured as the budget test measures, before and after: `/` 837 → 330 kB, `/venue/[id]` 1,268 → 889, `/my-booking` 1,057 → 559, `/login` 686 → 181, `/play` 823 → 353, `/classes` 1,029 → 531, `/tournaments/[id]` 963 → 500, `/admin` 1,923 → 1,444; every budget lowered to about a tenth above. Not yet measured in a build (B225, B226 remain) | `tests/phrase-parts.test.ts` (a client module names only phrases of `common.ts` and the parts it imports; the server's part reaches no browser bundle; each language's part has its English part's keys), `tests/page-weight.test.ts` (`ROUTES`, the budgets) |

#### Business-process audit, 6 November 2026

The [business-process audit](../audits/findings-register-2026-11-06.md) numbered its
findings by auditor and number (A1 to H13). Those are not the S, B and M numbers
above, which are never reused: they are cited here as *audit A1* and so on, and the
register holds each finding's evidence. Each fix has a decision record
([ADR 0053 to 0063](../architecture/decisions/)) and, where a migration was needed, a
number (0295 to 0311). The tests ran on PGlite and, for races and money, on Postgres,
by the fix workers; the lead's validation is in
[release records](../development/testing.md#release-records). A fix is not a live
check: where a row sends a message, takes money or calls a provider, its leg is still
`INTEGRATION_VERIFICATION_REQUIRED`. Rows say *in part* where something of the finding
is still open (see [the open items](#business-process-audit-6-november-2026-open-items)).

| Audit finding | Fixed by | Test |
| ------------- | -------- | ---- |
| audit A1 = H2 | One abandoned draft with a ladder stopped the daily retention run and every staff dashboard: the purge takes its deletion plan from the foreign keys, each business in its own savepoint, and skips and reports one it cannot delete; the dashboard's housekeeping is guarded (ADR 0057) | `tests/draft-purge.test.ts` |
| audit A2 | Staff found any customer on the platform by email or phone: on a marketplace they find only customers with a booking, credit, pass, membership, access-list entry or guardianship at their venues, throttled; linking is refused from a venue not yet live (ADR 0057) | `tests/customer-lookup.test.ts` |
| audit A3 | A manager invitation's link was readable by the front desk in the outbox while unsent or failed: every staff list masks account emails and any `token=` link (ADR 0057) | `tests/outbox-secrets.test.ts` |
| audit A5 = H8, in part | A venue could not close for good: an owner-run, venue-requested close-down stops every new sale from its start, keeps bookings up to the closing date, tells customers once, lists what the venue owes by type with counts and amounts, settles it with the existing cancel, void and refund paths, stops renewals and invoices at the closing date, and once marked closed shows a closed page and releases the erasure block (ADR 0093, migration 0385) | `tests/venue-close-down.test.ts`, `tests/membership-renewal-pause.test.ts`, `tests/components/close-down-panel.test.tsx`, `tests/components/venue-closing.test.tsx` |
| audit A4, in part | A suspended venue told only its staff: customers holding a booking, pass, membership or credit are told once; passes, memberships, credit and vouchers are not sold at a suspended venue; Stripe subscriptions are paused at the gateway, unverified (ADR 0063) | `tests/venue-suspension-effects.test.ts`, `tests/membership-renewal-pause.test.ts` |
| audit A6 = G12 | The owner's billing, grouping, approval and suspension actions and an API key's bookings left no log entry: they are logged, and marking an invoice paid or void needs a reason (ADR 0057) | `tests/owner-activity-log.test.ts`, `tests/staff-log-coverage.test.ts` |
| audit A7 | An overdue venue could be restored only by marking an invoice paid or void: the owner can give time with a reason, and lifting a payment hold means doing so (ADR 0063, migration 0311) | `tests/venue-suspension-effects.test.ts` |
| audit A8 | A business's managers could not see business-level staff changes: `staff_actions.business_id` (migration 0301) | `tests/business-activity-log.test.ts` |
| audit A9 | The front desk's permissions were a deny-list with nothing to classify a new route: every admin route is classified in one table that fails for an unlisted one; the outages `PATCH` and the two-factor reset moved to manager-only (ADR 0057) | `tests/admin-route-classes.test.ts` |
| audit A11 | An auto-approved branch ignored a suspended or held sibling: it needs another live, open branch and none suspended or held (ADR 0063) | `tests/venue-suspension-effects.test.ts`, `tests/branches.test.ts` |
| audit A12 | Venue sign-up said whether an email was a staff account: every address gets the same answer and an email (ADR 0057) | `tests/venue-signup-privacy.test.ts` |
| audit B1 = E9 = H3 | A closed day, rain-out and outage cancelled first and wrote the closure last: the closure is written first, nothing is offered for a closed day, a stray booking is swept (ADR 0053, migration 0295) | `tests/venue-closures-first.test.ts`, `tests/rain-out-closes-first.test.ts`, `tests/closure-races.test.ts` (Postgres) |
| audit B2 | A court could not be taken out from the afternoon after a morning booking was played: ended bookings and classes are never in the way | `tests/venue-closures-first.test.ts` |
| audit B3 | Credit or a pass could be taken for a booking cancelled a moment earlier: payment decides on the booking's status in its own transaction (ADR 0054) | `tests/payment-vs-cancellation.test.ts` (Postgres) |
| audit B4 | A weekly series was booked outside the hours in force on its later dates: each week is checked on its own date | `tests/series-dated-hours.test.ts` |
| audit B5 = E8 | A closure, rain-out or manual cancel refunded and cancelled classes that had already run; a past date was refused after everything was cancelled | `tests/venue-closures-first.test.ts`, `tests/rain-out-closes-first.test.ts` |
| audit B6, in part | One live offer per court and day blocked every other, and a claim never led to the next: court-time offers are per time and swept again (ADR 0060, migration 0306) | `tests/waitlist-offer-windows.test.ts`, `tests/waitlist-offer-races.test.ts` |
| audit B7 = E5 | An offer was made for a class that had started and ran past a session's start: capped at the start, none for a started class or under 5 minutes left | `tests/waitlist-offer-windows.test.ts` |
| audit B8 | The unpaid-bookings brake counted only the typed number: it counts the signed-in account too (ADR 0054) | `tests/unpaid-brake-account.test.ts` |
| audit B10 = C16 | A booking whose request died before its hold stayed confirmed, unpaid and unheld: the scheduler holds it or lets it go (ADR 0054, migration 0297) | `tests/booking-price-handshake.test.ts` |
| audit B13 | A waiting-list offer was a fixed 30 minutes and its lapse silent: a venue setting (default 30), told when it lapses by email (ADR 0060) | `tests/waitlist-offer-windows.test.ts` |
| audit B16 (deposit part) = C1 = H1 | A move to a cheaper time, a promo or a concession left a deposit above the price with nothing owed back: the excess is owed back on the deposit's payment with a credit note; friends' shares refuse the change (ADR 0054) | `tests/paid-within-price.test.ts` |
| audit C3, D20 | A refused promo still let credit settle at full price and no price check existed: `DISCOUNT_NOT_APPLIED` and `expectedTotal` / `PRICE_CHANGED` (ADR 0054) | `tests/booking-price-handshake.test.ts` |
| audit C4 | The booking form never showed that paying from credit failed: `walletErrorCode` and a sentence in four languages (ADR 0054); no rendering test | `tests/booking-price-handshake.test.ts` (the API half) |
| audit C5, in part | An issued company invoice drifted when a booking on it was rescheduled: the invoiced amount is kept; a cheaper move is a credit on the account (ADR 0061, migration 0307) | `tests/account-invoice-snapshot.test.ts` |
| audit C6 | Company credit notes were taken whole or not at all and an invoice could not be part-paid: credit is allocated part by part, invoices part-paid (ADR 0061) | `tests/account-credit-parts.test.ts` |
| audit C7 | An overdue company account could keep booking, unseen: shown in *Needs attention*, reminded weekly, and blocked after a venue's number of days where set (default off) (ADR 0061) | `tests/account-overdue.test.ts` |
| audit C8 = G4, G3, G5 | The report's *collected* and *outstanding* disagreed with the sales journal (adjustments, deposits, shares, pass-paid): one definition drawn from the journal's parts (ADR 0055) | `tests/report-reconciliation.test.ts` |
| audit C9 | The venue's liabilities in ringgit were not reported: stored credit, vouchers, deposits and shares held, hire deposits and refunds owed, provisional (ADR 0055) | `tests/report-venue-owes.test.ts` |
| audit C10 = E13 = H10 | Hire deposits were outside the cash-up and a kept amount defaulted to cash: the method is recorded when kit goes out, deposits and counted cash are in the cash-up (ADR 0061, migration 0308) | `tests/hire-cash-up.test.ts` |
| audit C11 = F4 = H4 | Counter fees were not owed back when a tournament was called off: `counter_fee_refunds_owed`, settled by staff with a credit note (ADR 0059, migration 0304) | `tests/competition-fixes.test.ts` |
| audit C17 = G11 | A customer's cancellation or confirmation message was lost with a request that died after the commit: owed in the same transaction and swept (ADR 0056, migration 0299) | `tests/notices-owed.test.ts` |
| audit D1 = H5 | Entries given back to an expired or voided pass were dead: an ended pass reopens for a venue-set grace (default 30 days); a pass cancelled with a refund is credited, not revived; a manager can extend a pass (ADR 0062, migration 0309) | `tests/pass-restore-and-validity.test.ts` |
| audit D2 | A double click on "no proof shown" charged the concession twice: decided once under the booking's lock; *Seen* is final | `tests/concession-check-once.test.ts` |
| audit D4 | A pass was judged on today, not the session's date: judged on the date played | `tests/pass-restore-and-validity.test.ts` |
| audit D5 | The review invitation was sent for bookings the link refused and the one invitation was spent: one predicate for both | `tests/reviews.test.ts` |
| audit D7 | Giving days back could run a membership into its next term: refused, saying how many days fit | `tests/membership-extension-and-renewing-suspension.test.ts` |
| audit D10, in part | A pass could not be extended: a manager can, with a reason | `tests/pass-restore-and-validity.test.ts` |
| audit D12 | An open-ended suspension of a renewing membership gave the member nothing for the charges: the days are given back when it is lifted; collection is not paused | `tests/membership-extension-and-renewing-suspension.test.ts` |
| audit E1 | A class called off raced an enrolment or a claim and left confirmed enrolments in a cancelled class: the roster is read under the class lock (ADR 0053) | `tests/closure-races.test.ts` (Postgres) |
| audit E2 | A number the venue refused kept its door code, check-in and bookings: the unattended ways in are refused and its bookings listed for a manager (ADR 0058, migration 0303) | `tests/safety-and-access.test.ts` |
| audit E3 | The sign-off or certification was not asked when an unstaffed slot was sold: asked at booking; an induction is told, not refused | `tests/safety-and-access.test.ts` |
| audit E4, in part | A sign-off, certification or induction taken back left the person's bookings unflagged: flagged, the customer told, the door withheld until staff decide | `tests/safety-and-access.test.ts` |
| audit E6 | Freed class places from a term cancel or a released hold were offered as court time: offered to the class's list (ADR 0060) | `tests/class-waitlist-closing.test.ts`, `tests/waitlist-offer-races.test.ts` |
| audit E7 | A customer's own check-in cleared a no-show, froze a class move and made a lesson count as held: a self or door check-in is recorded apart and is not verified attendance until staff confirm it (ADR 0058) | `tests/safety-and-access.test.ts` |
| audit E12 = H9 | A cancelled class left its waiting list waiting and told neither the list nor its coach: closed and told (ADR 0060) | `tests/class-waitlist-closing.test.ts` |
| audit E14 | A rain-out or closure skipped a booking with kit still out silently: it is named for the desk | `tests/venue-closures-first.test.ts`, `tests/rain-out-closes-first.test.ts` |
| audit F1 | Two draws at once made two brackets and a withdrawal could land inside a draw: the draw runs under the tournament's lock (ADR 0059) | `tests/tournament-draw-lock.test.ts` (Postgres) |
| audit F2 | An automatic suspension of an adult could not be reviewed as promised: the owner reads the reports, a 14-day review date, auto-lift under three reports, a review on request (ADR 0059, migration 0305); no legal right is promised | `tests/message-suspension-review.test.ts` |
| audit F3 | A lost court or closed day left drawn fixtures unannounced: shown, told once and postponable (ADR 0059) | `tests/competition-fixes.test.ts`, `tests/team-league-fixtures-lost.test.ts` |
| audit F5 | An entrant removed, disqualified or forfeited by staff was never told: told once, with the reason | `tests/competition-fixes.test.ts` |
| audit F7 | A tournament nobody drew took entries and fees after its first day: it stops, is closed by the scheduler and flagged | `tests/competition-fixes.test.ts` |
| audit F8, in part | A report of an adult message raised no alert: managers are told (no text) and the panel shows the age | `tests/message-suspension-review.test.ts` |
| audit F9 | A ladder challenge ignored for its window forfeited with no reminder: one reminder before | `tests/ladders.test.ts` |
| audit F10, in part | A walkover reported by a player stood after 24 hours' silence: the silent side is reminded 12 hours before and it is flagged for staff when it stood by silence | `tests/match-reports.test.ts` |
| audit G1 | A provider outage of 2.6 hours abandoned every waiting message: transient failures wait up to 7 days, staff resend everything that failed in a window (ADR 0056) | `tests/outbox-reliability.test.ts` |
| audit G2 | The sales-journal CSV wrote every credit note as text: numbers are written as numbers, text is still guarded (ADR 0055) | `tests/export-credit-note-numbers.test.ts` |
| audit G6 | Erasure and retention left the person in online payments, messages and webhook deliveries: reached, with a scan of every text column (ADR 0057) | `tests/erasure-scan.test.ts` |
| audit G7, G8, G9 | A reminder was keyed by code alone, a campaign queued ahead of confirmations and ignored withdrawn consent, and urgent news was written off by the daily limit: re-read as sent, campaigns last and consent-checked, one urgent list (ADR 0056) | `tests/outbox-reliability.test.ts` |
| audit G10 | One failing step before the drain stopped every message: each step is isolated | `tests/outbox-tick-isolation.test.ts` |
| audit G13 | The customer was never told a refund was made, failed or late: told once per change, by email (ADR 0056) | `tests/refund-notices.test.ts` |
| audit G14 | The platform's invoice to a venue was never sent: told on issue and before it is due (ADR 0056, migration 0300) | `tests/platform-invoice-notices.test.ts` |
| audit G15 | One venue's e-invoicing error stopped all, consolidation ran only on days 1 to 7, and a document not sent was never retried: isolated, retried with back-off, alerted; against the stand-in only (ADR 0055) | `tests/einvoice-resilience.test.ts` |
| audit G16, in part | The venue's liabilities had no ringgit and no vouchers: see audit C9 | `tests/report-venue-owes.test.ts` |
| audit H11 | A WhatsApp message sent again after a crash was charged twice: spent once per message | `tests/whatsapp-usage.test.ts` |
| audit A10 | Staff two-factor was off unless configured: on a production marketplace the owner, business managers and branch managers must enrol by default, front desk optional; `off` is refused and alerted; the cash-up page and `/api/admin/auth/me` no longer serve an account that has not enrolled (ADR 0064) | `tests/staff-two-factor-default.test.ts` |
| audit A13 | A removed manager's API keys and webhooks kept working: each credential is a person's or the venue's, a person's works only while its owner still manages the venue (checked in the query that authenticates every request); venue-owned ones survive and can be handed over or rotated; keys of a suspended venue read but do not write (ADR 0064, migration 0312) | `tests/credential-owners.test.ts` |
| audit A14 | Two-factor attempts were counted after the check, so 40 parallel wrong codes were all checked: counted atomically before the code is looked at, per account and address and per account, single-use tickets, limits that end by themselves (ADR 0064, migration 0313) | `tests/two-factor-attempts.test.ts` (Postgres included) |
| audit A15 | The draft purge deleted counter receipts and owed-back records of real money taken in a test booking: a draft holding any is kept (ADR 0064) | `tests/draft-purge.test.ts` |
| audit D24 | A customer note was overwritten or erased with no history: every write, change and erase is a row, read by the same venue check, in the data export, erased with the account (ADR 0064, migration 0314) | `tests/customer-notes.test.ts` |
| audit E2 | The desk could check in a refused number: the desk check-in, a lane given on arrival, `arrived` and a kit hand-over refuse it, with no override (ADR 0064, DEC-40) | `tests/safety-and-access.test.ts` |
| audit C19 (local checks) | A signed paid callback settled the page's amount whatever `paid_amount` said: state, collection, bill amount and `paid_amount` are checked, a short or mismatched payment is held, owed back and shown in "Payments to check", an excess is owed back, parallel callbacks settle once (ADR 0065, migration 0316). The live Billplz check is still pending | `tests/billplz-settlement.test.ts` (Postgres included) |
| audit C18 = H7 | A payment after a hold lapsed said "received, thank you" and told nobody: judged by the payer's `paid_at`, never revives the booking, owed back, listed, the payer told by email if the address is confirmed, the return page says so (ADR 0065, DEC-14) | `tests/billplz-settlement.test.ts` |
| audit G19 | A free hour for regulars could be granted twice by parallel runs: a unique place per venue, number and reward, one transaction per grant; past duplicates are kept and listed for review (ADR 0066, migration 0320) | `tests/loyalty-grant-once.test.ts`, `tests/loyalty-migration.test.ts` |
| audit G17 | A webhook that used all its attempts could not be listed or sent again: failed deliveries are listed per address (never the payload), a manager of the venue can send them again once (same event id, audited, 50 at a time), kept 30 days (ADR 0066, migration 0321) | `tests/webhook-failed-deliveries.test.ts` |
| audit G18 | A long backup and off-site upload in the scheduler tick delayed refunds, the outbox and the heartbeat: two units with their own leases, the long one bounded by `MYSENAM_LONG_JOB_MINUTES` with an owner alert (ADR 0066) | `tests/scheduler-units.test.ts` |
| audit B15 | The venue API's availability and booking calls did not release lapsed holds: they do (ADR 0066) | `tests/api-lapsed-holds.test.ts` |
| audit E17 | A hire enquiry reached only an email address: a needs-attention list with a nudge after two days, with or without an alert email (ADR 0066) | `tests/enquiries-attention.test.ts` |
| audit B16 = C12 = D15, in part | A paid booking moved to a cheaper time kept the price and said nothing first: the difference is shown before confirming and given back the way it was paid (card: refund; counter: owed-back task; credit: back to its pots; company invoice: credit note; pass: nothing), once, under the booking lock; refused when shares or a deposit make it unsafe (ADR 0067, migrations 0324, 0325, DEC-16) | `tests/move-cheaper.test.ts`, `tests/move-cheaper-stripe.test.ts`, `tests/move-cheaper-migration.test.ts` |
| audit B11 | A rescheduled booking lost the last-minute discount (and a never-discounted one could earn one): a marked booking is priced "as made" at the new time, a booking never earns one by moving, any change is shown first (ADR 0067, DEC-60) | `tests/move-cheaper.test.ts` |
| audit D3, in part | A kept amount could make an hour free when an unpaid booking moved: it never takes the time to nothing (ADR 0067) | `tests/move-cheaper.test.ts` |
| audit C5 (rest) | Staff moving an invoiced company booking dearer reported "not charged": refused clearly (no billing path is built); a cheaper move on a paid invoice credits the account (ADR 0067) | `tests/move-cheaper.test.ts`, `tests/account-invoice-snapshot.test.ts` |
| audit D16 | A pass-paid cancellation wrote a credit note with no original receipt: it writes none; the trail is the pass ledger and the log (ADR 0068) | `tests/pass-paid-cancel-trail.test.ts` |
| audit D17 | The customer report's "spent" counted price: it counts money paid, net of credit notes, and matches the journal (ADR 0068) | `tests/customer-spent.test.ts`, `tests/customer-report.test.ts` |
| audit C11, D1 | The day's payout list was bookings only and a counter-sold pass or membership refund was a credit note and a log line: one list of every counter payout, and a task for those refunds, settled once, with "a credit note is not money paid" said (ADR 0068, migration 0326) | `tests/counter-payouts-owed.test.ts`, `tests/components/money-owed-ui.test.tsx` |
| audit C10 | A hire deposit taken before migration 0308 could not be given a method until its return: staff state it once, beside the legacy marker (ADR 0068, migration 0327) | `tests/hire-deposit-method-stated.test.ts` |
| audit C6, in part | The customer's invoice page showed no part payments: it lists each amount received and the balance (ADR 0068) | `tests/invoice-part-payments.test.ts` |
| audit C13 (pinned) | Not changed: `tests/rounding-half-sen.test.ts` pins both roundings (ADR 0068) | `tests/rounding-half-sen.test.ts` |
| audit B9 = E10 | A class place enrolled online was never held for payment: held as courts are, never past the class start, released and offered to the list; a waiting-list claim and a direct enrolment follow one rule (ADR 0070, DEC-11) | `tests/class-pay-to-hold.test.ts` (Postgres included) |
| audit B6 (rest) | A class waiting list offered one place at a time though several were free: it offers every free place, each with its own window, under the class row lock (ADR 0070) | `tests/class-offers-several-places.test.ts` |
| audit B12 | Cancellation terms were read live at cancellation: the terms shown at booking govern that booking, written in its own transaction (ADR 0069, migration 0330, DEC-09) | `tests/booking-terms-snapshot.test.ts` |
| audit E18 | A customer who had checked in could still cancel on late terms: a customer's own or verified check-in sends a cancellation to staff (nothing forfeited), a shown code alone changes nothing, a cancelled booking's code is refused (ADR 0069, DEC-45) | `tests/cancel-after-access.test.ts` |
| audit B14 | Hours and policy edits checked, then wrote, against a concurrent booking: edits and bookings re-ask hours, closure and rules inside their own transaction (ADR 0069) | `tests/policy-edit-races.test.ts` (Postgres race tests) |
| audit D6 | Editing a membership tier changed the term members had paid for: a term keeps the benefits it was sold with (a snapshot and a plan version), renewals take the plan then, legacy terms are backfilled from the current tier and marked (ADR 0071, migrations 0337, 0338, DEC-34) | `tests/membership-term-benefits.test.ts`, `tests/membership-benefits-migration.test.ts` |
| audit D6 (rest), in part | A member was not told before an automatic renewal that the plan's benefits had changed, nor told of the renewal at all: one email before it renews with the date, the amount and what the next term gives, one more if the plan changes again, and the account page says the same (brief of 12 December 2026, item 13) | `tests/membership-renewal-reminders.test.ts`, `tests/components/customer-bits.test.tsx` |
| audit D18 | Passes were offered newest first, oldest first and soonest-to-end on different screens: one order, soonest to end (ADR 0071) | `tests/pass-use-order.test.ts` |
| audit D19 | A tier could price members above the member rate with no warning: confirmed first, and a member never pays above the public price (ADR 0071) | `tests/membership-plans-route.test.ts`, `tests/membership-term-benefits.test.ts` |
| audit D22 | Cancelling a membership gave back all of it or nothing: the manager chooses nothing, its unused whole months (price × months not begun ÷ months sold, rounded down to the sen, never past what was paid less refunded) or all of it, shown first, on a credit note, owed back at the counter or on its online payment (the team's decision of 23 November 2026 on DEC-36, migration 0376; [pricing](../features/pricing.md#cancelling-a-membership)) | `tests/membership-cancel-refund.test.ts`, `tests/components/membership-cancel.test.tsx` |
| audit F6 | A host's no-show mark was silent, irreversible and platform-wide: the player is told and can answer, a manager reviews, the host can take it back, it counts at its venue unless the owner decides otherwise with a written reason (ADR 0072, migration 0341, DEC-50) | `tests/no-show-marks.test.ts`, `tests/no-show-marks-migration.test.ts` |
| audit E16 | Coach alerts were lost for older lessons and payouts counted future lessons as held: every future lesson is told once, coaches without an email are on the list, payouts keep scheduled apart from held (ADR 0072) | `tests/coach-untold-and-payouts.test.ts` |
| audit D11, G16, in part | Nothing told staff or customers of an ending pass or membership or a strike: needs-attention lines and one email each (ADR 0072) | `tests/standing-notices.test.ts` |
| audit C2, in part | Not resolved: the memo, the enabling guard and the test that pins RM100 plus RM30 as RM130 (pending the adviser) are in (ADR 0065) | `tests/einvoice-stored-credit.test.ts` |
| audit review of sign-up and reset: reset link for an erased account | A reset link for an erased or removed account (customer and staff) claimed the token and raised a foreign-key error (a 500), and a link mailed before an erasure stayed live: refused as invalid | `tests/auth-review.test.ts` |
| audit review of sign-up and reset: asking for links | The only limit on asking for reset links was per IP and address pair, so one IP could ask for links for any number of accounts: 30 an hour per client address, customer and staff | `tests/auth-review.test.ts` |
| audit review of sign-up and reset: change password | Changing a password while signed in left earlier reset links alive for 30 minutes: they are voided | `tests/auth-review.test.ts` |
| audit review of sign-up and reset: phone codes | Phone code tries were counted after the check, so twelve parallel guesses passed the cap of five: counted in the checking statement | `tests/auth-review.test.ts` |
| final operational hardening: security mail and the daily limit | A reset or sign-up link silently vanished (written `abandoned`, the link forgotten) after eight ordinary messages to an address, while the page said *check your email*: sign-up, reset, the existing-account and two-factor-reset notices are now security mail (`auth_email`), counted apart with their own allowance, a 60-second cooldown, one link in flight, a retry that outlasts the link, a link that ran out dropped with an alert, and an operator alert past the allowance (ADR 0073, migrations 0343, 0344) | `tests/auth-mail-allowance.test.ts` (Postgres included), `tests/password-reset.test.ts`, `tests/registration.test.ts` |
| final operational hardening: production without working email | A production marketplace started without a provider (or with `MYSENAM_SEND=log`) and answered *check your email* to every sign-up and reset: one validator (`src/lib/email-config.ts`: not configured, invalid, contradictory, missing sender, log only, configured but unverified, delivery verified) now makes those requests refuse with a plain *temporarily unavailable* and alerts the owner; the health view shows state, last-hour counts, backlog age and what was given up; `email:failing` and `email:backlog` alerts (ADR 0073) | `tests/email-config.test.ts` |
| cross-domain tests: counter hand-backs | `counter_payouts.booking_id` was unique, so a second hand-back for one booking (a second cheaper move, an outage share, a cancellation after a move) threw: the booking stayed confirmed and the sum stayed owed, unsettleable in the app. No money was lost. Migration 0342 (ADR 0068, addendum) | `tests/counter-payouts-many.test.ts` (Postgres included) |
| cross-domain tests: moving into unstaffed hours | Moving a booking into hours the door is the way in skipped the sign-off check a new booking asks (the customer was refused at the door with money taken): a move asks it, and a move past a certification's last day is refused (ADR 0058) | `tests/cross-domain-safety.test.ts` |
| cross-domain tests: fixtures and matches on a closed day | A league fixture or tournament match could be moved onto a day the venue had closed: refused | `tests/cross-domain-closures.test.ts` |
| cross-domain tests: a booking racing a fixture move | A booking racing a league fixture move made `postponeLeagueDay` throw halfway: a refusal (`TL_NO_COURT`) | `tests/cross-domain-closures.test.ts` (Postgres) |
| final operational hardening: customer cancels a counter-paid booking | A customer's cancellation or withdrawal of a booking paid at the counter wrote a credit note but no refund task, on every customer path (single, series week, class place, account closure, place withdrawal, deposit remainder, cheaper move then cancel): nobody was told to hand money back. It now writes a task on the owed-back list (causes `customer_cancelled`, `place_withdrawn`), the amount from the terms the booking was sold on, settled once by a named staff member with the method recorded (an agreed alternative allowed), and the customer is told the venue will return it at the counter (ADR 0074, migrations 0346, 0347) | `tests/customer-cancel-counter-owed.test.ts` (Postgres included), `tests/customer-cancel-counter-owed-migration.test.ts`, `tests/components/owed-customer-cancel.test.tsx` |
| pilot activation: cash-up across days | The credit note of a customer's cancellation lowered the till on the day it was written, under the original method, whatever was handed over, when or how (wrong for a later payout, for an agreed alternative method and for a refund settled as stored credit): expected per till is now received less refunds actually handed back, by the day and method of the payout; refunds still owed show apart on the cash-up screen, route and printout; the credit note is not re-dated and the sales journal is unchanged (ADR 0075) | `tests/cash-up-refunds-across-days.test.ts` (Postgres included), `tests/components/cash-up-refunds.test.tsx` |
| pilot activation: disk space | Nothing watched the disk of the machine holding the data, backups and uploads (an AI-VM run crashed at 99%): the scheduler raises `disk:warn`, `disk:critical`, `disk:full` owner alerts at configurable percentages (80, 90, 95), the system view reports the disk, a backup or an encrypted off-site copy refuses to start at the block percentage (alert `backup:no-space`, never a false success) and bookings and payments are never blocked; the verification runner reads the same percentages (`MYSENAM_DISK_*`) | `tests/disk-health.test.ts` |
| pilot completion: scheduler heartbeat, payment mismatches, counter refunds | The owner's *System health* always shows a Scheduler line (healthy, stale, no heartbeat yet, starting, off, last failure); a newly held or mismatched payment raises one owner alert per payment (`payment:check:<id>`, venue and bill id, no customer detail, cleared when checked, capped to one line a day per venue after five); counter refunds owed show as a *Needs attention* line (overdue after 2 days) and one message a day per venue to its managers from 09:00 venue time; a message never settles a refund (ADR 0076) | `tests/operator-visibility.test.ts`, `tests/operator-visibility-ui.test.tsx` |
| pilot completion: a staff withdrawal at the counter | A person taken off a counter-paid booking by staff at the counter was in no member of staff's own cash-up (the route did not act as the member of staff) and not in the list of money handed back, so a desk's own drawer count was short by the refund: the route acts as the member of staff and the withdrawal writes its payout in the same transaction, in the method the booking was paid with (ADR 0077) | `tests/staff-withdrawal-cash-up.test.ts` (Postgres included) |
| housekeeping: cancellations from before money owed back was written down | Customer cancellations (and customer or API withdrawals) of counter-paid bookings from before migration 0346 had a credit note and nothing else, could only be listed read-only, and a late hand-back could not be entered without rewriting the cancellation's (possibly counted) day: a manager now reviews each credit note with its evidence and records it once, as handed back earlier (no cash movement), handed back now (today's payout, counted only in today's cash-up) or part of each, with any remainder and its reason; no counted day, credit note or sales journal changes (ADR 0078, migration 0348) | `tests/historical-counter-refunds.test.ts` (Postgres included), `tests/historical-counter-refunds-migration.test.ts`, `tests/components/historical-refunds.test.tsx` |
| historical records: a note in migration 0346's own second | A credit note's time is kept to the second and the migration's to the microsecond, so a cancellation written in the second migration 0346 was applied was listed as a pre-0346 cancellation to review (found by a release run, when a test's note fell in that second; on a real install the migration ran long before any booking): both the review list and `scripts/reconcile-counter-cancellations.sql` now compare at the second | `tests/historical-counter-refunds.test.ts` (Postgres included) |
| housekeeping: the owners and email health | The daily counter-refund message reached only a venue's managers, and the email numbers had no screen: the platform owners get one daily summary (venues' obligations apart from what needs the platform, no customer details, once a day under a dedupe key) and *System health* has a read-only Email section (queued, accepted by provider, failed, abandoned, delivery verified apart; secrets and addresses never shown); mail is no longer queued to a blank address (ADR 0079) | `tests/owner-refund-digest.test.ts` (Postgres included), `tests/email-health-owner.test.ts`, `tests/email-health-panel.test.tsx` |
| deploy kit: settings and Windows line endings | `setup.sh` wrote a settings file with no SES, signing-key or erasure-ledger lines and old key-file names, so an operator added them by hand; and a kit copied from a Windows clone stopped at once with `set: pipefail: invalid option name`: the settings file now has every launch setting, commented out with what it is for, `/etc/mysenam/keys` is created, and `.gitattributes` keeps Linux line endings on every checkout ([kit](../../deploy/digitalocean/README.md)) | Rendered and checked by hand (`bash -n`, the template printed with sample values); `npm run docs:check` |
| production install: made-up starter venues | A fresh Malaysian install created four made-up venues (with real-looking addresses and phone numbers) whatever it was, so the first production install showed them publicly and they could be booked: they are now created only in development, the tests and a synthetic-data install, or with `MYSENAM_STARTER_VENUES=on`; an install started before this keeps them until they are suspended ([kit](../../deploy/digitalocean/README.md)) | `tests/starter-venues.test.ts` (Postgres included) |
| home page: choosing an area | Choosing an area or a *Must have* filter below the venue list jumped the page back to the top, and the activity buttons above reordered for that area, so the search box moved under the customer's finger: the page keeps its place and the buttons keep their order ([activities](../features/activities.md#search-and-discovery)) | No test renders the home page: the change is two settings on its links (`scroll={false}`) and the buttons read without the area; covered by `npm run build` and the acceptance scenarios that open the home page, not by a test of its own |
| venue sign-up: the map | The form looked the typed address up and only moved the map there; the applicant then had to find their entrance and tap it, and *use my location* left the address empty: the typed address now puts the pin there (and moves it again when the address changes, until they move it themselves), and the phone's location fills an empty address in with what the map calls the place ([marketplace](../product/marketplace.md)) | `tests/components/pin-picker.test.tsx`, `tests/applications.test.ts` |
| for venues: *Show how it fits* | The answer reloaded the page at the top of the long picker, so on a desktop nothing visible changed and the explanation was out of sight below it: the answer now opens at a highlighted *You chose…* box above the explanation, with *Change your choice* back up to the picker, and still needs no script ([venue guide](../features/venue-guide.md#the-public-guide)) | `tests/guide-public-pages.test.tsx`, `tests/components/fit-guide.test.tsx`; checked once in Chromium at 1366×768 against the development server |
| customer friction review, 20 November 2026 | Found by reading every customer journey: search and the venue page forgot their choices on Back or refresh; signing in from the header, a game, a private venue or a password reset lost the page; the booking form's Book button sat at the end of a long sheet on a phone; the booking grid sat under the venue's other offers; confirmations and the payment return page stopped at a code; several forms ignored what the account knew; an empty search offered no next step; ending a weekly game acted on one tap. Each is fixed as its feature document says ([booking](../features/booking.md#on-the-venue-page), [discovery](../features/discovery.md), [programmes](../features/programmes.md#finding-a-class), [matchmaking](../features/matchmaking.md), [payments](../features/payments-and-credit.md)). Left: the header's *Sign in* hands on the page's query as it was when the path last changed; a whole term's calendar entry covers the session chosen | `tests/components/booking-friction.test.tsx`, `tests/venue-page-order.test.ts`, `tests/components/customer-friction.test.tsx`, `tests/payment-return-friction.test.tsx`, `tests/sign-in-carries-on.test.ts`, `tests/components/sign-in-next.test.tsx`, `tests/components/contact-prefill.test.tsx` |
| lessons at a venue with a waiver | The lesson form sent no waiver answer and had no box, while the booking route refuses an unagreed lesson as it does a court: at a venue with a waiver, no lesson could be booked online. The form now asks for the waiver like the court form, and sends somebody with no number to add one and back ([ADR 0085](../architecture/decisions/0085-a-waiver-is-asked-once-and-of-lessons-too.md)) | `tests/components/coach-booking-assign.test.tsx` (it failed without the box) |
| waivers: asked again of those who agreed | The waiver's box was required on every booking and enrolment, also of a signed-in customer who had agreed, and self check-in showed its box even with no waiver: the box is now shown only to somebody the venue cannot say has agreed (a signed-in account with a proved number, for itself and the people it manages) ([ADR 0085](../architecture/decisions/0085-a-waiver-is-asked-once-and-of-lessons-too.md)) | `tests/waiver-agreed.test.ts`, `tests/entries.test.ts` |
| dashboard: the tab bar moving | The panels that load just after signing in (the setup checklist, a draft's banner, test bookings, approvals) sat above the tab bar and moved it down as they arrived, so a tab clicked in that moment could be missed, by a person as by a scenario (the full acceptance run on `034a5f3` lost *Tournament 5*'s click on *Tournaments*): the tabs now come first, under the dashboard's heading, and a panel arriving late moves only what is under them | `tests/components/desk-sees-what-it-may.test.tsx` (the tabs before a draft's go-live banner; it failed on the old order) |
| venue guide: a step marked reviewed | When the setup's first read of its plan was slow, a step marked *I have reviewed this* meanwhile showed as reviewed and then went back to *To review* when the older read arrived (the server kept the review; the screen was stale until the next read): a read that comes back after a newer answer was shown is now thrown away (`SetupPlanView`) ([venue guide](../features/venue-guide.md)) | `tests/components/guide-tab.test.tsx` (the first read held until after the review; it failed before the fix); found by the release runs on `622b34b` and `c9074111` |
| the row of days | The venue's grid, search, *Find a game* and classes had three styles of day row; on a wide screen the pills wrapped into two rows, each repeated the month, the weekend did not stand out, and a day with nothing on looked like any other: one date strip on all four, one row, weekday over number, the weekend in bold (the venue's own weekend on its grid), each day's count on games and classes ([ADR 0083](../architecture/decisions/0083-one-date-strip-with-each-days-count.md)) | `tests/components/date-strip.test.tsx`, `tests/class-filters.test.ts`, `tests/matchmaking.test.ts` |
| classes page: its choices | The sport buttons were every activity any venue had a court for, so most led to *No upcoming classes*, and there was no day, area or distance choice: the page offers only the choices that lead to a class, each with how many, by activity, day, area and distance, and the navigation offers *Classes* only while one is coming up ([ADR 0082](../architecture/decisions/0082-the-classes-page-offers-only-choices-that-lead-to-a-class.md)) | `tests/class-filters.test.ts`, `tests/components/empty-state.test.tsx`, `tests/components/site-nav.test.tsx` |
| text in faint grey | Text written in `slate-400` (2.6:1 on white, under the 4.5:1 WCAG AA asks) in 136 places: it is `slate-500` (4.8:1) everywhere, and the stylesheet's brand tokens set the faintest text allowed ([ADR 0081](../architecture/decisions/0081-the-brand-sky-blue-and-volt-lime-from-one-set-of-tokens.md)) | `tests/brand-tokens.test.ts` (no source file writes `text-slate-400`; every token pair meets its contrast) |
| booking grid: the time picked | The time a customer picked differed from a free one only by colour and was not announced as picked: it is lime with a tick and an ink ring and says it is pressed (`aria-pressed`), a taken time is hatched, and the legend shows each ([ADR 0081](../architecture/decisions/0081-the-brand-sky-blue-and-volt-lime-from-one-set-of-tokens.md)) | `tests/components/booking-board.test.tsx` (pressed, ticked and ringed; a taken hour hatched); seen in Chromium against the development server |
| Find a game and Find a court: dates and the activity box | On a phone the sideways row of dates clipped each day's outline at its edges and stopped on a half-cut day; on a wide screen *Find a game*'s days ran off the box, and *Find a court*'s *What do you want to do?* ran into its box: the days wrap where there is room and fade at the edge on a phone, and the box sits under its label | Checked by screenshots at phone and desktop width on a local build (no test of its own: layout only) |

### Resolved limitations without a number

Limitations recorded as prose rather than as numbered defects, and how each
was resolved. Kept so the register shows what changed, not only what is left.

| Limitation | Resolved by | Evidence |
| ---------- | ----------- | -------- |
| Fill My Empty Courts read hours on the hour and one-hour bookings only, priced an hour by the board's columns without a booking's fees or minimum charge, and made a code good for as many bookings as courts were free whatever the venue wanted | Rebuilt for the owner's direction D6 ([ADR 0113](../architecture/decisions/0113-fill-my-empty-courts-by-unused-court-hours.md)): unused court-hours from what may still be booked, courts sharing a space counted once; the offer's length from the courts' rules; priced as the quote prices it; uses up to the courts free and the venue's own limit; rechecked when approved and when used | `tests/court-fill.test.ts`, `tests/components/court-fill-panel.test.tsx` |
| The booking grid's cells were named by their price only for screen readers, and its pale hint text (*cheapest free one*) was below the contrast body text needs; found again with every page carrying all four languages' dictionaries, the booking page the staff dashboard's too, a keyboard left among the grid's cells after choosing one, and the form's fields showing no keyboard focus ([mobile audit, 25 November 2026](../audits/mobile-speed-and-accessibility-2026-11-25.md)) | A free cell is named by its row, time and what it shows; the hint is `text-slate-600`; Chinese and Tamil come to the page that needs one, the counter's picker only to the counter; a cell chosen from the keyboard puts the focus in the form; fields show a ring in the focus colour ([booking](../features/booking.md#the-grid-without-sight-or-a-mouse)). Taken cells are still named by their symbol (B99) | `tests/components/booking-grid-access.test.tsx`, `tests/page-weight.test.ts`, `tests/components/deferred-language.test.tsx`, `tests/accessibility-rules.test.ts` |
| Staffed hours were whole hours: a desk that shuts at 9:30 PM was entered as 9 PM or 10 PM | Staffed times are kept and edited to the minute (`staffed_from_min`/`staffed_to_min`, migration 0365, every venue's whole hours carried over times 60; the obsolete hour columns dropped by migration 0387), and a booking is judged over every minute of its span: one with any minute outside them is partly unstaffed, one ending exactly when the desk shuts is staffed ([venue operations](../features/venue-operations.md#resources-nobody-is-standing-next-to)) | `tests/staffed-minutes.test.ts` (the judgement, the API, the door; the same answer as the hour-by-hour check for every whole-hour window), `tests/staffed-minutes-migration.test.ts`, `tests/components/staffed-hours-editor.test.tsx` |
| A booking that started while the desk was staffed and ran on after it shut got no door code, judged by its start alone | Staffing is judged over the booking's whole time, after midnight too; a booking staffed for part of it gets the code, or the counter where the venue keeps somebody on the desk until such bookings end (`partly_unstaffed`, migration 0110); the booking's page says which beforehand ([venue operations](../features/venue-operations.md)) | `tests/access.test.ts` ("a booking across the staffed boundary") |
| Cancelling a weekly series asked to confirm cancelling *all* upcoming sessions, then silently kept the weeks inside the cutoff | Each week's terms are previewed (free, late at the venue's share, or staying and why, with what is owed); the customer picks the weeks; late ones go only on terms accepted; a week whose terms changed refuses the lot (`SERIES_CHANGED`) ([booking](../features/booking.md#cancellation-and-no-shows)) | `tests/series-cancel.test.ts` |
| Two cancellations of a paid booking at once were listed as untested | Already tested; the register was out of date | `tests/refund-recovery.test.ts` |
| A booking by time could not be extended at the desk (listed with lanes sold by the game) | *Extend*: 30 or 60 minutes more while the court is free after it, checked in or not, held under the claims with the court's rules and buffers, priced by the booking's own quote and added to what is owed or paid by the method chosen; a booking anything is paid towards is still refused ([the front desk](#the-front-desk)) ([venue operations](../features/venue-operations.md#more-time-on-a-booking)) | `tests/booking-extensions.test.ts`, `tests/components/front-desk-day.test.tsx` |
| A part-paid or account booking was not extended at the desk (`EXTEND_PART_PAID`, `EXTEND_ACCOUNT`) | Part-paid: the time goes on what is still to pay, what was paid and its receipts untouched, nothing taken until staff mark it paid; on an account not yet invoiced: on the booking, so on the next invoice once; refused with the reason when invoiced, closed, past its limit or overdue; a breakdown shown before staff confirm ([more time on a booking](../features/venue-operations.md#more-time-on-a-booking)) | `tests/part-paid-account-extensions.test.ts`, `tests/components/front-desk-day.test.tsx` |
| A court's own peak hours and lights fee were not carried by prices from a date | Set from a date with the rates (migration 0403), with the date it applies from and a preview of prices before and after; quotes, series, overnight bookings, holidays and time added price by the set in force on the date ([prices from a date](../features/pricing.md#prices-from-a-date)) | `tests/dated-peak-lights.test.ts` |
| Time added to a paid booking had its lights inside its amount, with no *Lights* line | A line of its own on the extension's receipt, kept with it, and in the period report's lights ([lights](../features/pricing.md#lights)) | `tests/part-paid-account-extensions.test.ts` ("lights in time added to a paid booking") |
| A waiting-list offer on a court under a pitch was listed as untested | Test added: the offer keeps the pitch from being sold over it and leaves the court beside it free | `tests/waitlist.test.ts` ("on a court under a pitch…") |
| A member of staff who lost both phone and recovery codes was locked out until the database was edited | An audited reset by a superior (an owner, or the business's manager; an owner only by another owner) with their own two-factor code and a reason; signs out, recorded, emailed to the account and every owner; the last owner from the server's console (`npm run reset-two-factor`) ([authentication](../architecture/authentication.md#two-factor-authentication-2fa)) | `tests/two-factor-reset.test.ts` |
| The content security policy allowed inline scripts, so an injected script would run | A fresh nonce per response with `'strict-dynamic'`; Next.js puts it on its own scripts ([security](../architecture/security.md#response-headers)) | `tests/launch-security.test.ts`; `tests/e2e/launch.e2e.ts` (production build: a different nonce per page, on every script; a court booked with nothing blocked) |
| A member's rate and longer booking window went to whoever typed the member's number online (a decision of the time, reversed by the owner in October 2026) | Online, only for the account the membership is linked to or whose number it is, proved; at the counter, the number on staff's word ([privacy](../architecture/privacy.md#a-phone-number-is-not-identity)) | `tests/member-identity.test.ts`, `tests/impersonation.test.ts` |
| A deposit charged back after the rest was paid online left the booking showing paid in full | The booking owes the deposit's part again; the rest keeps its receipt under its own payment's key, so a later cancellation still owes it back ([payments](../features/payments-and-credit.md)) | `tests/stripe-disputes.test.ts` ("lost on a deposit after the rest was paid online…") |
| A lost dispute on a platform invoice or WhatsApp pack left it showing paid | Lost in full: the invoice is due again in 14 days (voidable by an owner); the pack is due again and its messages taken back, below nothing for any already sent | `tests/stripe-disputes.test.ts` ("…lost, the invoice is owed again") |
| A refund on withdrawing from a tournament before the draw, and a league fee paid after leaving, were untested | Tests added: owed back in full where the rules say so; a fee paid after leaving is owed back with no receipt and the place not marked paid | `tests/tournaments.test.ts`, `tests/leagues.test.ts` |
| Players moved into or out of a knockout filled again were not messaged | Those newly through and those no longer through are emailed; somebody who left is not ([tournaments](../features/tournaments.md#corrections-after-the-knockout-has-begun)) | `tests/tournaments.test.ts` ("tells who is newly through…", "tells the one who takes their place…") |
| Ranking by set or point ratios, and a forfeit score, could not be expressed | Rank keys `set_ratio` and `point_ratio`; a walkover's score in the rules, checked against the match as set up, used in the tables of tournaments and box leagues; the volleyball and goals templates carry one ([tournaments](../features/tournaments.md)) | `tests/brackets.test.ts` ("ratios and forfeit scores"), `tests/competitions.test.ts` |
| A player's tournament report waited for the other side with no time limit | The other side is emailed; unanswered for 24 hours it stands through the same checks, or goes to staff as disputed if it no longer can ([tournaments](../features/tournaments.md#results)) | `tests/match-reports.test.ts` ("a report nobody answers") |
| Game, tournament and league emails were in English whatever the player's language | Written in the language the account last used the site in (`users.locale`, migration 0112), greeting and all ([messaging](../integrations/messaging.md)) | `tests/outbox.test.ts` ("a programme email in the player's language"), `tests/tournaments.test.ts` ("emails in each entrant's language") |
| A host's proposal to a time overlapping the game's own, on a court sharing its floor (a pitch over its court), was refused as taken | The new time is held space by space: in full on floor the booking does not hold, and outside the booking's own time on floor it does ([matchmaking](../features/matchmaking.md#moving-a-game-to-another-time)) | `tests/game-moves.test.ts` ("a proposal onto a court sharing the game's floor") |
| Kinds of kit (single and double kayaks) could not be booked together: each kind was a booking of its own | One booking takes some of several kinds at once, a number of each, all or nothing, from the booking form ([booking](../features/booking.md#several-courts-in-one-booking)) | `tests/hire-pricing.test.ts` ("are booked together…"), `tests/components/booking-board.test.tsx` ("kinds of kit") |
| Daylight saving was not supported: a booking at a wall-clock time skipped or repeated had no defined meaning | Skipped and repeated minutes are found from the runtime's zone database; a booking touching a change is refused (`CLOCK_CHANGE`) and not offered; either side, an hour on the clock is an hour held ([booking time model](../architecture/booking-time-model.md#time)) | `tests/clock-changes.test.ts` (London, New York, Sydney, 2026) |
| No multipart uploads off-site: a backup part over about 5 GB (a photos archive) was refused | Parts over one PUT go up in 100 MiB parts, each signed and MD5-checked, by the same upload-only key; unfinished ones are dropped by a lifecycle rule ([backups](../operations/backups.md)) | `tests/offsite.test.ts` ("sends a file larger than one upload in parts…", "stops at a part that arrives damaged…"); against the B2 stand-in, not a real bucket |
| A company account's invoice email and printable invoice were in English whatever the account's language | The venue picks one of the site's languages for the account (`venue_accounts.locale`, migration 0113); the email and the invoice are written in it, whoever opens the link ([payments and credit](../features/payments-and-credit.md#company-and-school-accounts)) | `tests/accounts.test.ts` ("an account's invoices in its language") |
| The staff dashboard was English only | Every staff screen reads its text from staff dictionaries in English, Malay and Chinese (`src/lib/staff-i18n`), the dashboard's language switch offers those three, and the server's English refusals are translated; a scan fails on any staff screen text outside the dictionaries ([regions](../product/regions-and-tax.md)) | `tests/staff-i18n.test.ts`, `tests/uat/staff-language.uat.ts` (Staff 1) |
| Adjacent buffers added up: two bookings each keeping 10 minutes free on the side they meet were 20 minutes apart | Minimum separation is shared (the larger of the two facing ones counts), kept apart from setup and cleaning time, which adds up; the database enforces both (`claim_gaps_apart`, migrations 0118–0119) and the board offers exactly what it accepts ([booking time model](../architecture/booking-time-model.md)) | `tests/separation.test.ts`, `tests/separation-migration.test.ts` |
| A first lesson or registration on an activity needing a sign-off had to be done at the counter | Customers apply online (questions, declarations, documents, a video briefing, the waiver, a guardian's declaration); staff or an authorised coach approve remotely; an in-person step stays required where set; a slot asked for is held by an expiring claim and booked through the ordinary path on approval; pending grants no booking, no door code ([activities](../features/activities.md#registering-online-for-approval), [ADR 0019](../architecture/decisions/0019-approval-requests-apart-from-bookings.md)) | `tests/approvals.test.ts` |
| One booking stopped at eight places or fifty whatever the venue allowed; *any court*, the public API and open games took fewer | Eight unless the venue sets more, up to every place of the resource, on every path | `tests/places-per-booking.test.ts` |
| Kinds of kit were listed side by side, with no heading over them | A venue groups resources under one heading on its grid and booking form; kinds are still booked together, all or nothing | `tests/resource-headings.test.ts`, `tests/components/booking-board.test.tsx` |
| Outages migrated from the half-hour diary left their last night's late hours bookable | Staff close those hours from *Out of service* where they are free; bookings sold there since are listed and left alone ([legacy installs](../archive/migrations/legacy-installs.md)) | `tests/outages.test.ts` |
| Texts a venue left as built (the rain-out reason, concession presets, the enquiry reply's subject) reached customers in the staff member's language | Each customer gets them in their own language; anything staff typed stays as typed | `tests/rain-outs.test.ts`, `tests/concessions.test.ts`, `tests/enquiries.test.ts` |
| Text the server composed for the staff dashboard stayed English | Said in the staff language through `srv.` phrases; new records keep the phrase beside their English (migration 0120) | `tests/staff-server-text.test.ts`, `tests/tournaments.test.ts` |
| On Postgres, a new connection's `SET jit = off` overlapped the caller's first query (a pg deprecation warning, refused by pg 9) | JIT is turned off before the pool hands a connection out | `tests/postgres-pool.test.ts` |
| Untested paths: the two-year prune of the staff activity log, the daily venue order | Tests added: an entry past two years goes, one inside stays; the order is the same all day, another the next, never by name, each venue once across its pages | `tests/privacy.test.ts` ("keeps the staff activity log two years…"), `tests/browse.test.ts` ("is in a fair order…") |
| No browser test on a phone-sized screen; a venue's change of a game's time from the staff screen not driven in a browser | Acceptance actors on a phone (390 × 844) or tablet (820 × 1180), each page checked to fit without scrolling sideways; Phone 1 books on a phone, Tablet 1 has a manager move an open game while its player confirms on a phone ([testing](../development/testing.md#visual-acceptance-scenarios)) | `tests/uat/devices.uat.ts`, run against the production build on PGlite, 2 of 2 |
| A booking made on approval was not held for payment at a venue asking payment to hold | Approval is eligibility only: the booking follows the venue's payment policy, held by the ordinary hold for the activity's payment hours, confirmed when paid, let go when not, the approval standing; a late payment becomes the booking if the slot is free, else owed back, once ([ADR 0020](../architecture/decisions/0020-approval-to-booking-payment-and-authority.md)) | `tests/approval-workflow.test.ts` |
| Any member of staff, front desk included, could approve any application, and a coach decided at a private link | A safety assessment is approved only by a manager, a coach named for it signed in to the account a manager linked, or front desk delegated by name; the same in the Sign-offs tab; revoking takes the sign-off back and flags the person's bookings for staff | `tests/approval-workflow.test.ts` |
| The door-code check read a resource's main activity's rules, not the activity booked, and ignored an activity the venue takes approvals for | The booked activity's rules, and any activity taking approvals, need a sign-off in force on the day, however the booking was made; supervised attendance never gives a code | `tests/approval-workflow.test.ts` |
| Approval documents were images only, kept by fixed periods with no exceptions | PDFs accepted, checked by their bytes and structure, never rendered, downloaded only; documents and records kept by purpose, an activity keeping less, holds for legal, safety or dispute reasons with a review date ([ADR 0021](../architecture/decisions/0021-approval-retention-and-pdf-documents.md)) | `tests/approval-documents.test.ts`, `tests/approval-retention.test.ts` |
| A shared facility could only be turned over per place, gaps and cleaning added up | The venue says whether a shared facility turns over per place (added up, or the longer of the two) or whole, kept clear between sessions; the database enforces each | `tests/shared-turnover.test.ts`, `tests/shared-turnover-migration.test.ts` |
| Receipts and the off-peak refusal named a built-in concession in the language staff saved it in | The receipt and the refusal say it in the customer's language by its key; the line as stored, the amounts and the books are unchanged; older receipts where it can be told for certain | `tests/receipt-languages.test.ts` |
| A heading over kinds of kit showed on the grid but not in search | Search lists each kind under its heading as itself (price, places left, sign-off need), links to the venue's grid with the heading marked, with no extra queries | `tests/search-groups.test.ts`, `tests/components/search-groups.test.tsx` |
| A tournament's set-up and draw, and corrections, were not driven in a browser | Acceptance scenarios *Tournament 3–6*: set-up from a template with divisions (refused to another venue's manager), entries and draws with the public fixtures checked, results by the desk and an official through the final and third place, and a correction after the third-place match held under review until the organiser lets it stand | `tests/uat/competition.uat.ts` |
| A parent could not apply for a child from their own account: a minor applied from their own, typing a guardian's name | People an adult manages, held minimally under the adult's account; applications, sign-offs, bookings, door codes and waivers per person, the child's eligibility never the parent's or a sibling's, nor the parent's the child's ([ADR 0022](../architecture/decisions/0022-children-managed-from-an-adults-account.md)) | `tests/guardian-applications.test.ts` |
| Supporting documents were checked by their structure but not scanned for malware | Each document is quarantined and scanned by ClamAV's clamd before anybody can open it, never released unscanned, refused or unscannable files wiped; with no scanner, uploads wait in quarantine and nothing is released; there is no opt-out ([ADR 0024](../architecture/decisions/0024-documents-scanned-before-release-retention-by-purpose.md)) | `tests/document-scanning.test.ts`, `tests/document-scanning-engine.test.ts` |
| A restore brought back accounts erased since the backup, and records retention had already deleted | Erasures are kept in a ledger and re-applied, and retention re-run, before the app serves after a restore | `tests/backup-scripts.test.ts` |
| Booking for a child worked on the approval's slot and one court online only; the waiting list, the counter, the venue's API key and several courts booked for the adult | Every booking path names the people taking part, each a place and checked on their own; waiting lists keep who and how many; the counter books only for a participant the venue knows with a guardian on the number; an API key never creates a participant ([booking for somebody else](../features/booking.md#booking-for-somebody-else)) | `tests/participant-bookings.test.ts`, `tests/people-per-court.test.ts` |
| A second adult at the counter for a child the venue knew could only be handled by recording the child again | Staff start an invitation for the same participant; the adult accepts it signed in, and an existing guardian agrees or a manager records an exception, all recorded and audited | `tests/counter-guardians.test.ts` |
| Search and the venue's grid said a resource needs a sign-off whoever was looking | Each person chosen as taking part sees their own status, privately, in one batched query; nobody chosen or signed out, the requirement only | `tests/search-eligibility.test.ts`, `tests/components/who-takes-part.test.tsx` |
| Answers to the venue's grid for a signed-in account (member rates, staff-only rooms) carried no cache rule | Private and never kept by a shared cache, every answer varying by cookie | `tests/search-eligibility.test.ts` |
| A guardian's own pages (bookings on the account, *My booking*, a waiting-list offer), the booking confirmation and the waiting-list dialog did not say which child a booking was for | Each names the participant | `tests/components/participant-named.test.tsx`, `tests/components/booking-board.test.tsx` |
| A refusal for want of a sign-off did not say which of several people lacked one, and told a guardian to sign in as the child | It names the participant, on booking, a change of time and the waiting list, in four languages | `tests/participant-bookings.test.ts`, `tests/uat/participants.uat.ts` |
| Nine kinds of activity-log entry showed staff a raw name (`tournament.match_moved` and others), and the choice of who takes part was a 16-pixel tap target on a phone | Each has words in English, Malay and Chinese, a test failing on any logged action without; the choices are at least 24 pixels | `tests/activity-labels.test.ts`, `tests/components/participant-named.test.tsx` |
| A document that failed malware scanning could not be re-queued | One waiting for a scanner goes back to quarantine by itself once a scanner answers; the platform owner may have a failed one scanned again, its bytes checked against the stored hash, at most three times, each request recorded, never released by it | `tests/document-scanning.test.ts`, `tests/document-scan-migration.test.ts` |
| The erasure ledger was kept on the server only: losing the server lost erasures since the last off-site set | Entries go off-site in signed, chained segments within a minute and with every set; a restore replays them, and blocks until acknowledged where it cannot show the ledger complete | `tests/erasure-ledger.test.ts`, `tests/erasure-ledger-restore.test.ts` |
| Guardians were not told when another adult became a guardian, and staff could add one on the adult's declaration alone | Another guardian only by invitation and agreement or a manager's recorded exception; the other guardians are told through the outbox; a guardian may report a relationship for review (pause, keep, revoke) | `tests/counter-guardians.test.ts`, `tests/components/guardian-requests.test.tsx` |
| Coaches saw the participant's name on a lesson with no stated limit | The owner confirmed it: a coach sees a child's name only on lessons assigned to them while their coach record is active; no venue-wide list, guardian records or documents | `tests/coach-scope.test.ts` |
| Search showed only the signed-in account's own applications: a second guardian saw *approval required* while another's waited | Each participant's status counts their applications whoever made them; answers and documents stay with the applicant, staff and reviewers | `tests/guardian-eligibility.test.ts` |
| A booking for several people was changed as a whole: one person could not be taken off with their share refunded | Where the activity sells places separately, one person is taken off: the place released and offered to the waiting list, its price off what is owed or refunded on the venue's terms with its own credit note, passes and concessions given back; a group gives up a place; a court hired whole only un-names; anything else refused with its reason | `tests/place-withdrawals.test.ts`, `tests/components/withdraw-people.test.tsx` |
| A pass entry paid for a booking, not a person on it, and a concession was declared per booking | Passes and concessions carry a scope (booking, resource, one person's place, a number of places), redeemed once per place under a database guard; everything issued before keeps booking scope | `tests/entitlements.test.ts` |
| Members-only access, a member's longer window and house-rule limits followed whoever booked | Account privileges (booking earlier, limits) stay with the account; a members-only session needs each participant's own membership or a family membership naming them, one check on every path | `tests/membership-scope.test.ts` |
| Several passes for one booking could be spent through the API only | The booking form and the counter's payment step choose which pass pays for whom (one for the booking, or each person's own), by the plan the engine pays by | `tests/pass-allocation.test.ts`, `tests/components/pass-allocation.test.tsx` |
| Participant and family memberships were sold at the counter only | Bought online for oneself, a child the account acts for, or a family within the plan's limit; active only once paid | `tests/membership-purchases.test.ts`, `tests/components/join-membership.test.tsx` |
| A child whose only guardians were a name and number got another guardian only by a manager's exception; such a guardian could not register later; nothing reminded managers of flagged relationships or review dates; participants no venue knows had no owner screen | Staff send a code to the recorded number for agreement, withdrawal or a check; a recorded guardian takes the relationship over with a proved number and a code; managers see reviews and due dates under *Needs attention*; the owner reviews every venue's | `tests/guardian-contact.test.ts`, `tests/components/contact-guardians.test.tsx` |
| A participant's remembered concession proof, guardian requests, withdrawn places and place benefits were missing from the account's data export | Each is in the export as a structured record (who verified by role, never by name; no files) | `tests/participant-export.test.ts` |
| Tournaments and leagues took entries from an account for itself only; staff could not enter a player at the counter; members-only competitions checked the account's membership; a league partner's gender was not asked; staff league decisions and walkovers told nobody | A guardian enters a participant, staff enter a player at the counter, both through the self-entry checks; members-only follows the entrant's own or a family membership; a gendered league of pairs asks the partner's; both sides are emailed a staff decision | `tests/competition-entrants.test.ts`, `tests/components/competition-entrants.test.tsx` |
| One person's member price or concession on a receipt was in English whatever the customer's language | Said in the customer's language (built-in concessions by their key) with the person's name; the venue's own words, stored lines, amounts and older receipts unchanged | `tests/receipt-languages.test.ts` |
| The membership payment return page said "You're a member" for a child's or a family membership | It names whose membership it is and whom a family one covers | `tests/payment-return-membership.test.tsx` |
| A guardian entering somebody in a tournament or league was asked for "your" details and shown "Pay my entry"; tournament emails did not say whose entry | The forms and fee buttons name the person entered, and every tournament email about such an entry starts by saying whose it is | `tests/components/entering-for-someone.test.tsx`, `tests/tournament-entry-mails.test.ts` |
| The code sent to a guardian recorded by name and number was always in the install's first language | Staff choose the message's language, starting from their own site language | `tests/components/guardian-code-language.test.tsx` |
| Nobody, staff included, could move a one-to-one lesson: it was cancelled and booked again | The customer moves it keeping the coach; staff also to another coach while unpaid; the coach's hours and other lessons checked, the coach claimed with the court | `tests/lesson-moves.test.ts`, `tests/coaching.test.ts` |
| Only the platform owner could run the integrity check on demand | A manager runs it for their own venues, scoped in each query | `tests/integrity.test.ts`, `tests/components/owner-panels.test.tsx` |
| A waiting-list offer's link opened in the browser's language, not the email's, and Malay, Chinese and Tamil emails and pages wrote times the English 12-hour way | Links MySenam sends carry the message's language (`?lang=`), used where the visitor has chosen none; times by one formatter per language in the venue's zone ([regions](../product/regions-and-tax.md)) | `tests/link-locale.test.ts`, `tests/message-times.test.ts` |
| `AGENTS.md` said box leagues use `recordResult` | Corrected to the design the owner confirmed: the shared rules through the leagues' own result functions | `tests/leagues.test.ts`, `tests/league-results-race.test.ts` |
| A membership sold at the counter could overlap one a participant already had; the API booked without the venue's discounts | The counter refuses the same overlap as buying online; the API takes the discounts through the one calculation | `tests/benefits-paths.test.ts` |
| A waiting-list claim asked only the refused number, the venue being open and its access | It asks what the booking would ask on its path: house rules, the unpaid limit, strikes, a members' place by its date | `tests/benefits-paths.test.ts`, `tests/membership-validity.test.ts` |
| A paid lesson could not be given to another coach | A manager gives it with the money effect shown first: kept as paid, or adjusted (owed at the counter, or back to credit, online or by hand with a credit note); the venue may assign coaches instead of customers choosing | `tests/lesson-coach-changes.test.ts`, `tests/lesson-venue-assigns.test.ts` |
| Taking one person off a booking held by a deposit or charged to a company account was refused | Supported: off the balance first, then the deposit's part back; before the invoice off the charge, after it a credit note off the next invoice | `tests/place-withdrawals-money.test.ts` |
| A family membership's dependants could be swapped freely and without limit during a term | Changes follow the plan's policy: places per term, replacements, the next term's list, a manager's correction with a reason, every change kept | `tests/membership-covers.test.ts` |
| A members' place was checked against a membership active today, and the customer's own place not at the counter or through the API | Each person's cover is checked for the session's date on every path, again at check-in and the door, and a membership that stops flags bookings for staff | `tests/membership-validity.test.ts` |
| Signing up said when an address already had an account (`409`) | Sign-up takes the address only and always answers *check your email*; the account is made by the link emailed to a new address, an address with an account is told how to sign in ([signing up](../architecture/authentication.md#signing-up)) | `tests/registration.test.ts`, `tests/no-enumeration-timing.test.ts`, `tests/components/sign-up.test.tsx`, `tests/uat/emailed-links.uat.ts` (Email 4) |
| An invitation by email to a guest list, a game or a group could not be withdrawn; it lapsed | The resident (or the venue's manager, with a reason, logged), the game's host or sender, or the group's organiser withdraws one not yet accepted; one or the other against an acceptance; the link refused like one run out; the address told only if the email had gone | `tests/invitation-withdrawals.test.ts`, `tests/components/invitation-withdrawals.test.tsx` |
| A dearer coach's difference was taken at the counter only, and was not in the day's figures or on the customer's booking page | Paid online from the coach-change email or the booking page where the venue takes payment online, once, on its own receipt; the counter still takes it; counted in the day's expected, collected and outstanding figures | `tests/coach-difference-online.test.ts`, `tests/components/coach-difference.test.tsx` |
| Memberships had no suspended state | Suspended for a period by a manager with a reason and reactivated, covering nobody on its dates, bookings flagged and never cancelled or refunded, the end extended only where the plan says so | `tests/membership-suspensions.test.ts` |
| Times on staff screens and in staff calendars were written the English way, and a link's language reached only the page it opened | Every staff screen writes times by the shared formatter in the staff language and the venue's (or event's) zone; staff calendar and coach calendar in the language their address names; a link's language kept for the visit while the visitor has chosen none | `tests/staff-times.test.ts`, `tests/components/staff-times.test.tsx`, `tests/link-locale.test.ts` |
| The venue's API offered no withdrawal of one person's place | `GET`/`POST /api/v1/bookings/:code/withdraw`: the counter's terms, refusals and money, its own venue only, logged as the key, an optional `Idempotency-Key` | `tests/api-withdrawals.test.ts` |
| A refund made in Stripe's dashboard was not seen | `charge.refunded` and `charge.refund.updated` recorded once, never counting MySenam's own refunds twice; matched to a hand mark or what was owed, otherwise raised to staff and counted towards later refunds; nothing else changed by itself | `tests/stripe-gateway-refunds.test.ts` |
| Family-membership cover history was not in the account's data export | `membershipCoverChanges`, naming only people the holder is shown | `tests/membership-cover-export.test.ts` |
| The lesson form had no pay-from-credit option | The court form's credit path | `tests/lesson-credit.test.ts`, `tests/components/coach-booking-credit.test.tsx` |
| An e-invoice's states, corrections and LHDN identifiers were not all shown to staff | Each document's state, identifiers, LHDN's reasons and what can be done next, offering only what the server allows; corrections as replacements linked to what they replace | `tests/einvoice-records.test.ts` |
| The counter and the venue's API were held to the house rules, strikes and the guest limit while the documents said staff were not (a decision for the owner) | Decided 28 October 2026: one policy check on every path; the counter takes payment as it books where online would hold, the API refuses; a manager overrides selected restrictions where the venue permits, recorded per booking; blocked numbers, the unpaid limit, eligibility, the waiver, the window and capacity never overridden; unblocking says why ([ADR 0026](../architecture/decisions/0026-same-policies-on-every-path-with-manager-overrides.md)) | `tests/same-policies.test.ts`, `tests/components/counter-overrides.test.tsx` |
| Staff and coaches' messages were in the install's first language whoever read them | A language of their own per staff account, coach and venue's booking alerts, used for their emails, calendars and pages (the owner, 28 October 2026) | `tests/own-languages.test.ts`, `tests/components/own-language.test.tsx` |
| The limit on online bookings without an account counted the counter's own walk-ins, so a busy counter hour could trip it; guests registered at the counter did not count against a host's allowance | Bookings record the path they were made on; the limit counts online and API bookings only; members' and residents' guests count against one allowance on every path, a manager overriding where the venue permits (the owner, 28 October 2026) | `tests/guest-counting.test.ts`, `tests/components/guest-at-counter.test.tsx` |
| Staff could not correct a booking's name, phone or email | Corrected for one booking or its series or group, a new number asked the counter's policy check, logged | `tests/booking-corrections.test.ts` |
| Staff cancelled a weekly series booking by booking | The weeks still to be played cancelled together, each on its own terms | `tests/counter-refunds.test.ts` |
| The day list had no filters, cut its actions off on a laptop and had no print view; nothing started a booking from the dashboard, and a click on a free schedule cell blocked the court at once | Filters, an actions menu, a printable day sheet, *New booking*, and *Book this* or *Block* on a free cell | `tests/components/bookings-tab-day.test.tsx` |
| Staff could change nothing about a class or a tournament once made, short of cancelling it | A class's name, instructor, places (more offered to the waiting list, fewer never below those taken) and price for new enrolments, for one session or the rest of the series; a tournament's name, description, deadline, places and fee for new entries before its draw; a manager's, logged | `tests/class-changes.test.ts`, `tests/tournament-changes.test.ts`, `tests/components/change-editors.test.tsx` |
| The venue heard about bookings made online but not about customers' online cancellations and changes | Optional alerts for cancellations and changes, a day ahead unless widened, at the new-booking alerts' address and number, in their language | `tests/booking-change-alerts.test.ts` |
| Opening hours and prices could be changed only from today, and narrowing hours named the first booking in the way | Hours and court rates from a later date, read by the date booked; every booking in the way listed | `tests/dated-changes.test.ts` |
| The front desk was shown managers' controls everywhere and refused on use | What the desk may do answered from the server's own list; managers' editors read-only, their buttons hidden | `tests/components/desk-sees-what-it-may.test.tsx` |
| Staff were given a password by a manager, and a branch manager could not add or remove the branch's front desk | Staff invited by email to choose their own; a branch manager runs their front desk | `tests/staff-accounts.test.ts` |
| Counter top-ups, passes, memberships and entry and league fees could be taken with no record of how they were paid, and nothing added up the till | Every counter sale says how it was paid and who took it; a cash-up by method for the day, from the sales journal, the desk's own shift or a manager's whole day | `tests/cash-up.test.ts` |
| The front desk typed any price for a pass or a membership | Passes from the venue's products and memberships on its plans at their prices; another price a manager's with a reason, recorded and logged | `tests/counter-prices.test.ts` |
| A booking's price could not be changed or waived once made | A manager's price adjustment with a reason, before or after a counter payment | `tests/price-adjustments.test.ts` |
| Memberships, passes, receipts, vouchers and company invoices were long unsearchable lists | Search by code, name or number, status filters, fifty a page | `tests/counter-lists.test.ts` |
| Reports had no *last month* | A preset beside the existing from and to dates | `tests/components/counter-money.test.tsx` |
| Sign-in's next page could be sent to another site (`/\x`, `/%5C`, a tab) and its error text was taken from the address | One checked path for every sign-in route; error codes only | `tests/q8a-booking-flows.test.ts` |
| A waiting-list offer was claimed before the customer saw what it was, and a claim held until paid said *pay at the counter* | The offer shown first; after claiming, the hold and paying online | `tests/q8a-booking-flows.test.ts`, `tests/components/q8a-customer-flows.test.tsx` |
| A failed or abandoned online payment gave no code, no hold and no way to pay again | The return page shows the code, the hold or its release, and *Pay again* | `tests/q8a-payment-return.test.tsx` |
| The account page showed held bookings as payable at the counter and could not pay, split or change them | The account's bookings do what My Booking does | `tests/components/q8a-customer-flows.test.tsx` |
| A promo code was checked only when booking, the price shown not including it | Checked on the form, with its discount or its refusal | `tests/q8a-booking-flows.test.ts` |
| A promo code on a weekly booking was checked on its first date only before booking: the form took it off every week, so a later week it did not cover (run out, another weekday or hours, the customer's limit, the code's last uses) was shown discounted and charged in full, or the request refused where it settled at once | Every week checked before booking (`quotePromoWeeks`), the weeks it does not cover named with why and the total right; each week's price sent (`expectedWeeks`) and none charged above it (12 December 2026, brief item 9d) | `tests/promo-weeks.test.ts` |
| Messages sent people to look their booking up by code and phone again | A signed link that opens the booking, expiring after it | `tests/q8a-booking-flows.test.ts` |
| A customer past a no-late-cancel cutoff could not give the court back for others | A venue setting, off by default, to cancel late keeping it all | `tests/q8a-booking-flows.test.ts` |
| Bookings made before signing up did not show on the account | Shown and cancellable once the account's email is proved | `tests/q8a-booking-flows.test.ts` |
| A class enrolled online could not be paid online | Pay online after enrolling | `tests/q8a-booking-flows.test.ts` |
| On a phone the booking form sat under the grid, a refusal appeared far above it, and Book came before the questions it depends on | A sheet over the grid, the refusal beside Book with the venue's number, Book last with its price | `tests/components/booking-dialogs.test.tsx` |
| A proxy's error page showed as a parser error, and a list that could not be read showed as empty | One reader for every answer; *the site is busy* in the reader's language; *Try again* | `tests/read-response.test.ts`, `tests/components/staff-place.test.tsx` |
| A waiting list could not be left without the venue, nor an offer turned down | A private leave link and *No thanks*, passing the place on at once | `tests/waitlist-leave.test.ts` |
| Customers were told to call the venue without its number | The number to dial, and WhatsApp where the venue says so | `tests/venue-contact.test.ts` |
| The dashboard forgot its tab and day on a reload, and the day list went stale | Tab, day and venue in the address; the day list and schedule kept up | `tests/components/staff-place.test.tsx` |
| Dates were shown without their weekday | The weekday on every customer date and in messages | `tests/outbox.test.ts`, `tests/waitlist-leave.test.ts` |
| Dialogs did not hold focus or close on Escape, and 103 staff fields had no name for screen readers | One dialog for all; every staff field named, checked by a test | `tests/components/booking-dialogs.test.tsx`, `tests/form-labels.test.ts` |
| Alerts to platform owners and to a venue's staff, and the low WhatsApp credit email, were in English | Each written per reader in their own staff language; the English-only senders removed | `tests/staff-alert-languages.test.ts` |
| People enrolled in a class were not told of a new name or instructor | Emailed, with those holding an offer of a place, once each, in their language | `tests/class-changes.test.ts` |
| Lowering a tournament's places was thought not to be locked against an entry at the same moment | It is taken under the entry lock; tested both at once and with the entry held mid-write | `tests/entry-races.test.ts` |
| A draft e-invoice sent by the scheduler and by staff at the same moment could reach LHDN twice | Claimed before LHDN is asked (migration 0256), so it is sent once; an interrupted claim is marked not sent for a check in the portal | `tests/einvoice-sending.test.ts` |
| A timed-out or interrupted MyInvois submission was shown as *Not sent* and could be sent again without checking LHDN, so LHDN could hold it twice | Shown as *Needs verification: submission outcome unknown*, sent again only after the manager confirms LHDN does not have it (kept with who and when), or recorded from LHDN's own identifiers once the document number is confirmed; every attempt kept | `tests/einvoice-sending.test.ts` |
| A new branch started blank, its courts, rates, rules and products entered again by hand | Started from another branch's set-up in one step, never its people, money, accounts or secrets | `tests/branch-copy.test.ts` |
| Bookings made to try a venue out before it went live stayed in its reports, exports and cash-up | Marked as tests by the database and left out of performance figures only: their money stays in the journal, the export, the cash-up's own test block and the period report; a manager clears them saying whether real money was taken (declared synthetic, or owed back until a named person settles it) or keeps one as real; real money arriving once live makes it real, and going live is refused with a paid test standing | `tests/test-bookings.test.ts`, `tests/test-bookings-money.test.ts`, `tests/components/test-bookings-panel.test.tsx` |
| Staff moved a weekly series one week at a time | The weeks left moved in one step, each by the single move's checks, a week that cannot move named with why; the customer and a lesson's coach told once | `tests/series-moves.test.ts` |
| The day list ran by court, not by time | In time order, then venue and court; the printed day sheet too | `tests/series-moves.test.ts` |
| Swiss accelerated pairing gave only a constant virtual point, not FIDE's graded (Baku) acceleration (ADR 0038) | FIDE's Baku method as an optional chess pairing, offered only where the template lists it ([ADR 0047](../architecture/decisions/0047-baku-acceleration-for-chess.md), migration 0289); still open for other sports | `tests/swiss-baku.test.ts` (also on Postgres), `tests/components/swiss-baku.test.tsx` |
| A declared minor had no messaging even in a group both sides agreed to, and the notice email was a leading-edge throttle (an owner decision) | A minor writes in a supervised youth group's shared thread only with their own opt-in, a live guardian's consent and a supervisor present; the notice email is a trailing digest ([ADR 0044](../architecture/decisions/0044-supervised-group-messaging-for-minors-and-a-digest.md), migration 0286) | `tests/youth-messages.test.ts`, `tests/youth-safeguarding.test.ts`, `tests/message-digest.test.ts` |
| Moving a class was a manager's alone, so the front desk could not reschedule one | The desk moves a class at its own venue; a consequential move waits for a manager's approval ([ADR 0045](../architecture/decisions/0045-front-desk-class-moves-with-approval.md), migration 0287) | `tests/class-move-requests.test.ts` (also on Postgres), `tests/components/class-move-requests.test.tsx` |
| No override went past a launch or tide window, and an unqualified person counted for nothing whatever the qualification | An advisory window a manager may override with a recorded reason, a hard one never; a qualification is recommended, venue required or legally required ([ADR 0046](../architecture/decisions/0046-strength-of-a-requirement-advisory-windows-and-qualification-levels.md), migration 0288) | `tests/advisory-windows.test.ts`, `tests/advisory-windows-routes.test.ts`, `tests/qualification-levels.test.ts` |
| Ladder court-time holds were capped by install data with no setting, never expired and could not be confirmed | Limits a manager sets per venue and per ladder within bounds; a hold tentative until confirmed, expiring lazily with both players told ([ADR 0048](../architecture/decisions/0048-ladder-hold-limits-and-expiry.md), migration 0290) | `tests/ladder-hold-limits-and-expiry.test.ts` (also on Postgres) |
| Two guardians in disagreement over a child's messaging: any guardian's *off* ended every consent and any guardian could switch it on again (an owner decision) | Authority recorded per guardian link (`decides`, `objects_only`, `none`), since [ADR 0052](../architecture/decisions/0052-youth-messaging-interim-safeguards-pending-legal-review.md) a recorded decision whose restriction takes effect only when verified; an objection that no consent overrides until every guardian who decides agrees again or a safeguarding administrator resolves it; one lock per child and group so *on* never beats *off*; the other guardians told only that agreement is needed ([ADR 0049](../architecture/decisions/0049-guardians-in-conflict-and-a-reported-adult-is-not-told.md), migration 0291) | `tests/youth-guardian-conflict.test.ts` (also on Postgres), `tests/youth-messages-races.test.ts` |
| A report in a youth thread told the supervisors and the guardians, and muted the reported adult (who could still read it) (an owner decision) | The reported adult told nothing by any channel and restricted at once behind a neutral line, a conflict guard for staff who are the accused, evidence read one report at a time with each reading recorded, a moderator's case as the only way they are ever told ([ADR 0049](../architecture/decisions/0049-guardians-in-conflict-and-a-reported-adult-is-not-told.md), migration 0291) | `tests/youth-reported-adult.test.ts` (also on Postgres), `tests/youth-safeguarding.test.ts` |
| Ladder court time: both players confirmed even a time they had both already agreed (an owner decision) | An exact day and start one proposed and the other accepted unchanged makes the hold confirmed, each agreement kept; a manager's time stays tentative, and a manager's material change is tentative again ([ADR 0050](../architecture/decisions/0050-ladder-agreement-counts-and-expired-holds-do-not.md), migration 0292; a counter-proposal then stayed tentative, settled in the rows below) | `tests/ladder-agreement-and-active-holds.test.ts` (also on Postgres), `tests/ladder-hold-agreement-ui.test.tsx` |
| An expired or released ladder hold still counted to a player's weekly cap (an owner decision) | Only live holds count towards the active limit; a separate limit on abandoned holds was added ([ADR 0050](../architecture/decisions/0050-ladder-agreement-counts-and-expired-holds-do-not.md), migration 0292) and then replaced by one on a player's own cancellations only (the rows below) | `tests/ladder-agreement-and-active-holds.test.ts` (also on Postgres), `tests/ladder-hold-limits-and-expiry.test.ts` |
| Cancellations by the venue refunded online payments on some paths only (a court taken out of service and a class called off left them to staff, a tournament called off and shares paid by other players the same) | One policy: back through the gateway wherever it has a refund API, whatever the venue chose for customers' own cancellations, else owed for staff with its due date | `tests/venue-cancel-refunds.test.ts` (also on Postgres) |
| Ladder court time: a time the accepter named was a counter-proposal the proposer had not agreed, so the hold was tentative and both confirmed it (the first open question of [ADR 0050](../architecture/decisions/0050-ladder-agreement-counts-and-expired-holds-do-not.md)) | A counter-proposal is its maker's recorded agreement, makes no hold and reserves nothing; the other player's explicit acceptance of exactly it makes the confirmed hold and the maker is not asked again; proposals carry a revision, so a superseded one is refused, and a material change supersedes earlier agreements ([ADR 0051](../architecture/decisions/0051-a-counter-proposal-is-an-agreement-and-expired-holds-are-no-ones-fault.md), migration 0293) | `tests/ladder-counter-proposals.test.ts` (also on Postgres), `tests/ladder-hold-agreement-ui.test.tsx` |
| Ladder court time: an abandoned hold was charged to the player who made it, so an unresponsive opponent could run up the creator's count (the second open question of [ADR 0050](../architecture/decisions/0050-ladder-agreement-counts-and-expired-holds-do-not.md)) | Nobody is charged for an expired or unanswered hold; only a player's own cancellation of a capacity-reserving hold counts, 6 in 7 days pause new holds for 24 hours (never proposing, countering, accepting or playing), lifted by a manager; a neutral history records who proposed, countered, accepted, cancelled or did not respond ([ADR 0051](../architecture/decisions/0051-a-counter-proposal-is-an-agreement-and-expired-holds-are-no-ones-fault.md), migration 0293) | `tests/ladder-counter-proposals.test.ts` (also on Postgres), `tests/ladder-agreement-and-active-holds.test.ts` (also on Postgres) |

## Production readiness

Implementation status ([feature status](../product/feature-status.md)) says
what is built and tested; this is what that does not show. Evidence is from
the code and tests as of 24 October 2026. What each row means for the launch
is under [what the launch depends on](#what-the-launch-depends-on).

| Concern | State | Evidence and what remains |
| ------- | ----- | ------------------------- |
| Load at marketplace size | Measured on one machine, not in production | At 400 venues and 918,000 bookings: a search near a point in 98 ms (p50) and 155 ms (p99), a booking in 12 ms, fifty bookings at once with no errors, and mixed traffic at 84 operations a second on four cores with no errors ([benchmark](../development/testing.md#results)). Bookings racing for one court, a shared floor, a hall or a coach end with the right number through and the rest refused within a second (`tests/contention.test.ts`). Not yet measured: more than one app instance, a managed database, real network latency |
| Double booking and capacity | Enforced by the database | An exclusion constraint on held time per space and a capacity trigger refuse overlaps whatever writes them, raw SQL included (`tests/capacity.test.ts`, "is still the database that prevents overbooking"); expired offers are let go before a claim. Truly parallel only on the Postgres run ([booking concurrency](../architecture/booking-concurrency.md)) |
| Spending credit and pass entries | Spent once | Serializable transactions with retry; `tests/concurrency.test.ts` ("spends credit once", "refunds a pass entry once") on Postgres |
| Refund races and crashes | A cancellation and its refunds are one transaction (M15); Stripe refunds are claimed before Stripe is asked (M9) and finished by the scheduler after a crash; a second payment for something paid is owed back, not kept (M12) | Two cancellations of a paid booking at once, and a class called off while a place in it is cancelled, refund once (`tests/refund-recovery.test.ts`). A crash before the request, after Stripe accepted it but before it was recorded, while recording, and during reconciliation each end in one refund; no transaction is open while Stripe is asked (`tests/refund-crash.test.ts`). Against a stand-in for Stripe only |
| Negative stored credit | Possible on purpose after a chargeback | Reported apart, as owed by customers, never netted against credit held (M14); no database guard |
| Money outside the books | None known | Money kept from hire deposits is receipted (M13); everything else that takes money is receipted |
| Linked courts in reports | The floor counted once (B11, fixed) | `tests/reports-floor.test.ts`: a hall sold as one pitch reads full; a block on the pitch comes off both courts' floor once |
| Identity | Accounts are identities; phone numbers are not, unless proved | A number is proved only where WhatsApp or SMS is configured, and those are tested against fakes. Online, membership benefits, sign-offs and an account's waiting-list places need the account's proved number or a link to the account (S12, S13); at the counter staff take the number on their word ([authentication](../architecture/authentication.md), [privacy](../architecture/privacy.md)) |
| Integrations | None checked against the live service | Every payment, message, e-invoice, sign-in and storage integration is tested against fakes ([below](#integrations-awaiting-live-verification-or-a-partner)); rows that take money or send messages name their leg in feature status |
| Backup and restore | Restored and compared on both engines, locally; off-site restore not verified against a real bucket | The scripts test backs up a venue's settings, a customer's credit, a paid booking and a photo, changes them all, restores, and compares every row of the main tables, each balance and each photo's hash (`tests/backup-scripts.test.ts`). Each snapshot is a set with a manifest of hashes; a set is fetched back from a stand-in S3 service, checked, and restored in a drill aside without touching the live data; a damaged part is caught. A `pg_dump` copy made by the app is listed, not loaded, before it is kept (the drill loads it). RPO up to 24 hours; RTO measured locally at about 2 minutes' restore for the benchmark database. Remains: the off-site drill against the real provider with a read key, on an isolated server ([backups](../operations/backups.md#restoring-from-the-off-site-copy)) |
| Continuous integration | Not used, by the owner's decision for cost (accepted, 6 November 2026): GitHub Actions workflows start only by hand | Release verification is `node scripts/verify.mjs release --pg docker` on the AI development VM, with its report in `artifacts/verify/` and its record in [testing](../development/testing.md#release-records). No GitHub Actions run is evidence of anything; a release PASS is of one source digest, and `node scripts/verify.mjs check` says whether it still is |
| Open games and matchmaking | The last place goes to one person; a game moves only with its players' answers; suggestions bounded | Every change that takes or frees a place locks the game's row first (B16, `tests/matchmaking.test.ts` on Postgres). Moving a game with players holds the new time as a claim until each has answered; two moves at once, and a join racing a proposal, leave one outcome (`tests/game-moves.test.ts` on Postgres). A ranking reads at most 300 candidate games, and a host's suggestions at most 500 opted-in players; neither is measured at marketplace size. Levels and ages are self-declared and never verified; a link to a private game, and its short code, is a bearer secret until withdrawn or expired, and a link made before migration 0349 has no code (the host makes a new one). Emails of invitations, held places and suggested games go through the outbox, so their delivery is the email integration's |
| Staging | On this machine, proven by hand; remote never run | `npm run stage -- run` builds the image, runs it on Postgres 16 with synthetic data, passes smoke, browser and acceptance suites and removes everything ([testing](../development/testing.md#staging-and-real-services)). It needs a Docker daemon. The DigitalOcean variant is tested against a stand-in API only, and no provider credential has been available to run the real-service checks |
| Operational dependencies | Documented | The scheduler runs inside a long-running `next start` (or the operator's cron with `MYSENAM_SCHEDULER=off`); more than one instance needs `MYSENAM_RATE_LIMITS=shared`, one `MYSENAM_SECRET`, a photo bucket, and accepts a minute's lag on catalogue changes ([architecture](../architecture/overview.md#more-than-one-instance)) |

## Integrations awaiting live verification or a partner

Implemented and tested against fakes only. Each needs one real check before it
is relied on ([launch checklist](../operations/deployment.md#before-going-live-what-only-a-live-account-can-prove)).

| Integration | State | Launch impact |
| ----------- | ----- | ------------- |
| Billplz (FPX, cards, callbacks, X-Signature) | Needs sandbox verification | Where a Malaysian venue takes payment online |
| Stripe Checkout, webhooks, refunds, disputes, renewals | Needs test-mode verification | A Singapore install; renewals; the platform's invoices through Stripe |
| WhatsApp Cloud API (templates must be approved by Meta) | Needs approval and a live send | Only where switched on: email works without it |
| Email (SMTP or Amazon SES), including SPF/DKIM and calendar invites | Delivered to one inbox with DMARC, DKIM and SPF passing (10 November 2026); production access, bounces and calendar invites not yet checked | Any launch: confirmations go by email |
| Malware scanner (ClamAV, always-on or started on demand) | Verified in the development container with the official signatures, always-on and started on demand (start to answer 10.3–10.6 s, peak 972 MiB); not verified on a real Droplet: the kit's set-up in either mode, free memory with the app and Postgres running, clamd's load time on a shared vCPU, and the freshclam timer over days. On demand, the first document after an idle spell waits up to about a minute plus clamd's load before release | Any install taking supporting documents: without a scanner, documents wait in quarantine, unopened |
| SMS (Twilio or HTTP gateway) for phone codes | Needs a live send | Only where phone checks use SMS |
| LHDN MyInvois | Needs sandbox (preprod) verification | Only for venues (or a platform) that must e-invoice |
| Google sign-in | Needs a registered redirect URI | Only where switched on: password sign-in works |
| S3-compatible off-site backups and photo storage | Needs a real bucket. Tested against stand-ins for S3 and B2 only: B2's acceptance of a `writeFiles`-only key for uploads, its signing region, Object Lock default retention and versions listing are unverified until `npm run verify-offsite -- --go` passes against a real B2 (preferred) or S3 bucket | Off-site backups: any launch. A photos bucket: before more than one instance |
| DigitalOcean (remote staging only) | Needs a token for a separate team, scoped to droplets, tags and registry read, and an agreed spend; tested against a stand-in API | None: local staging works without it |
| Xero (live accounting push) | Tested against a stand-in only; needs the owner's Xero developer app and a demo company, then `node scripts/verify-xero.mjs`; data abroad needs approval ([Xero](../integrations/xero.md#verifying-against-a-demo-company)) | Only a venue that switches the push on: the export works without it |
| Reserve with Google | Feeds only; needs Actions Center partner approval and a booking server that is **not built** | None |
| Smart locks (TTLock, Igloohome) | Not built; blocked on vendor credentials | None |
| A venue's own door or turnstile on the entry API ([for devices](../integrations/external-api.md#for-devices)) | Built and tested on MySenam's side; no real device has called it | None: a venue chooses to install one |
| Stripe Connect payouts, Singapore InvoiceNow, web push, LINE, Zalo | Not built; each needs a partner or contract | None |

## Deliberately unsupported

- **Demand-based ("surge") pricing.** Raising prices when busy teaches regulars
  to wait and reads as a trick where a court is a known price. Venues have
  fixed peak and off-peak bands, holidays, an opt-in last-minute discount and
  a free hour for regulars instead.
- **Referral credit** ("give RM10, get RM10"): with bookings by phone number
  and no proof two numbers are two people, it pays people to refer themselves.
- **Off-site copies need a declared location.** Nothing is copied until
  `OFFSITE_DATA_LOCATION` is set, while it disagrees with the country a B2 or
  S3 endpoint names, and nothing abroad until the transfer is approved and
  encrypted ([backups](../operations/backups.md#where-the-data-may-go)). For
  other providers the declaration is not checked. With Backblaze B2 (no Asian
  region) every copy is a transfer abroad, and the legal points in
  [privacy](../architecture/privacy.md#backups-held-abroad) are open.
- **A signed backup set proves the server made it, not that the server was
  sound.** After a server compromise, sets made since may carry altered
  data under a valid signature; a recovery point from before it is chosen by
  upload time ([backups](../operations/backups.md#threat-model-what-each-protection-proves)).
- **One country per install.** Malaysia and Singapore are separate installs
  ([regions](../product/regions-and-tax.md)).
- **Storefront domains are not data separation.** A business needing its own
  customers and database gets its own install
  ([ADR 0005](../architecture/decisions/0005-shared-marketplace-and-own-installs.md)).
- **Software cannot stop tailgating.** A venue's own turnstile may now ask
  MySenam who may enter ([doors and turnstiles](../features/venue-operations.md#doors-and-turnstiles));
  a door with a door code is still one code per lock, per-person lock credentials
  wait on a vendor, and software can attribute an entry but not stop a second body
  following the first: that is the turnstile's ([venue operations](../features/venue-operations.md)).

## Gaps in verification and documentation

| Gap | Consequence | Priority |
| --- | ----------- | -------- |
| Browser tests drive the main journeys: twelve end-to-end checks ([testing](../development/testing.md#end-to-end-tests)) and seventy-one acceptance scenarios ([testing](../development/testing.md#visual-acceptance-scenarios)), among them a venue's set-up from sign-up to its first booking, changing a booking's time, and a tournament's whole run from set-up to corrections; emailed confirmation, waiting-list offer and password-reset links are followed from the acceptance server's log (skipped against a deployment) | Those are checked by route and unit tests, not a browser | P2 |
| Speed on a phone has been measured only in a throttled Chromium on the development VM (4× CPU slowdown, 400 ms added to each request, 1.6 Mbit/s down: [the mobile audit](../audits/mobile-speed-and-accessibility-2026-11-25.md)), never on a real mid-range phone or a real Malaysian mobile network, and `scripts/mobile-audit.mjs` is run by hand, not by CI | Real devices and networks will differ; the relative changes are what the measurement supports | P3 |
| The suites run on the day they are run: tests build their dates from today, and a test that depends on the weekday (a weekend is peak all day) or the hour is found only when the date reaches it; four were found and fixed this way in round 8 | A run can fail on the calendar rather than the product; the failure names its test, and the fix is to the test | P3 |
| The acceptance scenario *Accounts AG* cannot set itself up between 23:00 and 24:00 Malaysia time: it books the next whole hour and invoices up to today, and in that hour the booking falls tomorrow | A full acceptance run in that hour fails that scenario on the clock, not the product; run outside it or re-run the file | P3 |
| `/terms` and `/privacy` are drafts that describe the software; not reviewed by a lawyer, nor are their translations; the terms are English only. The privacy notice names a contact only once `OPERATOR_NAME` and `OPERATOR_EMAIL` are set | Legal exposure | P1: [blocks any launch](#blockers-for-any-launch) |
| The [incident-response procedure](../operations/incident-response.md)'s breach-notification rules for Malaysia and Singapore are summarised from the regulators' guidance, partly through law-firm summaries (Malaysia's regulator's site was unreachable when it was written), and who must notify for which data is not settled | An operator could notify late or the wrong party | P1: [blocks any launch](#blockers-for-any-launch) until a lawyer confirms it |
