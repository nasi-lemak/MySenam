import Link from "next/link";
import type { ReactNode } from "react";
import type { Phrase, T } from "@/lib/i18n";
import { OUTCOME_THEMES, verificationOf, type Availability } from "@/lib/guide/capabilities";
import { ActivityGlyph } from "@/components/Glyph";
import { activityName, list, outcomeOf, presentCapability, presentChip, presentWorkflows, typeName, type ChipPresentation } from "@/lib/guide/public/present";
import { applyAddress } from "@/lib/guide/public/select";
import type { FitView, ListedCapability } from "@/lib/guide/public/view";
import { AVAILABILITY_PHRASE, GROUP_PHRASE } from "@/lib/guide/public/view";
import ProductTour from "./ProductTour";
import StatusLabel from "./StatusLabel";
import Walkthrough, { type WalkthroughText } from "./Walkthrough";
import WorkflowTabs from "./WorkflowTabs";
import { ctaCount } from "@/lib/venue-sales-events";

/**
 * The tailored explanation for a selection, in layers a venue owner with
 * little time can stop reading at (docs/features/venue-guide.md#what-a-page-shows):
 * the business at a glance (what was chosen, and how many of its capabilities
 * each label covers); what it changes for the business (each capability's
 * outcome, under four themes); how MySenam fits (the journeys, how several
 * kinds run together, where support is partial); a typical day as stepped
 * walkthroughs, with what MySenam checks folded in each step; the ways of
 * selling it supports; real screens; what would be set up; capabilities and
 * limitations (what using each takes, and, folded, what is not built); and the
 * way on to the application form. Wherever a capability is listed its outcome
 * leads and its description follows, and a long list shows a few and folds
 * the rest.
 *
 * On a phone the opening leads with what the choice changes for the business
 * (the first outcome of each theme) and the price line, the counts by what each
 * capability takes come after them, and a bar with the way on to the form stays
 * at the foot of the screen while the explanation is read.
 *
 * Server-rendered, so it is in the page a search engine reads. Every claim in
 * it comes from the capability registry through `fitView` (less what the
 * install does not offer); the words from the customer dictionaries in the
 * visitor's language.
 */

const SYMBOL: Record<Availability, string> = { now: "●", configuration: "◐", integration: "⇄", approval: "✓", unsupported: "✕" };
const CHIP: Record<Availability, string> = {
  now: "border-brand-300 bg-brand-50 text-brand-900",
  configuration: "border-sky-300 bg-sky-50 text-sky-900",
  integration: "border-amber-300 bg-amber-50 text-amber-900",
  approval: "border-amber-300 bg-amber-50 text-amber-900",
  unsupported: "border-slate-300 bg-slate-100 text-slate-700",
};
const AVAILABILITY_ORDER: Availability[] = ["now", "configuration", "integration", "approval", "unsupported"];

const H2 = "text-xl font-bold text-slate-900";
/** How many of a list are shown before the rest is folded: enough to read in a glance. */
const FEW = { outcomes: 3, revenue: 4, setup: 4, chips: 6 } as const;

/** A list that shows its first few items and folds the rest, closed, under "{n} more" (a `<details>`: it opens with no script). */
function Folded<I>({ items, shown, more, className, render }: { items: readonly I[]; shown: number; more: (n: number) => string; className: string; render: (item: I) => ReactNode }) {
  return (
    <>
      <ul className={className}>{items.slice(0, shown).map(render)}</ul>
      {items.length > shown && (
        <details className="mt-2">
          <summary className="inline-flex min-h-9 pointer-coarse:min-h-11 cursor-pointer items-center text-sm font-medium text-brand-800">{more(items.length - shown)}</summary>
          <ul className={className}>{items.slice(shown).map(render)}</ul>
        </details>
      )}
    </>
  );
}

