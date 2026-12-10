"use client";

import { useSyncExternalStore } from "react";

/**
 * What the panels of the day already read, told to *Today* (OPS-2): each panel that reads something waiting for a
 * decision (applications to approve, bookings flagged, class moves asked for, refunds owed…) says how many and where
 * its rows are, and the overview at the top of the day lists them, each linking to its rows. Nothing here asks the
 * server: the overview adds no request of its own (SYS-P1).
 */
export interface TodaySignal {
  /** One per panel and venue: a panel's later word replaces its earlier one. */
  key: string;
  /** What it is, in the staff member's language, with its count ("2 applications to approve"). */
  label: string;
  count: number;
  /** The id of the element its rows are in, scrolled to and focused when the line is chosen. */
  target: string;
}

let signals: TodaySignal[] = [];
const listeners = new Set<() => void>();

/** A panel's count, or none (`count` 0 takes it off the list). */
export function reportToday(signal: TodaySignal): void {
  const had = signals.find((s) => s.key === signal.key);
  if (signal.count <= 0) {
    if (!had) return;
  } else if (had && had.count === signal.count && had.label === signal.label && had.target === signal.target) return;
  const rest = signals.filter((s) => s.key !== signal.key);
  signals = (signal.count > 0 ? [...rest, signal] : rest).sort((a, b) => a.key.localeCompare(b.key));
  for (const listen of listeners) listen();
}

/** Forget every panel's word (a test; signing out). */
export function clearToday(): void {
  signals = [];
  for (const listen of listeners) listen();
}

const subscribe = (listen: () => void) => {
  listeners.add(listen);
  return () => listeners.delete(listen);
};
const read = () => signals;
const none: TodaySignal[] = [];

/** What the panels have said, in a stable order. */
export function useTodaySignals(): TodaySignal[] {
  return useSyncExternalStore(subscribe, read, () => none);
}

/** Bring a panel's rows into view and move the focus there, for a line of *Today* that names them. */
export function goToTarget(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView?.({ block: "start", behavior: "auto" });
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}
