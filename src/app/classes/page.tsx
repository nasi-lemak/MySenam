"use client";

import { readJson } from "@/lib/read-response";
import { useManagedPeople, useStartingWho, WhoTakesPart, whoBody } from "@/components/WhoTakesPart";
import { explainGuard } from "@/components/ManagedPeople";
import { ActivityGlyph } from "@/components/Glyph";
import { accountDetour } from "@/lib/phone-detour";
import WaiverTick from "@/components/WaiverTick";
import { useCallback, useEffect, useState } from "react";
import { readListStart } from "@/lib/list-start";
import AddonPicker, { pickedList, pickedTotal, type OfferedAddon, type Picked } from "@/components/AddonPicker";
import { forgetGuest, rememberedGuest, rememberGuest } from "@/lib/guest-memory";
import { rememberBooking } from "@/lib/device-bookings";
import BookingAs, { accountGives } from "@/components/BookingAs";
import ChatLink from "@/components/ChatLink";
import ClassIncluded from "@/components/ClassIncluded";
import PayOnline from "@/components/PayOnline";
import Dialog from "@/components/Dialog";
import WaitlistLeaveLink from "@/components/WaitlistLeaveLink";
import { addDays, formatHour, todayISO } from "@/lib/time";
import { formatMinute } from "@/lib/interval";
import { WhatsAppShare } from "@/components/WhatsAppShare";
import { downloadIcs, googleCalendarUrl, type BookingShareInfo } from "@/lib/booking-links";
import Link from "next/link";
import { ClassSession, Sport } from "@/lib/types";
import { NearPicker, type NearChoice } from "@/components/NearPicker";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { sportLabel } from "@/lib/i18n";
import type { T } from "@/lib/i18n";
import { localTimeOf, money, shortDate } from "@/lib/region";
import { EmptyState } from "@/components/EmptyState";
import { DateStrip } from "@/components/DateStrip";
import { agesWords, ClassFacts } from "@/components/ClassFacts";
import { CLASS_AGE_MAX, hasAgeRange } from "@/lib/class-details-shared";
import type { Level } from "@/lib/games";
import { DateWords } from "@/components/DateWords";

function dateLabel(t: T, date: string): string {
  return shortDate(date, t.locale, true);
}

/**
 * Classes to join, the next two weeks across every venue (ADR 0082): by
 * activity, day, area or distance. The choices offered are only those that
 * lead to a class, each with how many, from the same answer as the list.
 */
