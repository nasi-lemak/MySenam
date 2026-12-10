# ADR 0101: A thin component layer of our own, and written rules for using the brand

- **Status:** current, decided 10 December 2026 by the team, in the product redesign the owner asked for that day
  ([audit](../../audits/product-redesign-2026-12-10.md)). Builds on [ADR 0081](0081-the-brand-sky-blue-and-volt-lime-from-one-set-of-tokens.md):
  the colours and type are unchanged. The rules and components are in
  [design system](../../development/design-system.md).

## Context

The brand's colours and type are defined once and guarded by a test (ADR 0081), but nothing defined how controls use
them. The redesign audit counted 100 primary-button styles, 109 outline-button styles, 104 card styles and 63 pill
styles across 405 component files; 122 uses of the browser's `confirm()`; 107 of 191 files that show a message with no
live region; and the semantic role tokens almost unused (`bg-primary` 4 times against `bg-brand-600` 288). Each screen
was internally careful and the product as a whole was inconsistent: the same action looked four ways, statuses were
colour alone in places, and a wrong password was silent to a screen reader.

## Decision

1. **A thin layer of our own** in `src/components/ui/` (button, confirmation, form error, live region), on the
   existing tokens and plain Tailwind, with no component library. A library (Radix, shadcn) was weighed: good
   primitives, but new dependencies, and the plain classes already meet the security policy, the self-hosted font and
   a storefront's own colour, which a library's styling would have to be bent to.
2. **Screens ask for a job, not a style.** A button is one of six jobs in one of three sizes; lime is the commit job
   only. Statuses are `StatusPill`; overlays are `Dialog`; destructive actions confirm with `ConfirmDialog`.
3. **Written rules** for colour by role, two densities (customer and staff), four radii, two elevations, cards as
   objects, announcing, forms and motion.
4. **Moved over as touched, not in one sweep.** A codemod over 405 files would put every screen at risk for no change a
   person sees; screens change to the layer when they are redesigned or fixed, and new screens start on it.

## Consequences

- One place to fix a control's accessibility or look for every screen that uses it.
- For a while the product has both: older screens keep their own classes until they are touched. The audit's counts
  are the baseline to measure that by.
- Tests of the layer: `tests/components/ui-foundation.test.tsx`.
