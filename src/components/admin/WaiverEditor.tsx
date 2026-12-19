"use client";

import { readJson } from "@/lib/read-response";
import { useCallback, useEffect, useState } from "react";
import { useDraft } from "./unsaved";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { ManagerOnly } from "./StaffMay";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { useAnnounce } from "./useAnnounce";

/**
 * The venue's waiver (lib/waivers.ts): the words customers agree to before
 * they book. Changing them asks everybody to agree afresh; empty asks for none.
 */
export function WaiverEditor({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const [open, setOpen] = useState(false);
  // What is typed beside what was read or saved: unsaved, it is asked about before it is thrown away (./unsaved.tsx).
  const [text, setText, takeText] = useDraft("");
  const [saved, setSaved] = useState<{ since: string | null; signed: number }>({ since: null, signed: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);
  const [confirmDialog, ask] = useConfirm();

  const take = useCallback(
    (data: { waiver: { text: string; createdAt: string } | null; signed: number }) => {
      takeText(data.waiver?.text ?? "");
      setSaved({ since: data.waiver?.createdAt ?? null, signed: data.signed });
    },
    [takeText]
  );

  useEffect(() => {
    if (!open) return;
    void fetch(`/api/admin/waiver?venueId=${venueId}`, { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data) => data && take(data));
  }, [open, venueId, take]);

  async function save() {
    if (saved.since && !(await ask({ title: t("wv.confirmTitle"), body: t("wv.confirm"), confirmLabel: t("c.save"), cancelLabel: t("c.neverMind") }))) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch("/api/admin/waiver", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId, text }),
    });
    const data = await readJson(res);
    setBusy(false);
    if (!res.ok) return setError(t.err(data, t("vn.couldNotSave")));
    take(data);
    setNotice(data.waiver ? t("wv.saved") : t("wv.none"));
    announce(data.waiver ? t("wv.saved") : t("wv.none"));
  }

  return (
    <div className="mt-3">
      {confirmDialog}
      <button onClick={() => setOpen(!open)} className="text-xs font-medium text-brand-700 underline">
        {open ? t("wv.hide") : t("wv.show")}
      </button>
      {open && (
        <ManagerOnly may="waiver" note={false}>
        <div className="mt-2 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{t("wv.intro")}</p>
          {saved.since && (
            <p className="text-xs text-slate-600">{t.plural("wv.agreed", saved.signed, { since: clock.day(saved.since, venueId) })}</p>
          )}
          <textarea
            aria-label={t("wv.label")}
            rows={8}
            maxLength={8000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("wv.placeholder")}
            className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
          />
          <button disabled={busy} onClick={() => void save()} className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
            {t("c.save")}
          </button>
          {error && <p className="text-sm font-medium text-red-700">{error}</p>}
          {notice && <p className="text-sm font-medium text-emerald-700">{notice}</p>}
        </div>
        </ManagerOnly>
      )}
    </div>
  );
}
