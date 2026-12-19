"use client";

import { readJson } from "@/lib/read-response";
import { ManagerOnly, useStaffMay } from "./StaffMay";
import { ActivityGlyph } from "@/components/Glyph";
import { ClockField } from "@/components/ClockField";
import { useCallback, useEffect, useRef, useState } from "react";
import { CoachesPanel } from "./CoachesPanel";
import { dayOfWeek, formatHour, isValidDateString } from "@/lib/time";
import { classDates } from "@/lib/class-schedule";
import type { TermToRepeat } from "@/lib/class-terms-to-repeat";
import { MAX_CLASS_WEEKS } from "@/lib/types";
import type { Booking, ClassSession, WaitlistEntry } from "@/lib/types";
import { todayLocal } from "./shared";
import type { ManagedVenue } from "./shared";
import { intlTag, longDate, money } from "@/lib/region";
import type { ClassStatus } from "@/lib/types";
import type { StaffPhrase } from "@/lib/staff-i18n";
import { useUnsaved } from "./unsaved";
import { useStaffT } from "./StaffLanguage";
import { StaffDateWords } from "./StaffDateWords";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { WaitlistJoin, WaitlistQueue } from "./WaitlistJoin";
import { ClassEditor } from "./ClassEditor";
import { ClassDetailsFields, detailsBody, detailsForm } from "./ClassDetailsFields";
import { PRIORITY_DAYS_DEFAULT, PRIORITY_DAYS_MAX } from "@/lib/class-details-shared";
import { ClassMovePanel } from "./ClassMovePanel";
import { ClassMoveRequestsSection, ClassMoveSettings } from "./ClassMoveRequests";
import type { ClassCoachConflict } from "@/lib/class-coaches";
import { formatMinute } from "@/lib/interval";
import { AttendanceReport, LessonSettings, RegisterButton } from "./AttendancePanels";
import { SessionMessagesSection } from "./SessionMessages";
import { useAnnounce } from "./useAnnounce";
import { ScrollRegion } from "@/components/ui/ScrollRegion";
import { useDashboardVenue } from "./place";
import { OutcomeBanner, OutcomeBeside, useOutcome } from "./Outcome";
import { ShareLinks } from "./ShareLinks";

const STATUS: Record<ClassStatus, StaffPhrase> = { scheduled: "cls.status.scheduled", cancelled: "cls.status.cancelled" };
const ONLY: Record<string, StaffPhrase> = { women: "cls.onlyWomen", men: "cls.onlyMen" };

/* ---------------- Classes tab ---------------- */

