/**
 * The mascot's pictures, by mood (docs/development/images.md#the-mascot).
 * Each is a file under `public/mascots/` named here; `null` until the
 * artwork exists, and every screen then shows its own picture instead (an
 * empty state: the activity's tile). Adding the artwork is one line here.
 */
export type MascotMood = "disappointed";

export const MASCOT: Record<MascotMood, string | null> = {
  // Nothing found: a shrug or a sigh, never tears; the screen always says what to do next.
  disappointed: null,
};
