"use client";

import { useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { fill } from "@/lib/i18n";
import type { Shot } from "./shots";

/**
 * The sales page's guided walkthrough (docs/features/venue-guide.md#the-screens): three people, each a few steps,
 * each step a real screen at the demo venue and one sentence. A walkthrough of screenshots, not a demonstration: no
 * control in a picture does anything.
 *
 * Without script (and before the page has loaded) every person's steps are listed one after another, every picture
 * with its words, which is also what a search engine reads. With script it becomes three tabs (arrow keys move
 * between them) and, inside each, one step at a time with *Previous* and *Next* and the steps listed beside to jump
 * to; the picture of a step not shown is not loaded until it is.
 */

export interface TourStep {
  name: string;
  shot: Shot;
  alt: string;
  title: string;
  text: string;
}

export interface TourRole {
  id: string;
  /** What they do: "Try booking". */
  label: string;
  /** Who they are: "Your customers". */
  who: string;
  steps: TourStep[];
}

export interface TourText {
  /** "Step {n} of {total}": a template, since a server component cannot hand a function to this one. */
  stepN: string;
  previous: string;
  next: string;
  /** The tab list's name. */
  roles: string;
}

const subscribe = () => () => {};
/** Whether this is the browser after hydration: false on the server and for the first paint, true after. */
const useEnhanced = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );

function Picture({ step }: { step: TourStep }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={step.shot.src} width={step.shot.width} height={step.shot.height} alt={step.alt} loading="lazy" decoding="async" className="block h-auto w-full rounded-lg border border-slate-200 bg-slate-50" />
  );
}

export default function GuidedTour({ roles, text }: { roles: TourRole[]; text: TourText }) {
  const enhanced = useEnhanced();
  const base = useId();
  const [role, setRole] = useState(0);
  const [steps, setSteps] = useState<number[]>(() => roles.map(() => 0));
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  if (!enhanced)
    return (
      <div className="mt-5 space-y-8">
        {roles.map((r) => (
          <section key={r.id} aria-labelledby={`${base}-${r.id}`}>
            <h3 id={`${base}-${r.id}`} className="m-0 text-lg font-semibold text-slate-900">
              {r.label} <span className="text-sm font-medium text-slate-600">· {r.who}</span>
            </h3>
            <ol className="m-0 mt-3 grid list-none gap-5 p-0 md:grid-cols-2">
              {r.steps.map((s, i) => (
                <li key={s.name} className="m-0">
                  <figure className="m-0">
                    <Picture step={s} />
                    <figcaption className="mt-2 text-sm text-slate-700">
                      <span className="block text-xs font-medium text-slate-600">{fill(text.stepN, { n: i + 1, total: r.steps.length })}</span>
                      <span className="block font-semibold text-slate-900">{s.title}</span>
                      {s.text}
                    </figcaption>
                  </figure>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    );

  const pick = (i: number, focus = false) => {
    const next = (i + roles.length) % roles.length;
    setRole(next);
    if (focus) tabs.current[next]?.focus();
  };
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const to = e.key === "ArrowRight" ? role + 1 : e.key === "ArrowLeft" ? role - 1 : e.key === "Home" ? 0 : e.key === "End" ? roles.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    pick(to, true);
  };
  const go = (r: number, i: number) => setSteps((all) => all.map((v, k) => (k === r ? Math.max(0, Math.min(roles[r].steps.length - 1, i)) : v)));

  return (
    <div className="mt-5">
      <div role="tablist" aria-label={text.roles} className="flex flex-wrap gap-2">
        {roles.map((r, i) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            id={`${base}-tab-${r.id}`}
            aria-selected={i === role}
            aria-controls={`${base}-panel-${r.id}`}
            tabIndex={i === role ? 0 : -1}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            onClick={() => pick(i)}
            onKeyDown={onTabKey}
            className={`inline-flex min-h-11 flex-col items-start justify-center rounded-xl border px-4 py-1.5 text-left ${i === role ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"}`}
          >
            <span className="text-sm font-semibold">{r.label}</span>
            <span className={`text-xs ${i === role ? "text-brand-100" : "text-slate-600"}`}>{r.who}</span>
          </button>
        ))}
      </div>
      {roles.map((r, ri) => {
        const at = steps[ri];
        const step = r.steps[at];
        return (
          <div key={r.id} role="tabpanel" id={`${base}-panel-${r.id}`} aria-labelledby={`${base}-tab-${r.id}`} hidden={ri !== role} className="mt-4 grid gap-5 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            {ri === role && (
              <>
                <figure className="m-0">
                  <Picture step={step} />
                </figure>
                <div className="flex flex-col gap-3">
                  <div aria-live="polite">
                    <p className="m-0 text-xs font-medium text-slate-600">{fill(text.stepN, { n: at + 1, total: r.steps.length })}</p>
                    <h3 className="m-0 mt-0.5 text-lg font-semibold text-slate-900">{step.title}</h3>
                    <p className="m-0 mt-1 text-sm text-slate-700">{step.text}</p>
                  </div>
                  <ol className="m-0 list-none space-y-1 p-0">
                    {r.steps.map((s, i) => (
                      <li key={s.name}>
                        <button
                          type="button"
                          onClick={() => go(ri, i)}
                          aria-current={i === at ? "step" : undefined}
                          className={`flex min-h-10 pointer-coarse:min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm ${i === at ? "bg-brand-50 font-semibold text-brand-900" : "text-slate-700 hover:bg-slate-50"}`}
                        >
                          <span aria-hidden className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i === at ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-700"}`}>
                            {i + 1}
                          </span>
                          {s.title}
                        </button>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-auto flex gap-2">
                    <button
                      type="button"
                      onClick={() => go(ri, at - 1)}
                      disabled={at === 0}
                      className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {text.previous}
                    </button>
                    <button
                      type="button"
                      onClick={() => go(ri, at + 1)}
                      disabled={at === r.steps.length - 1}
                      className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-3 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
                    >
                      {text.next}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
