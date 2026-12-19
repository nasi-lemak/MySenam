"use client";

import { readJson } from "@/lib/read-response";
import { ActivityGlyph } from "@/components/Glyph";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RainOutPanel } from "./RainOutPanel";
import { RepeatBlockPanel } from "./RepeatBlockPanel";
import { hourHeading } from "@/lib/region";
import { formatMinute } from "@/lib/interval";
import { ClockField } from "@/components/ClockField";
import { isShared } from "@/lib/types";
import type { Court, Venue } from "@/lib/types";
import type { AdminCourtSlots, ScheduleEntry } from "@/lib/store";
import type { StaffT } from "@/lib/staff-i18n";
import { todayLocal } from "./shared";
import { supervisorsText } from "./RosterPanel";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { WaitlistJoin, WaitlistQueue } from "./WaitlistJoin";
import { isDay, setPlaceParams, UpdatedNote, useAddressed, useAutoRefresh } from "./place";
import { StaffDateWords } from "./StaffDateWords";
import { announce } from "@/components/ui/Announcer";
import { STAFF_TAP } from "@/components/ui/Button";
import { FocusPanel } from "./FocusPanel";
import { bookedWords, WalkInSheet, type WalkInAt, type WalkInBooked } from "./WalkInSheet";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

/** A phrase with elements in it: each `{name}` becomes the element given for it. */
function rich(text: string, parts: Record<string, ReactNode>): ReactNode[] {
  return text.split(/\{(\w+)\}/).map((piece, i) => (i % 2 ? <Fragment key={i}>{parts[piece] ?? `{${piece}}`}</Fragment> : piece));
}

function kindLabels(t: StaffT): Record<ScheduleEntry["kind"], string> {
  return {
    booking: t("sch.kind.booking"),
    offer: t("sch.kind.offer"),
    move: t("sch.kind.move"),
    approval: t("apr.schKind"),
    recruitment: t("sch.kind.recruitment"),
    class: t("sch.kind.class"),
    block: t("sch.kind.block"),
    outage: t("sch.kind.outage"),
    buffer: t("sch.kind.buffer"),
  };
}

/* ---------------- Court schedule tab ---------------- */

