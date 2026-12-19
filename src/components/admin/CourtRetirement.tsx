"use client";

import { useCallback, useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { formatMinute } from "@/lib/interval";
import type { Court } from "@/lib/types";
import type { RetirementBlocker } from "@/lib/court-retirement";
import type { StaffT } from "@/lib/staff-i18n";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ManagerOnly, useStaffMay } from "./StaffMay";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";

const LISTED = 50;

/** One thing that keeps a court on sale, as a manager reads it. */
function blockerText(t: StaffT, b: RetirementBlocker): string {
  const label =
    b.kind === "hold" ? t((`ct.ret.hold.${b.label}` as "ct.ret.hold.offer")) : b.label;
  const what = t(`ct.ret.k.${b.kind}` as "ct.ret.k.booking", { label });
  if (!b.date) return what;
  return t("ct.ret.at", { what, date: b.date, time: b.startMin === null ? "" : formatMinute(b.startMin, t.locale) }).trim();
}

/**
 * Retiring a court and bringing one back (lib/court-retirement.ts, ADR 0118), under Courts & rates: a manager picks a
 * court and confirms in the site's own dialog; what keeps it on sale is listed, to move or cancel through the usual
 * screens. Retired courts are listed below for everybody, with *Bring back* for a manager.
 */
export function CourtRetirement({ venueId, courts, onChanged }: { venueId: number; courts: Court[]; onChanged: () => void }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const may = useStaffMay()("courtRetire");
  const [confirmDialog, ask] = useConfirm();
  const [retired, setRetired] = useState<Court[]>([]);
  const [chosen, setChosen] = useState("");
  const [blockers, setBlockers] = useState<{ name: string; list: RetirementBlocker[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);
  useAnnounce(notice);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/court-retirement?venueId=${venueId}`, { cache: "no-store" });
    if (res.ok) setRetired((await readJson(res)).retired ?? []);
  }, [venueId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(court: Court, action: "retire" | "bringBack") {
    setError(null);
    setNotice(null);
    setBlockers(null);
    if (action === "retire") {
      const go = await ask({
        title: t("ct.ret.confirmTitle", { name: court.name }),
        body: t("ct.ret.confirmBody", { name: court.name }),
        confirmLabel: t("ct.ret.retire"),
        cancelLabel: t("c.neverMind"),
        tone: "danger",
      });
      if (!go) return;
    }
    const res = await fetch("/api/admin/court-retirement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courtId: court.id, action }),
    });
    const data = await readJson(res);
    if (!res.ok) {
      if (data.code === "COURT_IN_USE") {
        setBlockers({ name: court.name, list: data.blockers ?? [] });
        return setError(t("ct.ret.inUse", { name: court.name }));
      }
      if (data.code === "COURT_CAP") return setError(t("ct.ret.cap"));
      return setError(t.err(data, t("ct.ret.failed")));
    }
    setChosen("");
    setNotice(t(action === "retire" ? "ct.ret.retired" : "ct.ret.broughtBack", { name: court.name }));
    await load();
    onChanged();
  }

  const picked = courts.find((c) => String(c.id) === chosen);
  return (
    <section id="retired-courts" className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {confirmDialog}
      <h3 className="font-semibold">{t("ct.ret.title")}</h3>
      <p className="mt-1 text-sm text-slate-500">{t("ct.ret.intro")}</p>
      {courts.length > 0 && (
        <ManagerOnly may="courtRetire">
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{t("ct.ret.pick")}</span>
              <select value={chosen} onChange={(e) => setChosen(e.target.value)} className="min-h-11 rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                <option value="">{t("ct.ret.choose")}</option>
                {courts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!picked}
              onClick={() => picked && void act(picked, "retire")}
              className="min-h-11 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              {t("ct.ret.retire")}
            </button>
          </div>
        </ManagerOnly>
      )}
      {error && (
        <div role="alert" className="mt-2 text-sm text-red-700">
          <p>{error}</p>
          {blockers && blockers.list.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {blockers.list.map((b, i) => (
                <li key={i}>{blockerText(t, b)}</li>
              ))}
              {blockers.list.length >= LISTED && <li>{t("ct.ret.more", { n: LISTED })}</li>}
            </ul>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          {notice}
        </p>
      )}
      <h4 className="mt-4 text-sm font-semibold">{t("ct.ret.listTitle")}</h4>
      {retired.length === 0 ? (
        <p className="mt-1 text-sm text-slate-500">{t("ct.ret.none")}</p>
      ) : (
        <ul className="mt-1 divide-y divide-slate-100 text-sm">
          {retired.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span>
                <span className="font-medium">{c.name}</span>{" "}
                <span className="text-slate-500">· {t("ct.ret.since", { when: c.retiredAt ? clock.day(c.retiredAt, venueId) : "" })}</span>
              </span>
              {may && (
                <button
                  type="button"
                  onClick={() => void act(c, "bringBack")}
                  aria-label={t("ct.ret.bringBackFor", { name: c.name })}
                  className="min-h-11 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold hover:bg-slate-50"
                >
                  {t("ct.ret.bringBack")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
