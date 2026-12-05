import type { T } from "@/lib/i18n";
import { requireCapability, type Capability } from "@/lib/guide/capabilities";
import { offeredGateways } from "@/lib/gateways";
import { region } from "@/lib/region";
import StatusLabel from "./StatusLabel";

/**
 * The services a venue can connect, from the capability registry: the payment gateways this install offers, email, WhatsApp,
 * e-invoicing where it applies (MyInvois, in Malaysia), a door or turnstile of the venue's own and the public API, each
 * with its own words and whether it has been checked against the live service (docs/features/venue-guide.md#the-sales-page).
 * Using it from an AI assistant is the section after.
 */
export function integrationCapabilities(): Capability[] {
  const r = region();
  return [
    ...offeredGateways().map((g) => `pay-online-${g.id}`),
    "email-messages",
    "whatsapp-messages",
    ...(r.country === "MY" ? ["e-invoicing"] : []),
    "door-devices",
    "public-api",
  ].map(requireCapability);
}

export default function IntegrationsOverview({ t }: { t: T }) {
  return (
    <section id="integrations" aria-labelledby="integrations-h" className="scroll-mt-20">
      <h2 id="integrations-h" className="text-2xl font-bold text-slate-900">
        {t("fv.int.title")}
      </h2>
      <p className="mt-2 max-w-3xl text-slate-700">{t("fv.int.lead")}</p>
      <ul className="m-0 mt-5 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {integrationCapabilities().map((c) => (
          <li key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <h3 className="m-0 text-base font-semibold text-slate-900">{t(c.titleKey)}</h3>
            <p className="m-0 mt-1 text-slate-700">{t(c.blurbKey)}</p>
            <p className="m-0 mt-2">
              <StatusLabel c={c} t={t} />
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