/** Capabilities with the same outcome (paying online through either gateway) said once, with each title. */
function byOutcome(t: T, items: readonly ListedCapability[]): { outcome: string; titles: string[]; key: string }[] {
  const out = new Map<string, { outcome: string; titles: string[]; key: string }>();
  for (const l of items) {
    const outcome = outcomeOf(t, l.capability);
    const seen = out.get(outcome);
    if (seen) seen.titles.push(t(l.capability.titleKey));
    else out.set(outcome, { outcome, titles: [t(l.capability.titleKey)], key: l.capability.id });
  }
  return [...out.values()];
}

function Chip({ chip, notLive }: { chip: ChipPresentation; notLive: string | null }) {
  return (
    <li className={`flex items-start gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${CHIP[chip.availability]}`}>
      <span aria-hidden>{SYMBOL[chip.availability]}</span>
      <span>
        {/* The outcome leads; the capability's name, what it needs and how far it is checked support it. */}
        {chip.outcome && <span className="block font-medium">{chip.outcome}</span>}
        <span className={chip.outcome ? "block text-xs" : undefined}>
          {chip.title}
          {chip.needs && <span className="text-xs"> ({chip.needs})</span>}
          {notLive && <span className="text-xs font-medium"> · {notLive}</span>}
        </span>
      </span>
    </li>
  );
}

