import type { CashUp, CashUpPart } from "@/lib/cash-up";
import { money, roundMoney } from "@/lib/region";
import type { StaffT } from "@/lib/staff-i18n";
import { CATEGORY_PHRASES, methodText, OWED_CAUSE_PHRASES } from "./cash-up-words";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

/**
 * A day's cash-up as a sheet (lib/cash-up.ts): what was taken and given
 * back each way, then every receipt and credit note in the order they were
 * written. The same on the screen and on the printout, so the till is
 * counted against one thing. Test bookings' takings from before the venue
 * went live are shown below in a block of their own, never added into it.
 */
export function CashUpSheet({ data, t, time }: { data: CashUp; t: StaffT; time: (at: string) => string }) {
  return (
    <div className="space-y-4">
      <Part part={data} t={t} time={time} empty />
      <TillsAndDeposits data={data} t={t} time={time} />
      <Refunds data={data} t={t} time={time} />
      {(data.test?.entries.length ?? 0) > 0 && (
        <section className="space-y-3 rounded-lg border border-slate-300 bg-slate-50 p-3" aria-label={t("r10a.cash.testTitle")}>
          <h4 className="font-semibold">{t("r10a.cash.testTitle")}</h4>
          <p className="text-xs text-slate-600">{t("r10a.cash.testNote")}</p>
          <Part part={data.test} t={t} time={time} scope={t("r10a.cash.testTitle")} />
        </section>
      )}
    </div>
  );
}

