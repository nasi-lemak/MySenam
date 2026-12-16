"use client";

import { LocationAttribution } from "@/components/LocationAttribution";
import { PLAYER_SECTION_TITLE, PLAYER_LIST } from "@/components/ui/player-surface";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/Language";
import { NeedsLabel, type Person } from "@/components/WhoTakesPart";
import { slotPriceText } from "@/lib/activity-prices";
import type { AlternativeSlot } from "@/lib/alternative-slots";
import { formatMinute } from "@/lib/interval";
import { shortDate } from "@/lib/region";
import { readJson } from "@/lib/read-response";
import "@/lib/phrases/venue";

type State = { status: "idle" | "loading" | "failed" | "limited" } | { status: "done"; slots: AlternativeSlot[] };

/** Mounted only for an ordinary empty court search. The caller keys it by the
 * complete search request, so changing any constraint discards old alternatives. */
export function AlternativeCourtSlots({ query, href, people }: {
  query: string; href: (slot: AlternativeSlot) => string; people: Person[];
}) {
  const t = useT();
  const [state, setState] = useState<State>({ status: "idle" });
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  async function check() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setState({ status: "loading" });
    try {
      const params = new URLSearchParams(query);
      params.set("alternatives", "1");
      const res = await fetch(`/api/search?${params}`, { cache: "no-store", signal: controller.signal });
      if (!res.ok) throw new Error("Alternative search failed");
      const data = await readJson(res);
      if (controller.signal.aborted) return;
      if (data?.limited === true) setState({ status: "limited" });
      else if (Array.isArray(data?.alternatives)) setState({ status: "done", slots: data.alternatives });
      else throw new Error("Incomplete alternative search");
    } catch {
      if (!controller.signal.aborted) setState({ status: "failed" });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }
  return (
    <section aria-labelledby="alternative-courts-title" className="space-y-3" data-testid="alternative-courts">
      <h2 id="alternative-courts-title" className={PLAYER_SECTION_TITLE}>{t("journey.altTitle")}</h2>
      <p className="text-sm text-fg-muted">{t("journey.altIntro")}</p>
      <div aria-live="polite" className="space-y-2">
        {state.status === "loading" && <p className="text-sm text-fg-muted">{t("journey.altChecking")}</p>}
        {state.status === "failed" && <p className="text-sm text-red-700">{t("journey.altFailed")}</p>}
        {state.status === "limited" && <p className="text-sm text-fg-muted">{t("journey.altLimited")}</p>}
        {state.status === "done" && (state.slots.length === 0
          ? <p className="text-sm text-fg-muted">{t("journey.altNone")}</p>
          : <>
              <ul className={PLAYER_LIST}>
                {state.slots.map(({ window, result }, i) => (
                  <li key={window.date + ":" + window.kind + ":" + i} className="flex flex-wrap items-center justify-between gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-brand-700">{t(window.kind === "earlier" ? "journey.altEarlier" : window.kind === "later" ? "journey.altLater" : "journey.altAnotherDay")}</p>
                      <p className="font-semibold">{result.venue.name}</p>
                      <LocationAttribution source={result.locationCredit} />
                      <p className="text-sm text-fg-muted">{shortDate(window.date, t.locale, true)} · {formatMinute(result.startMin, t.locale)}–{formatMinute(result.endMin, t.locale)}</p>
                      <p className="text-sm font-medium">{slotPriceText(t, result, result.pricesVary)}</p>
                      {result.needs && <NeedsLabel t={t} needs={result.needs} lines={result.eligibility} people={people} variant="line" />}
                    </div>
                    <Link href={href({ window, result })} prefetch={false} className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-semibold text-brand-700 hover:bg-canvas">{t("journey.altView")}</Link>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-fg-muted">{t("journey.altCaveat")}</p>
            </>)}
      </div>
      <button type="button" onClick={() => void check()} disabled={state.status === "loading"} className="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50">
        {t(state.status === "done" ? "journey.altRefresh" : state.status === "failed" ? "cfx.tryAgain" : "journey.altCheck")}
      </button>
    </section>
  );
}
