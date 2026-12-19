import Link from "next/link";
import type { Phrase, T } from "@/lib/i18n";
import { BUSINESS_TYPES, type BusinessType } from "@/lib/guide/business-types";
import { availableCapabilities, unsupportedCapabilities, type Availability, type Capability, type CapabilityGroup } from "@/lib/guide/capabilities";
import { notOfferedHere } from "@/lib/guide/public/install";
import { list, typeName } from "@/lib/guide/public/present";
import { GROUP_PHRASE, SETUP_ORDER } from "@/lib/guide/public/view";
import GroupIcon from "./GroupIcon";
import StatusLabel, { SYMBOL } from "./StatusLabel";

/**
 * *Everything you need to run your venue*: every available capability in the registry, by the part of the business it
 * serves, each with why it matters (its outcome), labelled by what using it takes and, for one resting on an outside
 * service, whether that service has been checked for real; then, folded, what is not built and what to do instead
 * (docs/features/venue-guide.md#the-sales-page). Each group says why it matters, which kinds of business it is typical
 * for (from the business types' own lists) and where to read more: the setup section of the industry guide that uses
 * most of it. Nothing here is written by hand: add a capability to the registry and it is listed. What this install
 * does not offer is left out (`notOfferedHere`).
 */
const SHOWN = 4;
/** Up to this many kinds of business are named; more are counted. */
const NAMED = 5;

/** The kinds of business whose typical capabilities include one of these, the one with most of them first. */
function typesFor(items: readonly Capability[]): BusinessType[] {
  const ids = new Set(items.map((c) => c.id));
  const uses = (b: BusinessType) => b.capabilities.filter((id) => ids.has(id)).length;
  return BUSINESS_TYPES.filter((b) => uses(b) > 0).sort((a, b) => uses(b) - uses(a));
}

/** "Typical for ...": every kind, the kinds by name, how many of them, or, where no kind lists it, any venue that needs it. */
function suits(t: T, types: readonly BusinessType[]): string {
  if (types.length === 0) return t("fv.suits.any");
  if (types.length === BUSINESS_TYPES.length) return t("fv.suits.all");
  if (types.length <= NAMED) return t("fv.suits", { list: list(t, BUSINESS_TYPES.filter((b) => types.includes(b)).map((b) => typeName(t, b.id))) });
  return t("fv.suits.some", { n: types.length, total: BUSINESS_TYPES.length });
}

/** Where a group that no kind of business lists is explained: the services section, for what connects to others. */
const SERVICES: readonly CapabilityGroup[] = ["integrations", "compliance"];

function Row({ c, t }: { c: Capability; t: T }) {
  return (
    <li>
      <span className="font-medium text-slate-900">{t(c.titleKey)}</span> <StatusLabel c={c} t={t} />
      {c.outcomeKey && <span className="mt-0.5 block text-xs text-slate-600">{t(c.outcomeKey)}</span>}
    </li>
  );
}
const LEGEND: Availability[] = ["now", "configuration", "integration", "approval", "unsupported"];

