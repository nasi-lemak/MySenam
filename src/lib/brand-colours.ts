/**
 * The brand's colours for the few places a CSS variable cannot reach: the
 * browser's theme colour and the web app manifest, the app icon drawn on the
 * server, the check-in QR code and the map pin. The same values as
 * src/app/globals.css (ADR 0081); `tests/brand-tokens.test.ts` checks they
 * agree, and that no other file writes a colour of its own.
 */
export const BRAND = {
  /** The sky field: ink on it, never white. */
  field: "#38bdf8",
  /** Buttons and links, white on it. */
  primary: "#0369a1",
  /** The wordmark and the focus ring. */
  mark: "#0284c7",
  /** Volt lime: the commit moment, ink on it. */
  accent: "#b9f227",
  ink: "#0f172a",
  muted: "#475569",
  white: "#ffffff",
} as const;
