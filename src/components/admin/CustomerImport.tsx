"use client";

import { readJson } from "@/lib/read-response";
import { useState } from "react";
import type { ImportKind, ImportResult, ImportRow } from "@/lib/customer-import";
import type { StaffPhrase } from "@/lib/staff-i18n";
import { useUnsaved } from "./unsaved";
import { useStaffT } from "./StaffLanguage";
import { useStaffMay } from "./StaffMay";
import { useAnnounce } from "./useAnnounce";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

const KINDS: ImportKind[] = ["customers", "members", "balances", "weekly"];

const LABEL: Record<ImportKind, StaffPhrase> = { customers: "imp.kind.customers", members: "imp.kind.members", balances: "imp.kind.balances", weekly: "imp.kind.weekly" };
const FORMAT: Record<ImportKind, StaffPhrase> = { customers: "imp.format.customers", members: "imp.format.members", balances: "imp.format.balances", weekly: "imp.format.weekly" };
const NOTE: Record<ImportKind, StaffPhrase> = { customers: "imp.note.customers", members: "imp.note.members", balances: "imp.note.balances", weekly: "imp.note.weekly" };
/** One sample row of each kind, in the order the columns are read. */
const SAMPLE: Record<ImportKind, string> = {
  customers: "012-345 6789, Aisyah Rahman, aisyah@example.com, Prefers court 2",
  members: "012-345 6789, Gold, 2026-01-01, 2026-12-31",
  balances: "012-345 6789, 10-entry pass, 4, 2027-03-31",
  weekly: "012-345 6789, Aisyah Rahman, Court 1, Tuesday, 20:00, 120, 2026-12-01, 8",
};
const STATUS_TONE: Record<ImportRow["status"], string> = {
  create: "bg-emerald-50 text-emerald-800",
  skip: "bg-slate-100 text-slate-700",
  error: "bg-red-50 text-red-800",
};
const STATUS_LABEL: Record<ImportRow["status"], StaffPhrase> = { create: "imp.status.create", skip: "imp.status.skip", error: "imp.status.error" };

/**
 * *Bring your customers across* (docs/features/venue-guide.md#bringing-your-customers-across): a manager pastes rows, or
 * chooses a CSV file, of one kind at a time, previews what each row will make and every row's problem, fixes them, and
 * imports. Import is offered only for the rows exactly as previewed, with no problem left; the server checks again and
 * writes all of it or none (lib/customer-import.ts). Front desk is not shown it (the route refuses them too).
 */
