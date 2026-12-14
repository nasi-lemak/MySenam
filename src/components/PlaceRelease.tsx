"use client";

import { useState } from "react";
import { bookingJsonHeaders } from "@/lib/booking-phone";
import { readJson } from "@/lib/read-response";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translateError } from "@/lib/i18n";
import { money } from "@/lib/region";
import type { PlaceReleaseState } from "@/lib/class-place-releases";

/**
 * Giving up one session's class place for somebody else, on the can't-come card (lib/class-place-releases.ts;
 * docs/features/programmes.md#giving-up-one-sessions-place). Separate from *Can't come*, which keeps the place: where whoever booked a
 * paid place may give it up (past the cutoff, the terms allowing no cancelling online), *Give up this session's place* asks first in the
 * page's own dialog, saying exactly what it does on the place's terms (nothing refunded, or the pass entry kept used; the rest of a term
 * kept; a make-up earned for it lost; the waiting list first; until when it can be taken back). Given up, it says so and offers *Take the
 * place back* while that is still possible, or why not. Where the place is not given up this way (a guardian who did not book it, a place
 * not paid, at no price...), it says why. By the account (`bookingId`) or by code and number (My Booking), through the can't-come route.
 */
export function PlaceRelease({
  release,
  source,
  who,
  onDone,
}: {
  release: NonNullable<PlaceReleaseState>;
  source: { bookingId: number } | { code: string; phone: string };
  /** Whom the place is for, where that is somebody the account books for (a child); the customer themself otherwise. */
  who?: string | null;
  onDone?: (message: string) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const url = "code" in source ? "/api/bookings/absence" : "/api/my/bookings/absence";

  if (release.status === "not")
    return (
      <p className="mt-2 text-slate-500" data-testid="place-release-not">
        {translateError(t, { error: release.error, code: release.code })}
      </p>
    );

  async function send(what: "give-up" | "take-back") {
    if (what === "give-up" && release.status === "open") {
      const { terms } = release;
      const lines = [
        terms.pass ? t("rel.noRefundPass") : t("rel.noRefund", { amount: money(terms.paid) }),
        ...(terms.term ? [t("rel.term")] : []),
        ...(terms.makeupLost ? [t("rel.makeupLost")] : []),
        t("rel.waitlist"),
        t("rel.takeBackRule"),
      ];
      const ok = await ask({
        title: who ? t("rel.confirmTitle", { who }) : t("rel.confirmTitleYou"),
        body: (
          <ul className="list-disc space-y-1 pl-5" data-testid="place-release-terms">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ),
        confirmLabel: t("rel.giveUp"),
        cancelLabel: t("dlg.notNow"),
        tone: "danger",
      });
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: bookingJsonHeaders(), body: JSON.stringify({ ...source, release: what }) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("rel.failed"));
      onDone?.(what === "take-back" ? t("rel.takenBack") : data.offered === true ? t("rel.doneOffered") : t("rel.done"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rel.failed"));
    } finally {
      setBusy(false);
    }
  }

  const failed = error && (
    <p role="alert" className="mt-1 font-medium text-red-700">
      {error}
    </p>
  );

  if (release.status === "released")
    return (
      <div data-testid="place-release-given">
        <p className="font-medium text-amber-900">{who ? t("rel.given", { who }) : t("rel.givenYou")}</p>
        {release.takeBack ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("take-back")}
            className="mt-1 min-h-11 text-sm font-medium text-brand-700 underline disabled:opacity-50"
          >
            {t("rel.takeBack")}
          </button>
        ) : (
          <p className="mt-1 text-slate-600" data-testid="place-release-final">
            {translateError(t, { error: release.error, code: release.code })}
          </p>
        )}
        {failed}
      </div>
    );

  return (
    <div className="mt-2 border-t border-amber-200 pt-2" data-testid="place-release">
      <p>{t("rel.offer")}</p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void send("give-up")}
        className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
      >
        {t("rel.giveUp")}
      </button>
      {failed}
      {confirmDialog}
    </div>
  );
}