export function ClassesTab({ venues }: { venues: ManagedVenue[] }) {
  // Scheduling, changing and cancelling classes, and the coaches, are a manager's (lib/roles.ts); the desk sees them and fills them.
  const may = useStaffMay();
  const t = useStaffT();
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const [classes, setClasses] = useState<ClassSession[] | null>(null);
  const [roster, setRoster] = useState<{
    session: ClassSession;
    roster: Booking[];
    waitlist?: WaitlistEntry[];
    /** Make-up places, by booking id: the date of the session each makes up for (lib/class-makeups.ts). */
    makeups?: Record<number, string>;
    /** Places a customer moved into this session, by booking id: the date of the session each left (lib/class-place-moves.ts). */
    moved?: Record<number, string>;
    /** How each place met the class's ages, as declared, by booking id (lib/class-entry.ts). */
    ages?: Record<number, { how: string; declaredAge: number | null; reason: string | null }>;
  } | null>(null);
  const [waiting, setWaiting] = useState<Record<number, number>>({});
  const [editing, setEditing] = useState<ClassSession | null>(null);
  const [moving, setMoving] = useState<ClassSession | null>(null);
  // Front desk may move a class unless a manager turned that off for the venue (lib/class-move-requests.ts); a move asked for is listed until decided.
  const [deskMayMove, setDeskMayMove] = useState(true);
  const [moveRequests, setMoveRequests] = useState(0);
  const isDesk = !may("classMoveDecide");
  // A typed instructor whose name is a coach of the venue (one click links it), and sessions whose coach cannot teach them (lib/class-coaches.ts).
  const [coachMatches, setCoachMatches] = useState<Record<number, { id: number; name: string }>>({});
  const [coachConflicts, setCoachConflicts] = useState<ClassCoachConflict[]>([]);
  // What an action did: in the banner, or beside the schedule form for what the form did (`at` "schedule"; B328).
  const [outcome, setError, setNotice] = useOutcome();
  const notice = outcome.notice;
  useAnnounce(outcome.error);
  const [confirmDialog, ask] = useConfirm();
  // What an action did is said as well as shown (docs/development/design-system.md#announcing).
  useEffect(() => {
    if (notice) announce(notice);
  }, [notice]);
  const [form, setForm] = useState({
    courtId: "",
    name: "",
    instructor: "",
    date: todayLocal(),
    // Minutes of the day: classes start and end on any minute.
    start: 19 * 60,
    end: 20 * 60,
    capacity: "12",
    price: "25",
    weeks: "1",
    termOff: "0",
    who: "anyone",
    // One of the venue's coaches as the instructor; "" is a name typed.
    coachId: "",
    // Other weekdays it runs on as well as its first date's (0 Sunday … 6 Saturday), for a series (lib/class-schedule.ts).
    weekdays: [] as number[],
  });
  // A class named and not yet created: asked about before it is thrown away (./unsaved.tsx).
  useUnsaved(form.name.trim() !== "" || form.instructor.trim() !== "");
  // What the class says about itself (ClassDetailsFields), and, filled by "Repeat for next term", the series it repeats and how many
  // days that series' students go first (lib/class-entry.ts).
  const [details, setDetails] = useState(detailsForm(null));
  const [repeating, setRepeating] = useState<{ seriesCode: string; days: string } | null>(null);
  // Each series running or ended lately, with the term after it filled in (lib/class-schedule.ts `termsToRepeat`).
  const [terms, setTerms] = useState<TermToRepeat[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  // The weekdays the series runs on: the first date's, and any others ticked.
  const firstDay = isValidDateString(form.date) ? dayOfWeek(form.date) : null;
  const runsOn = firstDay === null ? [] : [...new Set([firstDay, ...form.weekdays])];
  const sessions = firstDay === null ? 0 : classDates(form.date, Number(form.weeks), runsOn).length;
  const [venueCoaches, setVenueCoaches] = useState<{ id: number; name: string; sports: string[] }[]>([]);

  const venue = venues.find((v) => v.id === venueId);
  // Only shared facilities can host a class; a single court has one place. The courts left out are named on the form (B337).
  const hostable = (venue?.courts ?? []).filter((c) => c.capacity > 1);
  const notHostable = (venue?.courts ?? []).filter((c) => c.capacity <= 1);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/classes?venueId=${venueId}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cls.loadFailed")));
      setClasses(data.classes);
      setWaiting(data.waiting ?? {});
      setCoachMatches(data.coachMatches ?? {});
      setCoachConflicts(data.coachConflicts ?? []);
      setTerms(Array.isArray(data.terms) ? data.terms : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cls.loadFailed"));
      setClasses(null);
    }
  }, [venueId, t, setError]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isDesk) return;
    let live = true;
    void (async () => {
      const res = await fetch(`/api/admin/class-move-settings?venueId=${venueId}`, { cache: "no-store" }).catch(() => null);
      if (!res?.ok) return;
      const data = (await readJson(res)) as { rules?: { deskMayMove?: boolean } };
      if (live) setDeskMayMove(data.rules?.deskMayMove !== false);
    })();
    return () => {
      live = false;
    };
  }, [venueId, isDesk]);

  // The venue's active coaches, for a class to be taught by one of them (lib/class-coaches.ts).
  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await fetch(`/api/admin/coaches?venueId=${venueId}`, { cache: "no-store" }).catch(() => null);
      if (!res?.ok) return;
      const data = (await readJson(res)) as { coaches: { id: number; name: string; active: boolean; sports: string[] }[] };
      if (live && Array.isArray(data.coaches)) setVenueCoaches(data.coaches.filter((c) => c.active));
    })();
    return () => {
      live = false;
    };
  }, [venueId]);

  async function schedule(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courtId: Number(form.courtId),
          name: form.name,
          instructor: form.instructor,
          ...(form.coachId !== "" ? { coachId: Number(form.coachId) } : {}),
          date: form.date,
          start: form.start,
          end: form.end,
          capacity: Number(form.capacity),
          price: Number(form.price),
          weeks: Number(form.weeks),
          ...(runsOn.length > 1 ? { weekdays: runsOn } : {}),
          termOffPercent: sessions > 1 ? Number(form.termOff) : null,
          who: form.who,
          details: detailsBody(details),
          ...(repeating ? { repeatOf: repeating.seriesCode, priorityDays: Number(repeating.days) } : {}),
        }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cls.scheduleFailed")));
      setNotice(
        data.classes.length > 1
          ? t("cls.scheduledSeries", { n: data.classes.length, code: data.seriesCode })
          : t("cls.scheduledOne", { name: form.name }),
        "schedule"
      );
      setForm({ ...form, name: "", instructor: "", coachId: "", weekdays: [] });
      setDetails(detailsForm(null));
      setRepeating(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cls.scheduleFailed"), "schedule");
    }
  }

  /**
   * "Repeat for next term": the form filled with the term after this one (the same class, instructor, place, price,
   * places, times and weekdays, from the week after it ends), for the manager to check and then schedule. Nothing is
   * made until they do.
   */
  function repeatTerm(term: TermToRepeat) {
    const n = term.next;
    const coach = n.coachId !== null && venueCoaches.some((c) => c.id === n.coachId) ? String(n.coachId) : "";
    setError(null);
    setForm({
      ...form,
      courtId: String(n.courtId),
      name: n.name,
      instructor: n.instructor,
      coachId: coach,
      date: n.date,
      start: n.start,
      end: n.end,
      capacity: String(n.capacity),
      price: String(n.price),
      weeks: String(n.weeks),
      termOff: String(n.termOffPercent ?? 0),
      who: n.who,
      weekdays: n.weekdays,
    });
    setDetails(detailsForm(n.details));
    setRepeating({ seriesCode: term.seriesCode, days: String(PRIORITY_DAYS_DEFAULT) });
    setNotice(t("mgr.cls.repeatFilled", { name: n.name, date: longDate(n.date, t.locale) }), "schedule-filled");
    formRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }

  async function cancelClass(session: ClassSession) {
    const yes = await ask({
      title: t("cls.cancelTitle", { name: session.name, date: longDate(session.date, t.locale) }),
      body: t("cls.cancelBody", { n: session.enrolled }),
      confirmLabel: t("cls.cancelGo"),
      cancelLabel: t("c.neverMind"),
      tone: "danger",
    });
    if (!yes) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/classes/${session.id}`, { method: "DELETE" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cls.cancelFailed")));
      setNotice(t("cls.cancelled", { n: data.released }));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cls.cancelFailed"));
    }
  }

  /** The one-click link: this class's typed instructor is the venue's coach of that name (checked and held as a lesson's coach is). */
  async function linkCoach(session: ClassSession, coach: { id: number; name: string }) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/classes/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coachId: coach.id, ...(session.seriesCode ? { series: true } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("p8c.cls.saveFailed")));
      setNotice(t("clsa.coach.linked"));
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("p8c.cls.saveFailed"));
    }
  }

  async function openRoster(session: ClassSession) {
    setError(null);
    try {
      const res = await fetch(`/api/admin/classes/${session.id}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cls.rosterFailed")));
      setRoster(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cls.rosterFailed"));
    }
  }

  const inputClass =
    "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  // A field's name above it.
  const fieldClass = "flex flex-col gap-1 text-xs font-medium text-slate-500";
  // The sentence around the link-like name, so each language can put it where it reads naturally.
  const [needsBefore, needsAfter] = t("cls.needsShared", { place: "\u0000" }).split("\u0000");
  const headings: (StaffPhrase | null)[] = [
    "cls.col.class",
    "cls.col.instructor",
    "cls.col.where",
    "cls.col.when",
    "cls.col.enrolled",
    "cls.col.waiting",
    "cls.col.price",
    null,
    null,
  ];

  return (
    <div className="space-y-4">
      <label className={fieldClass}>
        {t("q8b.l.venue")}
        <select
          value={venueId}
          onChange={(e) => setVenueId(Number(e.target.value))}
          className={inputClass}
        >
          {venues.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </label>

      <OutcomeBanner outcome={outcome} />
      <ClassMoveRequestsSection venueId={venueId} refresh={moveRequests} onNotice={setNotice} onDecided={() => void load()} />

      {/* Sessions whose coach can no longer teach them as set: the class keeps its instructor until staff change it. */}
      {coachConflicts.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="coach-conflicts">
          <strong>{t("clsa.conf.title", { n: coachConflicts.length })}</strong>
          <ul className="mt-1 space-y-0.5 text-xs">
            {coachConflicts.map((c) => (
              <li key={c.classId}>
                {t("clsa.conf.line", {
                  name: c.name,
                  date: longDate(c.date, t.locale),
                  time: `${formatMinute(c.startMin, t.locale)}–${formatMinute(c.endMin, t.locale)}`,
                  venue: c.venueName,
                  coach: c.coachName,
                  reasons: c.reasons.map((r) => t(`clsa.conf.${r}`)).join(", "),
                })}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs">{t("clsa.conf.help")}</p>
        </div>
      )}

      {classes && classes.length > 0 ? (
        <ScrollRegion label={t("sh.tab.classes")} className="rounded-xl border border-slate-200 bg-white shadow-sm">
          {/* On a phone each class is a card, every column in it with its name, so the places, the waiting and the buttons are
              in sight without scrolling sideways (B336); from sm up, the table. */}
          <table className="w-full text-sm max-sm:block sm:min-w-[820px]" data-testid="classes-table">
            <thead className="max-sm:hidden">
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                {headings.map((h, i) => (
                  <th key={i} className="px-3 py-2 font-semibold">
                    {h ? t(h) : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-sm:block">
              {classes.map((session) => (
                <tr key={session.id} className="border-b border-slate-100 last:border-0 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-1 max-sm:p-3" data-testid={`class-row-${session.id}`}>
                  <td className="px-3 py-2 font-medium max-sm:w-full max-sm:p-0">
                    {session.name}
                    {session.seriesCode && (
                      <span className="ml-1 rounded-full bg-violet-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700">
                        🔁
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 max-sm:p-0">
                    {session.instructor}
                    {session.coachId ? <span className="ml-1" aria-hidden="true">🎓</span> : null}
                    {session.status === "scheduled" && coachMatches[session.id] && may("classChange") && (
                      <button onClick={() => void linkCoach(session, coachMatches[session.id])} className="ml-2 text-xs font-medium text-brand-700 underline">
                        {t("clsa.coach.link", { name: coachMatches[session.id].name })}
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2 max-sm:p-0">
                    <ActivityGlyph sport={session.sport} /> {session.courtName}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 max-sm:p-0">
                    {longDate(session.date, t.locale)} · {formatHour(session.startHour, t.locale)}–{formatHour(session.endHour, t.locale)}
                  </td>
                  <td className="px-3 py-2 max-sm:p-0">
                    <span className="text-xs text-slate-500 sm:hidden">{t("cls.col.enrolled")} </span>
                    <button
                      onClick={() => openRoster(session)}
                      className="font-medium text-brand-700 underline"
                    >
                      {session.enrolled}/{session.capacity}
                    </button>
                  </td>
                  <td className="px-3 py-2 max-sm:p-0">
                    <span className="text-xs text-slate-500 sm:hidden">{t("cls.col.waiting")} </span>
                    {waiting[session.id] ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
                        {waiting[session.id]}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-300">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 max-sm:p-0">
                    {money(session.price)}
                    {session.who !== "anyone" && (
                      <span className="ml-1 text-xs text-fuchsia-700">{ONLY[session.who] ? t(ONLY[session.who]) : session.who}</span>
                    )}
                    {session.priorityEndsOn && session.priorityEndsOn >= todayLocal() && (
                      <span className="ml-1 text-xs text-violet-700" data-testid="priority-badge">{t("cdt.s.priorityBadge", { date: longDate(session.priorityEndsOn, t.locale) })}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 max-sm:p-0">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        session.status === "scheduled"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {STATUS[session.status] ? t(STATUS[session.status]) : session.status}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 max-sm:w-full max-sm:p-0">
                    {session.status === "scheduled" && may("classChange") && (
                      <button
                        onClick={() => {
                          setNotice(null);
                          setEditing(session);
                        }}
                        className="mr-1.5 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-500"
                      >
                        {t("p8c.cls.edit")}
                      </button>
                    )}
                    {session.status === "scheduled" && may("classMove") && (!isDesk || deskMayMove) && (
                      <button
                        onClick={() => {
                          setNotice(null);
                          setMoving(session);
                        }}
                        className="mr-1.5 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-500"
                      >
                        {t("clsa.move.button")}
                      </button>
                    )}
                    {session.status === "scheduled" && may("classCancel") && (
                      <button
                        onClick={() => cancelClass(session)}
                        className="rounded-md border border-red-300 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        {t("c.cancel")}
                      </button>
                    )}
                    {/* The class's own page, where a customer enrols wherever it is in the diary (B337). */}
                    {session.status === "scheduled" && (
                      <div className="mt-1">
                        <ShareLinks
                          path={`/classes?class=${session.id}`}
                          testId={`class-share-${session.id}`}
                          message={(_origin, link) => t("c.shareMessage", { name: session.name, venue: venue?.name ?? "", link })}
                        />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          {t("cls.none")}
        </div>
      )}

      {hostable.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
          {needsBefore}
          <span className="font-medium">{t("cls.courtsRates")}</span>
          {needsAfter}
        </p>
      ) : (
        <ManagerOnly may="classes">
        {terms.length > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-4" aria-label={t("mgr.cls.termsTitle")}>
            <h3 className="text-sm font-semibold text-slate-700">{t("mgr.cls.termsTitle")}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{t("mgr.cls.termsIntro")}</p>
            <ul className="mt-2 space-y-1.5 text-sm">
              {terms.map((term) => (
                <li key={term.seriesCode} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{t("mgr.cls.termLine", { name: term.name, last: longDate(term.lastDate, t.locale) })}</span>
                  <button
                    type="button"
                    onClick={() => repeatTerm(term)}
                    className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-brand-700 hover:border-brand-500"
                  >
                    {t("mgr.cls.repeatTerm")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <form
          ref={formRef}
          id="schedule-class"
          onSubmit={schedule}
          className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-slate-300 bg-white p-4"
        >
          <div className="w-full text-sm font-semibold text-slate-700">{t("cls.scheduleTitle")}</div>
          <OutcomeBeside outcome={outcome} at="schedule-filled" className="w-full" />
          {/* Each field named where it is seen, so a half-filled form can still be read (audit R8 X2-18). */}
          <label className={fieldClass}>
            {t("cls.namePh")}
            <input
              required minLength={2} value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={`w-40 ${inputClass}`}
            />
          </label>
          {venueCoaches.length > 0 && (
            <label className={fieldClass}>
              {t("clsa.coach.label")}
              <select value={form.coachId} onChange={(e) => setForm({ ...form, coachId: e.target.value })} className={inputClass}>
                <option value="">{t("clsa.coach.nameOnly")}</option>
                {venueCoaches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {t("clsa.coach.pick", { name: c.name })}
                  </option>
                ))}
              </select>
            </label>
          )}
          {form.coachId === "" && (
            <label className={fieldClass}>
              {t("cls.col.instructor")}
              <input
                required minLength={2} value={form.instructor}
                onChange={(e) => setForm({ ...form, instructor: e.target.value })}
                className={`w-36 ${inputClass}`}
              />
            </label>
          )}
          <label className={fieldClass}>
            {t("cls.col.where")}
            <select
              required value={form.courtId}
              onChange={(e) => setForm({ ...form, courtId: e.target.value })}
              className={inputClass}
            >
              <option value="">{t("cls.wherePh")}</option>
              {hostable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.capacity})
                </option>
              ))}
            </select>
            {notHostable.length > 0 && (
              <span className="max-w-xs font-normal" data-testid="class-courts-left-out">
                {t.plural("cls.whereLeftOut", notHostable.length, { courts: notHostable.map((c) => c.name).join(", ") })}
              </span>
            )}
          </label>
          <label className={fieldClass}>
            {t("q8b.l.date")}
            <input
              required type="date" value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className={inputClass}
            />
            <StaffDateWords value={form.date} />
          </label>
          <label className={fieldClass}>
            {t("cls.starts")}
            <ClockField label={t("cls.starts")} value={form.start} onChange={(m) => setForm({ ...form, start: m })} className={`w-28 ${inputClass}`} />
          </label>
          <label className={fieldClass}>
            {t("cls.ends")}
            <ClockField label={t("cls.ends")} value={form.end} after={form.start} onChange={(m) => setForm({ ...form, end: m })} className={`w-28 ${inputClass}`} />
          </label>
          <label className={fieldClass}>
            {t("cls.seats")}
            <input
              required type="number" min={1} value={form.capacity}
              onChange={(e) => setForm({ ...form, capacity: e.target.value })}
              className={`w-20 ${inputClass}`}
            />
          </label>
          <label className={fieldClass}>
            {t("cls.pricePer")}
            <input
              required type="number"
              step={0.01} min={0} value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
              className={`w-20 ${inputClass}`}
            />
          </label>
          <label className={fieldClass}>
            {t("cls.whoCan")}
            <select
              value={form.who}
              onChange={(e) => setForm({ ...form, who: e.target.value })}
              className={inputClass}
            >
              <option value="anyone">{t("cls.anyone")}</option>
              <option value="women">{t("cls.womenOnly")}</option>
              <option value="men">{t("cls.menOnly")}</option>
            </select>
          </label>
          <label className={fieldClass}>
            {t("cls.repeat")}
            <select
              value={form.weeks}
              onChange={(e) => setForm({ ...form, weeks: e.target.value })}
              className={inputClass}
            >
              {Array.from({ length: MAX_CLASS_WEEKS }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  {w === 1 ? t("cls.once") : t("cls.nWeeks", { n: w })}
                </option>
              ))}
            </select>
          </label>
          {Number(form.weeks) > 1 && firstDay !== null && (
            <fieldset className="flex flex-col gap-1 text-xs font-medium text-slate-500">
              <legend>{t("mgr.cls.weekdays")}</legend>
              <span className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <label key={d} className="flex items-center gap-1 rounded-md border border-slate-300 px-1.5 py-1 text-slate-700">
                    <input
                      type="checkbox"
                      checked={runsOn.includes(d)}
                      // The first date's own weekday is always one of them.
                      disabled={d === firstDay}
                      onChange={(e) =>
                        setForm({ ...form, weekdays: e.target.checked ? [...form.weekdays, d] : form.weekdays.filter((w) => w !== d) })
                      }
                    />
                    {new Date(Date.UTC(2024, 0, d === 0 ? 7 : d)).toLocaleDateString(intlTag(t.locale), { weekday: "short", timeZone: "UTC" })}
                  </label>
                ))}
              </span>
              <span className="font-normal">{t.plural("mgr.cls.sessions", sessions)}</span>
            </fieldset>
          )}
          {Number(form.weeks) > 1 && (
            <label className={fieldClass} title={t("cls.termOffTitle")}>
              {t("q8b.l.termOff")}
              <select
                value={form.termOff}
                onChange={(e) => setForm({ ...form, termOff: e.target.value })}
                className={inputClass}
              >
                {[0, 5, 10, 15, 20, 25, 30].map((p) => (
                  <option key={p} value={p}>
                    {p === 0 ? t("cls.noTermDiscount") : t("cls.termOff", { p })}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="w-full max-w-md">
            <ClassDetailsFields value={details} onChange={setDetails} />
          </div>
          {/* Repeating a term: its students go first for a few days, each told once by email (lib/class-entry.ts). */}
          {repeating && (
            <label className={`${fieldClass} w-full max-w-md`}>
              {t("cdt.s.priorityDays")}
              <input
                type="number"
                min={0}
                max={PRIORITY_DAYS_MAX}
                step={1}
                value={repeating.days}
                onChange={(e) => setRepeating({ ...repeating, days: e.target.value })}
                className={`w-20 ${inputClass}`}
                data-testid="priority-days"
              />
              <span className="font-normal">{t("cdt.s.priorityHint", { code: repeating.seriesCode })}</span>
            </label>
          )}
          <button
            type="submit"
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {t("cls.schedule")}
          </button>
          <OutcomeBeside outcome={outcome} at="schedule" className="w-full" />
        </form>
        </ManagerOnly>
      )}

      {roster && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4">
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-bold">{roster.session.name}</h3>
            <p className="mt-1 text-sm text-slate-600">
              {t("cls.sessionWhen", {
                date: longDate(roster.session.date, t.locale),
                start: formatHour(roster.session.startHour, t.locale),
                end: formatHour(roster.session.endHour, t.locale),
                instructor: roster.session.instructor,
              })}
            </p>
            {/* Who waits, and who put them there; an entry the venue made can be taken off (WaitlistJoin.tsx). */}
            {venue && roster.waitlist && (
              <WaitlistQueue venueId={venue.id} entries={roster.waitlist} onChange={() => void openRoster(roster.session)} />
            )}
            {/* A full class: a caller at the counter joins its queue. */}
            {venue && roster.session.status === "scheduled" && roster.session.enrolled >= roster.session.capacity && (
              <WaitlistJoin
                key={roster.session.id}
                venueId={venue.id}
                target={{ classId: roster.session.id, who: roster.session.who, ageMin: roster.session.ageMin, ageMax: roster.session.ageMax }}
                label={roster.session.name}
                onDone={() => void openRoster(roster.session)}
              />
            )}
            {roster.roster.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">{t("cls.nobody")}</p>
            ) : (
              <ul className="mt-4 space-y-1.5 text-sm">
                {roster.roster.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3">
                    <span className={b.status === "cancelled" ? "text-slate-500 line-through" : ""}>
                      {/* The person taking the place, where it is somebody the customer booked for. */}
                      {b.participantName ? t("apr.child.bookedFor", { name: b.participantName, adult: b.name }) : b.name}
                      <span className="ml-2 text-xs text-slate-500">{b.phone}</span>
                      {roster.makeups?.[b.id] && (
                        <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800" data-testid="makeup-place">
                          {t("clsb.s.makeupFor", { date: roster.makeups[b.id] })}
                        </span>
                      )}
                      {roster.ages?.[b.id] && (
                        <span className="ml-2 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-800" data-testid="age-check">
                          {roster.ages[b.id].how === "staff_override"
                            ? t("cdt.s.ageOverride", { reason: roster.ages[b.id].reason ?? "" })
                            : roster.ages[b.id].declaredAge !== null
                              ? t("cdt.s.declaredAge", { age: roster.ages[b.id].declaredAge ?? "" })
                              : t("cdt.s.confirmedAge")}
                        </span>
                      )}
                      {roster.moved?.[b.id] && (
                        <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800" data-testid="moved-place">
                          {t("clsb.s.movedFrom", { date: roster.moved[b.id] })}
                        </span>
                      )}
                    </span>
                    {b.status === "confirmed" && b.checkedInAt && b.checkInSource && !b.checkInConfirmed ? (
                      // The customer's own check-in is no proof of presence: one tap confirms it as attendance (ADR 0058).
                      <button
                        type="button"
                        title={t("fx9.bk.confirmTitle")}
                        onClick={async () => {
                          const res = await fetch("/api/admin/check-in", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ code: b.code }),
                          });
                          if (res.ok) await openRoster(roster.session);
                          else setError(t.err(await readJson(res), t("bk.checkInFailed")));
                        }}
                        className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 hover:bg-amber-200"
                      >
                        {t("fx9.cls.selfUnconfirmed")}
                      </button>
                    ) : (
                      b.status === "confirmed" && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            b.checkedInAt
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {b.checkedInAt ? t("cls.checkedIn") : t("cls.expected")}
                        </span>
                      )
                    )}
                  </li>
                ))}
              </ul>
            )}
            {/* The register of this session: marked from its day, never before by the desk (lib/attendance.ts). */}
            <div className="mt-3">
              <RegisterButton kind="class" id={roster.session.id} />
            </div>
            {/* A message to everyone booked on this session: from a week before it until a day after, three at most (lib/session-messages.ts). */}
            <SessionMessagesSection key={`msg-${roster.session.id}`} kind="class" id={roster.session.id} />
            <ManagerOnly may="attendanceReport">
              {venue && <AttendanceReport venueId={venue.id} classId={roster.session.id} seriesCode={roster.session.seriesCode} />}
            </ManagerOnly>
            <button
              onClick={() => setRoster(null)}
              className="mt-5 w-full rounded-lg bg-brand-600 py-2 font-semibold text-white hover:bg-brand-700"
            >
              {t("c.close")}
            </button>
          </div>
        </div>
      )}
      {editing && (
        <ClassEditor
          key={editing.id}
          session={editing}
          onClose={() => setEditing(null)}
          onDone={(said) => {
            setEditing(null);
            setNotice(said);
            void load();
          }}
        />
      )}
      {moving && (
        <ClassMovePanel
          key={moving.id}
          session={moving}
          courts={hostable.map((c) => ({ id: c.id, name: c.name, capacity: c.capacity }))}
          onClose={() => setMoving(null)}
          onDone={(said) => {
            setMoving(null);
            setNotice(said);
            setMoveRequests((n) => n + 1);
            void load();
          }}
        />
      )}
      {venue && (
        <ManagerOnly may="lessonSettings">
          <LessonSettings key={venue.id} venueId={venue.id} />
        </ManagerOnly>
      )}
      {venue && (
        <ManagerOnly may="classMoveSettings" note={false}>
          <ClassMoveSettings key={venue.id} venueId={venue.id} />
        </ManagerOnly>
      )}
      {venue && (
        <ManagerOnly may="coaches">
          {/* Where the guide's coaches steps land (lib/guide/steps.ts). */}
          <div id="coaches" className="scroll-mt-4">
            <CoachesPanel key={venue.id} venue={venue} />
          </div>
        </ManagerOnly>
      )}
      {confirmDialog}
    </div>
  );
}
