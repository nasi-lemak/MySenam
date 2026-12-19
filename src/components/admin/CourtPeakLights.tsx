"use client";

import { readJson } from "@/lib/read-response";
import { useState } from "react";
import { endAfterStart, formatMinute, parseClock } from "@/lib/interval";
import { ClockText } from "@/components/ClockField";
import { money } from "@/lib/region";
import type { Court } from "@/lib/types";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

const clock = (m: number | undefined | null) => (m === undefined || m === null ? "" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);

interface Draft {
  weekdayFrom: string;
  weekdayUntil: string;
  weekendFrom: string;
  weekendUntil: string;
  lightsFee: string;
  lightsFrom: string;
}

const draftOf = (c: Court): Draft => ({
  weekdayFrom: clock(c.ownPeak?.weekday?.from),
  weekdayUntil: clock(c.ownPeak?.weekday?.until),
  weekendFrom: clock(c.ownPeak?.weekend?.from),
  weekendUntil: clock(c.ownPeak?.weekend?.until),
  lightsFee: c.lights ? String(c.lights.perHour) : "",
  lightsFrom: clock(c.lights?.fromMin),
});

/**
 * A court's own peak hours over the venue's, and its lights fee from a time of day (lib/court-pricing.ts): a manager's
 * setting in *Courts & rates*. Empty peak hours keep the venue's; an empty lights fee charges none. Saved per court.
 */
export function CourtPeakLights({ courts, onSaved }: { courts: Court[]; onSaved: (notice: string) => void }) {
  const t = useStaffT();
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="court-peak-lights">
      <h3 className="font-semibold">{t("lt.ct.title")}</h3>
      <p className="mt-1 text-sm text-slate-500">{t("lt.ct.intro")}</p>
      <ScrollRegion label={t("lt.ct.title")}><table className="mt-2 w-full min-w-[640px] text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="py-1 pr-2 font-medium">{t("lt.ct.court")}</th>
            <th className="py-1 pr-2 font-medium">{t("lt.ct.weekday")}</th>
            <th className="py-1 pr-2 font-medium">{t("lt.ct.weekend")}</th>
            <th className="py-1 pr-2 font-medium">{t("lt.ct.lights")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {courts.map((c) => (
            <CourtPeakLightsRow key={`${c.id}-${JSON.stringify(c.ownPeak ?? null)}-${JSON.stringify(c.lights ?? null)}`} court={c} onSaved={onSaved} />
          ))}
        </tbody>
      </table></ScrollRegion>
    </section>
  );
}

function CourtPeakLightsRow({ court, onSaved }: { court: Court; onSaved: (notice: string) => void }) {
  const t = useStaffT();
  const [d, setD] = useState<Draft>(draftOf(court));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useAnnounce(error);
  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(court));
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });

  /** A pair of times, both or neither; null for neither, undefined where it cannot be read. */
  const pair = (from: string, until: string): { from: number; until: number } | null | undefined => {
    if (from.trim() === "" && until.trim() === "") return null;
    const f = parseClock(from);
    const u = parseClock(until);
    return f === null || u === null ? undefined : { from: f, until: endAfterStart(f, u) };
  };

  async function save() {
    setError(null);
    const weekday = pair(d.weekdayFrom, d.weekdayUntil);
    const weekend = pair(d.weekendFrom, d.weekendUntil);
    if (weekday === undefined || weekend === undefined) return setError(t("lt.ct.badTime"));
    let lights: { perHour: number; fromMin: number } | null = null;
    if (d.lightsFee.trim() !== "" || d.lightsFrom.trim() !== "") {
      const from = parseClock(d.lightsFrom);
      const fee = Number(d.lightsFee);
      if (from === null || !Number.isFinite(fee) || fee <= 0) return setError(t("lt.ct.badLights"));
      lights = { perHour: fee, fromMin: from };
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/courts/${court.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownPeak: weekday || weekend ? { weekday, weekend } : null, lights }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data));
      onSaved(
        lights
          ? t("lt.ct.saved", { name: court.name, fee: money(lights.perHour), time: formatMinute(lights.fromMin, t.locale) })
          : t("lt.ct.savedNoLights", { name: court.name })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    }
    setBusy(false);
  }

  const box = "rounded-md border border-slate-200 px-1.5 py-1 text-xs";
  // Times on the device's time picker: a phone's number pad has no ":" (components/ClockField.tsx `ClockText`).
  const input = (k: keyof Draft, label: string, placeholder: string) =>
    k === "lightsFee" ? (
      <input value={d[k]} onChange={set(k)} aria-label={label} placeholder={placeholder} inputMode="decimal" className={`w-16 ${box}`} />
    ) : (
      <ClockText value={d[k]} onChange={(v) => setD({ ...d, [k]: v })} label={label} className={`w-24 ${box}`} />
    );
  return (
    <tr className="border-t border-slate-100 align-top">
      <td className="py-1.5 pr-2 font-medium">{court.name}</td>
      <td className="py-1.5 pr-2">
        <span className="flex items-center gap-1 text-xs">
          {input("weekdayFrom", t("lt.ct.weekdayFrom", { name: court.name }), t("lt.ct.venues"))}–{input("weekdayUntil", t("lt.ct.weekdayUntil", { name: court.name }), "")}
        </span>
      </td>
      <td className="py-1.5 pr-2">
        <span className="flex items-center gap-1 text-xs">
          {input("weekendFrom", t("lt.ct.weekendFrom", { name: court.name }), t("lt.ct.venues"))}–{input("weekendUntil", t("lt.ct.weekendUntil", { name: court.name }), "")}
        </span>
      </td>
      <td className="py-1.5 pr-2">
        <span className="flex items-center gap-1 text-xs">
          {input("lightsFee", t("lt.ct.feeAria", { name: court.name }), t("lt.ct.none"))}
          {t("lt.ct.perHourFrom")}
          {input("lightsFrom", t("lt.ct.fromAria", { name: court.name }), "19:00")}
        </span>
        {error && <span className="mt-1 block text-xs font-medium text-red-700">{error}</span>}
      </td>
      <td className="py-1.5">
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={() => void save()}
          className="rounded-md bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-30"
        >
          {t("c.save")}
        </button>
      </td>
    </tr>
  );
}
