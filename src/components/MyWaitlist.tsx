"use client";

import { readJson } from "@/lib/read-response";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { WaitlistEntry } from "@/lib/types";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { PLAYER_LINK } from "@/components/ui/player-surface";
import "@/lib/phrases/account";

/** Classes this customer is queuing for, and any live offer. */
export default function MyWaitlist({ linksOnly = false }: { linksOnly?: boolean } = {}) {
  const t = useT();
  const [entries, setEntries] = useState<WaitlistEntry[]>([]);
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/my/waitlist", { cache: "no-store" });
      if (!res.ok) return;
      const data = await readJson(res);
      if (Array.isArray(data.entries)) setEntries(data.entries);
    } catch {
      // Leave whatever is on screen.
    }
  }, []);

  useEffect(() => {
    load();
    // An offer is time-limited, so keep the countdown honest.
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  const hasEntries = entries.length > 0;
  useEffect(() => {
    if (!hasEntries || linksOnly) return;
    const scroll = () => {
      if (window.location.hash === "#waitlist") document.getElementById("waitlist")?.scrollIntoView?.({ block: "start" });
    };
    scroll();
    window.addEventListener("hashchange", scroll);
    return () => window.removeEventListener("hashchange", scroll);
  }, [hasEntries, linksOnly]);

  async function leave(entry: WaitlistEntry) {
    if (!(await ask({ title: t("wait.leaveConfirm"), body: t("wait.leaveBody"), confirmLabel: t("wait.leave"), cancelLabel: t("dlg.notNow"), tone: "danger" }))) return;
    const res = await fetch("/api/waitlist", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entryId: entry.id, phone: entry.phone }),
    });
    if (res.ok) announce(t("wait.left"));
    load();
  }

  if (entries.length === 0) return null;
  if (linksOnly) return (
    <section id="waitlist" className="scroll-mt-20" data-testid="my-waitlist-summary">
      <Link href="/my-booking#waitlist" prefetch={false} className={PLAYER_LINK}>{t("wait.title")} <span aria-hidden="true">›</span></Link>
    </section>
  );

  return (
    <section id="waitlist" data-testid="my-waitlist" className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="font-semibold">{t("wait.title")}</h2>
      <ul className="mt-3 space-y-3">
        {entries.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-center gap-3">
            <div className="min-w-[12rem] flex-1 text-sm">
              <div className="font-medium">{entry.label ?? t("wait.aClass")}</div>
              {entry.participantNames && entry.participantNames.length > 0 && (
                // Who the entry is for, kept from when it was made: an offer is booked for them.
                <div className="text-xs text-slate-600">{t("guard.forLine", { name: entry.participantNames.join(", ") })}</div>
              )}
              <div className="text-xs text-slate-500">
                {entry.status === "offered"
                  ? t("wait.held", {
                      minutes: Math.ceil((entry.expiresInSeconds ?? 0) / 60),
                    })
                  : t("wait.waiting")}
              </div>
            </div>
            {entry.status === "offered" && entry.offerToken ? (
              <Link
                href={`/waitlist/${entry.offerToken}`}
                prefetch={false}
                className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                {t("wait.claim")}
              </Link>
            ) : (
              <button
                onClick={() => leave(entry)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-red-400 hover:text-red-600"
              >
                {t("wait.leave")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {confirmDialog}
    </section>
  );
}
