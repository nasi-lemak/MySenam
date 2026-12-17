"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PLAYER_LINK } from "@/components/ui/player-surface";
import { readJson } from "@/lib/read-response";
import { useT } from "@/components/Language";
import { shortDate } from "@/lib/region";
import type { Makeup } from "@/lib/class-makeups";
import { MakeupChooser } from "@/components/MakeupChooser";
import "@/lib/phrases/account";

/**
 * The account's make-ups (lib/class-makeups.ts; docs/features/programmes.md#make-ups): each earned by an absence told in advance on one
 * of its own places, or on the place of a child it is a live guardian of, with the class, the session missed, whom it is for, until
 * when, and a session to use it in. Nothing shows where there are none.
 */
export default function MyMakeups({ linksOnly = false, onBooked }: { linksOnly?: boolean; onBooked?: () => void } = {}) {
  const t = useT();
  const [makeups, setMakeups] = useState<Makeup[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/my/makeups", { cache: "no-store" });
      const data = res.ok ? await readJson(res) : null;
      setMakeups(Array.isArray(data?.makeups) ? (data.makeups as Makeup[]) : []);
    } catch {
      setMakeups([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const hasMakeups = !!makeups?.length;
  useEffect(() => {
    if (!hasMakeups || linksOnly) return;
    const scroll = () => {
      if (window.location.hash === "#makeups") document.getElementById("makeups")?.scrollIntoView?.({ block: "start" });
    };
    scroll();
    window.addEventListener("hashchange", scroll);
    return () => window.removeEventListener("hashchange", scroll);
  }, [hasMakeups, linksOnly]);

  if (!makeups || makeups.length === 0) return null;
  if (linksOnly) return (
    <section id="makeups" className="scroll-mt-4" data-testid="my-makeups-summary">
      <Link href="/my-booking#makeups" prefetch={false} className={PLAYER_LINK}>{t("mk.title")} <span aria-hidden="true">›</span></Link>
    </section>
  );
  return (
    <section id="makeups" className="scroll-mt-4" data-testid="my-makeups">
      <h2 className="text-lg font-bold">{t("mk.title")}</h2>
      <p className="mt-1 text-xs text-slate-600">{t("mk.intro")}</p>
      {notice && (
        <p role="status" className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
          {notice}
        </p>
      )}
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {makeups.map((m) => (
          <li key={m.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
            <div className="font-semibold">{t("mk.missed", { class: m.className, date: shortDate(m.missedDate, t.locale, true) })}</div>
            <div className="text-slate-600">{m.venueName}</div>
            {m.forName && <div className="text-xs text-slate-500">{t("mk.for", { who: m.forName })}</div>}
            <MakeupChooser
              key={`${m.id}:${m.status}`}
              makeup={m}
              source={{ account: true }}
              who={m.forName ?? t("abs.you")}
              onDone={(message) => {
                setNotice(message);
                void load();
                onBooked?.();
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
