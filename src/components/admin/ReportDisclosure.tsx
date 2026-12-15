"use client";

import type { ReactNode } from "react";

/** Native disclosure: keyboard and touch accessible, keeps children mounted
 * (including accounting callback state and in-progress staff workflows).
 * Uncontrolled after mount: changing a report does not close a user's section.
 * `answer`: the section's one-sentence answer (lib/report-answers.ts), in the summary so it reads while folded.
 */
export function ReportDisclosure({ id, title, description, answer, initiallyOpen=false, children }: {
  id:string; title:string; description?:string; answer?:ReactNode; initiallyOpen?:boolean; children:ReactNode;
}) {
  return <details id={id} open={initiallyOpen} className="group scroll-mt-4 rounded-xl border border-slate-200 bg-white" data-testid={id}>
    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        {answer && <span className="mt-0.5 block text-sm text-slate-800" data-testid={`${id}-answer`}>{answer}</span>}
        {description && <span className="mt-0.5 block text-xs text-slate-500">{description}</span>}
      </span>
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180 motion-reduce:transition-none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </summary>
    <div className="space-y-4 border-t border-slate-100 bg-slate-50/40 p-3 sm:p-4">{children}</div>
  </details>;
}
