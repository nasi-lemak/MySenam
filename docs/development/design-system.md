# Design system

How MySenam's screens are built from one set of parts, so a customer, a coach and a member of staff meet the same
product. The colours, typeface and tiles themselves are in [images](images.md#brand-colours) (ADR 0081); this page is
the rules for using them and the shared components that carry those rules
([ADR 0101](../architecture/decisions/0101-a-thin-component-layer-and-design-rules.md)). The audit that measured where
the screens stand against these rules is the
[product redesign audit of 10 December 2026](../audits/product-redesign-2026-12-10.md).

## The components

The shared layer is `src/components/ui/`, plain React and Tailwind on the role tokens in `src/app/globals.css`, with no
component library. A screen asks for a job, never writes a control's classes itself. New and changed screens use these;
older screens move over as they are touched (the audit counted 100 primary-button styles, 104 card styles and 63 pill
styles in use).

| Part | File | What it is for |
| --- | --- | --- |
| `Button`, `ButtonLink`, `buttonClass` | `ui/Button.tsx` | Every button and button-looking link: six jobs (below), three sizes, a `busy` state |
| `ConfirmDialog`, `useConfirm` | `ui/ConfirmDialog.tsx` | In place of the browser's `confirm()`: says the consequence, starts on the safe choice |
| `AskTextDialog`, `useAskText` | `ui/ConfirmDialog.tsx` | In place of the browser's `prompt()`: a labelled field, an answer required where it must be, `null` when closed |
| `FormError`, `invalidProps` | `ui/FormError.tsx` | A form's error as an alert, with the fields it concerns marked invalid |
| `Announcer`, `announce` | `ui/Announcer.tsx` | The one live region: what an action did, said to a screen reader |
| `ScrollRegion` | `ui/ScrollRegion.tsx` | A wide table or code sample that scrolls in its box: reached by the keyboard and named while it overflows ([below](#tables-that-scroll)) |
| `Dialog` | `components/Dialog.tsx` | Every overlay: focus moved in, kept in, Escape, given back |
| `StatusPill` | `components/StatusPill.tsx` | Every status: an icon and a word in one of five tones, never colour alone |
| `EmptyState` | `components/EmptyState.tsx` | An empty list that says which kind of empty it is and what to do |
| `Glyph` | `components/Glyph.tsx` | Sports and activities (ADR 0084) |

## Buttons

- **`commit`** (lime, ink on it): the moment money or a place is committed: *Book*, *Pay*, *Confirm*. At most one on a
  screen (ADR 0081).
- **`primary`** (brand blue): the main action of a screen or card that is not a commit.
- **`secondary`**: an action beside the primary one.
- **`quiet`**: a low-key action in a list or toolbar.
- **`danger`**: what cannot be undone, always behind a `ConfirmDialog` that says what happens.
- **`link`**: an action inside a line of text.

Sizes: `lg` 44 px for customers' touch targets, `md` 40 px, `sm` 32 px for staff density; on a touch screen every
size is 44 px. Nothing a person taps is under 24 px (WCAG 2.2, 2.5.8). A control that is not a `Button` (a link in a
line, a field, a chip) is 44 px tall on a phone and on any touch screen with `TAP` (its own height again from 640 px
with a mouse) or `TAP_NAV` (the header's, 36 px from 1,024 px with a mouse), both in `ui/Button.tsx`. One drawn at a
compact height of its own (`min-h-9`) adds `pointer-coarse:min-h-11`, and a square one (`h-7 w-7`)
`pointer-coarse:min-w-11` too; one with none (a field, a chip, a `summary`, a button `py-1`) takes 44 px from the
base rule in `app/globals.css`, on every page where the primary pointer is coarse (B267). The way back to a page's
parent list (*← Tournaments*) is `BACK_LINK` (`ui/player-surface.ts`). `tests/components/tap-targets.test.tsx` scans
the customer source, as it does the staff source, for a compact height without a touch height. A box to tick is
drawn at least 24 px on a touch screen (`app/globals.css`), its label the larger target where it is one.
While the server has not answered, a button is `busy`: disabled, `aria-busy`, and saying so (*Recording…*). Nothing
looks done before it is.

### Staff controls on a touch screen

The staff dashboard keeps its density with a mouse (28 to 40 px) and is 44 px to a finger (B97):

- **A staff control drawn at a compact height of its own** (`min-h-6` to `min-h-10`, `h-6` to `h-10`) carries
  `STAFF_TAP` beside it, or `STAFF_TAP_ICON` where it is an icon or one character wide (✕, +, −), which is 44 px wide
  as well; both in `ui/Button.tsx`. `tests/components/tap-targets.test.tsx` scans the staff source for a compact height
  without one.
- **A staff control with no height of its own** (`py-1 text-xs`, a field, a `summary`, a label round a box to tick)
  needs nothing: where the primary pointer is coarse (on every page, the dashboard and its dialogs in the body
  included) the base rule in `app/globals.css` makes it 44 px tall and a button 44 px wide, its words centred. In the
  base layer, so a control's own size classes win; that is why a compact one carries `STAFF_TAP`.
- **The visible size and the target are two things.** A control drawn small on purpose (the help tip's 28 px "?" with
  a mouse) keeps its look with `TAP_HALO`: an invisible 44 by 44 area centred on it (`.tap-halo::after`). The help
  tip sits close to fields, so where the primary pointer is coarse its circle itself is drawn 44 px and the halo adds
  nothing; the halo serves a hybrid's secondary touch screen. Only where nothing
  else a person taps is within 22 px of its centre, so no two targets overlap; where controls sit closer (a row of
  chips, the steppers of *+ Extras*) the box itself grows instead. A box that grows changes the layout and never
  overlaps.
- **Which pointer.** `STAFF_TAP` and the dashboard's rule follow the primary pointer (`pointer: coarse`): a phone, a
  tablet at the counter, a touch screen used by touch. A touch laptop or a tablet with a trackpad, whose primary
  pointer is fine, keeps the staff density, since growing every control there would undo it for the mouse that is
  mostly used (and its compact controls are over WCAG 2.2's 24 px). `TAP_HALO` follows any pointer
  (`any-pointer: coarse`): it changes nothing on screen, so a hybrid's touch screen gets the larger target at no cost.
- **Not grown:** a link inline in a line of text, whose size is the line's (exempt in WCAG 2.5.8).
- **Measured** in a browser by `scripts/measure-staff-targets.mjs` on a build: the dashboard's tabs on a phone
  (390 × 844), two tablets (1024 × 768, 820 × 1180) and a desktop with a mouse; it lists every control under 44 px
  on touch, by its target, any two targets that overlap, and the desktop's heights to compare with a run before a
  change ([testing](testing.md#mobile-speed-and-accessibility) has how to run it). Measured on 11 December 2026 on a
  build with synthetic data, twelve tabs and the walk-in sheet: on the phone and both tablets every control a person
  taps is 44 px or more and no two targets overlap, the one exception being *Skip to content*, which is not drawn until
  a keyboard focuses it; with a mouse the heights are as before the change (most between 28 and 36 px).

## Colour, type and space

- **Colour by role.** Screens use the role tokens: `primary`, `accent` (commit only), `canvas`, `surface`, `line`,
  `line-strong`, `fg`, `fg-muted`, `fg-subtle`, and `success`, `warning`, `danger` with their `-soft` grounds. The
  brand scale stays the storefront's to replace. No other hue outside pictures and tiles.
- **Two densities.** Customer screens: body 16 px, secondary 14, captions 13 at the least, controls 44 px. Staff
  screens: body 14, tables 13, captions 12, controls 32 px. No pixel font sizes.
- **Four radii** (`rounded-lg` 8, `rounded-xl` 12, `rounded-2xl` 16, `rounded-full` for pills and avatars) and **two
  elevations** (`shadow-sm` for raised cards, `shadow-2xl` for overlays).
- **Text never takes opacity** to look faint; it takes `fg-subtle`, which keeps its contrast.

## Cards, sections and status

- **A card is an object** you open or a record that stands alone (a booking, a game, a venue, a competition). A
  section of a page is a heading and space, not a card. No card inside a card, except a form inside a sheet.
- **One primary and one secondary action** show on a card at most; the rest go under *More*.
- **A status is a `StatusPill`.** A fact (a sport, a date, a level) is plain text separated by " · ", not a badge.

## Forms

Labels are visible and stay visible. A field's label (`label`, a fieldset's `legend`) is in the muted ink,
`text-fg-muted`, never `text-slate-500` or `fg-subtle`: small labels sit on white, on the greys and on the brand and
status tints, and `slate-500` falls under 4.5:1 on the grey and blue ones where `fg-muted` is at least 6:1 on every one
(B189). `tests/accessibility-rules.test.ts` works out every pale ground the staff screens draw from the stylesheet and
Tailwind's palette, checks the muted ink on each, and scans the staff source for a fainter label. An error is a `FormError` (an alert), and the fields it concerns carry
`aria-invalid` and point to it. A date a person picks is written out beside the field in the site's language
(`DateWords`), on staff screens as on customers'.

Every password field is a `PasswordInput` (`src/components/ui/PasswordInput.tsx`), with a button that shows what was
typed and hides it again; the button never sends the form, and the field is named by its label alone. A field for
the person's own login says so to the browser (`username` or `email`, `current-password` or `new-password`), and a
staff form for someone else's details (a new colleague's email and password) says `off` and `new-password`, so the
browser never fills in the staff member's own. `tests/components/password-visibility.test.tsx` fails on any plain
`type="password"` input in the source.

Whatever a person may want to paste elsewhere has a `CopyButton` (`src/components/ui/CopyButton.tsx`): it says
*✓ Copied* on itself and to a screen reader, and where the browser refuses it shows the text selected to copy by hand.
Every *Share on WhatsApp* (`WhatsAppShare`) has *Copy message* beside it, copying the same message, link included,
for Telegram, Messenger or a text message; a link alone has *Copy link*, a booking or invitation code *Copy code*.
Nothing is copied that the share does not already show (`tests/components/copy-and-codes.test.tsx`). A code a
person types (a booking code, a voucher) is never corrected, capitalised or spell-checked by the phone.

## Tables that scroll

A table wider than a phone (a report, the schedule, a list of passes) or a code sample scrolls sideways in its own
box, and the page does not. That box is a `ScrollRegion`, never a `div` with `overflow-x-auto` (B187):

- **Reached and named while it overflows.** Whenever what it holds is wider than the box (or, with `max-h-*
  overflow-auto`, taller), the box takes the keyboard's focus (`tabIndex` 0, in the page's order), the arrow keys scroll
  it, and it is a region named by what it holds: `label` is the table's caption or the heading above it, in the
  reader's language. Its focus ring is the controls' own (2 px in the focus colour, offset 2 px).
- **Nothing extra while it fits.** On a wide screen, where the table fits, the box is no stop and no landmark. Whether
  it overflows is measured on the box and on what it holds each time either changes size (`ResizeObserver`), so a
  table loaded, filtered or turned to another language is measured again; never guessed from the window's width.
- **The table is left as it is.** The box wraps it; its caption, headings, scope and cells are the table's own. A
  section with a heading keeps the heading outside the box, so only the table moves. Touch scrolling is the browser's.

`tests/components/scroll-region.test.tsx` checks the stop, the name, the focus ring and valid ARIA on the box
(axe's *scrollable-region-focusable* needs a browser); `tests/accessibility-rules.test.ts` refuses a scrolling box on a staff screen
that is not a `ScrollRegion`, a table on any page in one that is not, and a `ScrollRegion` without a `label`. A row of
chips or photos that scrolls (the date strip, a venue's photos), and the booking grid, whose every cell is a button,
hold controls a keyboard reaches already, and stay as they are.

## A name says what is shown

Where a control's name is longer than its visible words, so a screen reader hears its context, the name starts with
the words or number drawn, so a voice-control user saying what they see reaches it (WCAG 2.5.3): a schedule cell
showing *0/25* is *0/25 — Court 1, 3:00 PM, 0 of 25 places taken* (B188). A sign drawn alone (·, ½, ⛔) is not said:
the name says it in words.

## Confirming

Destructive and money-moving actions use `ConfirmDialog`, never `confirm()`. Its body says the consequence in plain
words: where the money goes, what is released, who is told. The cancel choice has the focus first. A reason or a
note is asked with `useAskText`, never `prompt()`. Outside the staff dashboard (`src/components/admin/`) no screen
calls the browser's `confirm()` or `prompt()`, which `tests/no-native-dialogs-customer.test.ts` checks.

## Announcing

What an action did is said with `announce()` the moment the server confirms it, as well as shown. A failed request
says what did not happen and keeps what the person typed. Words already in a live region (a `FormError`, `role="alert"`
or `role="status"`) are read without it and are not said twice; what only a screen reader needs (*Saved.* where the
change itself is all that shows) is said and not shown. On staff screens a shown notice or error is said with
`useAnnounce` (`src/components/admin/useAnnounce.ts`); every staff screen that writes says its outcome, which
`tests/announce-staff.test.ts` checks, naming why each exception is read already.

- **The words said are the words shown**, from the same phrase in the reader's language, and only in the announcer
  (`#site-announcer`, outside `main`): never added to the page a second time. Where a screen shows nothing but the
  change itself (a button that turns, a row that goes), it says *Done.* (`ann.done`).
- **Not twice.** A refusal in a `FormError` or another alert, an outcome in a `role="status"` region, and a
  confirmation dialog that takes the focus are already said; they are not announced as well.
- **A component that hands its outcome to its caller** (`onDone`) says only its own refusals; the caller, which shows
  the outcome, says it.
- **Shown and said.** A refusal is never said without being shown: the one message (`t.err` of the answer) is both the
  line on the page, beside what was refused, and what `useAnnounce` says. The line is not a live region of its own, so
  it is said once. `tests/components/staff-announcements.test.tsx` holds both for marking an error fixed, the setup
  checklist and clearing a system alert (B146).

Outside the staff dashboard every client file that writes calls `announce()`, says its outcomes in live regions of its
own, or renders a component of ours that does; the few exceptions (a write that only reads, a page left on success)
are listed with why in `tests/announced-results-customer.test.ts`. `tests/components/announced-results.test.tsx`
checks what is said on booking, cancelling, joining a game, claiming a waiting-list place and account changes.

## Business links in customer navigation

On the marketplace site (not a storefront), the header and its mobile menu offer *For venues* and *List your venue* only after the shared customer-session lookup confirms a guest. Pending or failed lookups keep them hidden; a route change discards the previous answer. Both links remain in the marketplace footer, with no change to discovery, the bottom bar or the staff dashboard. The staff sign-in remains in the footer; customer and staff sessions are separate.

## The bottom bar on a phone

Below 1,024 px a customer has the header's four destinations at the foot of the screen as well: *Book*, *Classes*
(where the header offers it, ADR 0095), *Play* and *My Booking*, one tap each (`components/BottomNav.tsx`, from the
same `navLinks` and `currentNav` as the header in `components/SiteNav.tsx`, so the two never differ). From 1,024 px
the header shows them in a row and the bar is not drawn. On a phone the header's row is the name, signing in and the
menu; the menu keeps the four with the venue's pages and the language. Signed in, the menu also holds *Your account* and *Sign out*;
on a wide screen the header's name opens a small menu with the same two (`components/AuthNav.tsx`), closed by Escape or a
tap outside.

- **Marked and reachable.** The section you are in carries `aria-current="page"` and is underlined and bold, as in the
  header; each destination is 56 px tall, its words wrapping in a narrow column at any text size and in every
  language; the bar is a `nav` named *Main sections* (`nav.sections`); it keeps clear of the device's safe area
  (`env(safe-area-inset-bottom)`, where the browser reports one).
- **Never over the page.** An invisible, unreachable copy of the same row sits in the page's flow after the footer,
  so the end of every page scrolls clear of the bar; a control given the focus is scrolled clear of it too
  (`scroll-padding-bottom`, WCAG 2.4.11). It sits under the header, dialogs and the booking sheet.
- **A page's own bar comes first.** A sheet or action bar a page holds at the foot of the screen says so with
  `data-bottom-action` (the booking sheet and its footer, the venue guide's way on), and the bar goes while it shows
  (`app/globals.css`); a browser without `:has()` starts with the bar hidden, and one observer of the page and the focus
  in `BottomNav` shows it only while the page holds no such action and nothing is typed into (B167); without
  JavaScript there it stays hidden, and the header's menu leads to the same places. The rules use `max-width` and
  `min-height`, not range syntax, so Safari 15.4 to 16.3 (`:has()` without range queries) shows it too. `tests/components/bottom-nav.test.tsx` checks every customer element drawn `fixed` or
  `sticky` at `bottom-0` carries it. The bar also goes while a field is typed into on a touch screen and on a screen
  under 30rem tall (a phone on its side).
- **Not on every page.** Off on the staff dashboard and the private links coaches and officials work from, on pages
  whose one job is to pay, agree, book a lesson or sign in (`/payments`, `/split`, a venue's gift, lesson and waiver
  pages, signing in and up), on documents to print (receipts, a company account's invoice, a gift voucher, posters)
  and on the pages for venue operators (`/for-venues`, `/list-your-venue`, `/pricing`); `OFF` in
  `components/BottomNav.tsx` is the list.

## Dark mode

There is none: customer and staff screens and printed documents are light, and stay light under a dark preference.
The owner decided on 15 December 2026 that the product is light only, with no dark theme. Were a dark version of the
customer pages ever reopened ([roadmap](../roadmap/roadmap.md)), its blockers, counted on 12 December 2026, are: of 257 customer screen files
(outside the dashboard, posters, receipts and invoices), 220 write about 4,300 colours straight from Tailwind's
palette (`text-slate-600`, `bg-white`, `bg-amber-50` …) against about 270 uses of the role tokens in 41 files.
Following `prefers-color-scheme` on the tokens alone would turn a third of each screen dark and leave the rest light;
redefining the palette instead cannot tell a white card (`bg-white`, 296 uses) from white words on a blue button
(`text-white`, 165), which share one variable. The way there is the rule above: screens moving to the role tokens as
they are touched, then a dark value for each token and tile tone checked by `tests/brand-tokens.test.ts`.

## Pages

- **A skip link** (*Skip to content*) is the first thing a keyboard reaches on every page; `main` is its target.
- **Motion** is 150 ms or less and stops under `prefers-reduced-motion`.
- **Every changed screen is checked** for WCAG 2.2 AA with axe (no serious or critical findings), 24 px targets, 200%
  text and 320 px width, in every language it is offered in; [testing](testing.md) says how.

### Player discovery and booking surfaces

Home, Play, Classes, Search and My Booking share `ui/player-surface.ts` (role-token card, panel, list, heading, focus and chip recipes) and `ui/PlayerHeading.tsx` (page and section headings). Home and Play keep the distinctive sky field; task pages have plain headings. Use shared record surfaces for venues, games, classes, coaches and bookings. Avoid wrapping an entire utility section in another card; reserve borders for actual records, forms or dividers. Search places controls and results before secondary navigation, with checked alternatives beside the empty result. Classes provides a direct jump to discovery when personal sections are present. The signed-in booking list uses more desktop width than the single-booking and guest lookup flow; booking card status can wrap below content on narrow screens. Existing booking actions, prices, status and eligibility semantics are unchanged. Filter chips use 44 px minimum height and existing focus/motion tokens. This is a source-level first visual alignment pass; verify actual layouts and touch targets at 320, 390, 768 and 1280 px, zoom and all four locales before merging.