export default function CapabilityOverview({ t }: { t: T }) {
  // What this install does not offer (another country's gateway, MyInvois outside Malaysia) is left out.
  const hidden = notOfferedHere();
  const available = availableCapabilities().filter((c) => !hidden.has(c.id));
  const groups = SETUP_ORDER.map((group) => ({ group, items: available.filter((c) => c.group === group) })).filter((g) => g.items.length > 0);
  const limits = unsupportedCapabilities().filter((c) => !hidden.has(c.id));
  return (
    <section id="everything" aria-labelledby="everything-h" className="scroll-mt-20">
      <h2 id="everything-h" className="text-2xl font-bold text-slate-900">
        {t("fv.all.title")}
      </h2>
      <p className="mt-2 max-w-3xl text-slate-700">{t("fv.all.lead")}</p>
      <ul className="m-0 mt-5 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map(({ group, items }) => {
          const types = typesFor(items);
          return (
            <li key={group} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4" data-group={group}>
              <h3 className="m-0 flex items-center gap-2 text-base font-semibold text-slate-900">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <GroupIcon group={group} className="h-5 w-5" />
                </span>
                {t(GROUP_PHRASE(group))}
              </h3>
              <p className="m-0 mt-2 text-sm text-slate-700">{t(`fv.why.${group}` as Phrase)}</p>
              <p className="m-0 mt-1 text-xs text-slate-500" data-testid="fv-suits">
                {suits(t, types)}
              </p>
              <ul className="m-0 mt-3 list-none space-y-2 p-0 text-sm">
                {items.slice(0, SHOWN).map((c) => (
                  <Row key={c.id} c={c} t={t} />
                ))}
              </ul>
              {items.length > SHOWN && (
                <details className="mt-2 text-sm">
                  <summary className="inline-flex min-h-9 pointer-coarse:min-h-11 cursor-pointer items-center font-medium text-brand-800">{t("fv.all.more", { n: items.length - SHOWN })}</summary>
                  <ul className="m-0 mt-1 list-none space-y-2 p-0">
                    {items.slice(SHOWN).map((c) => (
                      <Row key={c.id} c={c} t={t} />
                    ))}
                  </ul>
                </details>
              )}
              {/* A deeper explanation: the industry guide that uses most of the group, at what it would set up. */}
              {types.length > 0 ? (
                <Link href={`/for-venues/${types[0].id}#setup`} className="mt-auto inline-flex min-h-9 pointer-coarse:min-h-11 items-center pt-2 text-sm font-medium text-brand-800 underline">
                  {t("fv.deeper", { type: typeName(t, types[0].id) })}
                </Link>
              ) : (
                SERVICES.includes(group) && (
                  <a href="#integrations" className="mt-auto inline-flex min-h-9 pointer-coarse:min-h-11 items-center pt-2 text-sm font-medium text-brand-800 underline">
                    {t("fv.deeperServices")}
                  </a>
                )
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <h3 className="m-0 text-base font-semibold text-slate-900">{t("fv.legend")}</h3>
          <dl className="m-0 mt-2 space-y-2 sm:space-y-1.5">
            {LEGEND.map((a) => (
              <div key={a} className="sm:flex sm:gap-2">
                <dt className="font-medium text-slate-900 sm:shrink-0">
                  <span aria-hidden>{SYMBOL[a]} </span>
                  {t(`fit.avail.${a}` as Phrase)}:
                </dt>
                <dd className="m-0 text-slate-700">{t(`fv.legend.${a}` as Phrase)}</dd>
              </div>
            ))}
            <div className="sm:flex sm:gap-2">
              <dt className="font-medium text-slate-900 sm:shrink-0">{t("fit.verify.notLive")}:</dt>
              <dd className="m-0 text-slate-700">{t("fit.verify.notLiveLong")}</dd>
            </div>
            <div className="sm:flex sm:gap-2">
              <dt className="font-medium text-slate-900 sm:shrink-0">{t("fit.planned")}:</dt>
              <dd className="m-0 text-slate-700">{t("fv.legend.planned")}</dd>
            </div>
          </dl>
        </div>
        <details id="limits" className="scroll-mt-20 rounded-xl border border-slate-300 bg-slate-50 p-4 text-sm">
          <summary className="min-h-9 pointer-coarse:min-h-11 cursor-pointer text-base font-semibold text-slate-900">
            {t("fv.limits.open", { n: limits.length })}
          </summary>
          <ul className="m-0 mt-3 list-none space-y-3 p-0">
            {limits.map((c) => (
              <li key={c.id}>
                <p className="m-0 font-semibold text-slate-900">
                  {t(c.titleKey)} <StatusLabel c={c} t={t} />
                </p>
                <p className="m-0 mt-0.5 text-slate-700">{t(c.blurbKey)}</p>
                {c.alternativeKey && (
                  <p className="m-0 mt-0.5 text-slate-700">
                    <span className="font-medium">{t("fit.label.instead")}:</span> {t(c.alternativeKey)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  );
}
