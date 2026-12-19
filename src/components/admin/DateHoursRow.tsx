"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { readJson } from "@/lib/read-response";
import { formatMinute } from "@/lib/interval";
import { longDate } from "@/lib/region";
import type { DateHoursListed, DateHoursPreview, DayCommitment } from "@/lib/date-hours";
import { ClockField } from "@/components/ClockField";
import { Button } from "@/components/ui/Button";
import { FormError } from "@/components/ui/FormError";
import { announce } from "@/components/ui/Announcer";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { StaffDateWords } from "./StaffDateWords";
import { useDraft } from "./unsaved";
import { useStaffT } from "./StaffLanguage";
import { todayLocal, type ManagedVenue } from "./shared";

/**
 * Special opening hours for one date only (lib/date-hours.ts): a public holiday, a late opening, an early close, a
 * private event, a day the venue usually stays shut. For the whole venue or chosen courts. "Check" shows what the hours
 * do to the day before anything is saved: each court's hours before and after, the time newly open and newly shut,
 * and everything on the day outside them, with whether anything must be done first. Saving cancels, moves and refunds
 * nothing.
 */

const input = "rounded-md border border-slate-200 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none";

type Form = { date: string; openMin: number; closeMin: number; scope: "venue" | "courts"; courtIds: number[]; reason: string };

/** The rows of one date with the same hours and reason, shown and removed together. */
function grouped(list: DateHoursListed[]): { key: string; date: string; ids: number[]; courts: (string | null)[]; openMin: number; closeMin: number; reason: string | null }[] {
  const out: ReturnType<typeof grouped> = [];
  for (const h of list) {
    const key = `${h.date}|${h.courtId === null ? "v" : "c"}|${h.openMin}|${h.closeMin}|${h.reason ?? ""}`;
    const g = out.find((x) => x.key === key);
    if (g) {
      g.ids.push(h.id);
      g.courts.push(h.court);
    } else out.push({ key, date: h.date, ids: [h.id], courts: [h.court], openMin: h.openMin, closeMin: h.closeMin, reason: h.reason });
  }
  return out;
}

