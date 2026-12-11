"use client";

import { readJson } from "@/lib/read-response";
import { withBookingPhone } from "@/lib/booking-phone";
import { useState } from "react";
import { useT } from "@/components/Language";

/**
 * One tap from an old booking to the same court and hours on the next day
 * they are free, picked and waiting on the venue page. `phone` is for a
 * booking looked up by code; signed in, one's own bookings need none.
 */
export function BookAgain({ code, phone, className }: { code: string; phone?: string; className?: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function go() {
    setBusy(true);
    setFailed(false);
    try {
      // The phone, where there is one, goes in its header, never the address (lib/booking-phone.ts, B152).
      const res = await fetch(`/api/bookings/again?code=${encodeURIComponent(code)}`, phone ? withBookingPhone(phone) : { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok || typeof data.url !== "string") throw new Error();
      window.location.assign(data.url);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col">
      <button
        onClick={go}
        disabled={busy}
        className={
          className ??
          "inline-flex min-h-8 items-center rounded-lg border border-brand-300 px-3 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
        }
      >
        {busy ? t("again.working") : t("again.button")}
      </button>
      {failed && <span className="mt-1 text-xs text-red-600">{t("again.failed")}</span>}
    </span>
  );
}
