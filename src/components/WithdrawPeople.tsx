"use client";

import { readJson } from "@/lib/read-response";
import { withBookingPhone, bookingJsonHeaders } from "@/lib/booking-phone";
import { announce } from "@/components/ui/Announcer";
import { useState } from "react";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translateError, type T } from "@/lib/i18n";
import { money } from "@/lib/region";
import type { Booking } from "@/lib/types";

/** One person on a booking as the server describes them (lib/place-withdrawals.ts `WithdrawOption`). */
interface Option {
  who: "customer" | "participant" | "unnamed";
  placeId: number | null;
  participantId: number | null;
  name: string | null;
  allowed: boolean;
  refusal?: { error: string; code?: string; vars?: Record<string, string | number> };
  price?: number;
  refund?: number;
  kept?: number;
  owedLess?: number;
  units?: number;
  how?: "credit" | "online" | "hand" | "pass" | "account" | "none";
  /** Of `refund`, what goes back to the deposit paid online. */
  deposit?: number;
}

/** What taking somebody off would do to the money, as the customer reads it. */
export function withdrawMoneyLine(t: T, o: Pick<Option, "price" | "refund" | "kept" | "owedLess" | "units" | "how" | "deposit">): string {
  const price = o.price ?? 0;
  const units = o.units ?? 0;
  if (price <= 0 && units <= 0) return t("ent.msg.noPrice");
  const parts: string[] = [];
  if ((o.owedLess ?? 0) > 0) parts.push(t("ent.msg.owedLess", { amount: money(o.owedLess!) }));
  if ((o.kept ?? 0) > 0) parts.push(t("ent.msg.kept", { kept: money(o.kept!) }));
  // The booker's own part the way it was paid (or a credit on the account invoiced); a deposit's to the deposit's payment.
  const deposit = o.deposit ?? 0;
  const own = Math.round(((o.refund ?? 0) - deposit) * 100) / 100;
  if (own > 0)
    parts.push(
      o.how === "account"
        ? t("pw6.msg.toAccount", { amount: money(own) })
        : t(o.how === "credit" ? "ent.msg.toCredit" : o.how === "online" ? "ent.msg.toCard" : "ent.msg.byHand", { amount: money(own) })
    );
  if (deposit > 0) parts.push(t("pw6.msg.depositBack", { amount: money(deposit) }));
  if (units > 0) parts.push(t("ent.msg.toPass", { n: units }));
  if (parts.length === 0) parts.push(t("ent.msg.wholeStays"));
  return parts.join(" ");
}

/**
 * Who is on a booking, and taking one of them off while the others stay booked
 * (docs/features/booking.md#taking-one-person-off-a-booking): a child who
 * cannot come, the customer themself no longer playing, or a place a group
 * no longer needs. Each says what it would do to the money before anything is
 * done, or why it cannot be done here. By code and phone (`/my-booking`), or
 * for the account's own booking (`bookingId`).
 */
export function WithdrawPeople({
  source,
  onDone,
}: {
  source: { code: string; phone: string } | { bookingId: number };
  onDone: (booking: Booking, message: string) => void;
}) {
  const t = useT();
  const [options, setOptions] = useState<Option[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const byCode = "code" in source;
  const url = byCode ? "/api/bookings/withdraw" : "/api/my/bookings/withdraw";

  async function open() {
    setError(null);
    setBusy(true);
    try {
      // By code, the phone goes in its header, never the address (lib/booking-phone.ts, B152).
      const res = byCode
        ? await fetch(`${url}?code=${encodeURIComponent(source.code)}`, withBookingPhone(source.phone))
        : await fetch(`${url}?bookingId=${source.bookingId}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("ent.who.failed"));
      setOptions(data.options as Option[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("ent.who.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function takeOff(o: Option) {
    const line = withdrawMoneyLine(t, o);
    // Asked in the page's own dialog, which says what taking them off does to the money.
    const yes = await ask({
      title: o.who === "unnamed" ? t("ent.who.confirmPlaceTitle") : t("ent.who.confirmTitle", { name: o.name ?? "" }),
      body: o.who === "unnamed" ? line : t("ent.who.confirm", { money: line }),
      confirmLabel: o.who === "unnamed" ? t("ent.who.giveUp") : t("ent.who.takeOff"),
      cancelLabel: t("dlg.notNow"),
      tone: "danger",
    });
    if (!yes) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: bookingJsonHeaders(),
        body: JSON.stringify({
          ...source,
          ...(o.who === "unnamed" ? { unnamed: 1 } : o.who === "customer" ? { customer: true } : { participantId: o.participantId }),
        }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("ent.who.failed"));
      const done = withdrawMoneyLine(t, data.withdrawal);
      setOptions(null);
      onDone(data.booking, o.who === "unnamed" ? t("ent.who.donePlace", { money: done }) : t("ent.who.done", { name: o.name ?? "", money: done }));
    } catch (err) {
      // What was withdrawn is the caller's to say (`onDone`); a refusal is said here, where it is shown.
      const message = err instanceof Error ? err.message : t("ent.who.failed");
      setError(message);
      announce(message);
    } finally {
      setBusy(false);
    }
  }

  if (options === null)
    return (
      <div className="mt-3">
        <button
          type="button"
          onClick={() => void open()}
          disabled={busy}
          className="w-full rounded-lg border border-slate-300 py-2 text-sm font-semibold text-slate-700 hover:border-brand-500 hover:text-brand-700 disabled:opacity-50"
        >
          {busy ? t("ent.who.loading") : t("ent.who.open")}
        </button>
        {error && <p className="mt-1 text-sm font-medium text-red-700">{error}</p>}
      </div>
    );

  return (
    <section className="mt-3 rounded-lg border border-slate-200 p-3 text-sm" aria-label={t("ent.who.title")}>
      <h3 className="font-semibold">{t("ent.who.title")}</h3>
      {options.length === 0 && <p className="mt-1 text-slate-600">{t("ent.who.none")}</p>}
      <ul className="mt-2 space-y-2">
        {options.map((o, i) => (
          <li key={o.placeId ?? `unnamed-${i}`} className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{o.who === "unnamed" ? t("ent.who.unnamed") : o.name}</span>
            {o.allowed ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-600">{withdrawMoneyLine(t, o)}</span>
                <button
                  type="button"
                  onClick={() => void takeOff(o)}
                  disabled={busy}
                  className="min-h-9 pointer-coarse:min-h-11 rounded-lg border border-red-300 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {o.who === "unnamed" ? t("ent.who.giveUp") : t("ent.who.takeOff")}
                </button>
              </span>
            ) : (
              <span className="text-xs text-slate-500">{t("ent.who.whyNot", { reason: translateError(t, o.refusal ?? null) })}</span>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-sm font-medium text-red-700">{error}</p>}
      {confirmDialog}
    </section>
  );
}