export function DateHoursRow({ venue }: { venue: ManagedVenue }) {
  const t = useStaffT();
  const errorId = useId();
  const [confirmDialog, ask] = useConfirm();
  const blank = (): Form => ({ date: "", openMin: venue.openMin, closeMin: venue.closeMin, scope: "venue", courtIds: [], reason: "" });
  const [list, setList] = useState<DateHoursListed[] | null>(null);
  // What is typed beside an empty form: unsaved, it is asked about before it is thrown away (./unsaved.tsx).
  const [form, setForm, takeForm] = useDraft<Form>(blank);
  const [preview, setPreview] = useState<{ for: string; preview: DateHoursPreview; clash: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (notice) announce(notice);
  }, [notice]);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/venues/${venue.id}/date-hours`, { cache: "no-store" });
    if (!res.ok) return;
    setList(((await readJson(res)) as { dateHours: DateHoursListed[] }).dateHours);
  }, [venue.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const body = () => ({
    date: form.date,
    openMin: form.openMin,
    closeMin: form.closeMin,
    courtIds: form.scope === "courts" ? form.courtIds : null,
    reason: form.reason.trim() || null,
  });
  // The preview shown is for exactly what the form says now; any change asks for a fresh one.
  const asked = JSON.stringify(body());
  const current = preview && preview.for === asked ? preview : null;
  const update = (patch: Partial<Form>) => {
    setForm({ ...form, ...patch });
    setError(null);
    setNotice(null);
  };

  async function post(previewOnly: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/venues/${venue.id}/date-hours`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body(), ...(previewOnly ? { preview: true } : {}) }),
      });
      const data = (await readJson(res)) as { preview?: DateHoursPreview; clash?: string; error?: string };
      if (data.preview) setPreview({ for: asked, preview: data.preview, clash: data.clash ?? (!res.ok && !data.preview.actionNeeded ? (data.error ?? null) : null) });
      if (!res.ok) {
        setError(t.err(data, t("vn.requestFailed")));
        return;
      }
      if (!previewOnly) {
        setNotice(t("dh.saved", { date: longDate(form.date, t.locale) }));
        takeForm(blank());
        setPreview(null);
        await load();
      }
    } catch {
      setError(t("vn.requestFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(g: ReturnType<typeof grouped>[number]) {
    const yes = await ask({
      title: t("dh.removeTitle", { date: longDate(g.date, t.locale) }),
      body: t("dh.removeBody"),
      confirmLabel: t("dh.remove"),
      cancelLabel: t("c.neverMind"),
    });
    if (!yes) return;
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/venues/${venue.id}/date-hours?ids=${g.ids.join(",")}`, { method: "DELETE" });
    const data = (await readJson(res)) as { preview?: DateHoursPreview; error?: string; code?: string };
    if (!res.ok) {
      setError(t.err(data, t("vn.requestFailed")));
      if (data.preview) setPreview({ for: "", preview: data.preview, clash: null });
      return;
    }
    setNotice(t("dh.removed", { date: longDate(g.date, t.locale) }));
    await load();
  }

  const range = (s: { start: number; end: number }) => `${formatMinute(s.start, t.locale)}–${formatMinute(s.end, t.locale)}`;
  const kind = (c: DayCommitment) => t(`dh.kind.${c.kind}`);
  const needsCourts = form.scope === "courts" && form.courtIds.length === 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid={`date-hours-${venue.id}`}>
      {confirmDialog}
      <p className="text-sm font-semibold">{t("dh.title", { venue: venue.name })}</p>
      <p className="mt-0.5 text-xs text-slate-500">{t("dh.intro")}</p>
      {list && (
        <ul className="mt-2 space-y-1 text-xs" aria-label={t("dh.listLabel")}>
          {list.length === 0 && <li className="text-slate-500">{t("dh.none")}</li>}
          {grouped(list).map((g) => (
            <li key={g.key} className="flex flex-wrap items-center gap-2 rounded-md bg-brand-50 px-2 py-1 text-brand-800">
              <span className="font-medium">{longDate(g.date, t.locale)}</span>
              <span>{g.courts[0] === null ? t("dh.wholeVenue") : g.courts.join(", ")}</span>
              <span>{range({ start: g.openMin, end: g.closeMin })}</span>
              {g.reason && <span>· {g.reason}</span>}
              <Button variant="link" size="sm" onClick={() => remove(g)}>
                {t("dh.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col font-medium text-fg-muted">
          {t("c.date")}
          <input type="date" min={todayLocal()} value={form.date} onChange={(e) => update({ date: e.target.value })} className={`mt-1 ${input}`} {...(error ? { "aria-describedby": errorId } : {})} />
          <StaffDateWords value={form.date} />
        </label>
        <label className="flex flex-col font-medium text-fg-muted">
          {t("vn.opens")}
          <ClockField label={t("dh.opens")} value={form.openMin} onChange={(m) => update({ openMin: m })} className={`mt-1 w-28 ${input}`} />
        </label>
        <label className="flex flex-col font-medium text-fg-muted">
          {t("vn.closes")}
          <ClockField label={t("dh.closes")} value={form.closeMin} after={form.openMin} onChange={(m) => update({ closeMin: m })} className={`mt-1 w-28 ${input}`} />
        </label>
        <label className="flex flex-col font-medium text-fg-muted">
          {t("dh.for")}
          <select value={form.scope} onChange={(e) => update({ scope: e.target.value === "courts" ? "courts" : "venue" })} className={`mt-1 ${input}`}>
            <option value="venue">{t("dh.wholeVenue")}</option>
            <option value="courts">{t("dh.someCourts")}</option>
          </select>
        </label>
        <label className="flex flex-col font-medium text-fg-muted">
          {t("vn.reasonOptional")}
          <input value={form.reason} maxLength={120} onChange={(e) => update({ reason: e.target.value })} placeholder={t("dh.reasonExample")} className={`mt-1 w-48 ${input}`} />
        </label>
      </div>
      {form.scope === "courts" && (
        <fieldset className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          <legend className="sr-only">{t("dh.whichCourts")}</legend>
          {venue.courts.map((c) => (
            <label key={c.id} className="inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={form.courtIds.includes(c.id)}
                onChange={(e) => update({ courtIds: e.target.checked ? [...form.courtIds, c.id] : form.courtIds.filter((x) => x !== c.id) })}
              />
              {c.name}
            </label>
          ))}
        </fieldset>
      )}

      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={!form.date || needsCourts} busy={busy && !current} onClick={() => post(true)}>
          {t("dh.check")}
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!current || current.preview.actionNeeded || !!current.clash}
          busy={busy && !!current}
          onClick={() => post(false)}
        >
          {t("dh.save")}
        </Button>
      </div>
      <FormError id={errorId} message={error} className="mt-2 text-xs" />
      {notice && (
        <p className="mt-2 text-xs text-emerald-700" role="status">
          {notice}
        </p>
      )}

      {preview && (preview.for === "" || current) && (
        <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700" data-testid="date-hours-preview">
          <p className="font-semibold">{t("dh.previewTitle", { date: longDate(preview.preview.date, t.locale) })}</p>
          {preview.preview.changes.length === 0 ? (
            <p className="mt-1">{t("dh.noChange")}</p>
          ) : (
            <ul className="mt-1 space-y-0.5">
              {preview.preview.changes.map((c) => (
                <li key={c.courtId}>
                  <span className="font-medium">{c.court}</span>: {c.before ? range(c.before) : t("dh.shut")} → {c.after ? range(c.after) : t("dh.shut")}
                  {c.newlyOpen.length > 0 && <> · {t("dh.newlyOpen", { times: c.newlyOpen.map(range).join(", ") })}</>}
                  {c.newlyShut.length > 0 && <> · {t("dh.newlyShut", { times: c.newlyShut.map(range).join(", ") })}</>}
                </li>
              ))}
            </ul>
          )}
          {preview.preview.affected.length > 0 && (
            <>
              <p className="mt-2 font-semibold">{t("dh.affected")}</p>
              <ul className="mt-1 space-y-0.5">
                {preview.preview.affected.map((a, i) => (
                  <li key={`${a.kind}-${a.ref}-${a.courtId}-${i}`}>
                    {kind(a)}
                    {a.ref ? ` ${a.ref}` : ""} · {a.court}
                    {a.kind !== "outage" ? ` · ${range({ start: a.startMin, end: a.endMin })}` : ""} ·{" "}
                    <span className={a.action === "move_or_cancel" ? "font-medium text-danger" : "text-slate-500"}>{t(`dh.action.${a.action}`)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className={`mt-2 font-medium ${preview.preview.actionNeeded || preview.clash ? "text-danger" : "text-emerald-700"}`}>
            {preview.clash ? t.err(preview.clash) : preview.preview.actionNeeded ? t("dh.actionNeeded") : t("dh.nothingToDo")}
          </p>
          <p className="mt-1 text-slate-500">{t("dh.neverCancels")}</p>
        </div>
      )}
    </div>
  );
}
