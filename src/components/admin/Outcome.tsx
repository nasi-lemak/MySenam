"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * What a save on a long settings screen did, shown where the member of staff is looking
 * (docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields).
 *
 * A screen holds one outcome: an error or a notice, and `at`, the place that caused it (`details-3`, `court-12`). A
 * control that names its place shows the outcome beside itself (`OutcomeBeside`); one that does not has it in the
 * screen's banner at the top (`OutcomeBanner`), which is brought into view and focused when it changes while out of
 * sight, so a save at the foot of the page never says its result where nobody can see it.
 */
export interface Outcome {
  error: string | null;
  notice: string | null;
  /** Where it was caused, for `OutcomeBeside`; null: the banner. */
  at: string | null;
}

type Say = (message: string | null, at?: string | null) => void;

/**
 * `const [outcome, setError, setNotice] = useOutcome()`: each setter takes the message and, optionally, the place it
 * belongs beside. A message replaces the other kind (an error clears the notice and the other way round); null clears
 * only its own kind, as two separate states did.
 */
export function useOutcome(): [Outcome, Say, Say] {
  const [outcome, setOutcome] = useState<Outcome>({ error: null, notice: null, at: null });
  const setError = useCallback<Say>((message, at = null) => {
    setOutcome((was) => (message === null ? { ...was, error: null } : { error: message, notice: null, at }));
  }, []);
  const setNotice = useCallback<Say>((message, at = null) => {
    setOutcome((was) => (message === null ? { ...was, notice: null } : { error: null, notice: message, at }));
  }, []);
  return [outcome, setError, setNotice];
}

/** Whether an element is at least partly on the screen. */
function onScreen(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  const height = window.innerHeight || document.documentElement.clientHeight;
  // A layout with no size (a test's) counts as on screen only when something is measured.
  if (r.width === 0 && r.height === 0) return false;
  return r.bottom > 0 && r.top < height;
}

/** The screen's banner: outcomes with no place of their own, brought into view and focused when one comes while it is out of sight. */
export function OutcomeBanner({ outcome }: { outcome: Outcome }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = outcome.at === null ? (outcome.error ?? outcome.notice) : null;
  useEffect(() => {
    const el = ref.current;
    if (!shown || !el || onScreen(el)) return;
    el.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    el.focus({ preventScroll: true });
  }, [shown, outcome]);
  if (outcome.at !== null) return null;
  return (
    <div ref={ref} tabIndex={-1} className="space-y-2 scroll-mt-4 focus:outline-none" data-testid="outcome-banner">
      {outcome.error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{outcome.error}</div>}
      {outcome.notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{outcome.notice}</div>}
    </div>
  );
}

/** The outcome beside the control that caused it, where `at` is that control's place. */
export function OutcomeBeside({ outcome, at, className = "" }: { outcome: Outcome; at: string; className?: string }) {
  if (outcome.at !== at) return null;
  if (outcome.error) return <span className={`text-xs font-medium text-red-700 ${className}`} data-testid="outcome-beside">{outcome.error}</span>;
  if (outcome.notice) return <span className={`text-xs font-medium text-emerald-700 ${className}`} data-testid="outcome-beside">{outcome.notice}</span>;
  return null;
}
