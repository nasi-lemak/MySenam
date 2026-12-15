"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import type { Membership } from "@/lib/types";
import { useT } from "@/components/Language";
import { todayISO } from "@/lib/time";
import Link from "next/link";
import { longDate, money } from "@/lib/region";
import type { T } from "@/lib/i18n";
import type { RenewalState } from "@/lib/membership-renewals";
import { benefitWords } from "@/lib/membership-words";
import "@/lib/phrases/account";

export { benefitWords };

/**
 * The signed-in customer's memberships that are running or yet to start,
 * and any suspension of them now or ahead, with its dates
 * (lib/membership-suspensions.ts). Shown only where there is one: a
 * membership bought at the counter and never linked to the account is the
 * venue's to tell them about. Each says what it gives (FAM-12): its price benefit, how far ahead it books, entry
 * without a booking and the classes it includes, from the benefits the term was sold with (ADR 0071). Each says where it
 * stands on renewing (lib/membership-renewals.ts; the owner's brief of 12 December 2026, item 13): renewing by itself on a
 * date for an amount (and what the next term gives where the plan has changed), paused, not paid, failed, stopped, renewed
 * by buying it again (where, and from when), or already renewed. A term that has ended shows while its renewal is unpaid or
 * failed, so the member sees why they are no longer a member.
 */
export default function MyMemberships() {
  const t = useT();
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [renewals, setRenewals] = useState<Map<number, RenewalState>>(new Map());

  useEffect(() => {
    fetch("/api/my/membership", { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data) => {
        setMemberships(data?.memberships ?? []);
        setRenewals(new Map(((data?.renewals ?? []) as { membershipId: number; state: RenewalState }[]).map((r) => [r.membershipId, r.state])));
      })
      .catch(() => setMemberships([]));
  }, []);

  const today = todayISO();
  const unpaid = (m: Membership) => ["due", "failed", "billing_wait"].includes(renewals.get(m.id)?.kind ?? "");
  const running = (memberships ?? []).filter((m) => m.status === "active" && (m.expiresOn >= today || unpaid(m)));
  if (running.length === 0) return null;

  return (
    <section>
      <h2 className="text-lg font-bold">{t("ms7.acct.title")}</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {running.map((m) => {
          const ahead = (m.suspensions ?? []).filter((s) => (s.endsOn === null || s.endsOn >= today) && (s.endsOn === null || s.endsOn >= s.from));
          return (
            <li key={m.id} className={`rounded-xl border p-4 text-sm shadow-sm ${ahead.length > 0 || unpaid(m) ? "border-amber-300 bg-amber-50" : "border-brand-200 bg-white"}`}>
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
              {renewals.has(m.id) && <RenewalLine t={t} m={m} state={renewals.get(m.id)!} today={today} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Where one membership stands on renewing, in a line or two, with the one thing to do where there is one: never a manual
 * renewal for one that renews by itself (lib/membership-renewals.ts).
 */
function RenewalLine({ t, m, state, today }: { t: T; m: Membership; state: RenewalState; today: string }) {
  const day = (d: string) => longDate(d, t.locale, false);
  const venuePage = `/venue/${m.venueId}#membership`;
  const link = (href: string, label: string) => (
    <Link href={href} className="inline-flex min-h-[44px] items-center font-semibold text-brand-700 underline">
      {label}
    </Link>
  );
  /** Renewed by buying it again: on the venue's page once renewing opens, from a date before, or at the counter. */
  const renewAction = (renew: string, from: string | null) =>
    !renew ? (
      <p className="text-xs text-slate-600">{t("rn.acct.renewCounter")}</p>
    ) : from && today < from ? (
      <p className="text-xs text-slate-600">{t("rn.acct.renewFrom", { date: day(from) })}</p>
    ) : (
      link(renew, t("rn.acct.renewNow"))
    );
  const line = (text: string, warn = false) => (
    <p role={warn ? "status" : undefined} className={warn ? "font-semibold text-amber-900" : "text-slate-700"}>
      {text}
    </p>
  );
  return (
    <div className="mt-2 border-t border-slate-100 pt-2" data-testid={`membership-renewal-${m.id}`}>
      {state.kind === "scheduled" && (
        <>
          {line(t("rn.acct.scheduled", { on: day(state.on), amount: money(state.amount) }))}
          {/* The plan changed since this term was sold: whether the next term takes it, by seven days' notice (ADR 0115). */}
          {state.next && (
            <p className="mt-1 text-xs text-slate-600" data-testid="membership-renewal-change">
              {t(
                state.change?.outlook === "applies" ? "rn.acct.changedApplies" : state.change?.outlook === "kept" ? "rn.acct.changedKept" : "rn.acct.changedPending",
                {
                  on: day(state.on),
                  list: benefitWords(t, { benefits: { ...state.next, source: "sold", version: null, tierVersion: null } }).join(" · "),
                  sent: state.change?.sentOn ? day(state.change.sentOn) : "",
                }
              )}
            </p>
          )}
          {link(venuePage, t("rn.acct.manage"))}
        </>
      )}
      {state.kind === "paused" && line(t("rn.acct.paused"))}
      {state.kind === "billing_wait" && (
        <>
          {line(state.on && state.on >= today ? t("rn.acct.billingWait", { date: day(state.on) }) : t("rn.acct.billingUnknown"), true)}
          {m.expiresOn < today && line(t("rn.acct.billingEnded"))}
          {link(venuePage, t("rn.acct.venue"))}
        </>
      )}
      {state.kind === "due" && (
        <>
          {line(t("rn.acct.due", { date: day(state.endedOn) }), true)}
          {link(venuePage, t("rn.acct.venue"))}
        </>
      )}
      {state.kind === "failed" && (
        <>
          {line(t("rn.acct.failed"), true)}
          {renewAction(state.renew, null)}
        </>
      )}
      {state.kind === "stopped" && (
        <>
          {line(t(state.by === "you" ? "rn.acct.stoppedYou" : "rn.acct.stoppedOther", { date: day(m.expiresOn) }))}
          {renewAction(state.renew, state.from)}
        </>
      )}
      {state.kind === "manual" && (
        <>
          {line(t("rn.acct.manual", { date: day(m.expiresOn) }))}
          {renewAction(state.renew, state.from)}
        </>
      )}
      {state.kind === "renewed" && line(t("rn.acct.renewed", { date: day(state.nextFrom) }))}
    </div>
  );
}
