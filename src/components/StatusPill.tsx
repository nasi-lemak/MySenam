/**
 * A status as staff see it (ADR 0081): an icon and a word in one of the
 * semantic colours, so it is never told by colour alone. Lime is never a
 * status: paid and done are green, waiting is amber, failed or owed is red,
 * in progress is blue, and closed is grey.
 */
export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

const TONES: Record<StatusTone, string> = {
  success: "border-emerald-200 bg-success-soft text-success",
  warning: "border-amber-200 bg-warning-soft text-warning",
  danger: "border-red-200 bg-danger-soft text-danger",
  info: "border-brand-200 bg-primary-soft text-brand-700",
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
};

function Icon({ tone }: { tone: StatusTone }) {
  const common = { width: 12, height: 12, viewBox: "0 0 16 16", "aria-hidden": true, className: "shrink-0" } as const;
  if (tone === "success")
    return (
      <svg {...common}>
        <path d="M3.5 8.5l3 2.8L12.5 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (tone === "warning")
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M8 4.8V8l2.2 1.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  if (tone === "danger")
    return (
      <svg {...common}>
        <path d="M8 2.2l6.3 11H1.7z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M8 6.5v3.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="8" cy="11.6" r="1" fill="currentColor" />
      </svg>
    );
  if (tone === "info")
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="3.5" fill="currentColor" />
      </svg>
    );
  return null;
}

export function StatusPill({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>
      <Icon tone={tone} />
      {children}
    </span>
  );
}
