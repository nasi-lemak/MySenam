"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import type { Membership } from "@/lib/types";
import { useT } from "@/components/Language";
import { todayISO } from "@/lib/time";
import { longDate } from "@/lib/region";
import type { T } from "@/lib/i18n";

/**
 * The signed-in customer's memberships that are running or yet to start,
 * and any suspension of them now or ahead, with its dates
 * (lib/membership-suspensions.ts). Shown only where there is one: a
 * membership bought at the counter and never linked to the account is the
 * venue's to tell them about. Each says what it gives (FAM-12): its price benefit, how far ahead it books, entry
 * without a booking and the classes it includes, from the benefits the term was sold with (ADR 0071).
 */
/** What a membership gives, in words: from the benefits its term carries, else its plan's; the venue's member rates by default. */
export function benefitWords(t: T, m: Pick<Membership, "benefits" | "ratePercent" | "aheadDays">): string[] {
  const b = m.benefits;
  const rate = b ? b.ratePercent : (m.ratePercent ?? null);
  const ahead = b ? b.aheadDays : (m.aheadDays ?? null);
  const words: string[] = [];
  if (rate === null) words.push(t("hub.mem.memberRates"));
  else if (rate < 100) words.push(t("member.tierRate", { pct: 100 - rate }));
  if (ahead !== null) words.push(t("member.tierAhead", { n: ahead }));
  if (b?.admitsEntry) words.push(t("hub.mem.entry"));
  if (b?.classesIncluded?.kind === "unlimited") words.push(t("hub.mem.classesAll"));
  if (b?.classesIncluded?.kind === "monthly" && b.classesIncluded.perMonth) words.push(t("hub.mem.classesMonthly", { n: b.classesIncluded.perMonth }));
  return words.length > 0 ? words : [t("hub.mem.none")];
}

export default function MyMemberships() {
  const t = useT();
  const [memberships, setMemberships] = useState<Membership[] | null>(null);

  useEffect(() => {
    fetch("/api/my/membership", { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data) => setMemberships(data?.memberships ?? []))
      .catch(() => setMemberships([]));
  }, []);

  const today = todayISO();
  const running = (memberships ?? []).filter((m) => m.status === "active" && m.expiresOn >= today);
  if (running.length === 0) return null;

  return (
    <section>
      <h2 className="text-lg font-bold">{t("ms7.acct.title")}</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {running.map((m) => {
          const ahead = (m.suspensions ?? []).filter((s) => (s.endsOn === null || s.endsOn >= today) && (s.endsOn === null || s.endsOn >= s.from));
          return (
            <li key={m.id} className={`rounded-xl border p-4 text-sm shadow-sm ${ahead.length > 0 ? "border-amber-300 bg-amber-50" : "border-brand-200 bg-white"}`}>
              <div className="font-semibold">{m.venueName}</div>
              <div className="text-xs text-slate-500">{t("ms7.acct.line", { code: m.code, from: longDate(m.startsOn, t.locale, false), until: longDate(m.expiresOn, t.locale, false) })}</div>
              <p className="mt-1 text-sm text-fg" data-testid={`membership-benefits-${m.id}`}>
                {t("hub.mem.gives", { list: benefitWords(t, m).join(" · ") })}
              </p>
              {m.holderParticipantName && <div className="text-xs text-slate-600">{t("ms7.acct.for", { name: m.holderParticipantName })}</div>}
              {(m.covers ?? []).length > 0 && <div className="text-xs text-slate-600">{t("ms7.acct.covers", { names: (m.covers ?? []).map((c) => c.name).join(", ") })}</div>}
              {ahead.map((s) => (
                <p key={s.id} role="status" className="mt-2 font-semibold text-amber-900">
                  {s.endsOn === null
                    ? t("ms7.acct.suspendedOpen", { from: longDate(s.from, t.locale, false) })
                    : t("ms7.acct.suspendedDated", { from: longDate(s.from, t.locale, false), until: longDate(s.endsOn, t.locale, false) })}
                </p>
              ))}
              {ahead.length > 0 && <p className="mt-1 text-xs text-amber-900">{t("ms7.acct.suspendedNote")}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
