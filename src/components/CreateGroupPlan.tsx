"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import { CopyButton } from "@/components/ui/CopyButton";
import { WhatsAppShare } from "@/components/WhatsAppShare";
import { sportLabel, translateError } from "@/lib/i18n";
import { PLAN_NAME_MAX } from "@/lib/plan-name";
import { addDays } from "@/lib/time";
import { shortDate } from "@/lib/region";
import type { T } from "@/lib/i18n";
import type { SearchChoices } from "@/app/search/search-address";
import "@/lib/phrases/venue";

export function CreateGroupPlan({ t, choices, returnPath }: { t: T; choices: SearchChoices; returnPath: string }) {
  const [open, setOpen] = useState(false);
  const [alternate, setAlternate] = useState("");
  // The organiser's own name for it, optional (B297): so two plans can be told apart.
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "signIn" | "error">("idle");
  const [refusal, setRefusal] = useState<string | null>(null);
  // The button pressed goes once the plan is made: the focus goes on to the link that opens it.
  const made = useRef<HTMLAnchorElement>(null);
  useEffect(() => { if (path) made.current?.focus(); }, [path]);

  async function create() {
    setStatus("saving");
    setRefusal(null);
    const { sport, date, fromHour, toHour, minutes, area, people } = choices;
    try {
      const response = await fetch("/api/plans", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sport, fromHour, toHour, minutes, area, people, dates: [date, alternate || addDays(date, 1)], ...(name.trim() ? { name: name.trim() } : {}) }),
      });
      if (response.status === 401) {
        setStatus("signIn");
        return;
      }
      const data = await readJson(response);
      if (!response.ok && typeof data?.code === "string" && data.code.startsWith("PLAN_NAME_")) setRefusal(translateError(t, data));
      if (!response.ok || typeof data.path !== "string" || !/^\/plan\/[a-f0-9]{36}$/.test(data.path)) throw new Error();
      setPath(data.path);
      setStatus("idle");
      announce(t("ann.done"));
    } catch {
      setStatus("error");
    }
  }

  return (
    <div className="space-y-2">
      <button type="button" aria-expanded={open} className="min-h-11 text-sm font-medium text-brand-700 underline" onClick={() => setOpen(!open)}>
        {t("poll.create")}
      </button>
      {open && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
          {path ? (
            // Made: sending it to the group is the next thing to do, so it is offered at once, beside opening it (B297).
            <div className="space-y-2" data-testid="plan-made">
              <p role="status" className="text-slate-700">{t("poll.made")}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <WhatsAppShare
                  copy={false}
                  testId="plan-made-whatsapp"
                  label={t("share.whatsapp")}
                  className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-3 font-semibold text-white"
                  text={name.trim()
                    ? t("poll.madeTextNamed", { name: name.trim(), sport: sportLabel(t, choices.sport), url: `${window.location.origin}${path}` })
                    : t("poll.madeText", { sport: sportLabel(t, choices.sport), url: `${window.location.origin}${path}` })}
                />
                <CopyButton text={`${window.location.origin}${path}`} label={t("share.copyLink")} copiedLabel={t("share.copied")} failedLabel={t("share.copyFailed")}
                  className="min-h-11 font-medium text-brand-700 underline" testId="plan-made-copy" />
                <Link ref={made} href={path} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t("poll.open")}</Link>
              </div>
            </div>
          ) : (
            <>
              <p className="text-slate-600">{t("poll.start", { date: shortDate(choices.date, t.locale, true) })}</p>
              <label className="block">{t("poll.name")}
                <input className="block min-h-11 w-full max-w-xs rounded-md border border-slate-300 p-2" type="text" maxLength={PLAN_NAME_MAX} autoComplete="off"
                  value={name} onChange={e => setName(e.target.value)} name="planName" />
                <span className="block text-xs text-slate-500">{t("poll.nameHint")}</span>
              </label>
              <label className="block">{t("poll.alternate")}
                <input className="block min-h-11 w-full max-w-xs rounded-md border border-slate-300 p-2" type="date" value={alternate || addDays(choices.date, 1)} onChange={e => setAlternate(e.target.value)} />
              </label>
              {status === "signIn" ? (
                <Link className="inline-flex min-h-11 items-center font-medium text-brand-700 underline" href={`/login?next=${encodeURIComponent(returnPath)}`}>
                  {t("poll.signin")}
                </Link>
              ) : (
                <button type="button" className="min-h-11 rounded-lg bg-brand-600 px-3 font-semibold text-white disabled:opacity-50"
                  disabled={status === "saving" || choices.date === alternate} onClick={() => void create()}>
                  {t("poll.create")}
                </button>
              )}
              {status === "error" && <p role="alert" className="text-red-700">{refusal ?? t("poll.error")}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
