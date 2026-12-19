"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DoorEvent, DoorEventKind } from "@/lib/door-events";
import type { ReversalReason } from "@/lib/entry-reversals";
import { readJson } from "@/lib/read-response";
import { StatusPill, type StatusTone } from "@/components/StatusPill";
import { announce } from "@/components/ui/Announcer";
import { STAFF_TAP } from "@/components/ui/Button";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { StaffDateWords } from "./StaffDateWords";
import { useDashboardVenue } from "./place";

/**
 * The front desk's recent door events (lib/door-events.ts; docs/features/venue-operations.md#recent-door-events): what the
 * venue's doors and turnstiles were answered, newest first, each with a status in words and an icon (never colour alone),
 * its door, the time in the venue's zone, and the person by first name and initial or the booking by its code. Filters by
 * kind, door and time of day; older events a page at a time. A door's admission still within its window has *Reverse
 * admission* in its row (lib/entry-reversals.ts, ADR 0105): a reason from the list, a note if needed, and what it gives back
 * said afterwards. The screen says what MySenam cannot know: whether the person went through. Shown only at a venue with a
 * door; laid out for a tablet held on a shift.
 */

const TONE: Record<DoorEventKind, StatusTone> = { granted: "success", denied: "danger", exit: "neutral", reversed: "warning" };

interface Page {
  hasDoor: boolean;
  events?: DoorEvent[];
  next?: string | null;
  suspension?: "commercial" | "administrative" | "security" | null;
  reversalMinutes?: number;
  doors?: { id: number; name: string }[];
  reasons?: ReversalReason[];
}

