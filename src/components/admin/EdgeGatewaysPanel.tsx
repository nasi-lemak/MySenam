"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EdgeGateway } from "@/lib/edge-health";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { readJson } from "@/lib/read-response";
import { STAFF_TAP } from "@/components/ui/Button";
import { announce } from "@/components/ui/Announcer";
import { StatusPill, type StatusTone } from "@/components/StatusPill";

/** A gateway's health as every status on the dashboard is shown: a word and an icon, never colour alone. */
const tone: Record<EdgeGateway["status"], StatusTone> = { reporting: "success", degraded: "warning", stale: "danger", waiting: "neutral", disabled: "neutral" };
export default function EdgeGatewaysPanel({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const [confirmDialog, ask] = useConfirm();
  const [data, setData] = useState<{ gateways: EdgeGateway[]; availableKeys: { id: number; name: string }[] } | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const load = useCallback(async (signal?: AbortSignal) => {
    const current = ++generation.current;
    try {
      const res = await fetch(`/api/admin/edge-gateways?venueId=${venueId}`, { cache: "no-store", signal });
      if (!res.ok) throw Error("load");
      const d = await readJson(res);
      if (signal?.aborted || current !== generation.current) return;
      setData({ gateways: d.gateways ?? [], availableKeys: d.availableKeys ?? [] });
      setError(false);
    } catch { if (!signal?.aborted && current === generation.current) setError(true); }
  }, [venueId]);
  useEffect(() => {
    const ctrl = new AbortController();
    const gen = generation;
    void load(ctrl.signal);
    const timer = setInterval(() => void load(ctrl.signal), 30000);
    return () => { gen.current++; ctrl.abort(); clearInterval(timer); };
  }, [load]);
  async function change(action: "register" | "remove", keyId: number) {
    if (busy) return;
    setBusy(true);
    generation.current++;
    try {
      const res = await fetch("/api/admin/edge-gateways", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ venueId, action, keyId }) });
      if (!res.ok) throw Error("change");
      setSelected("");
      await load();
      // The row that appears or goes is all that shows: said as done (docs/development/design-system.md#announcing).
      announce(t.customer("ann.done"));
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  const button = `min-h-10 ${STAFF_TAP} rounded-md border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50`;
  return <section className="mt-5 rounded-xl border border-slate-200 p-4" aria-label={t("edge.title")}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{t("edge.title")}</h3>
      <button type="button" className={button} onClick={() => void load()}>{t("edge.refresh")}</button>
    </div>
    <p className="mt-1 text-sm text-slate-600">{t("edge.intro")}</p>
    <details className="mt-3 rounded-md bg-slate-50 p-3 text-sm">
      <summary className="cursor-pointer font-medium">{t("edge.setupTitle")}</summary>
      <p className="mt-2">{t("edge.setupVenue", { id: venueId })}</p>
      <p className="mt-2">{t("edge.setupLocal")}</p>
      <code className="mt-2 block break-all text-xs">{"node src/setup.mjs init /path/to/new-config.json"}</code> {/* staff-i18n-ignore */}
      <code className="mt-1 block break-all text-xs">{"node src/setup.mjs check /path/to/new-config.json"}</code> {/* staff-i18n-ignore */}
      <p className="mt-2">{t("edge.setupSafety")}</p>
    </details>
    {error && <p role="alert" className="mt-2 text-sm text-rose-700">{t("edge.error")}</p>}
    {!data && !error && <p className="mt-2 text-sm">{t("edge.loading")}</p>}
    {data && <>
      {!data.gateways.length && <p className="mt-3 text-sm text-slate-600">{t("edge.empty")}</p>}
      <ul className="mt-3 space-y-3">
        {data.gateways.map(g => <li key={g.keyId} className="rounded-lg border border-slate-200 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold break-all">{g.name}</span>
            <StatusPill tone={tone[g.status]}>{t(`edge.status.${g.status}`)}</StatusPill>
          </div>
          {g.broad && <p className="text-xs font-medium text-amber-800">{t("gw.broadHealth")}</p>}
          <p className="text-xs text-slate-600">{g.lastSeenMs === null ? t("edge.never") : t("edge.seen", { time: clock.when(new Date(g.lastSeenMs).toISOString(), venueId) })}</p>
          {g.report && <div className="mt-2 space-y-2">
            <p className="text-sm">{t("edge.version", { version: g.report.version })} · {t(g.report.mode === "apply" ? "edge.apply" : "edge.dry")}</p>
            {g.report.snapshot === "unavailable" && <p className="text-sm text-amber-800">{t("edge.snapshot")}</p>}
            <ul className="grid gap-1 sm:grid-cols-2">
              {g.report.circuits.map(c => <li key={c.id} className="flex justify-between gap-2 rounded bg-slate-50 p-2 text-xs"><code className="break-all">{c.id}</code><span>{t(`edge.circuit.${c.state}`)}</span></li>)}
            </ul>
            <p className="text-xs text-slate-600">{t("edge.reported")}</p>
          </div>}
          <button type="button" disabled={busy} className={`mt-2 min-h-10 ${STAFF_TAP} text-sm font-medium text-rose-700 underline disabled:opacity-50`} onClick={async () => {
            if (await ask({ title: t("edge.remove"), body: t("edge.removeBody"), confirmLabel: t("edge.remove"), cancelLabel: t("c.neverMind"), tone: "danger" })) await change("remove", g.keyId);
          }}>{t("edge.remove")}</button>
        </li>)}
      </ul>
      <p className="mt-4 text-sm text-slate-600">{t("edge.instructions")}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select aria-label={t("edge.key")} className={`max-w-full min-h-10 ${STAFF_TAP} rounded border border-slate-300 px-2 text-sm`} value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">{t("edge.choose")}</option>
          {data.availableKeys.map(k => <option value={k.id} key={k.id}>{k.name}</option>)}
        </select>
        <button type="button" className={button} disabled={busy || !data.availableKeys.some(k => String(k.id) === selected)} onClick={() => void change("register", Number(selected))}>{t("edge.register")}</button>
      </div>
    </>}
    {confirmDialog}
  </section>;
}
