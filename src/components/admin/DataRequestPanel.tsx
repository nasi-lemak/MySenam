"use client";

import { withBookingPhone } from "@/lib/booking-phone";
import { readJson } from "@/lib/read-response";
import { useState, useRef } from "react";
import type { ManagedVenue } from "./shared";
import { useStaffT } from "./StaffLanguage";
import { useDashboardVenue } from "./place";

/**
 * A customer asking, in person, for what the venue holds about them: a file
 * of everything filed against their phone number here. The account page
 * gives a signed-in customer their own; this is for the rest, a pass or a
 * booking made at the counter, after checking who is asking.
 */
export function DataRequestPanel({ venues }: { venues: ManagedVenue[] }) {
  const t = useStaffT();
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const [phone, setPhone] = useState("");
  const input = "rounded-md border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900";
  const label = "flex flex-col text-xs font-medium text-fg-muted";
  const ready = venueId > 0 && phone.replace(/\D/g, "").length >= 7;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const downloading = useRef(false);
  async function download() {
    if (!ready || downloading.current) return;
    downloading.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/data-request?venueId=${venueId}`, withBookingPhone(phone));
      if (!res.ok) throw new Error(t.err(await readJson(res).catch(() => ({}))));
      const filename = /filename="(data-request-\d{4}-\d{4}-\d{2}-\d{2}\.json)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "data-request.json";
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    } finally {
      downloading.current = false;
      setBusy(false);
    }
  }
  return (
    <section>
      <h2 className="text-lg font-bold">{t("dreq.title")}</h2>
      <p className="mt-1 text-sm text-slate-500">
        {t("dreq.intro")}
      </p>
      {/* A form, so Enter in the number downloads the file. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void download();
        }}
        className="mt-3 flex flex-wrap items-end gap-2"
      >
        {venues.length > 1 && (
          <label className={label}>
            {t("c.venue")}
            <select value={venueId} onChange={(e) => setVenueId(Number(e.target.value))} className={`mt-1 ${input}`}>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={label}>
          {t("dreq.phone")}
          <input type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} className={`mt-1 ${input}`} />
        </label>
        <button
          type="submit"
          disabled={!ready || busy}
          className={`rounded-md px-3 py-2 text-sm font-semibold text-white ${ready && !busy ? "bg-brand-600 hover:bg-brand-700" : "bg-slate-300"}`}
        >
          {t("c.download")}
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}
