/** Player-facing layout recipes, using the established MySenam role tokens.
 * These are literal Tailwind classes, not a new theme. A surface is a record or
 * form; a section heading and its whitespace do not need another outer card. */
export const PLAYER_PAGE = "space-y-6 sm:space-y-8";
export const PLAYER_PAGE_TITLE = "text-balance text-2xl font-extrabold tracking-tight sm:text-3xl";
export const PLAYER_SECTION_TITLE = "text-lg font-bold text-fg sm:text-xl";
export const PLAYER_CARD = "rounded-xl border border-line bg-surface shadow-sm";
export const PLAYER_PANEL = "rounded-xl border border-line bg-surface";
export const PLAYER_RECORD = PLAYER_CARD + " p-4";
export const PLAYER_CLICKABLE = "transition-colors hover:border-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none";
export const PLAYER_LIST = PLAYER_PANEL + " divide-y divide-line";
export const PLAYER_LINK = "inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
export const PLAYER_CHIP = "inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none";

export function playerChip(selected: boolean): string {
  return PLAYER_CHIP + (selected ? " border-primary bg-primary text-white" : " border-line bg-surface text-fg-muted hover:border-primary");
}

/** The way back to a page's parent list ("← Tournaments"): on its own line above the heading, so a target of its own,
 * 44 px tall to a finger and on a phone, its own height again with a mouse from 640 px (as `TAP`, ui/Button.tsx). */
export const BACK_LINK = "inline-flex min-h-11 items-center text-sm text-brand-700 underline sm:min-h-0 pointer-coarse:min-h-11";
