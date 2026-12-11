import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/**
 * The one button (docs/development/design-system.md#buttons). Six jobs, three sizes; colours by role token only, so a
 * venue's storefront colour (the brand scale) carries through. A page asks for a job, never writes a button's classes.
 *
 * - `commit`: the lime moment (Book, Pay, Confirm): at most one on a screen (ADR 0081).
 * - `primary`: the main action of a screen or card that is not a commit.
 * - `secondary`: an action beside the primary one.
 * - `quiet`: a low-key action in a list or toolbar.
 * - `danger`: something that cannot be undone, always behind a confirmation that says what happens.
 * - `link`: an action that reads as a link (inline in text).
 *
 * Sizes: `sm` 32 px (staff density; never under 24), `md` 40 px, `lg` 44 px (customer touch targets). On a touch screen
 * (`pointer-coarse`) every size is 44 px (B97).
 */
export type ButtonVariant = "commit" | "primary" | "secondary" | "quiet" | "danger" | "link";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none";

const VARIANTS: Record<ButtonVariant, string> = {
  commit: "bg-accent text-on-accent hover:bg-accent-hover",
  primary: "bg-primary text-white hover:bg-primary-hover",
  secondary: "border border-line-strong bg-surface text-fg hover:bg-canvas",
  quiet: "text-primary hover:bg-primary-soft",
  danger: "border border-danger bg-surface text-danger hover:bg-danger-soft",
  link: "text-primary underline underline-offset-2 hover:text-primary-hover",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "min-h-8 px-3 text-sm pointer-coarse:min-h-11",
  md: "min-h-10 px-4 text-sm pointer-coarse:min-h-11",
  lg: "min-h-11 px-5 text-base",
};

/**
 * A control's height on touch (B97): 44 px, the customer size, on a phone and on any touch screen whatever its width
 * (`pointer-coarse`); with a mouse on a wider screen it keeps its own, denser height. `TAP` gives way from `sm` (640 px),
 * to the control's natural height; `TAP_NAV` from `lg` (1,024 px), to the header's 36 px. Literal strings, so Tailwind
 * finds the classes.
 */
export const TAP = "min-h-11 sm:min-h-0 pointer-coarse:min-h-11";
export const TAP_NAV = "min-h-11 lg:min-h-9 pointer-coarse:min-h-11";

/**
 * A staff control at the staff density (28 to 40 px with a mouse) that a touch screen taps (B97): 44 px tall where the
 * primary pointer is coarse (a phone, a tablet at the counter), its own compact height with a mouse, whatever the
 * screen's width; a touch laptop used with its trackpad stays compact. Beside the control's own `min-h-*`, which it
 * overrides only on touch. `STAFF_TAP_ICON` is the same for a control that is an icon or one character wide (✕, +, −):
 * 44 px wide as well. A staff control with no height of its own (`py-1`) is 44 px on touch without either, from the
 * staff dashboard's rule in `app/globals.css`.
 */
export const STAFF_TAP = "pointer-coarse:min-h-11";
export const STAFF_TAP_ICON = "pointer-coarse:min-h-11 pointer-coarse:min-w-11";

/**
 * A control whose drawn size stays small (an icon in a circle) but whose target is 44 by 44 on any touch-capable
 * device, a hybrid's secondary touch screen included (`any-pointer: coarse`): an invisible area round it, centred, that
 * changes nothing on screen (`.tap-halo` in `app/globals.css`). Only where nothing else a person taps is within 22 px
 * of its centre, so no two targets overlap (`scripts/measure-staff-targets.mjs` reports any that do); where they are
 * closer the box itself grows, with `STAFF_TAP` or `STAFF_TAP_ICON`.
 */
export const TAP_HALO = "tap-halo";

/** The classes for a job and size: for the rare element that is not a `<button>` or a link (a `<summary>`, a label). */
export function buttonClass({ variant = "primary", size = "md", full = false }: { variant?: ButtonVariant; size?: ButtonSize; full?: boolean } = {}): string {
  // A link-styled action keeps its touch height but has no padding of its own, so it sits in a line of text.
  const sized = variant === "link" ? SIZES[size].replace(/px-\d+/, "px-0") : SIZES[size];
  return `${BASE} ${VARIANTS[variant]} ${sized}${full ? " w-full" : ""}`;
}

type Own = { variant?: ButtonVariant; size?: ButtonSize; full?: boolean; busy?: boolean; busyLabel?: ReactNode };

/**
 * A `<button>`, `type="button"` unless told otherwise. `busy` disables it and says so (`aria-busy`), with `busyLabel`
 * in place of its words while the server has not answered: nothing looks done before it is.
 */
export function Button({ variant, size, full, busy = false, busyLabel, className = "", type = "button", disabled, children, ...rest }: Own & ComponentProps<"button">) {
  return (
    <button {...rest} type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={`${buttonClass({ variant, size, full })} ${className}`.trim()}>
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}

/** A link that looks like a button: for an action that goes to another page. */
export function ButtonLink({ variant, size, full, className = "", ...rest }: Omit<Own, "busy" | "busyLabel"> & ComponentProps<typeof Link>) {
  return <Link {...rest} className={`${buttonClass({ variant, size, full })} ${className}`.trim()} />;
}
