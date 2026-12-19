"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStaffT } from "./StaffLanguage";

/**
 * What a save on a long settings screen did, shown where the member of staff is looking
 * (docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields).
 *
 * A screen holds one outcome: an error or a notice, and `at`, the place that caused it (`details-3`, `court-12`). A
 * control that names its place shows the outcome beside itself (`OutcomeBeside`); one that does not has it in the
 * screen's banner at the top (`OutcomeBanner`). When it changes while the banner is out of sight, the same message floats
 * at the foot of the screen instead, and the page stays where it is: a save at the foot of a long page never says its
 * result where nobody can see it, and never throws the person thousands of pixels up to say it.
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

/** How long a notice floats before it goes; an error stays until it is closed or replaced. */
const NOTICE_FLOATS_MS = 6000;

/**
 * The screen's banner: outcomes with no place of their own. One that comes while the banner is out of sight floats at
 * the foot of the screen, where the person is, without moving the page or the keyboard's place.
 */
export function OutcomeBanner({ outcome }: { outcome: Outcome }) {
  const t = useStaffT();
  const ref = useRef<HTMLDivElement>(null);
  const shown = outcome.at === null ? (outcome.error ?? outcome.notice) : null;
  const [floating, setFloating] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => {
    const el = ref.current;
    const float = shown && el && !onScreen(el) ? { text: shown, error: outcome.error !== null } : null;
    setFloating(float);
    if (!float || float.error) return;
    const gone = window.setTimeout(() => setFloating(null), NOTICE_FLOATS_MS);
    return () => window.clearTimeout(gone);
  }, [shown, outcome]);
  if (outcome.at !== null) return null;
  return (
    <>
      <div ref={ref} className="space-y-2" data-testid="outcome-banner">
        {outcome.error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{outcome.error}</div>}
        {outcome.notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{outcome.notice}</div>}
      </div>
      {floating && (
        <div
          role={floating.error ? "alert" : "status"}
          className={`fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-50 mx-auto flex max-w-lg items-start gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${
            floating.error ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
          data-testid="outcome-float"
        >
          <span className="min-w-0 flex-1">{floating.text}</span>
          <button type="button" onClick={() => setFloating(null)} className="tap-halo -my-1 shrink-0 px-1 font-semibold underline" aria-label={t("c.close")}>
            ×
          </button>
        </div>
      )}
    </>
  );
}

/** The outcome beside the control that caused it, where `at` is that control's place. */
export function OutcomeBeside({ outcome, at, className = "" }: { outcome: Outcome; at: string; className?: string }) {
  if (outcome.at !== at) return null;
  if (outcome.error) return <span className={`text-xs font-medium text-red-700 ${className}`} data-testid="outcome-beside">{outcome.error}</span>;
  if (outcome.notice) return <span className={`text-xs font-medium text-emerald-700 ${className}`} data-testid="outcome-beside">{outcome.notice}</span>;
  return null;
}
