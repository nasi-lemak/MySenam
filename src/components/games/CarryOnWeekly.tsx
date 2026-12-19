"use client";

import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";
import type { CarryInto } from "@/lib/game-series";
import "@/lib/phrases/games";

/**
 * On a weekly booking's confirmation (a renewal, say): where it carries on one of the host's weekly games (the same
 * court and time, after its last date; lib/game-series.ts seriesToCarryInto), *Carry on your weekly game?* in one tap,
 * with its settings and group, nobody joined (B304). Nothing is shown when it carries none on.
 */
export default function CarryOnWeekly({ seriesCode }: { seriesCode: string }) {
  const t = useT();
  const [carry, setCarry] = useState<CarryInto | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/games/series?carryInto=${encodeURIComponent(seriesCode)}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d) => {
        const found = d?.carry as CarryInto | null | undefined;
        if (active && found && typeof found.seriesId === "number" && typeof found.bookingCode === "string") setCarry(found);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [seriesCode]);

  if (!carry) return null;

  async function carryOn(into: CarryInto) {
    setState("saving");
    setError(null);
    try {
      const response = await fetch(`/api/games/series/${into.seriesId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "carryOn", bookingCode: into.bookingCode }),
      });
      const data = await readJson(response);
      if (!response.ok) {
        setError(translateError(t, data));
        setState("idle");
        return;
      }
      setState("done");
    } catch {
      setError(t("games.carry.failed"));
      setState("idle");
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-brand-200 bg-brand-50 p-3 text-left text-sm" data-testid="carry-on-weekly">
      {state === "done" ? (
        <p role="status" className="font-medium text-brand-800">
          {t("games.carry.done")}
        </p>
      ) : (
        <>
          <p className="font-semibold text-slate-800">{carry.title ? t("games.carry.askTitled", { title: carry.title }) : t("games.carry.ask")}</p>
          <p className="mt-1 text-slate-600">{t("games.carry.askBody")}</p>
          <button
            type="button"
            className="mt-2 min-h-11 rounded-lg bg-primary px-3 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
            disabled={state === "saving"}
            onClick={() => void carryOn(carry)}
          >
            {t("games.carry.button")}
          </button>
          {error && (
            <p role="alert" className="mt-1 text-red-700">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
