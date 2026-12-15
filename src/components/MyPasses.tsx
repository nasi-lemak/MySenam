"use client";

import { readJson } from "@/lib/read-response";
import { ActivityGlyph } from "@/components/Glyph";
import { useEffect, useState } from "react";
import { Pass } from "@/lib/types";
import { useT } from "@/components/Language";
import { sportLabel } from "@/lib/i18n";
import { lengthLabel } from "@/lib/length-label";
import { longDate } from "@/lib/region";
import Link from "next/link";
import "@/lib/phrases/account";

/**
 * The signed-in customer's multi-visit passes. Each says whose place it pays (FAM-11): a pass for one person's place pays
 * only that person's (a child's, or the holder's own), so the card names them; a pass for a whole booking says so. One
 * nearly used up, used up or ending, whose pass the venue still sells online, links to buying another on the venue's page
 * (`again`, from /api/my/passes): the venue page's purchase, not one of its own.
 */
export default function MyPasses() {
  const t = useT();
  const [passes, setPasses] = useState<Pass[] | null>(null);
  const [again, setAgain] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch("/api/my/passes", { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data) => {
        setPasses(data?.passes ?? []);
        setAgain(data?.again ?? {});
      })
      .catch(() => setPasses([]));
  }, []);

  if (passes === null) return null;

  // Shown even with nothing to list: a pass bought at the counter and never
  // linked is invisible here, and silence would read as "it was not sold".
  if (passes.length === 0)
    return (
      <section>
        <h2 className="text-lg font-bold">{t("passes.title")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("passes.counterNote")}</p>
      </section>
    );

  return (
    <section>
      <h2 className="text-lg font-bold">{t("passes.title")}</h2>
      <p className="mt-1 text-sm text-slate-500">
        {t("passes.intro")}
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {passes.map((pass) => {
          // A time pass counts court time; a session pass, entries.
          const amount = (n: number) => (pass.kind === "time" ? lengthLabel(t, n) : String(n));
          const used = pass.entries - pass.remaining;
          const pct = pass.entries > 0 ? Math.round((pass.remaining / pass.entries) * 100) : 0;
          return (
            <div
              key={pass.id}
              className={`rounded-xl border p-4 shadow-sm ${
                pass.unusableReason
                  ? "border-slate-200 bg-slate-50"
                  : "border-brand-200 bg-white"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">{pass.name}</div>
                  <div className="text-xs text-slate-500">
                    {pass.venueName} ·{" "}
                    {pass.sport ? (
                      <>
                        <ActivityGlyph sport={pass.sport} /> {sportLabel(t, pass.sport)}
                      </>
                    ) : (
                      t("passes.anySport")
                    )}
                  </div>
                </div>
                <span className="whitespace-nowrap font-mono text-xs font-semibold text-slate-500">
                  {pass.code}
                </span>
              </div>
              <p className="mt-1 text-sm font-medium text-fg" data-testid={`pass-for-${pass.id}`}>
                {pass.scope === "participant"
                  ? pass.holderParticipantName
                    ? t("hub.pass.forPerson", { name: pass.holderParticipantName })
                    : t("hub.pass.forYou")
                  : t("hub.pass.forBooking")}
              </p>

              <div className="mt-3">
                <div className="flex items-baseline justify-between text-sm">
                  <span>
                    <span className="text-2xl font-bold text-brand-700">{amount(pass.remaining)}</span>
                    <span className="text-slate-500">{t(pass.kind === "time" ? "passes.ofLeftTime" : "passes.ofLeft", { n: amount(pass.entries) })}</span>
                  </span>
                  <span className="text-xs text-slate-500">{t(pass.kind === "time" ? "passes.usedTime" : "passes.used", { n: amount(used) })}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-brand-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <p className="mt-3 text-xs text-slate-500">
                {pass.unusableReason ?? t("passes.validUntil", { date: longDate(pass.expiresOn, t.locale, false) })}
              </p>
              {again[pass.id] && (
                <Link href={again[pass.id]} className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-700 underline" data-testid={`pass-again-${pass.id}`}>
                  {t("rn.pass.again")}
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
