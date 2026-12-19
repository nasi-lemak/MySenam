"use client";

import { useSyncExternalStore } from "react";
import type { DashboardTab } from "@/lib/guide/shell";
import { addressVenue, NOTHING_OPENED, setPlaceParams } from "./place";
import { revealWhenReady } from "./reveal";
import { guardLeave } from "./unsaved";

/**
 * What the panels of the day already read, told to *Today* (OPS-2): each panel that reads something waiting for a
 * decision (applications to approve, bookings flagged, class moves asked for, refunds owed…) says how many and where
 * its rows are, and the overview at the top of the day lists them, each linking to its rows: further down the day
 * list, or on the screen where the queue is worked (`tab`, on its venue), so a queue folded inside another tab is a
 * button away from *Today* (EO12). Nothing here asks the server: the overview adds no request of its own (SYS-P1).
 */
export interface TodaySignal {
  /** One per panel and venue: a panel's later word replaces its earlier one. */
  key: string;
  /** What it is, in the staff member's language, with its count ("2 applications to approve"). */
  label: string;
  count: number;
  /** The id of the element its rows are in, scrolled to and focused when the line is chosen. */
  target: string;
  /** Where the rows are on another tab than the day list's: that tab is opened (on `venueId`, where given) first. */
  tab?: DashboardTab;
  venueId?: number;
}

let signals: TodaySignal[] = [];
const listeners = new Set<() => void>();

/** A panel's count, or none (`count` 0 takes it off the list). */
export function reportToday(signal: TodaySignal): void {
  const had = signals.find((s) => s.key === signal.key);
  if (signal.count <= 0) {
    if (!had) return;
  } else if (
    had &&
    had.count === signal.count &&
    had.label === signal.label &&
    had.target === signal.target &&
    had.tab === signal.tab &&
    had.venueId === signal.venueId
  )
    return;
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

/**
 * Bring a panel's rows into view and move the focus there, for a line of *Today* that names them: unfolded first where
 * they are folded away (a panel under the day's work that starts shut, such as the no-show marks).
 */
export function goToTarget(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  for (let fold: HTMLElement | null = el; fold; fold = fold.parentElement) {
    if (fold instanceof HTMLDetailsElement && !fold.open) fold.open = true;
  }
  el.scrollIntoView?.({ block: "start", behavior: "auto" });
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}

/**
 * Open another tab of the dashboard at one of its parts, as its own tab bar would (a step in history), on a venue
 * where one is given, and bring that part into view with the focus in it once it is drawn (./reveal.ts). Asked first
 * where a form holds unsaved edits (./unsaved.tsx).
 */
export function openOnTab(tab: DashboardTab, target: string, venueId?: number): void {
  guardLeave(() => {
    if (venueId !== undefined) addressVenue(venueId);
    setPlaceParams({ tab, ...NOTHING_OPENED }, "push");
    // The dashboard reads its tab from the address on a move through history (place.tsx `useTabInAddress`).
    window.dispatchEvent(new PopStateEvent("popstate"));
    // The tab's script and then its panel's rows arrive after the move: looked for a while (ten seconds at most).
    revealWhenReady(target, 200);
  });
}

/** A line of *Today* chosen: its rows on this screen, or on the tab where they are worked. */
export function goToSignal(signal: Pick<TodaySignal, "target" | "tab" | "venueId">): void {
  if (signal.tab) openOnTab(signal.tab, signal.target, signal.venueId);
  else goToTarget(signal.target);
}
