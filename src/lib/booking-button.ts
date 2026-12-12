/**
 * The booking button a venue pastes into its own website: a plain link to its booking page, styled inline in the
 * brand's colours so it needs nothing else from the page around it (no script, no frame, no cookie). It opens the
 * booking page in a tab of its own, where booking and paying stay on this site's own secure pages, never inside
 * somebody else's (lib/security-headers.ts: no page here may be framed). Client-safe.
 */
import { BRAND } from "./brand-colours";

/** Text as HTML may carry it, in an element or in a quoted attribute. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The most a button's words may be. */
export const BUTTON_LABEL_MAX = 40;

/** The HTML for a button to `url` saying `label` (trimmed, at most `BUTTON_LABEL_MAX` characters; `fallback` when empty). */
export function bookingButtonHtml(url: string, label: string, fallback: string): string {
  const words = label.replace(/\s+/g, " ").trim().slice(0, BUTTON_LABEL_MAX) || fallback;
  const style = [
    "display:inline-block",
    "padding:12px 20px",
    "border-radius:8px",
    `background:${BRAND.primary}`,
    `color:${BRAND.white}`,
    "font:700 16px/1.2 system-ui,sans-serif",
    "text-decoration:none",
  ].join(";");
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="${style}">${escapeHtml(words)}</a>`;
}