export function ScheduleTab({
  venues,
}: {
  venues: (Venue & { courts: Court[] })[];
}) {
  const t = useStaffT();
  // The venue and day are in the address, as the tab is (components/admin/place.tsx).
  const [venueId, setVenueId] = useAddressed("venue", venues[0]?.id ?? 1, (id) => venues.some((v) => v.id === id));
  const [date, setDate] = useAddressed("date", todayLocal, isDay);
  // The hour it is now at the venue, marked on today's schedule (ADR 0081: one of lime's two places here).
  const zone = useStaffClock().zone(venueId);
  const [nowAt, setNowAt] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNowAt(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const now = venueNow(nowAt, zone);
  const [reason, setReason] = useState("");
  // Blank takes the whole resource out; a number takes that many places.
  const [placesOut, setPlacesOut] = useState("");
  const [courts, setCourts] = useState<AdminCourtSlots[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The schedule itself could not be read: the next read that works takes that away; a refusal stays until staff act.
  const loadFailed = useRef(false);
  // What a block did beside what was asked: the bookings it went around (POST /api/admin/blocks `around`).
  const [notice, setNotice] = useState<string | null>(null);
  // Blocking an exact stretch of time, to the minute, rather than whole columns.
  const [exact, setExact] = useState<{ courtId: number; start: number; end: number } | null>(null);
  // Time somebody holds, picked to queue a caller for (WaitlistJoin.tsx); the day's queues fetched again after.
  const [queueFor, setQueueFor] = useState<{ courtId: number; name: string; start: number; end: number } | null>(null);
  const [queued, setQueued] = useState(0);
  // A free cell clicked: book it at the counter, or block it (X1-9).
  const [choose, setChoose] = useState<{ courtId: number; name: string; sport: string; hour: number; minute: number; end: number } | null>(null);
  // *Book this*: the staff booking sheet here, at that cell (components/admin/WalkInSheet.tsx), the schedule left as it is.
  const [sheetAt, setSheetAt] = useState<WalkInAt | null>(null);
  // The cell it was opened from, for the focus and the place on the page to come back to.
  const cellRef = useRef<HTMLButtonElement | null>(null);
  // The booking just made from the sheet: its cell picked out once the schedule has it.
  const [fresh, setFresh] = useState<string | null>(null);
  // A booked cell clicked: open that booking in the day list, or queue a caller for the time.
  const [bookedAt, setBookedAt] = useState<{ courtId: number; name: string; code: string; start: number; end: number } | null>(null);
  // A blocked cell clicked: why it is blocked, and *Release*, in place of releasing it at once.
  const [blockedAt, setBlockedAt] = useState<{ courtId: number; name: string; hour: number; minute: number; reason: string | null } | null>(null);
  // A past cell clicked: it cannot be sold, so it is said so, and blocked only from *Block anyway* (B258), never in one tap.
  const [pastAt, setPastAt] = useState<{ courtId: number; name: string; hour: number; minute: number } | null>(null);

  // Only the latest load is shown: an answer for a day or venue left since, or a refresh overtaken, is dropped.
  const asked = useRef(0);
  // `quiet`: read again by itself (every minute, back on the tab), not by staff: a refusal shown stays.
  const load = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    const n = ++asked.current;
    if (!quiet) setError(null);
    try {
      const res = await fetch(`/api/admin/slots?venueId=${venueId}&date=${date}`, {
        cache: "no-store",
      });
      const data = await readJson(res);
      if (n !== asked.current) return;
      if (!res.ok) throw new Error(t.err(data, t("sch.loadFailed")));
      setCourts(data.courts);
      if (loadFailed.current) setError(null);
      loadFailed.current = false;
      loaded();
    } catch (err) {
      if (n !== asked.current) return;
      setError(err instanceof Error ? err.message : t("sch.loadFailed"));
      loadFailed.current = true;
      setCourts(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `loaded` is stable
  }, [venueId, date, t]);
  // Read again every minute while it is on screen, so online bookings, cancellations and check-ins show (audit R8 X2-14).
  const { updatedAt, loaded } = useAutoRefresh(() => load({ quiet: true }));

  useEffect(() => {
    load();
  }, [load]);

  // Another venue or day: the sheet was for the one left, and the booking picked out is not on this one.
  useEffect(() => {
    setSheetAt(null);
    setFresh(null);
    setBlockedAt(null);
    setPastAt(null);
  }, [venueId, date]);

  // The new booking's cell, once the schedule read again has it: brought into view where it is not, nothing else moved.
  useEffect(() => {
    if (!fresh || !courts) return;
    document.querySelector<HTMLElement>('[data-fresh="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [fresh, courts]);

  /** The classes and courts out of service a block's answer names, in words (B130). */
  function othersInTheWay(classes: unknown, outages: unknown): string[] {
    const named: string[] = [];
    for (const c of Array.isArray(classes) ? (classes as { name: string; start: number; end: number }[]) : [])
      named.push(t("sch.wayClass", { name: c.name, from: formatMinute(c.start, t.locale), until: formatMinute(c.end, t.locale) }));
    for (const o of Array.isArray(outages) ? (outages as { reason: string | null }[]) : [])
      named.push(o.reason ? t("sch.wayOutageWhy", { reason: o.reason }) : t("sch.wayOutage"));
    return named;
  }

  /**
   * What a block's answer says, said here: refused over what holds the time (`BLOCKED_BY_BOOKINGS`, `BLOCKED_IN_THE_WAY`)
   * naming the bookings' codes, the classes and the courts out of service, or done around some. True when something was
   * blocked or released.
   */
  async function blockAnswer(res: Response): Promise<boolean> {
    const data = await readJson(res);
    const codes = Array.isArray(data.bookings) ? (data.bookings as string[]) : [];
    const others = othersInTheWay(data.classes, data.outages);
    if (res.status === 409 && (data.code === "BLOCKED_BY_BOOKINGS" || data.code === "BLOCKED_IN_THE_WAY") && codes.length + others.length > 0) {
      // Said where the error is (an alert), with the form left as it was.
      setError(others.length === 0 ? t("sch.blockRefused", { codes: codes.join(", ") }) : t("sch.blockRefusedWay", { what: [...codes, ...others].join(", ") }));
      return false;
    }
    if (!res.ok) throw new Error(t.err(data, t("sch.updateFailed")));
    const around = Array.isArray(data.around) ? (data.around as string[]) : [];
    const aroundOthers = othersInTheWay(data.aroundClasses, data.aroundOutages);
    if (around.length + aroundOthers.length > 0) {
      const said =
        aroundOthers.length === 0 ? t("sch.blockedAround", { codes: around.join(", ") }) : t("sch.blockedAroundWay", { what: [...around, ...aroundOthers].join(", ") });
      setNotice(said);
      announce(said);
    }
    return true;
  }

  async function blockExact() {
    if (!exact) return;
    setError(null);
    setNotice(null);
    const court = courts?.find((c) => c.court.id === exact.courtId)?.court;
    const places = placesOut.trim() !== "" && court && court.capacity > 1 ? Number(placesOut) : undefined;
    try {
      const res = await fetch("/api/admin/blocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courtId: exact.courtId, date, start: exact.start, end: exact.end, reason: reason || undefined, places }),
      });
      // Refused over a booking, the form stays open with what was typed.
      if (!(await blockAnswer(res))) return;
      setExact(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sch.updateFailed"));
    }
  }

  async function toggle(courtId: number, hour: number, status: string) {
    if (status !== "free" && status !== "blocked" && status !== "past") return;
    setError(null);
    setNotice(null);
    const court = courts?.find((c) => c.court.id === courtId)?.court;
    // Places only mean anything on a shared facility.
    const places =
      placesOut.trim() !== "" && court && court.capacity > 1 ? Number(placesOut) : undefined;
    try {
      const res = await fetch("/api/admin/blocks", {
        method: status === "blocked" ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courtId, date, hours: [hour], reason: reason || undefined, places }),
      });
      // Refused, nothing changed and the refusal stays said; done, the schedule is read again.
      if (await blockAnswer(res)) void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sch.updateFailed"));
    }
  }

  /** A free cell: book it or block it, in place of a booked cell's choice. */
  function chooseFree(cell: { courtId: number; name: string; sport: string; hour: number; minute: number; end: number }, el: HTMLButtonElement) {
    cellRef.current = el;
    setBookedAt(null);
    setBlockedAt(null);
    setPastAt(null);
    setSheetAt(null);
    setChoose(cell);
  }

  /** A blocked cell: why, and *Release*, in place of a free or booked cell's choice. */
  function openBlocked(cell: { courtId: number; name: string; hour: number; minute: number; reason: string | null }) {
    setChoose(null);
    setBookedAt(null);
    setPastAt(null);
    setSheetAt(null);
    setBlockedAt(cell);
  }

  /** A past cell: that it has passed, and *Block anyway* for recording that the court was out of use, in place of blocking it at once. */
  function openPast(cell: { courtId: number; name: string; hour: number; minute: number }) {
    setChoose(null);
    setBookedAt(null);
    setBlockedAt(null);
    setSheetAt(null);
    setPastAt(cell);
  }

  /** The sheet closed without booking: the focus back on the cell it was opened from, the schedule where it was. */
  function closeSheet() {
    setSheetAt(null);
    cellRef.current?.focus({ preventScroll: true });
  }

  /** Booked from the sheet: said and shown, the same venue and day read again, the new booking picked out in its cell. */
  function sheetBooked(b: WalkInBooked) {
    setSheetAt(null);
    setError(null);
    const said = bookedWords(t, b);
    setNotice(said);
    announce(said);
    setFresh(b.code);
    cellRef.current?.focus({ preventScroll: true });
    void load();
  }

  /** A booked cell: what to do with that booking, in place of a free cell's choice. */
  function openBooked(cell: { courtId: number; name: string; code: string; start: number; end: number }) {
    setChoose(null);
    setBlockedAt(null);
    setPastAt(null);
    setSheetAt(null);
    setBookedAt(cell);
  }

  const kinds = kindLabels(t);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={venueId}
          onChange={(e) => setVenueId(Number(e.target.value))}
          aria-label={t("q8b.l.venue")}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        >
          {venues.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
        <span className="inline-flex items-center gap-1.5">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label={t("q8b.l.date")}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
          />
          <StaffDateWords value={date} />
        </span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t("sch.reasonPlaceholder")}
          aria-label={t("sch.reasonPlaceholder")}
          className="w-52 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        />
        <input
          type="number"
          min={1}
          value={placesOut}
          onChange={(e) => setPlacesOut(e.target.value)}
          placeholder={t("sch.placesOut")}
          title={t("sch.placesOutTitle")}
          aria-label={t("sch.placesOut")}
          className="w-32 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none"
        />
        <UpdatedNote at={updatedAt} venueId={venueId} />
      </div>
      <p className="text-sm text-slate-500">
        {rich(t("sch.help"), {
          free: <strong className="font-semibold">{t("sch.helpFree")}</strong>,
          blocked: <strong className="font-semibold">{t("sch.helpBlocked")}</strong>,
          placesOut: <strong>{t("sch.helpPlacesOut")}</strong>,
        })}
      </p>
      {courts && courts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {exact ? (
            <>
              <select aria-label={t("ct.col.court")}
                value={exact.courtId}
                onChange={(e) => setExact({ ...exact, courtId: Number(e.target.value) })}
                className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
              >
                {courts.map((c) => (
                  <option key={c.court.id} value={c.court.id}>
                    {c.court.name}
                  </option>
                ))}
              </select>
              <ClockField label={t("sch.blockFrom")} value={exact.start} onChange={(m) => setExact({ ...exact, start: m })} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
              {t("sch.to")}
              <ClockField label={t("sch.blockUntil")} value={exact.end} after={exact.start} onChange={(m) => setExact({ ...exact, end: m })} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
              <button onClick={() => void blockExact()} className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">
                {t("sch.blockIt")}
              </button>
              <button onClick={() => setExact(null)} className="text-xs text-slate-500 underline">
                {t("c.cancel")}
              </button>
            </>
          ) : (
            <button
              onClick={() => setExact({ courtId: courts[0].court.id, start: courts[0].slots[0]?.minute ?? 480, end: (courts[0].slots[0]?.minute ?? 480) + 60 })}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-amber-500"
            >
              {t("sch.blockExact")}
            </button>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="schedule-error">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" data-testid="schedule-notice">
          {notice}
        </div>
      )}

      {courts && courts.length > 0 && (
        <div className="flex flex-wrap items-start gap-2">
          <RainOutPanel
            venueId={venueId}
            date={date}
            courts={courts.map((c) => c.court)}
            hours={courts[0].slots.map((s) => s.hour)}
            onDone={() => void load()}
          />
          <RepeatBlockPanel
            venueId={venueId}
            date={date}
            courts={courts.map((c) => c.court)}
            hours={courts[0].slots.map((s) => s.hour)}
            onDone={() => void load()}
          />
        </div>
      )}

      {choose && (
        <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm" data-testid="free-cell-choice">
          <p>{t("p8a.sch.choose", { court: choose.name, time: formatMinute(choose.minute, t.locale) })}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              // The booking sheet here, at this court and time; its *Full booking form* is the venue's page for the rest.
              onClick={() => {
                const c = choose;
                setChoose(null);
                setSheetAt({ courtId: c.courtId, courtName: c.name, sport: c.sport, start: c.minute, end: c.end });
              }}
              className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              {t("p8a.sch.bookThis")}
            </button>
            <button
              type="button"
              onClick={() => {
                const c = choose;
                setChoose(null);
                void toggle(c.courtId, c.hour, "free");
              }}
              className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              {t("p8a.sch.block")}
            </button>
            <button type="button" onClick={() => setChoose(null)} className="text-xs text-slate-500 underline">
              {t("c.cancel")}
            </button>
          </div>
        </div>
      )}

      {sheetAt && (
        <FocusPanel key={`walk-in-${sheetAt.courtId}-${sheetAt.start}`} label={t("wi.title")} onClose={closeSheet} testId="walk-in-focus">
          <WalkInSheet
            venues={venues.filter((v) => v.id === venueId).map((v) => ({ id: v.id, name: v.name }))}
            date={date}
            startVenueId={venueId}
            at={sheetAt}
            onBooked={sheetBooked}
            onClose={closeSheet}
          />
        </FocusPanel>
      )}

      {bookedAt && (
        <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm" data-testid="booked-cell-choice">
          <p>{t("fd.sch.booked", { court: bookedAt.name, time: formatMinute(bookedAt.start, t.locale), code: bookedAt.code })}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                // The day list on this day with the booking picked out and scrolled to (BookingsTab reads `found`); a step in history, as a tab is.
                setBookedAt(null);
                setPlaceParams({ tab: "bookings", date, found: bookedAt.code }, "push");
                window.dispatchEvent(new PopStateEvent("popstate"));
              }}
              className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              {t("fd.sch.openDay")}
            </button>
            <button
              type="button"
              onClick={() => {
                const c = bookedAt;
                setBookedAt(null);
                setQueueFor({ courtId: c.courtId, name: c.name, start: c.start, end: c.end });
              }}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-brand-500"
            >
              {t("fd.sch.queue")}
            </button>
            <button type="button" onClick={() => setBookedAt(null)} className="text-xs text-slate-500 underline">
              {t("c.cancel")}
            </button>
          </div>
        </div>
      )}

      {blockedAt && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm" data-testid="blocked-cell-choice">
          <p>
            {blockedAt.reason
              ? t("sch.blockedChooseWhy", { court: blockedAt.name, time: formatMinute(blockedAt.minute, t.locale), reason: blockedAt.reason })
              : t("sch.blockedChoose", { court: blockedAt.name, time: formatMinute(blockedAt.minute, t.locale) })}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                const c = blockedAt;
                setBlockedAt(null);
                void toggle(c.courtId, c.hour, "blocked");
              }}
              className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              {t("sch.release")}
            </button>
            <button type="button" onClick={() => setBlockedAt(null)} className="text-xs text-slate-500 underline">
              {t("c.cancel")}
            </button>
          </div>
        </div>
      )}

      {pastAt && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm" data-testid="past-cell-choice">
          <p>{t("sch.pastChoose", { court: pastAt.name, time: formatMinute(pastAt.minute, t.locale) })}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                const c = pastAt;
                setPastAt(null);
                void toggle(c.courtId, c.hour, "past");
              }}
              className="rounded-md border border-amber-600 bg-white px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-50"
            >
              {t("sch.pastBlock")}
            </button>
            <button type="button" onClick={() => setPastAt(null)} className="text-xs text-slate-500 underline">
              {t("c.cancel")}
            </button>
          </div>
        </div>
      )}

      {queueFor && (
        <WaitlistJoin
          key={`${queueFor.courtId}-${queueFor.start}-${date}`}
          venueId={venueId}
          target={{ courtId: queueFor.courtId, date, start: queueFor.start, end: queueFor.end }}
          label={`${queueFor.name}, ${formatMinute(queueFor.start, t.locale)}`}
          onDone={() => setQueued((n) => n + 1)}
          onClose={() => setQueueFor(null)}
        />
      )}

      {courts && (
        <ScrollRegion label={t("sh.tab.schedule")} className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[980px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left">
                <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 font-semibold">{t("sch.court")}</th>
                {courts[0]?.slots.map((s) =>
                  date === now.day && s.hour === now.hour ? (
                    <th key={s.hour} aria-current="time" className="px-1 py-2 text-center" data-testid="schedule-now">
                      <span className="rounded-md bg-accent px-1.5 py-0.5 text-xs font-bold text-on-accent ring-1 ring-slate-900">
                        {t("sch.now")} · {hourHeading(s.hour * 60, t.locale)}
                      </span>
                    </th>
                  ) : (
                    <th key={s.hour} className="px-1 py-2 text-center font-medium text-slate-500">
                      {hourHeading(s.hour * 60, t.locale)}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody>
              {courts.map(({ court, slots }) => (
                <tr key={court.id} className="border-b border-slate-100 last:border-0">
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-2 font-medium">
                    <ActivityGlyph sport={court.sport} /> {court.name}
                    {isShared(court) && (
                      <span className="ml-1 text-xs font-normal text-slate-500">
                        {t.plural("sch.places", court.capacity)}
                      </span>
                    )}
                  </td>
                  {slots.map((slot) => {
                    // The mark drawn in the cell: a shared court's count, a booking's code, or a sign.
                    const shown =
                      isShared(court) && slot.status !== "blocked"
                        ? slot.blockedPlaces
                          ? `${slot.booked}/${court.capacity - slot.blockedPlaces}`
                          : `${slot.booked}/${court.capacity}`
                        : slot.status === "booked"
                          ? (slot.bookingCode?.slice(3) ?? "")
                          : slot.status === "blocked"
                            ? "⛔"
                            : slot.status === "past"
                              ? "—"
                              : slot.partly
                                ? "½"
                                : "·";
                    return (
                    <td key={slot.hour} className="p-1 text-center">
                      <button
                        onClick={(e) =>
                          // Taken by a booking: open it in the day list, or queue a caller for it (a shared resource's places, queued as before).
                          // Free: book it at the counter, or block it. Blocked: why, and release it. Past: that it has passed, and block it anyway.
                          slot.status === "booked"
                            ? slot.bookingCode && !isShared(court)
                              ? openBooked({ courtId: court.id, name: court.name, code: slot.bookingCode, start: slot.minute, end: slot.minute + (courts.find((c) => c.court.id === court.id)?.grid ?? 60) })
                              : setQueueFor({ courtId: court.id, name: court.name, start: slot.minute, end: slot.minute + (courts.find((c) => c.court.id === court.id)?.grid ?? 60) })
                            : slot.status === "free"
                              ? chooseFree(
                                  { courtId: court.id, name: court.name, sport: court.sport, hour: slot.hour, minute: slot.minute, end: slot.minute + (courts.find((c) => c.court.id === court.id)?.grid ?? 60) },
                                  e.currentTarget
                                )
                              : slot.status === "blocked"
                                ? openBlocked({
                                    courtId: court.id,
                                    name: court.name,
                                    hour: slot.hour,
                                    minute: slot.minute,
                                    reason: slot.blockReason ? t.say(slot.blockReasonPhrase, slot.blockReason) : null,
                                  })
                                : openPast({ courtId: court.id, name: court.name, hour: slot.hour, minute: slot.minute })
                        }
                        // The booking just made from the sheet, picked out (as the day list picks out `found`).
                        data-fresh={fresh !== null && slot.bookingCode === fresh ? "true" : undefined}
                        title={
                          isShared(court)
                            ? t("sch.taken", { booked: slot.booked, capacity: court.capacity }) +
                              (slot.blockedPlaces
                                ? ` · ${
                                    slot.blockReason
                                      ? t("sch.outOfServiceWhy", { n: slot.blockedPlaces, reason: t.say(slot.blockReasonPhrase, slot.blockReason) })
                                      : t("sch.outOfService", { n: slot.blockedPlaces })
                                  }`
                                : slot.status === "blocked"
                                  ? ` · ${slot.blockReason ? t("sch.allOutWhy", { reason: t.say(slot.blockReasonPhrase, slot.blockReason) }) : t("sch.allOut")}`
                                  : "")
                            : slot.status === "booked"
                              ? `${t("sch.booked", { code: String(slot.bookingCode) })} · ${slot.bookingCode ? t("fd.sch.openDay") : t("wl5.clickToQueue")}`
                              : slot.status === "blocked"
                                ? slot.blockReason
                                  ? t("sch.blockedWhyRelease", { reason: t.say(slot.blockReasonPhrase, slot.blockReason) })
                                  : t("sch.blockedRelease")
                                : slot.status === "past"
                                  ? t("sch.past")
                                  : t("p8a.sch.freeTitle")
                        }
                        // Named by court, time and state ("Court 2, 3:00 PM, free"), not by a sign drawn in it (OPS-13); where what is
                        // drawn is words or a number a person can say (a count, a code), the name starts with it, so a voice-control user
                        // saying what they see reaches the cell ("0/25 — Court 1, 3:00 PM, 0 of 25 places taken": B188, WCAG 2.5.3).
                        aria-label={scheduleCellName(t, shown, {
                          court: court.name,
                          time: formatMinute(slot.minute, t.locale),
                          state: isShared(court)
                            ? slot.status === "blocked"
                              ? t("sch.cell.blocked")
                              : t("sch.taken", { booked: slot.booked, capacity: court.capacity - (slot.blockedPlaces ?? 0) })
                            : slot.status === "booked"
                              ? t("sch.booked", { code: String(slot.bookingCode ?? "") })
                              : slot.status === "blocked"
                                ? t("sch.cell.blocked")
                                : slot.status === "past"
                                  ? t("sch.cell.past")
                                  : t("sch.cell.free"),
                        })}
                        className={`h-9 ${STAFF_TAP} w-12 rounded-md text-[10px] font-semibold transition ${fresh !== null && slot.bookingCode === fresh ? "ring-2 ring-brand-600 ring-offset-1 " : ""}${
                          // Booked in the brand's pale blue, a block hatched, free plain: amber and red are left for what needs doing.
                          slot.status === "booked"
                            ? "bg-brand-100 text-brand-800 hover:bg-amber-100"
                            : slot.status === "blocked"
                              ? "bg-hatch text-slate-700 hover:bg-amber-100 hover:bg-none"
                              : slot.blockedPlaces
                                ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
                                : slot.status === "past"
                                ? "bg-slate-50 text-fg-muted hover:bg-slate-100"
                                : "bg-white text-slate-500 ring-1 ring-inset ring-slate-200 hover:bg-brand-50 hover:ring-brand-400"
                        }`}
                      >
                        {shown}
                      </button>
                    </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      <WaitlistQueue venueId={venueId} date={date} refreshKey={queued} />

      {courts && courts.some((c) => c.entries.length > 0) && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <h3 className="font-semibold">{t("sch.dayToMinute")}</h3>
          <p className="mt-1 text-xs text-slate-500">{t("sch.buffersHelp")}</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {courts
              .filter((c) => c.entries.length > 0)
              .map(({ court, entries }) => (
                <div key={court.id}>
                  <div className="text-xs font-semibold text-slate-700">{court.name}</div>
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {entries.map((e, i) => (
                      <li key={i} className={e.kind === "buffer" ? "text-slate-500" : "text-slate-700"}>
                        {formatMinute(e.start, t.locale)}–{formatMinute(e.end, t.locale)} · {t("sch.minutes", { n: e.end - e.start })} · {(e.phrase ? t.say(e.phrase) : e.label) || kinds[e.kind]}
                        {e.places ? ` · ${t.plural("sch.places", e.places)}` : ""}
                        {e.supervisors ? ` · ${supervisorsText(t, e.supervisors)}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A schedule cell's accessible name (OPS-13, B188): court, time and state, after the mark drawn in the cell where that
 * mark is something a person can say (a count such as *0/25*, a booking's code). A sign (·, ½, ⛔, —) is not said: the
 * state says it in words.
 */
export function scheduleCellName(t: StaffT, shown: string, parts: { court: string; time: string; state: string }): string {
  return sayable(shown) ? t("sch.cellShown", { shown, ...parts }) : t("sch.cell", parts);
}

/** Whether a cell's mark holds a letter or a digit (½ is a sign here, as · and ⛔ are). */
function sayable(mark: string): boolean {
  return /[\p{L}\p{Nd}]/u.test(mark);
}

/** The day and hour it is now in the venue's time zone. */
export function venueNow(at: number, zone: string): { day: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value])
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
