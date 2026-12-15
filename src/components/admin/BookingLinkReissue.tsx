"use client";

import { useState } from "react";
import Dialog from "@/components/Dialog";
import { Button, STAFF_TAP } from "@/components/ui/Button";
import { announce } from "@/components/ui/Announcer";
import { readJson } from "@/lib/read-response";
import { useStaffT } from "./StaffLanguage";

/**
 * *Customer's link* on a booking's row: the counter giving a customer their booking's signed link again once staff have
 * checked it is them (lib/booking-recovery.ts `reissueAtDesk`, ADR 0109), as a QR code on this screen for them to scan,
 * or emailed to the address on the booking. Staff say how they checked; the server refuses without it, and writes who,
 * how and why to the staff activity log.
 */
export function BookingLinkReissue({ code, hasEmail }: { code: string; hasEmail: boolean }) {
  const t = useStaffT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<{ url: string; qr: string } | null>(null);
  const [sent, setSent] = useState(false);
  const id = `link-again-${code}`;

  function close() {
    setOpen(false);
    setReason("");
    setError(null);
    setShown(null);
    setSent(false);
  }

  async function give(how: "show" | "email") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/bookings/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, how, reason }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        const said =
          data?.code === "LINK_REASON_NEEDED" ? t("bk.link.reasonNeeded")
          : data?.code === "LINK_REASON_ID" ? t("bk.link.reasonId")
          : data?.code === "LINK_NO_EMAIL" ? t("bk.link.noEmail")
          : t.err(data, t("bk.link.failed"));
        setError(said);
        return;
      }
      if (how === "show") {
        setShown({ url: String(data.url), qr: String(data.qr) });
        announce(t("bk.link.scan"));
      } else {
        setSent(true);
        announce(t("bk.link.sent"));
      }
    } catch {
      setError(t("bk.link.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t("bk.link.title")}
        className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700`}
      >
        {t("bk.link.action")}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4">
          <Dialog labelledBy={id} onClose={close} className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <h2 id={id} className="font-semibold">{t("bk.link.heading", { code })}</h2>
            {shown ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-slate-700">{t("bk.link.scan")}</p>
                {/* Drawn by the server's QR library from the booking's own link: nothing the customer typed. */}
                <div className="mx-auto w-56" aria-hidden="true" dangerouslySetInnerHTML={{ __html: shown.qr }} />
                <p className="break-all font-mono text-xs text-slate-600">{shown.url}</p>
                <p className="text-xs text-slate-500">{t("bk.link.logged")}</p>
              </div>
            ) : sent ? (
              <div className="mt-3 space-y-1">
                <p className="text-sm text-slate-700">{t("bk.link.sent")}</p>
                <p className="text-xs text-slate-500">{t("bk.link.logged")}</p>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <p className="text-sm text-slate-700">{t("bk.link.intro")}</p>
                <label className="block text-sm font-medium text-slate-700">
                  {t("bk.link.reason")}
                  <input
                    data-autofocus
                    value={reason}
                    maxLength={200}
                    onChange={(e) => setReason(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <p className="text-xs text-slate-500">{t("bk.link.reasonHint")}</p>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" busy={busy} disabled={busy} onClick={() => void give("show")}>
                    {t("bk.link.show")}
                  </Button>
                  {hasEmail && (
                    <Button variant="secondary" size="sm" disabled={busy} onClick={() => void give("email")}>
                      {t("bk.link.email")}
                    </Button>
                  )}
                </div>
              </div>
            )}
            <button type="button" onClick={close} className="mt-4 w-full rounded-lg border border-slate-300 py-2 text-sm font-semibold text-slate-700">
              {t("bk.link.close")}
            </button>
          </Dialog>
        </div>
      )}
    </>
  );
}
