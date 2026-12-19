"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import type { StaffText } from "@/lib/staff-text";
import { useStaffT } from "./StaffLanguage";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { useTabName } from "./TabNames";
import { HelpTip } from "./guide/HelpTip";
import { ManagerOnly, useStaffMay } from "./StaffMay";
import { formatHour } from "@/lib/time";
import { money } from "@/lib/region";
import type { VenueOffer } from "@/lib/venue-offer";
import { addressVenue, bookingsChanged } from "./place";
import { openAndReveal, revealWhenReady } from "./reveal";
import { guardLeave } from "./unsaved";
import { useAnnounce } from "./useAnnounce";
import "@/lib/phrases/dashboard";

interface GoLiveStatus {
  state: "draft" | "live" | "unlisted";
  suspension: { by: "payment" | "owner"; reason: string | null; kind?: "commercial" | "administrative" | "security" } | null;
  request: { status: "draft" | "pending" | "approved" | "rejected"; reason: string | null } | null;
  missing: string[];
  missingPhrases?: StaffText[];
  /** Whether going live is emailed; not on an install that cannot send email (lib/applications.ts). */
  emailsWhenLive?: boolean;
  /** On a marketplace: what the venue is offered, as the pricing page and the invoices read it (`venueOffer`). */
  offer?: VenueOffer;
  /** On a marketplace: false where a clean branch of a live business goes live on its own (`MYSENAM_AUTO_APPROVE_BRANCHES`). */
  approvalByHand?: boolean;
}

/**
 * Whether customers can see this venue, and what to do if not.
 *
 * A draft says so, says what it still needs, and sends itself to the
 * platform owner when it is ready. It stays until the venue is live — unlike
 * the setup checklist, it cannot be hidden, because a business that never
 * finds this button never goes live.
 */
