"use client";
import { readJson } from "@/lib/read-response";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { sportLabel } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import { intlTag } from "@/lib/region";
import { defaultPreferences, parsePreferences, PREFERENCE_ACTIVITIES, type PlayerPreferences as Preferences, type PreferenceActivity } from "@/lib/player-preferences";
import { PLAYER_LINK, PLAYER_PANEL } from "@/components/ui/player-surface";
import "@/lib/phrases/account";

const field = "rounded-lg border border-line bg-surface px-3 py-2 text-sm min-h-11";
const labels = { court: "home.mode.venue", social: "home.mode.game", learning: "home.mode.class", competitive: "nav.tournaments" } as const;
function toggled<T>(items: T[], value: T): T[] { return items.includes(value) ? items.filter(x => x !== value) : [...items, value]; }

export function PlayerPreferences() {
  const t = useT();
  const [p, setP] = useState<Preferences | null>(null);
  const [sports, setSports] = useState<string[]>([]);
  const [currency, setCurrency] = useState("");
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"idle" | "saved" | "error">("idle");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/my/player-preferences", { cache: "no-store", signal: controller.signal }).then(async res => {
      if (!res.ok) throw Error();
      const data = await readJson(res);
      const value = parsePreferences(data.preferences);
      if (!value || !Array.isArray(data.sports)) throw Error();
      setSports(data.sports.filter((s: unknown): s is string => typeof s === "string"));
      setCurrency(typeof data.currency === "string" ? data.currency : "");
      setP(value);
    }).catch(() => { if (!controller.signal.aborted) setState("error"); });
    return () => controller.abort();
  }, []);
  function change(patch: Partial<Preferences>) { setP(old => old ? { ...old, ...patch } : old); setState("idle"); }
  async function save(value: Preferences) {
    if (busy) return;
    setBusy(true); setState("idle");
    try {
      const res = await fetch("/api/my/player-preferences", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
      if (!res.ok) throw Error();
      const data = await readJson(res);
      const saved = parsePreferences(data.preferences);
      if (!saved) throw Error();
      setP(saved); setState("saved");
    } catch { setState("error"); } finally { setBusy(false); }
  }
  return <section id="sporting-preferences" className={PLAYER_PANEL + " space-y-3 p-4 sm:p-5"} data-testid="sporting-preferences">
    <h3 className="font-semibold text-fg">{t("sportPrefs.title")}</h3>
    <p className="text-sm text-fg-muted">{t("sportPrefs.hint")}</p>
    {!p ? <p role="status" className="text-sm">{t(state === "error" ? "fav.failed" : "classes.loading")}</p> :
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save(p); }}>
        <label className="flex items-center gap-2 min-h-11 text-sm font-medium"><input type="checkbox" checked={p.enabled} disabled={busy} onChange={e => change({ enabled: e.target.checked })} />{t("sportPrefs.enabled")}</label>
        <fieldset disabled={busy || !p.enabled} className="space-y-4 disabled:opacity-60">
          <fieldset><legend className="font-medium text-sm">{t("sportPrefs.sports")}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">{[...new Set([...sports, ...p.sports])].map(s => <label key={s} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={p.sports.includes(s)} disabled={!p.sports.includes(s) && p.sports.length >= 10} onChange={() => change({ sports: toggled(p.sports, s) })} />{sportLabel(t, s)}
            </label>)}</div>
          </fieldset>
          <fieldset><legend className="font-medium text-sm">{t("sportPrefs.days")}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">{Array.from({ length: 7 }, (_, d) => <label key={d} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={p.weekdays.includes(d)} onChange={() => change({ weekdays: toggled(p.weekdays, d) })} />
              {new Date(Date.UTC(2026, 10, 15 + d)).toLocaleDateString(intlTag(t.locale), { weekday: "short", timeZone: "UTC" })}
            </label>)}</div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">{t("sportPrefs.time")}
              <select className={field} value={p.startMin ?? ""} onChange={e => change({ startMin: e.target.value === "" ? null : Number(e.target.value) })}>
                <option value="">{t("sportPrefs.infer")}</option>{Array.from({ length: 96 }, (_, i) => i * 15).map(m => <option key={m} value={m}>{formatMinute(m, t.locale)}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">{t("sportPrefs.duration")}
              <select className={field} value={p.minutes ?? ""} onChange={e => change({ minutes: e.target.value === "" ? null : Number(e.target.value) })}>
                <option value="">{t("sportPrefs.infer")}</option>{Array.from({ length: 48 }, (_, i) => (i + 1) * 15).map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">{t("sportPrefs.budget")} ({currency})
              <input className={field} type="number" min={0} max={10000} step="0.01" placeholder={t("sportPrefs.infer")} value={p.maxCourtPrice ?? ""} onChange={e => change({ maxCourtPrice: e.target.value === "" ? null : Number(e.target.value) })} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm min-h-11"><input type="checkbox" checked={p.favouriteOnly} onChange={e => change({ favouriteOnly: e.target.checked })} />{t("sportPrefs.favourites")}</label>
          <Link href="/account#favourites" className={PLAYER_LINK}>{t("hub.savedVenues")}</Link>
          <fieldset><legend className="font-medium text-sm">{t("sportPrefs.activities")}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">{PREFERENCE_ACTIVITIES.map((a: PreferenceActivity) => <label key={a} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={p.activities.includes(a)} onChange={() => change({ activities: toggled(p.activities, a) })} />{t(labels[a])}
            </label>)}</div>
          </fieldset>
        </fieldset>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white disabled:opacity-50">{t(busy ? "owe.saving" : "prefs.save")}</button>
          <button type="button" disabled={busy} onClick={() => void save(defaultPreferences())} className={PLAYER_LINK}>{t("sportPrefs.reset")}</button>
        </div>
        {state === "error" && <p role="alert" className="text-sm">{t("fav.failed")}</p>}
        {state === "saved" && <p role="status" className="text-sm">{t("sportPrefs.saved")}</p>}
      </form>}
  </section>;
}