/** `scope` names a part that is not the day's own (the test bookings), so its tables are not named as the day's are. */
function Part({ part, t, time, empty = false, scope }: { part: CashUpPart; t: StaffT; time: (at: string) => string; empty?: boolean; scope?: string }) {
  return (
    <>
      <ScrollRegion label={scope ? `${scope}: ${t("p8b.cash.byMethodTable")}` : t("p8b.cash.byMethodTable")}>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="py-1.5 pr-3 font-medium">{t("p8b.cash.method")}</th>
            <th className="py-1.5 pr-3 text-right font-medium">{t("p8b.cash.taken")}</th>
            <th className="py-1.5 pr-3 text-right font-medium">{t("p8b.cash.givenBack")}</th>
            <th className="py-1.5 text-right font-medium">{t("p8b.cash.net")}</th>
          </tr>
        </thead>
        <tbody>
          {part.byMethod.map((m) => (
            <tr key={m.method ?? "none"} className={`border-b border-slate-100 ${m.money ? "" : "text-slate-500"}`}>
              <td className="py-1.5 pr-3">
                {methodText(t, m.method)}
                <span className="ml-1 text-xs text-slate-500">({m.count})</span>
                {!m.money && <span className="block text-xs">{t("p8b.cash.notMoney")}</span>}
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{money(m.taken)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{m.givenBack ? `−${money(m.givenBack)}` : money(0)}</td>
              <td className="py-1.5 text-right font-semibold tabular-nums">{money(m.net)}</td>
            </tr>
          ))}
          {empty && part.byMethod.length === 0 && (
            <tr>
              <td colSpan={4} className="py-4 text-center text-slate-500">
                {t("p8b.cash.nothing")}
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td className="pt-2 pr-3 font-semibold">{t("p8b.cash.total")}</td>
            <td className="pt-2 pr-3 text-right tabular-nums">{money(part.totals.taken)}</td>
            <td className="pt-2 pr-3 text-right tabular-nums">{part.totals.givenBack ? `−${money(part.totals.givenBack)}` : money(0)}</td>
            <td className="pt-2 text-right text-base font-bold tabular-nums">{money(part.totals.net)}</td>
          </tr>
        </tfoot>
      </table>
      </ScrollRegion>

      {part.entries.length > 0 && (
        <ScrollRegion label={scope ? `${scope}: ${t("p8b.cash.entriesTable")}` : t("p8b.cash.entriesTable")}>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-left uppercase tracking-wide text-slate-500">
              <th className="py-1 pr-2 font-medium">{t("p8b.cash.time")}</th>
              <th className="py-1 pr-2 font-medium">{t("p8b.cash.number")}</th>
              <th className="py-1 pr-2 font-medium">{t("p8b.cash.what")}</th>
              <th className="py-1 pr-2 font-medium">{t("p8b.cash.customer")}</th>
              <th className="py-1 pr-2 font-medium">{t("p8b.cash.method")}</th>
              <th className="py-1 pr-2 font-medium">{t("p8b.cash.by")}</th>
              <th className="py-1 text-right font-medium">{t("c.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {part.entries.map((e, i) => (
              <tr key={`${e.number}-${i}`} className="border-b border-slate-100">
                <td className="whitespace-nowrap py-1 pr-2 text-slate-500">{time(e.at)}</td>
                <td className="whitespace-nowrap py-1 pr-2 font-mono">{e.number}</td>
                <td className="py-1 pr-2">
                  {t(CATEGORY_PHRASES[e.category] ?? "p8b.cat.other")}
                  {e.gross < 0 && <span className="ml-1 text-amber-700">{t("p8b.cash.creditNote")}</span>}
                </td>
                <td className="py-1 pr-2">{e.customer}</td>
                <td className="py-1 pr-2">{methodText(t, e.method)}</td>
                <td className="py-1 pr-2 text-slate-500">{e.staffName ?? "—"}</td>
                <td className={`whitespace-nowrap py-1 text-right tabular-nums ${e.gross < 0 ? "text-amber-700" : ""}`}>{e.gross < 0 ? `−${money(-e.gross)}` : money(e.gross)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </ScrollRegion>
      )}
    </>
  );
}

/**
 * Beside the takings: what each till should hold (the journal's net plus hire deposits taken less let go of), what was counted
 * and the variance, and the hire deposits held, given back and kept that day by how they were held (lib/cash-up.ts). Deposits
 * are money held for customers, never takings.
 */
function TillsAndDeposits({ data, t, time }: { data: CashUp; t: StaffT; time: (at: string) => string }) {
  const dep = data.deposits;
  const counted = new Map((data.counts ?? []).map((c) => [c.method, c]));
  if (!dep || ((data.expected ?? []).length === 0 && dep.entries.length === 0 && dep.heldTotal === 0)) return null;
  return (
    <div className="space-y-4">
      {data.expected.length > 0 && (
        <section aria-label={t("fx4.cash.expectedTitle")}>
          <h4 className="font-semibold">{t("fx4.cash.expectedTitle")}</h4>
          <ScrollRegion label={t("fx4.cash.expectedTitle")}>
          <table className="mt-1 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-1.5 pr-3 font-medium">{t("p8b.cash.method")}</th>
                <th className="py-1.5 pr-3 text-right font-medium">{t("fx4.cash.exp.journal")}</th>
                <th className="py-1.5 pr-3 text-right font-medium">{t("cu75.exp.refunds")}</th>
                <th className="py-1.5 pr-3 text-right font-medium">{t("fx4.cash.exp.deposits")}</th>
                <th className="py-1.5 pr-3 text-right font-medium">{t("fx4.cash.exp.expected")}</th>
                <th className="py-1.5 pr-3 text-right font-medium">{t("fx4.cash.exp.counted")}</th>
                <th className="py-1.5 text-right font-medium">{t("fx4.cash.exp.variance")}</th>
              </tr>
            </thead>
            <tbody>
              {data.expected.map((e) => {
                const c = counted.get(e.method);
                return (
                  <tr key={e.method} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3">{methodText(t, e.method)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{money(e.journalNet)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{money(roundMoney((e.refundNotes ?? 0) - (e.handedBack ?? 0)))}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{money(e.depositsNet)}</td>
                    <td className="py-1.5 pr-3 text-right font-semibold tabular-nums">{money(e.expected)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{c ? money(c.counted) : "—"}</td>
                    <td className={`py-1.5 text-right tabular-nums ${c && Math.abs(c.variance) >= 0.005 ? "font-semibold text-red-700" : ""}`}>
                      {!c
                        ? "—"
                        : c.variance < -0.004
                          ? t("fx4.cash.exp.short", { amount: money(-c.variance) })
                          : c.variance > 0.004
                            ? t("fx4.cash.exp.over", { amount: money(c.variance) })
                            : t("fx4.cash.exp.match")}
                      {c?.countedBy && <span className="block text-xs font-normal text-slate-500">{t("fx4.cash.exp.by", { name: c.countedBy })}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </ScrollRegion>
        </section>
      )}
      <section aria-label={t("fx4.cash.depositsTitle")}>
        <h4 className="font-semibold">{t("fx4.cash.depositsTitle")}</h4>
        <p className="text-xs text-slate-600">{t("fx4.cash.depositsNote")}</p>
        {dep.entries.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">{t("fx4.cash.dep.none")}</p>
        ) : (
          <>
            <ScrollRegion label={t("fx4.cash.depositsTitle")}>
            <table className="mt-1 w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-1.5 pr-3 font-medium">{t("p8b.cash.method")}</th>
                  <th className="py-1.5 pr-3 text-right font-medium">{t("fx4.cash.dep.taken")}</th>
                  <th className="py-1.5 pr-3 text-right font-medium">{t("fx4.cash.dep.givenBack")}</th>
                  <th className="py-1.5 text-right font-medium">{t("fx4.cash.dep.kept")}</th>
                </tr>
              </thead>
              <tbody>
                {dep.byMethod.map((m) => (
                  <tr key={m.method ?? "none"} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3">{methodText(t, m.method)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{money(m.taken)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{m.givenBack ? `−${money(m.givenBack)}` : money(0)}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(m.kept)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </ScrollRegion>
            <ScrollRegion label={t("fx4.cash.dep.entriesTable")}>
            <table className="mt-2 w-full border-collapse text-xs">
              <tbody>
                {dep.entries.map((e, i) => (
                  <tr key={`${e.bookingCode}-${e.event}-${i}`} className="border-b border-slate-100">
                    <td className="whitespace-nowrap py-1 pr-2 text-slate-500">{time(e.at)}</td>
                    <td className="whitespace-nowrap py-1 pr-2 font-mono">{e.bookingCode}</td>
                    <td className="py-1 pr-2">{e.event === "taken" ? t("fx4.cash.dep.takenLine") : t("fx4.cash.dep.returnedLine")}</td>
                    <td className="py-1 pr-2">{e.customer}</td>
                    <td className="py-1 pr-2">{methodText(t, e.method)}</td>
                    <td className="py-1 pr-2 text-slate-500">{e.staffName ?? "—"}</td>
                    <td className="whitespace-nowrap py-1 text-right tabular-nums">
                      {e.event === "taken" ? money(e.amount) : `−${money(e.amount)}`}
                      {e.kept > 0 && (
                        <span className="block text-slate-500">
                          {t("fx4.cash.dep.kept")} {money(e.kept)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </ScrollRegion>
          </>
        )}
        {dep.heldTotal > 0 && (
          <p className="mt-1 text-sm font-medium">
            {t("fx4.cash.dep.held", { amount: money(dep.heldTotal) })}
            {dep.held.length > 0 && <span className="font-normal text-slate-600"> ({dep.held.map((h) => `${methodText(t, h.method)} ${money(h.amount)}`).join(", ")})</span>}
          </p>
        )}
      </section>
    </div>
  );
}

/**
 * Refunds, kept apart from the credit notes above (ADR 0075): what was handed back on the day, by the method actually used, and what is
 * still owed back at its end. A credit note is the record of a cancellation; the till goes down by what was handed over, on that day.
 */
function Refunds({ data, t, time }: { data: CashUp; t: StaffT; time: (at: string) => string }) {
  const r = data.refunds;
  if (!r || (r.handed.length === 0 && r.owed.length === 0)) return null;
  const kind = (k: "booking" | "entry" | "pass" | "membership") => t(`cu75.kind.${k}`);
  return (
    <section className="space-y-3" aria-label={t("cu75.title")} data-testid="cash-up-refunds">
      <h4 className="font-semibold">{t("cu75.title")}</h4>
      <p className="text-xs text-slate-600">{t("cu75.note")}</p>
      <div>
        <h5 className="text-sm font-medium">{t("cu75.handedTitle")}</h5>
        {r.handed.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">{t("cu75.handedNone")}</p>
        ) : (
          <ScrollRegion label={t("cu75.handedTitle")}>
          <table className="mt-1 w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-left uppercase tracking-wide text-slate-500">
                <th className="py-1 pr-2 font-medium">{t("p8b.cash.time")}</th>
                <th className="py-1 pr-2 font-medium">{t("p8b.cash.what")}</th>
                <th className="py-1 pr-2 font-medium">{t("cu75.col.handedBy")}</th>
                <th className="py-1 pr-2 font-medium">{t("cu75.col.paidWith")}</th>
                <th className="py-1 pr-2 font-medium">{t("p8b.cash.by")}</th>
                <th className="py-1 text-right font-medium">{t("c.amount")}</th>
              </tr>
            </thead>
            <tbody>
              {r.handed.map((h, i) => (
                <tr key={`${h.reference}-${i}`} className="border-b border-slate-100">
                  <td className="whitespace-nowrap py-1 pr-2 text-slate-500">{time(h.at)}</td>
                  <td className="py-1 pr-2">
                    {kind(h.kind)} <span className="font-mono">{h.reference}</span>
                    {h.creditNote && <span className="ml-1 text-slate-500">{h.creditNote}</span>}
                    {h.countedAs === "credit note" && <span className="block text-slate-500">{t("cu75.counted")}</span>}
                  </td>
                  <td className="py-1 pr-2">{methodText(t, h.method)}</td>
                  <td className="py-1 pr-2">{methodText(t, h.paidWith)}</td>
                  <td className="py-1 pr-2 text-slate-500">{h.staffName ?? "—"}</td>
                  <td className="whitespace-nowrap py-1 text-right tabular-nums">−{money(h.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </ScrollRegion>
        )}
      </div>
      <div>
        <h5 className="text-sm font-medium">{t("cu75.owedTitle")}</h5>
        <p className="text-xs text-slate-600">{t("cu75.owedHelp")}</p>
        {r.owed.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">{t("cu75.owedNone")}</p>
        ) : (
          <>
            <ScrollRegion label={t("cu75.owedTitle")}>
            <table className="mt-1 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left uppercase tracking-wide text-slate-500">
                  <th className="py-1 pr-2 font-medium">{t("p8b.cash.what")}</th>
                  <th className="py-1 pr-2 font-medium">{t("p8b.cash.method")}</th>
                  <th className="py-1 pr-2 font-medium">{t("cu75.col.why")}</th>
                  <th className="py-1 pr-2 font-medium">{t("cu75.col.since")}</th>
                  <th className="py-1 text-right font-medium">{t("c.amount")}</th>
                </tr>
              </thead>
              <tbody>
                {r.owed.map((o, i) => (
                  <tr key={`${o.reference}-${i}`} className="border-b border-slate-100">
                    <td className="py-1 pr-2">
                      {kind(o.kind)} <span className="font-mono">{o.reference}</span>
                      {o.creditNote && <span className="ml-1 text-slate-500">{o.creditNote}</span>}
                    </td>
                    <td className="py-1 pr-2">{methodText(t, o.method)}</td>
                    <td className="py-1 pr-2">{OWED_CAUSE_PHRASES[o.cause] ? t(OWED_CAUSE_PHRASES[o.cause]) : o.cause}</td>
                    <td className="whitespace-nowrap py-1 pr-2 text-slate-500">{time(o.since)}</td>
                    <td className="whitespace-nowrap py-1 text-right tabular-nums">{money(o.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </ScrollRegion>
            <p className="mt-1 text-sm font-medium">{t("cu75.owedTotal", { amount: money(r.owedTotal) })}</p>
          </>
        )}
      </div>
    </section>
  );
}