export function CustomerImport({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const may = useStaffMay();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ImportKind>("customers");
  const [texts, setTexts] = useState<Record<ImportKind, string>>({ customers: "", members: "", balances: "", weekly: "" });
  // A list pasted and not yet imported: asked about before it is thrown away (./unsaved.tsx).
  useUnsaved(Object.values(texts).some((v) => v.trim() !== ""));
  const [preview, setPreview] = useState<{ kind: ImportKind; text: string; result: ImportResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useAnnounce(error);
  if (!may("customerImport")) return null;

  const text = texts[kind];
  const current = preview && preview.kind === kind ? preview : null;
  const upToDate = current !== null && current.text === text;

  async function send(commit: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, kind, text, ...(commit ? { commit: true } : {}) }),
      });
      const data = await readJson(res);
      if (!Array.isArray(data?.rows)) throw new Error(data?.phrase ? t.say(data.phrase, data.error) : t.err(data, t("imp.failed")));
      const result = data as unknown as ImportResult;
      setPreview({ kind, text, result });
      if (result.committed) {
        setNotice(`${t.plural("imp.done", result.counts.create)} ${t.plural("imp.doneSkip", result.counts.skip)}`);
        setTexts({ ...texts, [kind]: "" });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("imp.failed"));
    } finally {
      setBusy(false);
    }
  }

  function readFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setTexts((was) => ({ ...was, [kind]: String(reader.result ?? "") }));
    reader.onerror = () => setError(t("imp.failed"));
    reader.readAsText(file);
  }

  const rowText = (r: ImportRow) => (r.refusal ? t("imp.notBooked", { why: t.err(r.refusal, r.text) }) : t.say(r.phrase, r.text));
  const input = "rounded-md border border-slate-300 px-2 py-1 text-sm";
  return (
    <div className="mt-3 w-full">
      <button onClick={() => setOpen(!open)} className="text-xs font-medium text-brand-700 underline" aria-expanded={open}>
        {open ? t("imp.hide") : t("imp.title")}
      </button>
      {open && (
        <section aria-label={t("imp.title")} className="mt-2 space-y-3 rounded-xl border border-slate-200 bg-white p-4" data-testid="customer-import">
          <h3 className="text-sm font-semibold">{t("imp.title")}</h3>
          <p className="text-xs text-slate-600">{t("imp.intro")}</p>
          <p className="text-xs text-slate-500">{t("imp.children")}</p>
          <div role="tablist" aria-label={t("imp.kinds")} className="flex flex-wrap gap-1">
            {KINDS.map((k) => (
              <button
                key={k}
                role="tab"
                aria-selected={k === kind}
                onClick={() => {
                  setKind(k);
                  setError(null);
                  setNotice(null);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${k === kind ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-700"}`}
              >
                {t(LABEL[k])}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="space-y-2">
            <p className="text-xs text-slate-600">
              {t("imp.columns")} <span className="font-mono">{t(FORMAT[kind])}</span>
            </p>
            <p className="text-xs text-slate-500">{t(NOTE[kind])}</p>
            {/* staff-i18n-ignore: a sample row in the import format, the same in every language */}
            <textarea
              aria-label={t("imp.rows")}
              value={text}
              onChange={(e) => setTexts({ ...texts, [kind]: e.target.value })}
              rows={6}
              placeholder={SAMPLE[kind]}
              className={`w-full font-mono ${input}`}
            />
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-slate-600">
                {t("imp.file")}{" "}
                <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => readFile(e.target.files?.[0])} className="text-xs" />
              </label>
              <button
                disabled={busy || text.trim() === ""}
                onClick={() => send(false)}
                className="rounded-md border border-brand-600 px-3 py-1.5 text-xs font-semibold text-brand-700 disabled:opacity-50"
              >
                {t("imp.preview")}
              </button>
              <button
                disabled={busy || !upToDate || current!.result.committed || current!.result.counts.error > 0 || current!.result.counts.create === 0}
                onClick={() => send(true)}
                className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {t.plural("imp.import", upToDate ? current!.result.counts.create : 0)}
              </button>
            </div>
            {current && !current.result.committed && !upToDate && <p className="text-xs text-amber-700">{t("imp.changed")}</p>}
            {current && (
              <div className="space-y-1" data-testid="import-preview">
                <p className="text-xs font-medium text-slate-700">
                  {t("imp.counts", { create: current.result.counts.create, skip: current.result.counts.skip, error: current.result.counts.error })}
                </p>
                {current.result.counts.error > 0 && <p className="text-xs font-medium text-red-700">{t("imp.fixFirst")}</p>}
                <ScrollRegion label={t("imp.preview")} className="max-h-96 overflow-auto rounded-md border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-2 py-1">{t("imp.line")}</th>
                        <th className="px-2 py-1">{t("imp.status")}</th>
                        <th className="px-2 py-1">{t("imp.what")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {current.result.rows.map((r) => (
                        <tr key={r.line} className="border-t border-slate-100 align-top" data-status={r.status}>
                          <td className="px-2 py-1 font-mono">{r.line}</td>
                          <td className="px-2 py-1">
                            <span className={`rounded-full px-1.5 py-0.5 font-medium ${STATUS_TONE[r.status]}`}>{t(STATUS_LABEL[r.status])}</span>
                          </td>
                          <td className="px-2 py-1">{rowText(r)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
              </div>
            )}
          </div>
          {error && <p className="text-sm font-medium text-red-700">{error}</p>}
          {notice && (
            <p role="status" className="text-sm font-medium text-emerald-700">
              {notice}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
