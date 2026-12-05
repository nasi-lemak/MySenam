import type { Phrase, T } from "@/lib/i18n";
import { availabilityOf, verificationOf, type Capability } from "@/lib/guide/capabilities";

/**
 * What a capability takes, said the way the whole guide says it (`fit.avail.*`), with what the registry knows of how
 * far it has been checked: *Not yet live-verified* for one resting on a service MySenam has not yet been checked
 * against (`LIVE_VERIFIED`), *Planned* for an unsupported one with accepted work on the roadmap. Text, never colour
 * alone.
 */
const TONE = {
  now: "border-brand-200 bg-brand-50 text-brand-900",
  configuration: "border-sky-200 bg-white text-sky-900",
  integration: "border-amber-300 bg-amber-50 text-amber-900",
  approval: "border-amber-300 bg-amber-50 text-amber-900",
  unsupported: "border-slate-300 bg-slate-100 text-slate-700",
} as const;

export const SYMBOL = { now: "●", configuration: "◐", integration: "⇄", approval: "✓", unsupported: "✕" } as const;

export default function StatusLabel({ c, t }: { c: Capability; t: T }) {
  const a = availabilityOf(c);
  const live = verificationOf(c);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[a]}`}>
        <span aria-hidden>{SYMBOL[a]}</span>
        {t(`fit.avail.${a}` as Phrase)}
      </span>
      {live === "not-live-verified" && (
        <span className="inline-flex items-center rounded-full border border-amber-300 bg-white px-2 py-0.5 text-xs font-medium text-amber-900" title={t("fit.verify.notLiveLong")}>
          {t("fit.verify.notLive")}
        </span>
      )}
      {c.planned && (
        <span className="inline-flex items-center rounded-full border border-brand-300 bg-white px-2 py-0.5 text-xs font-medium text-brand-900">{t("fit.planned")}</span>
      )}
    </span>
  );
}
