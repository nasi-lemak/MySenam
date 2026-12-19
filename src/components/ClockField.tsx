"use client";

import { clockOf, parseClock } from "@/lib/interval";

/**
 * Room for a time as the device shows it, AM or PM and its picker icon included ("08:00 AM" at text size), whatever
 * width the form gives the field: a field narrower than this clipped it to "08:00 AN" on a phone (B324). A minimum
 * width outweighs a width, so every form's own `w-24`/`w-28` keeps its place and no field is cut short.
 */
export const CLOCK_ROOM = "min-w-[8.5rem]";
const roomy = (className?: string) => (className ? `${CLOCK_ROOM} ${className}` : CLOCK_ROOM);

/**
 * A time of day to the minute, as minutes of the business day. With `after`,
 * it is an end: a time at or before `after` is the next morning (00:00 is
 * midnight, 01:30 the night's last half hour), up to 4 AM.
 */
export function ClockField({
  value,
  onChange,
  after,
  label,
  className,
}: {
  value: number;
  onChange: (minute: number) => void;
  after?: number;
  label: string;
  className?: string;
}) {
  return (
    <input
      type="time"
      step={60}
      aria-label={label}
      value={clockOf(value)}
      onChange={(e) => {
        let m = parseClock(e.target.value);
        if (m === null) return;
        if (after !== undefined && m <= after) m += 1440;
        if (m > 1680) return;
        onChange(m);
      }}
      className={roomy(className)}
    />
  );
}

/**
 * A time of day kept as the text "HH:MM" a form sends, or empty: the device's
 * own time picker, since a phone's number pad has no ":" to type one with.
 * A time past midnight ("25:00", the business day's next morning) shows as
 * its clock time (01:00) and is kept as it was until changed; an end picked
 * before its start is read as the next morning (lib/interval.ts
 * `endAfterStart`).
 */
export function ClockText({ value, onChange, label, className }: { value: string; onChange: (text: string) => void; label: string; className?: string }) {
  const minute = parseClock(value);
  return (
    <input
      type="time"
      step={60}
      aria-label={label}
      value={minute === null ? "" : clockOf(minute)}
      onChange={(e) => onChange(e.target.value)}
      className={roomy(className)}
    />
  );
}
