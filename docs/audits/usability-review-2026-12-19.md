# Usability review, 19 December 2026

A review of everyday use, done on the branch `claude/preview-recruitment` (from
commit `73bcedbb`). It looked for the problems feature tests tend to miss:
actions hidden or out of sight, confusing navigation, steps nobody needs,
controls that behave differently for the same job, and mistakes that are hard
to undo. It covered three people: a customer booking and paying, front desk
staff during a shift, and a venue owner setting up and running branches.

## How it was done

- **Finding.** Three readers each walked one person's screens in the code, from
  the components and the routes behind them. This was static review: nothing
  was used in a browser at this stage.
- **Confirming.** Before anything was changed, each finding was checked against
  the code it named. A finding that the code did not bear out was dropped. One
  note, that the counter form's *Take payment now* started on Cash, was out of
  date: it was fixed before this review as B78, and no counter method starts on
  Cash today.
- **Fixing.** Each fix came with a test that reproduces the problem. For the
  refusals kept on the day list (ES1), putting the old code back made three of
  the new tests fail.
- **Recording.** Fixes are in [feature status](../product/feature-status.md),
  each row citing its tests. The defects (B258 to B265, and B266 to B273 found
  while fixing them) are in
  [known limitations](../roadmap/known-limitations.md#the-usability-review-of-19-december-2026),
  all fixed the same day; design choices still to be made are in the
  [roadmap](../roadmap/roadmap.md) as PROPOSED.

Identifiers here are this review's own: EP for the customer, ES for staff, EO
for the owner.

## Customers

| ID | Found | Now |
| -- | ----- | --- |
| EP1 | My Booking's cancel preview promised a refund, and then the cancellation refused it. This happened on a late booking at a venue that allows no late cancelling. | Fixed: the preview and the cancellation ask one check (`customerCancelCheck`), and a refusal is shown with the venue's contact. A started booking is now refused as *already started* at any cutoff; before, it read *at least N hours before*. |
| EP2 | After paying online for a split share, an entry, a league fee or a game share, the return page had no way back to what was paid for, and gave the unpaid case no next step. | Fixed: each kind links back, whatever the answer. A split share shows *Try again* or *Check again*. Tested only against a fake gateway. |
| EP3 | Any refusal on a waiting-list offer hid *Claim*, even one that left the offer standing. The way out said *Back to classes*. | Fixed: the offer is read again and kept, with the reason under *Claim*. |
| EP4 | On My Booking, *Pay* sat below other sections, and *Book again* showed on upcoming bookings. A started booking still offered changes. | Fixed. |
| EP5 | A booking opened from the account's list could not be left with Back. | Fixed: a history entry holds the booking code only, never the phone. |
| EP6 | *Let it go*, leaving a game's waiting list and withdrawing a join request acted in one tap. | Fixed: they ask first. *No thanks* stays one tap. |
| EP7 | The guest email field did not say what the email is for. | Fixed: it says the email gets the booking link back. |
| EP8 | *See your waiting lists* did not go to them. | Fixed. |
| EP9 | On the booking grid, a disabled cell says why only on hover. | Fixed (B265): a tapped cell says why in the page. |
| EP10 | The door's self check-in allowed checking in before the waiver was ticked, and gave no way to buy a pass when there was none. | Fixed. |
| EP11 | My Booking's *Sign in* lost the page. | Fixed: it returns here, and only to a safe address. |
| EP12 | The split payer's form had unlabelled fields and English-only refusals. | Fixed: refusals now have codes and are said in the payer's language. |
| EP13 | Found in the browser walk: a booking checked in before its start still offered *Change date or time* and *Cancel booking*, and both were refused after the tap. | Fixed: both are hidden once checked in, with a sentence saying staff decide. |
| EP14 | Reported by the venue owner after the review: on a phone, choosing a view in the account page's menu pulled the page down to it (B268). | Fixed: the view changes where the page is; Back returns the last one. |
| EP15 | Reported by the venue owner: signing out was only at the foot of *Settings & data* (B269). | Fixed: in the header's account menu and the phone's ☰ menu. |
| EP16 | Found by the phone sweep below: about ninety customer controls were under 44 px to a finger, the touch rule covering the staff dashboard only (B267). | Fixed: the rule covers every page; a scan of the customer source holds it. |
| EP17 | Found by the phone sweep: *Your ratings*, signed out, was one link with no heading (B270). | Fixed: heading and a *Sign in* button. |

## Front desk

| ID | Found | Now |
| -- | ----- | --- |
| ES1 | A refusal on the day list disappeared at the next refresh (every minute, or on coming back to the tab), often before staff had read it. The schedule did the same with a refused block. | Fixed: background refreshes keep a refusal until staff act on it or dismiss it. |
| ES2 | The kit hand-over and take-back panels opened off-screen. | Fixed: they open as focused panels, in view. |
| ES3 | The *in* chip checked a customer out in one tap, and *left* looked like a button but did nothing. | Fixed: both are status chips now, and *Check out* asks first. |
| ES4 | A blocked schedule cell was released in one tap, without its reason being shown. | Fixed: it opens a panel with the reason, and the help above the grid says so (found in the browser walk). A past cell now says the time has passed and blocks only from *Block anyway* (B258). |
| ES5 | The no-show badge said what it meant only in a tooltip. | Fixed: it says *2 no-shows*. |
| ES6 | *Today* and the scanner showed the full price, not what is still due. The scanner also sent no amount for the counter to check against. | Fixed: both show what is due, and the scanner sends the amount shown. *In & paid* in one step sent none either (B259); it now does, and was fixed the same day. |
| ES7 | Counter forms started on Cash, and a tournament or league fee could be marked unpaid in one tap. | Fixed: no method is chosen until staff choose one, and taking a paid mark back asks first. |
| ES8 | *Handed back RM X* acted in one tap. | Fixed: a dialog names the amount, the customer, the booking and the method. |
| ES9 | Staff retype a customer's number to see their credit. | Fixed: a booking's *Open in Credit & passes* looks the number up there, never putting it in the address (B262). |
| ES10 | The venue and the filters were lost on changing tab. | Fixed: every screen follows the dashboard's venue (B260), and the day list's filters are kept in the address (B263). |
| ES11 | The cash-up and the payments to check are in tabs staff don't expect. | Built: *Cash-up* on *Today*, and a line for payments to check that opens them. |
| ES12 | *and n more* on *Today* looked like a link but did nothing. | Fixed: it opens the list it counts. |
| ES13 | *Cancel* on a booking row could be read as closing a menu. | Fixed: it reads *Cancel booking*. |
| ES14 | Pressing Enter in a field of the walk-in sheet booked unpaid. | Fixed: only the button books. |
| ES15 | Refusals that only a manager may override named no next step. | Fixed: each says *Ask a manager* and where (B264); the Tamil awaits a native check. |

## Owners and managers

| ID | Found | Now |
| -- | ----- | --- |
| EO1 | Each tab kept its own chosen venue, so two screens could show two branches. | Fixed: one venue in the address, shared by every tab and screen (B260). |
| EO2 | The venue details page is long. | Built: headed parts and a jump list. |
| EO3 | A save's result appeared at the top of the page, far from the button pressed. | Fixed for venue details, the pin, closed days, courts and the door. Other editors use the banner, which now scrolls into view. |
| EO4 | The guide's *Open* went to the right tab but not to the form. | Fixed: 27 steps name the form they need. |
| EO5 | The go-live banner never said the venue needs a map pin, and its items were not links. | Fixed: they are buttons, and the hours step mentions the pin. |
| EO6 | Unsaved edits were lost without a word on changing tab, venue or page. | Fixed (B261, B271): about forty editors, switching inside two of them, and the browser's Back. |
| EO7 | Some editors save as they change and others with *Save*. | Proposed on the roadmap. |
| EO8 | A court, or a branch still being set up, cannot be removed. | Built: a court is retired; a branch that sold nothing is removed (ADR 0118). |
| EO9 | The door button did not say what it opens. | Fixed: it reads *Door code*, with a staffed or unmanned badge. |
| EO10 | The set-up list and the go-live banner disagreed, and *Hide* hid the checklist for good. | Fixed: it folds to one line with *Show again*, and both read again when the page comes back into view. |
| EO11 | Several tab names don't say what is in them. | Proposed on the roadmap. |
| EO12 | Queues waiting on staff are folded inside their tabs. | Built: a line on *Today* for each queue with something waiting. |
| EO13 | Small dead ends: first-run tab names were not buttons, closed days showed as stored dates, and the no-venues notice used another tab name. | Fixed. |

## Verified

Checks run on the merged branch:

- `npx tsc --noEmit -p .`: no errors.
- `npx eslint` on every changed file: clean.
- `npm run docs:check`: every check passed.
- Each fixer's affected tests, run in memory on PGlite and in jsdom: about 190
  files in all, every one passing.
- The whole PGlite suite on `b013a354`, the three fixes merged: 965 files
  passed, 1 failed, 4 skipped as expected (10,488 tests passed). The failure
  was `tests/guide-setup-ui.test.tsx`, *invites staff through the staff
  route*. It passed alone, but it had now failed under load in three runs, one
  of them on the base commit. Its cause was a real race (B266, fixed): the
  staff card could be sent before it knew whether a password was needed. The
  file then passed three times running.
- B259's new route test fails with the fix reverted and passes with it. So does
  EP13's.
- On the throwaway PostgreSQL 16 server (production runs 19), the six database
  test files this round changed: 80 tests, all passed.

### Browser walk

A production build ran on this machine against synthetic demo data on
PostgreSQL 16. Staff screens were checked at 1280 pixels and My Booking on a
390-pixel phone, through links signed by that install. Seen working:

- *and n more* opens the day list filtered to unpaid.
- *in & pay later* leaves an *in 5:23 PM* status chip and a separate *check out*
  button. That button asks first: "Check … out of MS-…? The time they left is
  recorded now. It cannot be taken back."
- A blocked cell opens its reason with *Release* and *Cancel*.
- *Door code* opens with the code field focused.
- The venue in the address follows from Credit & passes to Reports. The counter
  sale is the one that does not (B260).
- My Booking:
  - an upcoming booking's cancel dialog says that nothing was paid, so nothing
    comes back;
  - a past booking offers *Book again* and an upcoming one does not;
  - a checked-in booking's cancellation shows the refusal with the venue's
    number. That walk also found EP13 and the stale help text over the
    schedule (ES4), both fixed.

No gateway, email or WhatsApp was used. The walk did not cover the return page
after paying, the split payer, game confirmations or the owner's unsaved-edits
guard; those rest on their component tests.

### Phone sweep

The owner found EP14 and EP15 on a phone, which the review had missed: its walk
looked at My Booking on a phone and staff screens on a desktop, and never moved
between the account page's views or looked for signing out there. So a sweep
followed, on a production build with synthetic data on PostgreSQL 16, in
Chromium emulating an iPhone 13 (390 pixels, touch): 26 public pages as a
guest, and 15 signed-in pages for two personas (a regular and a parent). On
each it looked for sideways scrolling, the bottom bar covering the page's end,
taps that moved the page, controls with no name, controls under 44 pixels and
failed requests, and on the account page it chose each of the six views.

Before the fixes it found EP16 and EP17. After them, on `abdc9a36`:

- The account page's six views each left the page where it was and the menu
  at the same place, for both personas; *Sign out* was in the ☰ menu.
- Nothing a person taps was under 44 pixels but the skip link (drawn only on
  keyboard focus) and a venue's name inside a game's line of text (exempt in
  WCAG 2.5.8).
- No sideways scrolling and no bottom bar over a page's end.
- What it flagged and was checked as intended:
  - the jumps on *Classes* and *Play* are links to a section of the same page;
  - the controls it read as unnamed are inside a folded *More* or a hidden
    form, and have names;
  - *For venues*, *Pricing*, *List your venue* and *Make it happen* answer 404
    because this install is not a marketplace;
  - the guests' 401s on *My teams* and *Your ratings* are answered with a
    *Sign in* on the page.

The same sweep of the staff dashboard, as a manager on a phone and an iPad
Mini, opened each of its eleven tabs. It found no sideways scrolling, no page
error and nothing under 44 pixels but the 24-pixel checkboxes the design
system sets. It found B273: on a phone the tab chips fill most of the first
screen, so choosing *Credit & passes* changed content below the screen and
nothing seemed to happen; a tab chosen now brings its content into view. It
also showed *Retire a court* as the first section of *Courts & rates*, though
retiring is rare, so the section moved to the foot of the tab.

This was a lab browser, not a real phone.

### Form review

The owner then found that no password field could show what was typed, and
that the venue map filled nothing in (B274, B275): the walk had checked that
forms worked, not what a person expects of them. So every form in the source
was read for the conveniences people take for granted: a label that stays,
the browser filling in only the person's own details, the phone keypad for a
phone, Enter sending a short form, a way to copy what is shared, a picker for
dates and times. It found 34 gaps, and the fixes are in
[feature status](../product/feature-status.md) (*Forms say what each field
is…*, *Copying what is shared*, *Changing the account's name*). Defects among
them were B276 to B279: a recovery code that a phone's number pad could not
type, Enter in the family picker sending the form around it, a cleared search
still filtering, and peak times a phone could not type. Changing an account's
email was left [proposed](../roadmap/roadmap.md), since it moves which bookings
the account sees.


### Journey walk

The owner then asked whether setting up a venue, organising games and the
rest were as easy as they should be. The reviews above had looked at screens
and forms one at a time, never at whole jobs, so four journeys were walked end
to end in a lab browser emulating a phone (390 pixels, touch), with staff
screens also at 1280, on production builds of `77531404` against synthetic
data on PostgreSQL 16:

- **Setting up a venue from nothing,** on a blank marketplace install, from
  the owner's sign-up through approval to a customer's first booking (about 95
  taps).
- **Organising games,** with three accounts: opening a game and inviting,
  joining from a WhatsApp link signed out and in, a weekly game, a group
  plan's date poll, a private group.
- **Competitions and programmes:** a tournament from set-up to champion, box
  and team leagues, classes, coaching, ratings.
- **A player's everyday use over weeks:** a first visit as a guest, the same
  slot every week, booking for others, account settings and languages.

Each walker confirmed what it saw in the code and checked the decision records
before calling anything a defect. The defects found and fixed the same day are
B280 to B333 in
[known limitations](../roadmap/known-limitations.md#the-usability-review-of-19-december-2026),
with S71 to S73 for the three paths that change who may do what (adding a
guest booking to an account by its own link, accepting an invitation sent to
your own address under the new [ADR 0119](../architecture/decisions/0119-accepting-an-invitation-sent-to-your-own-address-is-agreement.md),
and a sign-up link that keeps where it was going). The most serious were a new
owner's two-factor recovery codes never being shown (B280), a player able to
report a tournament result before the match was played (B322), and a guest's
booking dropping out of sight once they made an account (B302). Larger ideas
the walk raised (a customer moving a whole weekly booking, classes on a court,
a term's waiting list, reminding unpaid entries) are PROPOSED in the
[roadmap](../roadmap/roadmap.md), not built.

The fixes were checked by their own tests, each written to fail without its
fix, and by the whole suite; the screens most changed were looked at again in
the browser. Translations into Malay, Chinese and Tamil were written by the
fixers and still want a native speaker's check.
