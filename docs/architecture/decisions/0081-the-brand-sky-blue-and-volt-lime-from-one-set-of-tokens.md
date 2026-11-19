# ADR 0081: The brand is sky blue with volt lime, drawn from one set of tokens

- **Status:** current, decided 2026-11-19 by the owner, choosing direction C (*Sky + Volt*) of three explored, with lime *Book* and *Pay* buttons and
  Plus Jakarta Sans; a bottom tab bar on phones was deferred. No migration and no change to booking, prices, payments, sign-in or the server. The tokens and how
  to use them are in [images and brand colours](../../development/images.md#brand-colours); a storefront's own colour is in
  [the marketplace](../../product/marketplace.md).
- **Context:** the interface was teal, written as Tailwind's `teal-*` classes in about fifteen hundred places, with `emerald-*` meaning both "free time" and
  "done". Text in `slate-400` (2.6:1 on white) failed WCAG AA in 136 places, and the time a customer picked differed from a free one only by colour. The owner
  asked for a youthful, sporty identity distinct from competitors' orange, built on sky blue `#38BDF8`, `#0284C7` and `#075985`, electric lime `#B9F227` and
  `#A3E635`, and slate neutrals.

## Decision

- **Measured first.** White on `#38BDF8` is 2.1:1 and white on `#0284C7` is 4.1:1, so neither carries white button text. Buttons and links use `#0369A1`
  (5.9:1), one step darker in the same family; `#0284C7` is the wordmark and the focus ring (3:1 suffices); `#38BDF8` is a field that carries ink (8.3:1). Lime
  on white is 1.3:1, so lime is never text or a thin line: it is a filled area with ink on it (13.4:1).
- **One meaning per colour.** Sky blue is the brand's field (the home page's search, the app icon). Blue does the everyday work: links, buttons, selected
  chips. Lime is the moment of commitment, at most once per screen: *Book*, *Pay*, *Confirm*, and the time picked. Status keeps its own colours (green done,
  amber waiting, red failed or owed, blue in progress, grey closed), and lime is never a status.
- **Tokens in one place.** `src/app/globals.css` defines the brand scale (`brand-50`…`brand-950`; 600 is the button colour), the accent (`accent`,
  `accent-hover`, `on-accent`, `accent-fg`, `accent-soft`) and semantic roles (`canvas`, `surface`, `fg`, `fg-muted`, `fg-subtle`, `line`, `line-strong`,
  `primary`, `primary-hover`, `primary-soft`, `focus`, `field`, `on-field`, `success`, `warning`, `danger` and their soft grounds). `src/lib/brand-colours.ts`
  holds the same values for the manifest, the app icon, the check-in QR code and the map pin. Every `teal-*` class became the `brand-*` step of the same number,
  and every `text-slate-400` became `text-slate-500` (4.8:1).
- **Not by colour alone.** A free time is white with its price; the picked time is lime with a tick and an ink ring, and says it is pressed (`aria-pressed`);
  a taken time is hatched with a dash; a shared facility's crowd is amber with the places left written in it. The dashboard's schedule shows bookings in pale
  blue, blocks hatched, and *Now* on the current hour in lime. Staff statuses use one component (`StatusPill`): an icon and a word.
- **Type.** Plus Jakarta Sans (SIL Open Font License), its Latin and Latin Extended subsets served from the app, since the security policy allows fonts only
  from the site itself; no package is added. Chinese and Tamil use the device's fonts, as before.
- **Storefronts.** A venue's colour replaces the brand scale as its 600, as it replaced teal, and also becomes the commit colour with white writing (a
  storefront's colour must carry white at 4.5:1); the field becomes its palest tint, so ink on it stays readable.
- **Room for mascots.** Mascot colours (a tiger's orange, a binturong's charcoal) belong to illustrations only, never to controls or status, so orange does not
  become a brand colour.

## Consequences

- `tests/brand-tokens.test.ts` checks the stylesheet and `brand-colours.ts` agree, every pair that carries text or marks a control meets its contrast, every
  tile's ink is over 6:1 on its ground, and no source file writes the old teal, `text-slate-400`, or a hex colour of its own (other companies' marks and example
  codes shown to staff are listed with their reasons).
- Not changed: the logo, emails (their few fixed colours), and the layout. There is no dark theme; the semantic tokens are where one would start.
- Deferred by the owner: a bottom tab bar on phones (Find, Play, Bookings, Me).