/** `price`: the least a venue pays, said as the hero says it (`priceLine`), from the offer the invoices are priced by. */
export default function FitGuide({ view, t, price }: { view: FitView; t: T; price?: string }) {
  const workflows = presentWorkflows(view, t);
  const walkText: WalkthroughText = {
    stepN: t("fit.step.n"),
    previous: t("fit.step.prev"),
    next: t("fit.step.next"),
    sees: t("fit.label.sees"),
    checks: t("fit.label.checks"),
    relies: t("fit.label.relies"),
    notSupported: t("fit.label.notSupported"),
    instead: t("fit.label.instead"),
    illustration: t("fit.illustration"),
    screenOf: t("fit.screen.of"),
    realScreen: t("fv.shot.real"),
  };
  const chosen = list(t, [...view.types.map((id) => typeName(t, id)), ...view.selection.activities.map((k) => activityName(t, k))]);
  const more = (n: number) => t("fv.all.more", { n });
  const themes = OUTCOME_THEMES.filter((th) => view.outcomes[th].length > 0);
  // What the owner gains, first on a phone: the first outcome of each theme, at most three.
  const gains = themes.map((th) => byOutcome(t, view.outcomes[th])[0]).slice(0, 3);

  const sections = [
    { id: "glance", title: t("fv.res.glance") },
    themes.length > 0 && { id: "outcomes", title: t("fit.out.title") },
    { id: "fits", title: t("fv.res.fits") },
    workflows.length > 0 && { id: "day", title: t("fit.sec.day") },
    view.revenue.length > 0 && { id: "revenue", title: t("fv.res.revenue") },
    { id: "demo", title: t("fv.res.demo") },
    view.setup.length > 0 && { id: "setup", title: t("fit.sec.setup") },
    { id: "limits", title: t("fv.limits.title") },
    { id: "start", title: t("fit.sec.cta") },
  ].filter((s): s is { id: string; title: string } => Boolean(s));

  const chips = view.byAvailability;

  return (
    <div className="space-y-12">
      {/* Where "See how it fits" lands: what was chosen, what its capabilities take, and the way back up to the picker. */}
      <section id="fit-result" tabIndex={-1} aria-labelledby="glance-h" className="flex scroll-mt-20 flex-col gap-4 rounded-2xl border border-brand-200 bg-brand-50 p-4 focus:outline-none sm:p-5">
        <h2 id="glance-h" className={H2}>
          <span id="glance" className="scroll-mt-20">
            {t("fv.res.glance")}
          </span>
        </h2>
        <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 font-medium text-slate-900">
          <span>{t("fit.sel.summary", { list: chosen })}</span>
          <a href="#fit-picker" className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center text-sm font-medium text-brand-800 underline">
            {t("fit.sel.change")}
          </a>
        </p>
        {gains.length > 0 && (
          <div className="sm:hidden" data-testid="fit-gains">
            <h3 className="m-0 text-base font-semibold text-slate-900">{t("fit.out.title")}</h3>
            <ul className="m-0 mt-1 list-disc space-y-1 pl-5 text-slate-800">
              {gains.map((g) => (
                <li key={g.key}>{g.outcome}</li>
              ))}
            </ul>
          </div>
        )}
        {price && (
          <p className="m-0 flex flex-wrap items-center gap-x-3 font-semibold text-slate-900" data-testid="fit-price">
            <span>{price}</span>
            <Link href="/pricing" data-count={ctaCount("result-pricing")} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-800 underline sm:min-h-9">
              {t("fit.cta.pricing")}
            </Link>
          </p>
        )}
        <dl aria-label={t("fv.res.counts")} className="m-0 grid grid-cols-2 gap-2 max-sm:order-last sm:grid-cols-5" data-testid="fit-counts">
          {AVAILABILITY_ORDER.map((a) => (
            <div key={a} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <dt className="text-xs text-slate-600">
                <span aria-hidden>{SYMBOL[a]} </span>
                {t(AVAILABILITY_PHRASE(a))}
              </dt>
              <dd className="m-0 text-2xl font-bold text-slate-900">{chips[a].length}</dd>
            </div>
          ))}
        </dl>
        <nav aria-label={t("fit.jump")}>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0 text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-full border border-slate-300 bg-white px-3 text-slate-700 hover:border-brand-600 hover:text-brand-800">
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </section>

      {themes.length > 0 && (
        <section id="outcomes" aria-labelledby="outcomes-h" className="scroll-mt-20">
          <h2 id="outcomes-h" className={H2}>
            {t("fit.out.title")}
          </h2>
          <p className="mt-1 text-slate-600">{t("fit.out.lead")}</p>
          <ul className="m-0 mt-4 grid list-none gap-3 p-0 sm:grid-cols-2" data-testid="fit-outcomes">
            {themes.map((th) => (
              <li key={th} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
                <h3 className="m-0 text-base font-semibold text-slate-900">{t(`fit.theme.${th}` as Phrase)}</h3>
                <Folded
                  items={byOutcome(t, view.outcomes[th])}
                  shown={FEW.outcomes}
                  more={more}
                  className="m-0 mt-2 list-none space-y-2 p-0"
                  render={(o) => (
                    <li key={o.key}>
                      <span className="text-slate-900">{o.outcome}</span> <span className="text-xs text-slate-500">{o.titles.join(" · ")}</span>
                    </li>
                  )}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section id="fits" aria-labelledby="fits-h" className="scroll-mt-20">
        <h2 id="fits-h" className={H2}>
          {t("fv.res.fits")}
        </h2>
        {workflows.length > 0 && <p className="mt-1 text-slate-700">{t.plural("fv.res.journeys", workflows.length)}</p>}
        {view.combined && (
          <div id="combined" className="mt-4 scroll-mt-20">
            <h3 className="m-0 text-base font-semibold text-slate-800">{t("fit.sec.combined")}</h3>
            <p className="m-0 mt-1 text-slate-600">{t("fit.combined.lead")}</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-slate-700">
              {view.combinedClaims.map((id) => (
                <li key={id}>{t(`fit.combined.${id}` as Phrase)}</li>
              ))}
            </ul>
          </div>
        )}
        <div id="know" className="mt-4 scroll-mt-20">
          <h3 className="m-0 text-base font-semibold text-slate-800">{t("fv.res.partial")}</h3>
          {view.partial.length === 0 ? (
            <p className="m-0 mt-1 text-slate-600">{t("fit.know.none")}</p>
          ) : (
            <>
              <p className="m-0 mt-1 text-slate-600">{t("fit.sec.knowLead")}</p>
              <ul className="m-0 mt-3 list-none space-y-3 p-0">
                {view.partial.map((a) => (
                  <li key={a.key} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
                    <p className="m-0 font-semibold text-slate-900">
                      <ActivityGlyph sport={a.key} /> {activityName(t, a.key)} <span className="font-normal text-slate-600">· {t(a.support === "specialised" ? "fit.support.specialised" : "fit.support.basic")}</span>
                    </p>
                    {a.supportNote && (
                      <p className="m-0 mt-1 text-slate-700">
                        <span className="text-slate-500">{t("fit.know.note")}</span> <span lang="en">{a.supportNote}</span>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      {workflows.length > 0 && (
        <section id="day" aria-labelledby="day-h" className="scroll-mt-20">
          <h2 id="day-h" className={H2}>
            {t("fit.sec.day")}
          </h2>
          <p className="mt-1 text-slate-600">{t("fit.sec.dayLead")}</p>
          <div className="mt-4">
            <WorkflowTabs
              label={t("fit.wf.journeys")}
              items={workflows.map((w) => ({
                id: w.id,
                title: w.title,
                intro: w.intro,
                from: w.from,
                content: <Walkthrough steps={w.steps} text={walkText} />,
              }))}
            />
          </div>
        </section>
      )}

      {view.revenue.length > 0 && (
        <section id="revenue" aria-labelledby="revenue-h" className="scroll-mt-20">
          <h2 id="revenue-h" className={H2}>
            {t("fv.res.revenue")}
          </h2>
          <p className="mt-1 text-slate-600">{t("fv.res.revenueLead")}</p>
          <div className="mt-4">
            <Folded
              items={view.revenue}
              shown={FEW.revenue}
              more={more}
              className="m-0 mt-2 grid list-none gap-3 p-0 sm:grid-cols-2"
              render={(l) => (
                <li key={l.capability.id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
                  <p className="m-0 font-semibold text-slate-900">{outcomeOf(t, l.capability)}</p>
                  <p className="m-0 mt-1 text-slate-700">
                    <span className="font-medium">{t(l.capability.titleKey)}:</span> {t(l.capability.blurbKey)}
                  </p>
                  <p className="m-0 mt-2">
                    <StatusLabel c={l.capability} t={t} />
                  </p>
                </li>
              )}
            />
          </div>
        </section>
      )}

      <ProductTour t={t} id="demo" title={t("fv.res.demo")} />

      {view.setup.length > 0 && (
        <section id="setup" aria-labelledby="setup-h" className="scroll-mt-20">
          <h2 id="setup-h" className={H2}>
            {t("fit.sec.setup")}
          </h2>
          <p className="mt-1 text-slate-600">{t("fit.sec.setupLead")}</p>
          <ol className="mt-4 list-none space-y-5 p-0">
            {view.setup.map((g) => (
              <li key={g.group}>
                <h3 className="m-0 text-base font-semibold text-slate-800">{t(GROUP_PHRASE(g.group))}</h3>
                <Folded
                  items={g.items}
                  shown={FEW.setup}
                  more={more}
                  className="m-0 mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700"
                  render={(l) => (
                    <li key={l.capability.id}>
                      <span className="font-medium text-slate-900">{outcomeOf(t, l.capability)}</span>{" "}
                      <span className="text-slate-600">
                        {t(l.capability.titleKey)}: {t(l.capability.blurbKey)}
                      </span>
                    </li>
                  )}
                />
              </li>
            ))}
          </ol>
        </section>
      )}

      <section id="limits" aria-labelledby="limits-h" className="scroll-mt-20">
        <h2 id="limits-h" className={H2}>
          {t("fv.limits.title")}
        </h2>
        <div id="available" className="mt-3 scroll-mt-20">
          <h3 className="m-0 text-lg font-semibold text-slate-900">{t("fit.sec.avail")}</h3>
          <p className="m-0 mt-1 text-slate-600">{t("fit.sec.availLead")}</p>
          <div className="mt-4 space-y-4">
            {AVAILABILITY_ORDER.map((a) =>
              chips[a].length === 0 ? null : (
                <div key={a}>
                  <h4 className="m-0 text-base font-semibold text-slate-800">
                    <span aria-hidden>{SYMBOL[a]} </span>
                    {t(AVAILABILITY_PHRASE(a))}
                  </h4>
                  <Folded
                    items={chips[a]}
                    shown={FEW.chips}
                    more={more}
                    className="m-0 mt-2 grid list-none gap-2 p-0 sm:grid-cols-2"
                    render={(l) => <Chip key={l.capability.id} chip={presentChip(t, l, view.notOffered)} notLive={verificationOf(l.capability) === "not-live-verified" ? t("fit.verify.notLive") : null} />}
                  />
                </div>
              )
            )}
          </div>
        </div>
        <details id="not" className="mt-6 scroll-mt-20 rounded-xl border border-slate-300 bg-slate-50 p-4">
          <summary className="min-h-9 pointer-coarse:min-h-11 cursor-pointer">
            <h3 className="inline text-lg font-semibold text-slate-900">{t("fit.sec.not")}</h3>
          </summary>
          <p className="m-0 mt-1 text-slate-600">{t("fit.sec.notLead")}</p>
          <div className="mt-4 space-y-5">
            {[
              { key: "yours", heading: t("fit.not.yours"), items: view.limits.relevant },
              { key: "others", heading: t("fit.not.others"), items: view.limits.others },
            ].map((group) =>
              group.items.length === 0 ? null : (
                <div key={group.key}>
                  <h4 className="m-0 text-base font-semibold text-slate-800">{group.heading}</h4>
                  <ul className="m-0 mt-2 list-none space-y-2 p-0">
                    {group.items.map((c) => {
                      const p = presentCapability(t, c);
                      return (
                        <li key={c.id} className="rounded-xl border border-slate-300 bg-white p-3 text-sm">
                          <p className="m-0 font-semibold text-slate-900">
                            <span aria-hidden>✕ </span>
                            {p.title}
                            {c.planned && <span className="ml-2 rounded-full border border-brand-300 px-2 py-0.5 text-xs font-medium text-brand-900">{t("fit.planned")}</span>}
                          </p>
                          <p className="m-0 mt-1 text-slate-700">{p.blurb}</p>
                          {p.alternative && (
                            <p className="m-0 mt-1 text-slate-700">
                              <span className="font-medium">{t("fit.label.instead")}:</span> {p.alternative}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )
            )}
          </div>
        </details>
      </section>

      <section id="start" aria-labelledby="start-h" className="scroll-mt-20 rounded-2xl border border-brand-200 bg-brand-50 p-5">
        <h2 id="start-h" className={H2}>
          {t("fit.sec.cta")}
        </h2>
        <p className="mt-1 text-slate-700">{t("fit.cta.body")}</p>
        <p className="mt-3 flex flex-wrap items-center gap-3">
          <Link href={applyAddress(view.selection)} data-count={ctaCount("result-apply")} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-semibold text-on-accent hover:bg-accent-hover">
            {t(view.empty ? "fit.cta.buttonPlain" : "fit.cta.button")}
          </Link>
          <Link href="/pricing" data-count={ctaCount("result-pricing")} className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 text-sm font-medium text-brand-800 underline">
            {t("fit.cta.pricing")}
          </Link>
        </p>
        <p className="m-0 mt-3 text-xs text-slate-600">{t("fit.cta.privacy")}</p>
      </section>

      {/* On a phone the way on stays in reach: held at the foot of the screen while the explanation is read, and at
          rest after it, so it never covers the page's footer. A choice has been made, or this page would not show. */}
      {!view.empty && (
        <div className="sticky bottom-0 z-20 border-t border-slate-200 bg-white/95 py-3 shadow-[0_-2px_8px_rgba(15,23,42,0.08)] sm:hidden" data-testid="fit-sticky" data-bottom-action>
          <Link href={applyAddress(view.selection)} data-count={ctaCount("result-apply")} className="flex min-h-11 w-full items-center justify-center rounded-lg bg-accent px-5 font-semibold text-on-accent hover:bg-accent-hover">
            {t("fit.cta.button")}
          </Link>
        </div>
      )}
    </div>
  );
}
