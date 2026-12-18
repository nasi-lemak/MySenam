"use client";

import { useEffect, useState } from "react";
import type { OpenGame } from "@/lib/games";
import type { T } from "@/lib/i18n";
import "@/lib/phrases/games";

type Place = { status: string; paid: boolean; paymentDeadline?: string | null };
/** Display only a payment window that is still applicable to this place. */
export function pendingShareDeadline(g: Pick<OpenGame, "status" | "share" | "courtPaid" | "payOnline">, place?: Place | null): string | null {
  if (g.status === "cancelled" || g.courtPaid || g.share <= 0 || !g.payOnline || place?.status !== "accepted" || place.paid) return null;
  const deadline = place.paymentDeadline;
  return deadline && Number.isFinite(Date.parse(deadline)) ? deadline : null;
}

export function PaymentDeadline({ t, deadline, zone, onPay, payLabel, buttonClassName }: {
  t: T; deadline: string; zone: string; onPay?: () => void; payLabel?: string; buttonClassName?: string;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [deadline]);
  const end = Date.parse(deadline);
  if (!Number.isFinite(end)) return null;
  const passed = now !== null && now >= end;
  const minutes = now === null ? null : Math.max(1, Math.ceil((end - now) / 60_000));
  const when = new Intl.DateTimeFormat(t.locale, { timeZone: zone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(end);
  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-testid="share-payment-deadline">
      <span className="text-xs font-medium text-amber-800">
        {passed ? t("games.paymentDeadline.passed") : (
          <>{t("games.paymentDeadline.by", { when })}{minutes !== null && <> · {t("games.paymentDeadline.remaining", { n: minutes })}</>}</>
        )}
      </span>
      {onPay && !passed && <button type="button" onClick={onPay} className={buttonClassName}>{payLabel}</button>}
    </span>
  );
}