export default function ClassesPage() {
  const t = useT();
  const today = todayISO();
  const dates = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const [sport, setSport] = useState<Sport | "">("");
  const [date, setDate] = useState("");
  const [area, setArea] = useState("");
  const [near, setNear] = useState<NearChoice | null>(null);
  // What a class says about itself (lib/class-details-shared.ts): a level (that level or all levels) and an age it suits.
  const [level, setLevel] = useState<Level | "">("");
  const [age, setAge] = useState("");
  const [levels, setLevels] = useState<{ level: Level; count: number }[]>([]);
  const [ageRanged, setAgeRanged] = useState(false);
  const [sports, setSports] = useState<{ sport: Sport; count: number }[]>([]);
  const [areas, setAreas] = useState<{ area: string; count: number }[]>([]);
  const [listYourClasses, setListYourClasses] = useState(false);
  const [days, setDays] = useState<Record<string, number> | null>(null);
  const [classes, setClasses] = useState<ClassSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState<ClassSession | null>(null);
  // The address may start the choice — `?sport=yoga&date=2026-11-21`, as court search links here — read once before the first load.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const start = readListStart(q, 14);
    if (start.sport) setSport(start.sport as Sport);
    if (start.date) setDate(start.date);
    if (start.level) setLevel(start.level);
    // A place, as the front page hands a search over (ADR 0096).
    if (start.near) setNear(start.near);
    const a = q.get("age");
    if (a && /^\d{1,2}$/.test(a)) setAge(a);
    // One class, from a link to it (the next term's email): opened to enrol, wherever it is in the diary.
    const one = q.get("class");
    if (one && /^\d{1,10}$/.test(one))
      void fetch(`/api/classes?class=${one}`, { cache: "no-store" })
        .then((r) => readJson(r))
        .then((d) => {
          const found = (d?.classes ?? [])[0] as ClassSession | undefined;
          if (found) setEnrolling(found);
        })
        .catch(() => {});
    setReady(true);
  }, []);

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (sport) params.set("sport", sport);
    if (date) params.set("date", date);
    if (near) {
      params.set("near", `${near.lat.toFixed(5)},${near.lng.toFixed(5)}`);
      params.set("km", String(near.km));
    } else if (area) params.set("area", area);
    if (level) params.set("level", level);
    const ageN = age.trim() === "" ? null : Number(age);
    if (ageN !== null && Number.isInteger(ageN) && ageN >= 0 && ageN <= CLASS_AGE_MAX) params.set("age", String(ageN));
    try {
      const res = await fetch(`/api/classes${params.size ? `?${params}` : ""}`, {
        cache: "no-store",
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("classes.loadFailed"));
      setClasses(data.classes);
      setSports(data.sports ?? []);
      setAreas(data.areas ?? []);
      setListYourClasses(data.listYourClasses === true);
      setDays(data.days ?? null);
      setLevels(data.levels ?? []);
      setAgeRanged(data.ageRanged === true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("classes.loadFailed"));
      setClasses(null);
    }
  }, [sport, date, area, near, level, age, t]);

  const filtered = sport !== "" || date !== "" || area !== "" || near !== null || level !== "" || age !== "";
  const showEverything = () => {
    setSport("");
    setDate("");
    setArea("");
    setNear(null);
    setLevel("");
    setAge("");
  };
  // The level chosen stays on offer to be let go of, even where it has none now.
  const levelChips = level && !levels.some((l) => l.level === level) ? [...levels, { level, count: 0 }] : levels;
  // The sport chosen stays on offer to be let go of, even where it has none now.
  const sportChips = sport && !sports.some((s) => s.sport === sport) ? [...sports, { sport, count: 0 }] : sports;
  const chip = (on: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition ${
      on ? "bg-brand-600 text-white shadow" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand-400"
    }`;

  useEffect(() => {
    if (ready) load();
  }, [load, ready]);

  // Classes read best grouped by the day they fall on.
  const byDate = new Map<string, ClassSession[]>();
  for (const session of classes ?? []) {
    byDate.set(session.date, [...(byDate.get(session.date) ?? []), session]);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("classes.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {t("classes.intro")}
        </p>
      </div>

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("quick.sport")}>
          <button onClick={() => setSport("")} aria-pressed={sport === ""} className={chip(sport === "")}>
            {t("classes.all")}
          </button>
          {sportChips.map(({ sport: s, count }) => (
            <button key={s} onClick={() => setSport(s)} aria-pressed={s === sport} className={chip(s === sport)} data-testid={`class-sport-${s}`}>
              <ActivityGlyph sport={s} /> {sportLabel(t, s)} <span className="opacity-70">{count}</span>
            </button>
          ))}
        </div>
        <DateStrip dates={dates} value={date} onChange={setDate} label={t("quick.when")} anyLabel={t("games.anyDay")} counts={days} today={today} />
        {!near && areas.length > 1 && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setArea("")} aria-pressed={area === ""} className={chip(area === "")}>
              {t("home.allAreas")}
            </button>
            {areas.map((a) => (
              <button key={a.area} onClick={() => setArea(a.area)} aria-pressed={area === a.area} className={chip(area === a.area)}>
                {a.area} <span className="opacity-70">{a.count}</span>
              </button>
            ))}
          </div>
        )}
        <NearPicker value={near} onChange={setNear} />
        {/* A level, and an age a class suits, offered only where some class says one (ADR 0082). */}
        {levelChips.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("cdt.filter.level")} data-testid="class-levels">
            <button onClick={() => setLevel("")} aria-pressed={level === ""} className={chip(level === "")}>
              {t("cdt.filter.anyLevel")}
            </button>
            {levelChips.map(({ level: l, count }) => (
              <button key={l} onClick={() => setLevel(l)} aria-pressed={l === level} className={chip(l === level)} data-testid={`class-level-${l}`}>
                {t(`games.level.${l}`)} <span className="opacity-70">{count}</span>
              </button>
            ))}
          </div>
        )}
        {(ageRanged || age !== "") && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            {t("cdt.filter.age")}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={CLASS_AGE_MAX}
              value={age}
              placeholder={t("cdt.filter.agePh")}
              onChange={(e) => setAge(e.target.value)}
              className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
              data-testid="class-age"
            />
          </label>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {classes === null ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          {t("classes.loading")}
        </div>
      ) : classes.length === 0 ? (
        <EmptyState
          title={sport ? t("classes.noneFor", { sport: sportLabel(t, sport).toLowerCase() }) : t("classes.none")}
          sport={sport || undefined}
          glyph="category/studio"
          body={!filtered && listYourClasses ? t("classes.hostBody") : undefined}
          actions={
            filtered
              ? [
                  { label: t("classes.seeAll"), onClick: showEverything },
                  { label: t("acct.bookOne"), href: sport ? `/search?sport=${encodeURIComponent(sport)}` : "/search" },
                ]
              : [
                  { label: t("acct.bookOne"), href: "/search" },
                  { label: t("games.title"), href: "/games" },
                  ...(listYourClasses ? [{ label: t("classes.hostAction"), href: "/list-your-venue" }] : []),
                ]
          }
        />
      ) : (
        <div className="space-y-6">
          {[...byDate.entries()].map(([date, sessions]) => (
            <section key={date}>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                {dateLabel(t, date)}
              </h2>
              <ul className="mt-2 space-y-2">
                {sessions.map((session) => {
                  const left = session.capacity - session.enrolled;
                  return (
                    <li
                      key={session.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex sm:items-center sm:gap-3"
                      data-testid="class-card"
                    >
                      {/* On a phone the time sits in a narrow column beside the class, and the price and Enrol share the
                          foot of the card, the button at the right; from the small breakpoint all four are one row. */}
                      <div className="flex gap-3 sm:contents">
                      <div className="w-20 shrink-0 font-semibold text-brand-700 sm:w-28">
                        {formatHour(session.startHour, t.locale)}
                        <div className="text-xs font-normal text-slate-500">
                          {t("classes.to", { time: formatHour(session.endHour, t.locale) })}
                        </div>
                      </div>
                      <div className="min-w-0 flex-1 sm:min-w-[12rem]">
                        <div className="font-medium">
                          <ActivityGlyph sport={session.sport} /> {session.name}
                          {session.who !== "anyone" && (
                            <span className="ml-2 rounded-full bg-fuchsia-50 px-2 py-0.5 text-xs font-medium text-fuchsia-800">
                              {t(`who.badge.${session.who}`)}
                            </span>
                          )}
                        </div>
                        <div className="text-sm text-slate-500">
                          {t("classes.with", {
                            instructor: session.instructor,
                            venue: session.venueName,
                            area: session.venueArea,
                          })}
                          {session.distanceKm !== undefined && ` · ${t("near.away", { km: session.distanceKm })}`}
                        </div>
                        <ClassFacts t={t} session={session} today={today} />
                      </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3 sm:mt-0 sm:justify-end sm:border-0 sm:pt-0">
                      <div className="text-sm sm:text-right">
                        <div className="font-bold">{session.price === 0 ? t("price.free") : `${money(session.price)}`}</div>
                        <div className={left === 0 ? "text-xs text-red-600" : "text-xs text-slate-500"}>
                          {left === 0
                            ? t("classes.full")
                            : t("classes.left", { left, capacity: session.capacity })}
                        </div>
                      </div>
                      <button
                        onClick={() => setEnrolling(session)}
                        className={`min-h-11 rounded-lg px-5 py-2 text-sm font-semibold transition sm:min-h-0 sm:px-4 ${
                          left === 0
                            ? "border border-brand-600 text-brand-700 hover:bg-brand-50"
                            : "bg-brand-600 text-white hover:bg-brand-700"
                        }`}
                      >
                        {left === 0 ? t("classes.joinWaitlist") : t("classes.enrol")}
                      </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {enrolling && (
        <EnrolModal
          t={t}
          session={enrolling}
          onClose={() => setEnrolling(null)}
          onDone={() => {
            setEnrolling(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function EnrolModal({
  t,
  session,
  onClose,
  onDone,
}: {
  t: T;
  session: ClassSession;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  // Still to pay, where the venue takes payment online: the codes, the amount, and the first one's signed link (lib/booking-access.ts).
  const [toPay, setToPay] = useState<{ codes: string[]; amount: number; link: string } | null>(null);
  // Held until paid, at a venue that asks for payment online to hold (lib/holds.ts): until when, in the venue's time.
  const [held, setHeld] = useState<{ until: string; timeZone?: string } | null>(null);
  const [queued, setQueued] = useState<number | null>(null);
  // The private link that takes this entry off the list again (lib/store.ts leaveWaitlistByToken).
  const [leaveToken, setLeaveToken] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [confirmWho, setConfirmWho] = useState(false);
  // Who takes the places: the adult, and people they manage, each a place of their own (lib/participant-bookings.ts).
  const people = useManagedPeople(signedIn);
  const { forIds, meToo, choose: chooseWho } = useStartingWho(people);
  // An account managing people ticks who takes part; with nobody ticked there is no price, and "tick at least
  // one" waits for an attempt to enrol.
  const nobody = people.length > 0 && forIds.length === 0 && !meToo;
  const [triedNobody, setTriedNobody] = useState(false);
  // A class with an age range (lib/class-entry.ts): each person's declared date of birth ("self" or a person's id), or the adult's
  // word that they are within the ages; at the counter, staff's reason for enrolling outside them, offered once a refusal says so.
  const ranged = hasAgeRange(session);
  const [birthDates, setBirthDates] = useState<Record<string, string>>({});
  const [inRange, setInRange] = useState(false);
  const [mayOverride, setMayOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  // A manager at the counter, during a next term's window: a reason to enrol somebody from outside its last term.
  const [mayPass, setMayPass] = useState(false);
  const [passReason, setPassReason] = useState("");
  // The venue's waiver, where it has one (lib/waivers.ts).
  const [agreeWaiver, setAgreeWaiver] = useState(false);
  const [remembered, setRemembered] = useState<string | null>(null);
  // Whether the account gives a name and a phone, to enrol as (components/BookingAs.tsx); null while asked.
  const [known, setKnown] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<Picked>({});
  const [offered, setOffered] = useState<OfferedAddon[]>([]);
  const [extrasNote, setExtrasNote] = useState<string | null>(null);
  const [chat, setChat] = useState<string | null>(null);
  // The booking's own signed link on My Booking (lib/booking-access.ts), and the venue's time zone, once enrolled.
  const [mine, setMine] = useState<{ code: string; link: string | null; timeZone?: string } | null>(null);
  const isFull = session.enrolled >= session.capacity;
  // A weekly class can be joined for every session left at once (lib/store.ts `enrolInTerm`).
  const [term, setTerm] = useState<{ sessions: number; total: number; offPercent: number } | null>(null);
  const [wholeTerm, setWholeTerm] = useState(false);
  const [termNote, setTermNote] = useState<string | null>(null);
  // Each person takes a place of their own at the class's price (lib/store.ts enrolPeopleOnce), the extras once.
  const places = forIds.length > 0 ? forIds.length + (meToo ? 1 : 0) : 1;
  // Places a membership includes cost nothing (lib/class-allowances.ts); a whole term is at the term's price.
  const [free, setFree] = useState(0);
  const paying = wholeTerm && term ? places : Math.max(0, places - free);
  const each = wholeTerm && term ? term.total : session.price;
  const total = Math.round((each * paying + (wholeTerm && term ? 0 : pickedTotal(offered, picked))) * 100) / 100;
  useEffect(() => {
    if (!session.seriesCode || isFull) return;
    fetch(`/api/classes/term?classId=${session.id}`, { cache: "no-store" })
      .then((r) => readJson(r))
      .then((d) => setTerm(d.term ?? null))
      .catch(() => {});
  }, [session.id, session.seriesCode, isFull]);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => readJson(res))
      .then((data) => {
        if (!data.user) {
          setKnown(false);
          const guest = rememberedGuest();
          if (guest) {
            setName((v) => v || guest.name);
            setPhone((v) => v || guest.phone);
            setEmail((v) => v || guest.email);
            setRemembered(guest.name);
          }
          return;
        }
        setSignedIn(true);
        setName((v) => v || data.user.name);
        setPhone((v) => v || data.user.phone);
        setEmail((v) => v || data.user.email);
        setKnown(accountGives(data.user));
      })
      .catch(() => setKnown(false));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (nobody) {
      setTriedNobody(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(isFull ? "/api/waitlist" : "/api/classes/enrol", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: session.id,
          name,
          phone,
          email,
          confirmWho,
          ...whoBody(forIds, meToo),
          ...(agreeWaiver ? { agreeWaiver: true } : {}),
          ...(ranged ? { birthDates, ...(inRange ? { ageInRange: true } : {}) } : {}),
          ...(ranged && mayOverride && overrideReason.trim() ? { ageOverrideReason: overrideReason.trim() } : {}),
          ...(mayPass && passReason.trim() ? { priorityOverrideReason: passReason.trim() } : {}),
          ...(isFull ? {} : wholeTerm ? { term: true } : { addons: pickedList(picked) }),
        }),
      });
      const data = await readJson(res);
      if (!res.ok && accountDetour(data)) return;
      if (!res.ok && typeof data?.code === "string" && (data.code.startsWith("GUARD_") || data.code.startsWith("PBK_"))) throw new Error(explainGuard(t, data));
      // Staff at the counter may enrol outside the ages, with a reason (the server says so only to them).
      if (!res.ok && data?.ageOverridable === true) setMayOverride(true);
      if (!res.ok && data?.priorityOverridable === true) setMayPass(true);
      if (!res.ok)
        throw new Error(
          translateError(t, data) || (isFull ? t("classes.joinFailed") : t("classes.enrolFailed"))
        );
      if (!signedIn) rememberGuest({ name, phone, email });
      const first = (data.bookings ?? [data.booking])[0] as { code?: string } | undefined;
      // A guest's place, listed on My Booking on this device by its own link (lib/device-bookings.ts).
      if (!signedIn && !isFull && typeof first?.code === "string" && typeof data.link === "string")
        rememberBooking({ code: first.code, date: session.date, link: `/my-booking?code=${encodeURIComponent(first.code)}&t=${encodeURIComponent(data.link)}`, venue: session.venueName });
      if (!isFull && typeof first?.code === "string")
        setMine({
          code: first.code,
          link: typeof data.link === "string" ? data.link : null,
          ...(typeof data.timeZone === "string" ? { timeZone: data.timeZone } : {}),
        });
      if (!isFull && typeof data.holdUntil === "string")
        setHeld({ until: data.holdUntil, ...(typeof data.timeZone === "string" ? { timeZone: data.timeZone } : {}) });
      if (!isFull && data.payOnline && typeof data.link === "string") {
        const unpaid = ((data.bookings ?? [data.booking]) as { code: string; totalPrice: number; paymentStatus: string; sharesPaid?: number }[]).filter(
          (b) => b.paymentStatus === "unpaid" && b.totalPrice > 0
        );
        const amount = Math.round(unpaid.reduce((sum, b) => sum + b.totalPrice - (b.sharesPaid ?? 0), 0) * 100) / 100;
        if (unpaid.length > 0 && amount > 0) setToPay({ codes: unpaid.map((b) => b.code), amount, link: data.link });
      }
      if (isFull) {
        setQueued(data.position);
        setLeaveToken(typeof data.leaveToken === "string" ? data.leaveToken : null);
      } else if (wholeTerm) {
        setCode(data.seriesCode);
        setTermNote(
          [
            t("classes.termEnrolled", { n: data.bookings.length, code: data.seriesCode }),
            ...(data.skipped?.length ? [t("classes.termSkipped", { dates: (data.skipped as { date: string }[]).map((x) => x.date).join(", ") })] : []),
          ].join(" ")
        );
      } else {
        setCode(data.booking.code);
        setChat(data.chatNumber ?? null);
        if (data.addonError) setExtrasNote(t("done.addonRejected", { reason: translateError(t, data.addonError) }));
        else if (data.addons?.length)
          setExtrasNote(
            `${t("done.extras")}: ${(data.addons as { name: string; quantity: number }[]).map((a) => `${a.quantity} × ${a.name}`).join(", ")} · ${t("done.total")} ${money(data.booking.totalPrice)}`
          );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.failed"));
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <Dialog labelledBy="class-dialog-title" describedBy={code ? "class-dialog-code" : undefined} onClose={queued !== null || code ? onDone : onClose}>
        {queued !== null ? (
          <div className="text-center">
            <div className="text-4xl" aria-hidden="true">⏳</div>
            <h2 id="class-dialog-title" className="mt-2 text-xl font-bold">{t("classes.queuedTitle")}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("classes.queuedBody", { position: queued, name: session.name })}
            </p>
            <p className="mt-3 text-xs text-slate-500">
              {t("classes.queuedNote")}
            </p>
            {leaveToken && <WaitlistLeaveLink t={t} token={leaveToken} />}
            <button
              onClick={onDone}
              className="mt-5 w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700"
            >
              {t("done.close")}
            </button>
          </div>
        ) : code ? (
          <div className="text-center">
            <div className="text-4xl" aria-hidden="true">{held ? "⏳" : "✅"}</div>
            <h2 id="class-dialog-title" className="mt-2 text-xl font-bold">{held ? t("hold.title") : t("classes.enrolledTitle")}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("classes.enrolledWith", {
                name: session.name,
                instructor: session.instructor,
              })}
            </p>
            {held && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900" data-testid="hold-notice">
                {t("hold.body", { time: localTimeOf(held.until, held.timeZone, t.locale) })}
              </p>
            )}
            {/* When and where, so the confirmation is enough to turn up by. */}
            <p className="mt-1 text-sm font-medium text-slate-800" data-testid="class-when">
              {t("cfx.classWhen", {
                date: dateLabel(t, session.date),
                from: formatMinute(session.startMin, t.locale),
                to: formatMinute(session.endMin, t.locale),
                venue: session.venueName,
              })}
            </p>
            <div id="class-dialog-code" className="mt-4 rounded-xl bg-brand-50 py-3 text-2xl font-bold tracking-widest text-brand-700">
              {code}
            </div>
            {extrasNote && <p className="mt-2 text-xs text-slate-600">{extrasNote}</p>}
            {termNote && <p className="mt-2 text-xs text-slate-600">{termNote}</p>}
            <ChatLink t={t} number={chat} code={code} />
            {/* Pay now online, as a court booking's confirmation offers it (the counter still takes it otherwise). */}
            {toPay && <PayOnline codes={toPay.codes} link={toPay.link} amount={toPay.amount} held={held !== null} />}
            {!held && (
              <p className="mt-2 text-xs text-slate-500">
                {t("classes.enrolledNote")}
              </p>
            )}
            <ClassCalendar t={t} session={session} code={code} timeZone={mine?.timeZone} total={total} />
            {/* For a friend to come too: the class and where to find it, never who the place is for. */}
            <p className="mt-3">
              <WhatsAppShare
                testId="class-share"
                label={t("share.whatsapp")}
                text={t("classes.shareText", {
                  name: session.name,
                  date: dateLabel(t, session.date),
                  from: formatMinute(session.startMin, t.locale),
                  to: formatMinute(session.endMin, t.locale),
                  venue: session.venueName,
                  link: `${window.location.origin}/classes?sport=${encodeURIComponent(session.sport)}&date=${session.date}`,
                })}
              />
            </p>
            <Link
              href={mine?.link ? `/my-booking?code=${encodeURIComponent(mine.code)}&t=${encodeURIComponent(mine.link)}` : "/my-booking"}
              className="mt-3 block text-sm font-medium text-brand-700 underline"
            >
              {t("cfx.viewBooking")}
            </Link>
            <button
              onClick={onDone}
              className="mt-5 w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700"
            >
              {t("done.close")}
            </button>
          </div>
        ) : (
          <>
            <h2 id="class-dialog-title" className="text-lg font-bold">{session.name}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("classes.summary", {
                from: formatHour(session.startHour, t.locale),
                to: formatHour(session.endHour, t.locale),
                instructor: session.instructor,
                price: session.price,
              })}
            </p>
            <ClassFacts t={t} session={session} full today={todayISO()} />
            {isFull && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {t("classes.fullNote")}
              </p>
            )}
            <form onSubmit={submit} className="mt-4 space-y-3">
              {remembered && (
                <button
                  type="button"
                  onClick={() => {
                    forgetGuest();
                    setRemembered(null);
                    setName("");
                    setPhone("");
                    setEmail("");
                  }}
                  className="text-xs text-slate-500 underline"
                >
                  {t("guest.notYou", { name: remembered })}
                </button>
              )}
              <BookingAs t={t} known={known} name={name} phone={phone} email={email} className="space-y-3">
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.name")}
                  <input required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} data-autofocus />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.phone")}
                  <input required type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("auth.phonePlaceholder")} className={inputClass} />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.emailOptional")}
                  <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
                </label>
              </BookingAs>
              <WhoTakesPart
                t={t}
                people={people}
                ids={forIds}
                meToo={meToo}
                onChange={chooseWho}
                tried={triedNobody}
              />
              {!isFull && <ClassIncluded t={t} classId={session.id} phone={phone} signedIn={signedIn} ids={forIds} meToo={meToo} onFree={setFree} />}
              {paying > 1 && (
                <p className="text-sm font-medium text-slate-700" data-testid="class-places-total">
                  {t("classes.placesTotal", { n: paying, each: each.toFixed(2), total: (each * paying).toFixed(2) })}
                </p>
              )}
              {/* Shown unless everybody this enrolment is for has agreed already (ADR 0085). */}
              <WaiverTick
                venueId={session.venueId}
                venueName={session.venueName}
                checked={agreeWaiver}
                onChange={setAgreeWaiver}
                self={meToo || forIds.length === 0}
                people={forIds}
              />
              {/* The class's ages, as each person declares them: a date of birth for each person managed, the adult's or their word. */}
              {ranged && (
                <div className="space-y-2 rounded-lg bg-sky-50 p-3 text-sm text-sky-950" data-testid="class-ages-asked">
                  <p className="text-xs">{t("cdt.ages.forClass", { ages: agesWords(t, session) ?? "", date: dateLabel(t, session.date) })}</p>
                  {forIds.map((id) => (
                    <label key={id} className="block text-sm font-medium">
                      {t("fin5.tour.birthDateOf", { name: people.find((p) => p.id === id)?.displayName ?? "" })}
                      <input
                        type="date"
                        required
                        max={session.date}
                        value={birthDates[String(id)] ?? ""}
                        onChange={(e) => setBirthDates({ ...birthDates, [String(id)]: e.target.value })}
                        className={inputClass}
                      />
                      <DateWords value={birthDates[String(id)] ?? ""} weekday={false} />
                    </label>
                  ))}
                  {(meToo || forIds.length === 0) && (
                    <>
                      <label className="block text-sm font-medium">
                        {t("cdt.ages.selfBirth")}
                        <input
                          type="date"
                          max={session.date}
                          value={birthDates.self ?? ""}
                          onChange={(e) => setBirthDates({ ...birthDates, self: e.target.value })}
                          className={inputClass}
                          data-testid="self-birth-date"
                        />
                        <DateWords value={birthDates.self ?? ""} weekday={false} />
                      </label>
                      {!birthDates.self && (
                        <label className="flex items-start gap-2">
                          <input type="checkbox" required checked={inRange} onChange={(e) => setInRange(e.target.checked)} className="mt-0.5" />
                          {t("cdt.ages.selfConfirm", { date: dateLabel(t, session.date) })}
                        </label>
                      )}
                    </>
                  )}
                  {mayOverride && (
                    <label className="block text-sm font-medium" data-testid="age-override">
                      {t("cdt.ages.override")}
                      <input
                        minLength={3}
                        maxLength={300}
                        value={overrideReason}
                        placeholder={t("cdt.ages.overridePh")}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        className={inputClass}
                      />
                    </label>
                  )}
                </div>
              )}
              {mayPass && (
                <label className="block rounded-lg bg-violet-50 p-3 text-sm font-medium text-violet-900" data-testid="priority-override">
                  {t("cdt.priority.override")}
                  <input
                    minLength={3}
                    maxLength={300}
                    value={passReason}
                    placeholder={t("cdt.ages.overridePh")}
                    onChange={(e) => setPassReason(e.target.value)}
                    className={inputClass}
                  />
                </label>
              )}
              {/* A guest says it for themselves; an account has said it already. */}
              {session.who !== "anyone" && !signedIn && (
                <label className="flex items-start gap-2 rounded-lg bg-fuchsia-50 p-3 text-sm text-fuchsia-900">
                  <input type="checkbox" required checked={confirmWho} onChange={(e) => setConfirmWho(e.target.checked)} className="mt-0.5" />
                  {t(`who.confirm.${session.who}`)}
                </label>
              )}
              {term && (
                <label className="flex items-start gap-2 rounded-lg bg-violet-50 p-3 text-sm text-violet-900">
                  <input type="checkbox" checked={wholeTerm} onChange={(e) => setWholeTerm(e.target.checked)} className="mt-0.5" />
                  <span>
                    {t("classes.termOption", { n: term.sessions, total: term.total.toFixed(2) })}
                    {term.offPercent > 0 && <span className="block text-xs">{t("classes.termOff", { pct: term.offPercent })}</span>}
                    {free > 0 && <span className="block text-xs">{t("mci.termNote")}</span>}
                  </span>
                </label>
              )}
              {!isFull && !wholeTerm && (
                <AddonPicker t={t} query={`classId=${session.id}`} picked={picked} onChange={setPicked} onList={setOffered} />
              )}
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-600 hover:border-slate-400"
                >
                  {t("queue.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 rounded-lg bg-accent py-2 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"
                >
                  {busy
                    ? isFull
                      ? t("classes.joining")
                      : t("classes.enrolling")
                    : isFull
                      ? t("classes.joinWaitlist")
                      : nobody
                        ? t("classes.enrol")
                        : t("classes.enrolPrice", { price: total })}
                </button>
              </div>
            </form>
          </>
        )}
    </Dialog>
  );
}

/** The class into the customer's calendar, as a court booking's confirmation offers it (lib/booking-links.ts). */
function ClassCalendar({ t, session, code, timeZone, total }: { t: T; session: ClassSession; code: string; timeZone?: string; total: number }) {
  const info: BookingShareInfo = {
    siteName: t.site,
    code,
    date: session.date,
    startHour: session.startMin / 60,
    endHour: session.endMin / 60,
    courtName: session.name,
    venueName: session.venueName,
    ...(timeZone ? { timeZone } : {}),
    totalPrice: total,
  };
  const button = "rounded-lg border border-slate-300 py-2 text-center text-xs font-medium text-slate-700 hover:border-brand-500 hover:text-brand-700";
  return (
    <div className="mt-4 grid grid-cols-2 gap-2">
      <button type="button" onClick={() => downloadIcs(info)} className={button}>
        📅 {t("cfx.addToCalendar")}
      </button>
      <a href={googleCalendarUrl(info)} target="_blank" rel="noopener noreferrer" className={button}>
        {t("q8b.googleCal")}
      </a>
    </div>
  );
}