export function DoorEvents({ venues }: { venues: { id: number; name: string }[] }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const [kind, setKind] = useState<"" | DoorEventKind>("");
  const [door, setDoor] = useState("");
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState<Page | null>(null);
  const [older, setOlder] = useState<DoorEvent[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [reason, setReason] = useState<ReversalReason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const generation = useRef(0);

  const query = useCallback(
    (before?: string | null) => {
      const q = new URLSearchParams({ venueId: String(venueId) });
      if (kind) q.set("kind", kind);
      if (door) q.set("door", door);
      if (date) q.set("date", date);
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      if (before) q.set("before", before);
      return `/api/admin/door-events?${q}`;
    },
    [venueId, kind, door, date, from, to]
  );

  const load = useCallback(async () => {
    if (!venueId) return;
    const current = ++generation.current;
    try {
      const res = await fetch(query(), { cache: "no-store" });
      const data = (await readJson(res).catch(() => ({}))) as Page & { error?: string };
      if (current !== generation.current) return;
      if (!res.ok) return setError(t.err(data, t("door.failed")));
      setPage(data);
      setOlder([]);
      setNext(data.next ?? null);
      setError(null);
    } catch {
      if (current === generation.current) setError(t("door.failed"));
    }
  }, [venueId, query, t]);

  useEffect(() => {
    void load();
    // Newest events every 20 seconds, unless a reversal is being written.
    const timer = setInterval(() => {
      if (open === null) void load();
    }, 20_000);
    return () => clearInterval(timer);
  }, [load, open]);

  if (!page || !page.hasDoor) return error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null;
  const events = [...(page.events ?? []), ...older];

  async function more() {
    if (!next) return;
    const res = await fetch(query(next), { cache: "no-store" });
    const data = (await readJson(res).catch(() => ({}))) as Page & { error?: string };
    if (!res.ok) return setError(t.err(data, t("door.failed")));
    setOlder((o) => [...o, ...(data.events ?? [])]);
    setNext(data.next ?? null);
  }

  async function reverse(entryId: number) {
    if (!reason) return setError(t("door.rev.chooseReason"));
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/door-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, entryId, reason, note: note.trim() || undefined }),
      });
      const data = await readJson(res).catch(() => ({}));
      if (!res.ok) return setError(t.err(data, t("door.failed")));
      setOpen(null);
      setReason("");
      setNote("");
      const words = t(data.already ? "door.rev.already" : `door.rev.done.${data.restored as "pass_entry" | "day_pass_day" | "travel_visit" | "nothing"}`);
      setSaid(words);
      announce(words);
      await load();
    } finally {
      setBusy(false);
    }
  }

  const reasonWords = (e: DoorEvent) =>
    e.kind === "reversed" ? t(`door.rev.reason.${e.reason as ReversalReason}`) : (t.known(`door.reason.${e.reason}`) ?? t("door.reason.refused"));
  const label = (e: DoorEvent) =>
    e.kind === "granted" ? (e.reversal ? t("door.kind.grantedReversed") : t("door.kind.granted")) : t(`door.kind.${e.kind}`);
  const field = `min-h-10 ${STAFF_TAP} rounded-md border border-slate-300 bg-white px-2 text-sm`;
  const button = `min-h-10 ${STAFF_TAP} rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50`;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="door-events-title" data-testid="door-events">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="door-events-title" className="font-semibold">
          {t("door.title")}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {venues.length > 1 && (
            <select aria-label={t("door.venue")} value={venueId} onChange={(e) => setVenueId(Number(e.target.value))} className={field}>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className={button} onClick={() => void load()}>
            {t("door.refresh")}
          </button>
        </div>
      </div>
      <p className="mt-1 text-sm text-slate-600">{t("door.intro", { n: page.reversalMinutes ?? 15 })}</p>
      {page.suspension && (
        <p className="mt-2 rounded-md border border-red-200 bg-red-50 p-2 text-sm font-medium text-red-800" data-testid="door-suspension">
          {t(page.suspension === "security" ? "door.suspended.security" : "door.suspended.held")}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("door.filter.kind")}
          <select value={kind} onChange={(e) => setKind(e.target.value as "" | DoorEventKind)} className={`mt-1 ${field}`}>
            <option value="">{t("door.filter.all")}</option>
            {(["granted", "denied", "exit", "reversed"] as const).map((k) => (
              <option key={k} value={k}>
                {t(`door.kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("door.filter.door")}
          <select value={door} onChange={(e) => setDoor(e.target.value)} className={`mt-1 ${field}`}>
            <option value="">{t("door.filter.allDoors")}</option>
            {(page.doors ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("door.filter.date")}
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${field}`} />
          <StaffDateWords value={date} />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("door.filter.from")}
          <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className={`mt-1 ${field}`} />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("door.filter.to")}
          <input type="time" value={to} onChange={(e) => setTo(e.target.value)} className={`mt-1 ${field}`} />
        </label>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      {said && (
        <p role="status" className="mt-2 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-sm font-medium text-emerald-900" data-testid="reverse-done">
          {said}
        </p>
      )}
      {events.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">{t("door.empty")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100" aria-label={t("door.title")}>
          {events.map((e) => (
            <li key={e.id} className="py-2" data-testid="door-event">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="w-14 shrink-0 font-mono text-sm tabular-nums">{clock.time(e.at, venueId)}</span>
                <StatusPill tone={e.kind === "granted" && e.reversal ? "warning" : TONE[e.kind]}>{label(e)}</StatusPill>
                <span className="min-w-0 text-sm font-medium">{e.person ?? t("door.nobody")}</span>
                {e.bookingCode && <span className="font-mono text-xs text-slate-600">{e.bookingCode}</span>}
                <span className="text-sm text-slate-700">{e.door?.name ?? t("door.anyDoor")}</span>
              </div>
              <p className="mt-0.5 text-sm text-slate-700">
                {reasonWords(e)}
                {e.kind === "reversed" && e.reversal && (
                  <>
                    {" · "}
                    {t("door.rev.by", { name: e.reversal.by })}
                    {" · "}
                    {t(`door.rev.restored.${e.reversal.restored}`)}
                    {e.reversal.note ? ` · “${e.reversal.note}”` : ""}
                  </>
                )}
              </p>
              {e.kind === "granted" && e.recorded && !e.reversal && <p className="text-xs text-slate-600">{t("door.unconfirmed")}</p>}
              {e.kind === "granted" && !e.recorded && <p className="text-xs text-slate-600">{t("door.notRecorded")}</p>}
              {e.reversible && "until" in e.reversible && open !== e.entryId && (
                <button
                  type="button"
                  className={`mt-1 ${button} border-amber-300 text-amber-900`}
                  onClick={() => {
                    setOpen(e.entryId);
                    setReason("");
                    setNote("");
                    setError(null);
                    setSaid(null);
                  }}
                >
                  {t("door.rev.button", { time: clock.time(e.reversible.until, venueId) })}
                </button>
              )}
              {e.reversible && "why" in e.reversible && e.reversible.why !== "ENTRY_REVERSE_TOO_LATE" && (
                <p className="text-xs text-slate-600">{t.err({ error: "", code: e.reversible.why })}</p>
              )}
              {open !== null && open === e.entryId && (
                <fieldset className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-3" data-testid="reverse-form">
                  <legend className="px-1 text-sm font-semibold">{t("door.rev.title")}</legend>
                  <p className="text-sm">{t("door.rev.explain")}</p>
                  <div className="mt-2 grid gap-1 sm:grid-cols-2">
                    {(page.reasons ?? []).map((r) => (
                      <label key={r} className={`flex items-center gap-2 text-sm ${STAFF_TAP}`}>
                        <input type="radio" name={`reason-${e.entryId}`} value={r} checked={reason === r} onChange={() => setReason(r)} />
                        {t(`door.rev.reason.${r}`)}
                      </label>
                    ))}
                  </div>
                  <label className="mt-2 flex flex-col text-xs font-medium text-slate-600">
                    {t(reason === "other" ? "door.rev.noteNeeded" : "door.rev.note")}
                    <input type="text" maxLength={200} value={note} onChange={(ev) => setNote(ev.target.value)} className={`mt-1 ${field}`} />
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy || !reason || (reason === "other" && !note.trim())}
                      className={`min-h-10 ${STAFF_TAP} rounded-md bg-amber-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50`}
                      onClick={() => void reverse(e.entryId!)}
                    >
                      {t("door.rev.confirm")}
                    </button>
                    <button type="button" className={button} onClick={() => setOpen(null)}>
                      {t("c.neverMind")}
                    </button>
                  </div>
                </fieldset>
              )}
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" className={`mt-2 ${button}`} onClick={() => void more()}>
          {t("door.older")}
        </button>
      )}
      <p className="mt-3 text-xs text-slate-600">{t("door.limits")}</p>
    </section>
  );
}