export function GoLiveBanner({
  venueId,
  venueName,
  refreshKey,
  onChange,
  live = false,
  onGo,
}: {
  venueId: number;
  /** Shown when there is more than one branch. */
  venueName?: string | null;
  refreshKey: string;
  onChange: () => void;
  /** Live and listed: only its test bookings left over from setting up, if any, are shown. */
  live?: boolean;
  /** Changes the dashboard's tab: each missing item is then a button to where it is put right. */
  onGo?: (tab: "courts" | "venues") => void;
}) {
  const t = useStaffT();
  // The venue's tab by the name on this account's tab bar (B92).
  const tabName = useTabName();
  // Asking to go live is a manager's (lib/roles.ts): front desk sees where the branch stands, without the button.
  const may = useStaffMay();
  const [status, setStatus] = useState<GoLiveStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  // Bumped when something is saved under Venue details ("setup:refresh"): a pin put down is no longer missing.
  const [saved, setSaved] = useState(0);
  // Test bookings made before going live (lib/test-bookings.ts), and whether to clear them as it is sent.
  const [tests, setTests] = useState<TestBooking[]>([]);
  const [clearOnSend, setClearOnSend] = useState(false);
  const [testsChanged, setTestsChanged] = useState(0);
  // What clearing or keeping test bookings did, said here too: once the last is dealt with the panel goes, and its own message with it (B90).
  const [testsDone, setTestsDone] = useState<string | null>(null);
  // Whether real money was taken on them, asked where a counter payment is on one (lib/test-bookings.ts); no default.
  const [moneyTaken, setMoneyTaken] = useState<MoneyAnswer>("");
  const asks = tests.some((b) => b.counterPaid === true);
  const clearing = clearOnSend && tests.length > 0;

  useEffect(() => {
    const bump = () => setSaved((n) => n + 1);
    // Back on the dashboard from another window: what was done there (a pin, a court) is no longer missing.
    const shown = () => {
      if (document.visibilityState === "visible") bump();
    };
    window.addEventListener("setup:refresh", bump);
    document.addEventListener("visibilitychange", shown);
    return () => {
      window.removeEventListener("setup:refresh", bump);
      document.removeEventListener("visibilitychange", shown);
    };
  }, []);

  useEffect(() => {
    if (live) return setStatus({ state: "live", suspension: null, request: null, missing: [] });
    fetch(`/api/admin/go-live?venueId=${venueId}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [venueId, refreshKey, saved, live]);

  // A live venue's are read once (and after clearing or keeping), not on every change of tab.
  const testsKey = live ? "" : refreshKey;
  useEffect(() => {
    fetch(`/api/admin/test-bookings?venueId=${venueId}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d: { bookings?: TestBooking[] } | null) => setTests(d?.bookings ?? []))
      .catch(() => setTests([]));
  }, [venueId, testsKey, testsChanged]);

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/go-live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, ...(clearing ? { clearTests: true, ...(asks && moneyTaken ? { moneyTaken } : {}) } : {}) }),
      });
      const data = await readJson(res);
      // Cleared before it was refused (kit still out): the list has changed, and so has the day list under it.
      if (data.cleared) {
        setTestsChanged((n) => n + 1);
        bookingsChanged();
      }
      if (!res.ok) throw new Error(t.err(data, t("live.couldNotSend")));
      setStatus(data.status);
      if (data.cleared) {
        setTestsChanged((n) => n + 1);
        bookingsChanged();
      }
      if (data.live) onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("live.couldNotSend"));
    } finally {
      setBusy(false);
    }
  }

  const testPanel = (
    <TestBookingsPanel
      venueId={venueId}
      bookings={tests}
      live={status?.state === "live"}
      onDone={(said) => {
        setTestsDone(said);
        setTestsChanged((n) => n + 1);
        // The day list and the schedule show test bookings too: they read themselves again now, not on a reload (B90).
        bookingsChanged();
      }}
    />
  );
  // Once none is left, what was done is still said, where the panel was.
  const testsNotice =
    tests.length === 0 && testsDone ? (
      <p role="status" data-testid="test-bookings-done" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        {testsDone}
      </p>
    ) : null;
  if (!status) return null;
  if (status.state === "live") return tests.length > 0 ? testPanel : testsNotice;
  const name = venueName ?? t("live.yourVenue");

  if (status.state === "unlisted" && status.suspension?.by === "owner")
    return (
      <section className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        <p className="font-semibold">{t("live.suspended", { name })}</p>
        <p className="mt-1">
          {status.suspension.reason ? `${status.suspension.reason}. ` : ""}
          {t("live.suspendedBody")}
        </p>
        <p className="mt-1 font-medium" data-testid="suspension-doors">
          {t(status.suspension.kind === "security" ? "live.doorsSecurity" : "live.doorsHeld")}
        </p>
      </section>
    );

  if (status.state === "unlisted")
    return (
      <section className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
        <p className="font-semibold">{t("live.unlisted", { name })}</p>
        <p className="mt-1">
          {t("live.unlistedBody", { place: tabName("venues") })}
        </p>
        <p className="mt-1 font-medium" data-testid="suspension-doors">
          {t(status.suspension?.kind === "security" ? "live.doorsSecurity" : "live.doorsHeld")}
        </p>
      </section>
    );

  const waiting = status.request?.status === "pending";
  const turnedDown = status.request?.status === "rejected";
  return (
    <>
    <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {waiting ? t("live.waiting", { name }) : t("live.draft", { name })}
            <HelpTip place="golive.draft" venueId={venueId} />
          </p>
          {waiting ? (
            <p className="mt-1">{t(status.emailsWhenLive === false ? "live.waitingBodyHere" : "live.waitingBody")}</p>
          ) : turnedDown ? (
            <p className="mt-1">
              {status.request?.reason ? t("live.rejectedReason", { reason: status.request.reason }) : t("live.rejected")}
            </p>
          ) : (
            <p className="mt-1">
              {t(status.emailsWhenLive === false ? "live.draftBodyHere" : "live.draftBody")}
            </p>
          )}
          {status.offer && <GoLiveOffer offer={status.offer} waiting={waiting} byHand={status.approvalByHand !== false} />}
          {!waiting && status.missing.length > 0 && (
            <ul className="mt-2 list-inside list-disc">
              {status.missing.map((m, i) => {
                const words = t.say(status.missingPhrases?.[i], m);
                const fix = onGo && fixFor(status.missingPhrases?.[i]?.key);
                return (
                  <li key={m}>
                    {fix ? (
                      // To where it is put right, on this venue: the form to add courts, or the map opened (B92's tab names).
                      <button
                        type="button"
                        onClick={() =>
                          guardLeave(() => {
                            addressVenue(venueId);
                            onGo(fix.tab);
                            const id = fix.id(venueId);
                            if (fix.open) openAndReveal(id);
                            else revealWhenReady(id);
                          })
                        }
                        className="font-medium underline hover:text-amber-950"
                      >
                        {words}
                      </button>
                    ) : (
                      words
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {error && <p className="mt-2 font-medium text-red-700">{error}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <a href={`/venue/${venueId}`} target="_blank" rel="noopener" className="underline">
            {t("live.seePage")}
          </a>
          {!waiting && may("goLive") && tests.length > 0 && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={clearOnSend} onChange={(e) => setClearOnSend(e.target.checked)} />
              {t.plural("r9c.test.clearOnSend", tests.length)}
            </label>
          )}
          {!waiting && may("goLive") && clearing && asks && <MoneyQuestion id="send" value={moneyTaken} onChange={setMoneyTaken} />}
          {!waiting && may("goLive") && (
            <button
              onClick={ask}
              disabled={busy || status.missing.length > 0 || (clearing && asks && !moneyTaken)}
              className="rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {turnedDown ? t("live.askAgain") : t("live.ask")}
            </button>
          )}
        </div>
      </div>
    </section>
    {tests.length > 0 ? testPanel : testsNotice}
    </>
  );
}

/** Where each thing a draft still needs to go live is put right (lib/applications.ts `goLiveNeeds`), by its phrase. */
function fixFor(key: string | undefined): { tab: "courts" | "venues"; id: (venueId: number) => string; open: boolean } | null {
  if (key === "srv.app.addCourt") return { tab: "courts", id: () => "add-courts", open: false };
  if (key === "srv.app.pin") return { tab: "venues", id: (venueId) => `venue-pin-${venueId}`, open: true };
  return null;
}

/**
 * What going live means on a marketplace (docs/product/marketplace.md#running-the-marketplace): before asking, the offer as the
 * pricing page states it (`venueOffer`: free while launching, or the least a month and the free months), and, before and
 * after, that the platform owner approves each venue by hand (or, where branches are approved on their own, how), with
 * no time promised, since no setting sets one.
 */
function GoLiveOffer({ offer, waiting, byHand }: { offer: VenueOffer; waiting: boolean; byHand: boolean }) {
  const t = useStaffT();
  const c = t.customer;
  const n = offer.freeMonths;
  const months = n === 0 ? c("pricing.monthsNone") : n === 1 ? c("pricing.monthsOne") : c("pricing.monthsMany", { n });
  // One money format on every venue sales page, the site's own (`money`: RM30, RM19.90; B135).
  const fee = (x: number) => money(x);
  const price =
    offer.pricing.kind === "tiers"
      ? t("live.offer.sized", { fee: fee(offer.fromFee ?? 0), months })
      : offer.pricing.kind === "flat"
        ? t("live.offer.flat", { fee: fee(offer.pricing.fee), months })
        : c("fv.hero.ctaNoteFree");
  return (
    <div className="mt-2 rounded-lg border border-amber-200 bg-white/70 p-3" data-testid="golive-offer">
      {!waiting && (
        <>
          <p className="font-medium">{t("live.offer.title")}</p>
          <p className="mt-1">
            {price} {c("fv.fact.commissionBodyFree")}{" "}
            <a href="/pricing" target="_blank" rel="noopener" className="underline">
              {t("live.offer.terms")}
            </a>
          </p>
        </>
      )}
      <p className={waiting ? undefined : "mt-1"}>{t(byHand ? "live.offer.byHand" : "live.offer.checked")}</p>
    </div>
  );
}

interface TestBooking {
  code: string;
  date: string;
  startHour: number;
  endHour: number;
  courtName: string;
  name: string;
  /** A counter payment is on it: clearing it asks whether real money was taken. */
  counterPaid?: boolean;
  /** A regular's weekly slot brought across from the venue's old records (lib/customer-import.ts). */
  broughtAcross?: boolean;
}

type MoneyAnswer = "none" | "real" | "";

/**
 * Whether real money was taken on the test bookings being cleared (lib/test-bookings.ts): asked only where a counter
 * payment is on one, with no answer chosen for the manager; recorded with their name.
 */
function MoneyQuestion({ id, value, onChange }: { id: string; value: MoneyAnswer; onChange: (v: "none" | "real") => void }) {
  const t = useStaffT();
  return (
    <fieldset className="w-full space-y-1 text-sm">
      <legend className="font-medium">{t("r10a.test.ask")}</legend>
      {(["none", "real"] as const).map((v) => (
        <label key={v} className="flex items-start gap-1.5">
          <input type="radio" name={`money-taken-${id}`} value={v} checked={value === v} onChange={() => onChange(v)} />
          <span>{t(v === "none" ? "r10a.test.none" : "r10a.test.real")}</span>
        </label>
      ))}
      <p className="text-xs">{t("r10a.test.recorded")}</p>
    </fieldset>
  );
}

/**
 * The venue's test bookings still standing, made before it went live
 * (lib/test-bookings.ts): what they are kept out of, and a manager's way to
 * clear them all or keep one as a real booking. Shown until none is left,
 * after going live too.
 */
function TestBookingsPanel({ venueId, bookings, live = false, onDone }: {
  venueId: number;
  bookings: TestBooking[];
  /** The venue is live: the panel has the tip (a draft's banner above it has it already), and nothing is said of going live (B319). */
  live?: boolean;
  onDone: (said: string) => void;
}) {
  const t = useStaffT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const may = useStaffMay();
  const [moneyTaken, setMoneyTaken] = useState<MoneyAnswer>("");
  const [confirmDialog, ask] = useConfirm();
  const asks = bookings.some((b) => b.counterPaid === true);
  const imported = bookings.filter((b) => b.broughtAcross === true);

  async function post(action: "clear" | "keep", codes?: string[]) {
    if (
      action === "clear" &&
      !(await ask({
        title: t.plural("r9c.test.confirmTitle", bookings.length),
        body: t.plural("r9c.test.confirmBody", bookings.length),
        confirmLabel: t("r9c.test.clearAll"),
        cancelLabel: t("c.neverMind"),
        tone: "danger",
      }))
    )
      return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/test-bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, action, ...(codes ? { codes } : {}), ...(action === "clear" && asks && moneyTaken ? { moneyTaken } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("r9c.test.failed")));
      const refused = (data.refused ?? []) as { code: string; error: string }[];
      const done = (data.done ?? []) as string[];
      const said = [
        action === "clear" ? t.plural("r9c.test.cleared", done.length) : done.length > 0 ? t("r9c.test.kept") : "",
        action === "clear" && asks && moneyTaken === "real" && done.length > 0 ? t("r10a.test.owedNote") : "",
        refused.length ? t("r9c.test.notDone", { list: refused.map((r) => `${r.code}: ${t.err(r.error)}`).join("; ") }) : "",
      ]
        .filter(Boolean)
        .join(" ");
      setMessage(said);
      if (said) announce(said);
      onDone(said);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : t("r9c.test.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-300 bg-slate-50 p-4 text-sm text-slate-800">
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        {t.plural("r9c.test.title", bookings.length)}
        {live && <HelpTip place="golive.tests" venueId={venueId} />}
      </p>
      {/* What holds going live is said only while there is going live to hold (B319). */}
      <p className="mt-1" data-testid="test-bookings-body">
        {t("r9c.test.body")}
        {!live && ` ${t("r9c.test.goLiveHeld")}`}
      </p>
      {imported.length > 0 && <p className="mt-1" data-testid="test-brought-across">{t("imp.testNote")}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setOpen(!open)} className="underline">
          {open ? t("r9c.test.hide") : t("r9c.test.show")}
        </button>
        <ManagerOnly may="testBookings" note={false}>
          <button
            type="button"
            onClick={() => void post("clear")}
            disabled={busy || (asks && !moneyTaken)}
            className="rounded-lg border border-red-300 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            {t("r9c.test.clearAll")}
          </button>
          {imported.length > 0 && (
            <button type="button" onClick={() => void post("keep", imported.map((b) => b.code))} disabled={busy} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold hover:bg-white disabled:opacity-50">
              {t("imp.testKeepAll", { n: imported.length })}
            </button>
          )}
        </ManagerOnly>
      </div>
      {may("testBookings") && asks && <div className="mt-2"><MoneyQuestion id="panel" value={moneyTaken} onChange={setMoneyTaken} /></div>}
      {message && <p className="mt-2 font-medium">{message}</p>}
      {open && (
        <ul className="mt-2 space-y-1">
          {bookings.map((b) => (
            <li key={b.code} className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{b.code}</span>
              <span>
                {b.date} {formatHour(b.startHour, t.locale)} – {formatHour(b.endHour, t.locale)} · {b.courtName} · {b.name}
              </span>
              {b.broughtAcross && (
                <span title={t("imp.markerTitle")} className="rounded-full bg-sky-100 px-1.5 text-xs font-medium text-sky-800">
                  {t("imp.marker")}
                </span>
              )}
              <ManagerOnly may="testBookings" note={false}>
                <button type="button" onClick={() => void post("keep", [b.code])} disabled={busy} className="text-xs underline">
                  {t("r9c.test.keep")}
                </button>
              </ManagerOnly>
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
    </section>
  );
}
