"use client";

import { withBookingPhone } from "@/lib/booking-phone";
import { readJson } from "@/lib/read-response";
import { useCallback, useEffect, useState } from "react";
import type { EntryCount, EntryOptions, EntryResource, OpenEntry } from "@/lib/entries";
import { COUNTER_METHODS, type CounterMethod } from "@/lib/types";
import { money } from "@/lib/region";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { announce } from "@/components/ui/Announcer";
import { STAFF_TAP } from "@/components/ui/Button";
import { useDashboardVenue } from "./place";

/**
 * Entry with no set time at the desk (lib/entries.ts;
 * docs/features/venue-operations.md#entry-with-no-set-time): how full each
 * resource taking entries is, finding a person by their number and what lets
 * them in (a membership, a pass or day pass, or a walk-in at the resource's
 * price), admitting them, and who is in now with a check-out for each. Shown
 * only at a venue with a resource taking entries.
 */

type Resource = EntryResource & { count: EntryCount };
interface Person {
  participantId: number | null;
  name: string;
  options: EntryOptions;
}

export function EntryDesk({ venues }: { venues: { id: number; name: string }[] }) {
  const t = useStaffT();
  const clock = useStaffClock();
  // The dashboard's one venue (./place.tsx, B260), as the day list around it.
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const [resources, setResources] = useState<Resource[]>([]);
  const [inNow, setInNow] = useState<OpenEntry[]>([]);
  const [courtId, setCourtId] = useState(0);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [people, setPeople] = useState<Person[] | null>(null);
  // How a paid walk-in's money was taken (X1-2): asked each time, never assumed.
  const [via, setVia] = useState<CounterMethod | "">("");
  const [waiver, setWaiver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!venueId) return;
    try {
      const res = await fetch(`/api/admin/entries?venueId=${venueId}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await readJson(res);
      setResources(data.resources ?? []);
      setInNow(data.inNow ?? []);
      setCourtId((c) => ((data.resources ?? []).some((r: Resource) => r.courtId === c) ? c : (data.resources?.[0]?.courtId ?? 0)));
    } catch {
      // The last reading stays on screen.
    }
  }, [venueId]);

  // Another venue: who was found, and what lets them in, was at the last one.
  useEffect(() => setPeople(null), [venueId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  if (resources.length === 0) return null;
  const resource = resources.find((r) => r.courtId === courtId) ?? resources[0];

  async function find(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/entries?venueId=${venueId}&courtId=${resource.courtId}`, withBookingPhone(phone.trim()));
    const data = await readJson(res).catch(() => ({}));
    if (!res.ok) return setError(t.err(data, t("nbk.desk.failed")));
    if (!name && data.knownName) setName(data.knownName);
    setPeople([
      { participantId: null, name: data.knownName ?? "", options: data.customer },
      ...(data.participants ?? []).map((p: { id: number; name: string; options: EntryOptions }) => ({ participantId: p.id, name: p.name, options: p.options })),
    ]);
  }

  async function admit(person: Person, by: { by: "membership" } | { by: "travel" } | { by: "pass"; passId: number } | { by: "walk_in"; via?: CounterMethod }) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venueId,
          courtId: resource.courtId,
          phone: phone.trim(),
          name: person.participantId === null ? name.trim() : person.name,
          participantId: person.participantId,
          agreeWaiver: waiver,
          ...by,
        }),
      });
      const data = await readJson(res).catch(() => ({}));
      if (!res.ok) throw new Error(t.err(data, t("nbk.desk.failed")));
      const a = data.admission;
      setNotice(
        [
          t("nbk.desk.admitted", { name: a.name, time: clock.time(a.stayUntil, venueId) }),
          a.travel ? t("nbk.desk.travelAdmitted", { used: a.travel.used, n: a.travel.perMonth }) : null,
          a.receipt ? t("nbk.desk.receipt", { number: a.receipt.number }) : null,
        ]
          .filter(Boolean)
          .join(" ")
      );
      setPeople(null);
      setPhone("");
      setName("");
      setWaiver(false);
      setVia("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("nbk.desk.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function checkOut(entry: OpenEntry) {
    setError(null);
    const res = await fetch("/api/admin/entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId, entryId: entry.id, out: true }),
    });
    const data = await readJson(res).catch(() => ({}));
    if (!res.ok) setError(t.err(data, t("nbk.desk.failed")));
    else announce(t("c.saved"));
    await load();
  }

  const input = "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  const button = `min-h-6 ${STAFF_TAP} rounded-md border border-brand-300 px-2 py-1 text-xs font-medium text-brand-800 hover:bg-brand-50 disabled:opacity-50`;

  return (
    <section className="rounded-xl border border-brand-200 bg-brand-50/40 p-4" aria-labelledby="entry-desk-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="entry-desk-title" className="text-lg font-bold">
          {t("nbk.desk.title")}
        </h2>
        {venues.length > 1 && (
          <select value={venueId} onChange={(e) => setVenueId(Number(e.target.value))} aria-label={t("c.venue")} className={input}>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="mt-1 text-sm text-slate-600">{t("nbk.desk.intro")}</p>
      <ul className="mt-2 space-y-1 text-sm">
        {resources.map((r) => (
          <li key={r.courtId}>
            {t("nbk.desk.count", { name: r.name, taken: r.count.entries + r.count.held, capacity: r.capacity, entries: r.count.entries, held: r.count.held })}
          </li>
        ))}
      </ul>

      <form onSubmit={find} className="mt-3 flex flex-wrap items-end gap-2">
        {resources.length > 1 && (
          <label className="flex flex-col text-xs font-medium text-fg-muted">
            {t("nbk.desk.where")}
            <select value={resource.courtId} onChange={(e) => { setCourtId(Number(e.target.value)); setPeople(null); }} className={`mt-1 ${input}`}>
              {resources.map((r) => (
                <option key={r.courtId} value={r.courtId}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("nbk.desk.phone")}
          <input type="tel" inputMode="tel" autoComplete="off" required value={phone} onChange={(e) => { setPhone(e.target.value); setPeople(null); }} className={`mt-1 ${input}`} />
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("nbk.desk.name")}
          <input autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} className={`mt-1 ${input}`} />
        </label>
        <button type="submit" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          {t("nbk.desk.find")}
        </button>
      </form>

      {people && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <label className="flex items-center gap-1">
              {t("nbk.desk.via")}
              <select value={via} onChange={(e) => setVia(e.target.value as CounterMethod | "")} className="rounded border border-slate-300 px-1 py-0.5">
                <option value="">{t("p8b.via.choose")}</option>
                {COUNTER_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {t(`c.via.${m}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={waiver} onChange={(e) => setWaiver(e.target.checked)} />
              {t("nbk.desk.waiver")}
            </label>
          </div>
          {people.map((p) => {
            const o = p.options;
            // A travel visit only where no membership here lets them in (ADR 0087).
            const travel = o.membership ? null : o.travel;
            const none = !o.membership && !travel && o.passes.length === 0 && o.walkIn === null;
            return (
              <div key={p.participantId ?? "customer"} className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="text-sm font-semibold">{p.participantId === null ? t("nbk.desk.customer") : t("nbk.desk.participant", { name: p.name })}</p>
                {o.alreadyIn ? (
                  <p className="mt-1 text-xs font-medium text-amber-700">{t("nbk.desk.alreadyIn")}</p>
                ) : none ? (
                  <p className="mt-1 text-xs text-slate-500">{t("nbk.desk.nothing")}</p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {o.membership && (
                      <button type="button" disabled={busy} onClick={() => void admit(p, { by: "membership" })} className={button}>
                        {t("nbk.desk.admit")}: {t("nbk.desk.membership", { code: o.membership.code, plan: o.membership.plan })}
                      </button>
                    )}
                    {travel &&
                      (travel.visitedToday || travel.used < travel.perMonth ? (
                        <button type="button" disabled={busy} onClick={() => void admit(p, { by: "travel" })} className={button}>
                          {t("nbk.desk.admit")}: {t("nbk.desk.travel", { home: travel.home.name, area: travel.home.area, used: travel.used, n: travel.perMonth })}
                        </button>
                      ) : (
                        <span className="text-xs text-amber-700">{t("nbk.desk.travelUsed", { home: travel.home.name, n: travel.perMonth })}</span>
                      ))}
                    {o.passes.map((pass) => (
                      <button key={pass.id} type="button" disabled={busy} onClick={() => void admit(p, { by: "pass", passId: pass.id })} className={button}>
                        {t("nbk.desk.admit")}:{" "}
                        {pass.dayPass
                          ? pass.usedToday
                            ? t("nbk.desk.dayUsed", { code: pass.code, name: pass.name })
                            : t("nbk.desk.dayPass", { code: pass.code, name: pass.name })
                          : t("nbk.desk.pass", { code: pass.code, name: pass.name, n: pass.remaining })}
                      </button>
                    ))}
                    {o.walkIn !== null && (
                      <button
                        type="button"
                        disabled={busy}
                        // A price to take: how it was paid is said first. Free: nothing is taken, so nothing is asked.
                        onClick={() => ((o.walkIn ?? 0) > 0 && !via ? setError(t("p8b.via.say")) : void admit(p, { by: "walk_in", ...(via ? { via } : {}) }))}
                        className={button}
                      >
                        {t("nbk.desk.admit")}: {o.walkIn > 0 ? t("nbk.desk.walkIn", { price: money(o.walkIn) }) : t("nbk.desk.walkInFree")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {notice && <p className="mt-2 text-sm font-medium text-brand-800" role="status">{notice}</p>}
      {error && <p className="mt-2 text-sm font-medium text-red-700" role="alert">{error}</p>}

      <h3 className="mt-4 text-sm font-semibold">{t("nbk.desk.inNow")}</h3>
      {inNow.length === 0 ? (
        <p className="text-xs text-slate-500">{t("nbk.desk.noneIn")}</p>
      ) : (
        <ul className="mt-1 divide-y divide-slate-100 text-sm">
          {inNow.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span>
                <span className="font-medium">{e.name}</span>
                <span className="ml-2 text-xs text-slate-500">
                  {e.courtName} · {t(`nbk.desk.by.${e.admittedBy}`)}
                  {e.channel === "self" ? ` · ${t("nbk.desk.self")}` : e.channel === "device" ? ` · ${t("nbk.desk.device")}` : ""} · {t("nbk.desk.until", { time: clock.time(e.stayUntil, venueId) })}
                </span>
              </span>
              <button type="button" onClick={() => void checkOut(e)} className={button}>
                {t("nbk.desk.checkOut")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {resource.selfCheckIn && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>{t("nbk.desk.selfCode", { path: `/checkin/entry/${resource.courtId}` })}</span>
          <a href={`/checkin/entry/${resource.courtId}/poster`} target="_blank" rel="noopener" className="font-semibold text-brand-700 underline" data-testid="entry-poster-link">
            {t("nbk.desk.poster")}
          </a>
        </p>
      )}
      <TravelVisits venueId={venueId} />
    </section>
  );
}

interface TravelStanding {
  setting: { perMonth: number | null; located: boolean; private: boolean };
  month: { hosted: number; away: number };
  rules: { minKm: number; maxVisits: number; defaultVisits: number };
  mayChange: boolean;
}

/**
 * Travel visits (lib/travel-visits.ts, ADR 0087): whether the venue lets
 * members of the other venues in the arrangement in, how many days a month
 * each, and this month's counts. A manager takes part or stops; the desk sees
 * how it stands.
 */
export function TravelVisits({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const [standing, setStanding] = useState<TravelStanding | null>(null);
  const [perMonth, setPerMonth] = useState(4);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/admin/travel-visits?venueId=${venueId}`, { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data: TravelStanding | null) => {
        if (!live || !data) return;
        setStanding(data);
        setPerMonth(data.setting.perMonth ?? data.rules.defaultVisits);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [venueId]);

  if (!standing) return null;
  const { setting, rules, month } = standing;

  async function save(value: number | null) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/travel-visits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, perMonth: value }),
      });
      const data = await readJson(res).catch(() => ({}));
      if (!res.ok) throw new Error(t.err(data, t("nbk.desk.failed")));
      setStanding(data);
      announce(t("c.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("nbk.desk.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-brand-200 pt-3" data-testid="travel-visits">
      <h3 className="text-sm font-semibold">{t("travel.desk.title")}</h3>
      <p className="mt-0.5 text-xs text-slate-600">{t("travel.desk.intro", { km: rules.minKm })}</p>
      <p className="mt-1 text-sm">{setting.perMonth === null || setting.private ? t("travel.desk.off") : t("travel.desk.on", { n: setting.perMonth })}</p>
      {(setting.perMonth !== null || month.hosted + month.away > 0) && (
        <p className="text-xs text-slate-600">{t("travel.desk.month", { hosted: month.hosted, away: month.away })}</p>
      )}
      {setting.private ? (
        <p className="mt-1 text-xs text-amber-700">{t("travel.desk.private")}</p>
      ) : !standing.mayChange ? (
        <p className="mt-1 text-xs text-slate-500">{t("travel.desk.managerOnly")}</p>
      ) : !setting.located ? (
        <p className="mt-1 text-xs text-amber-700">{t("travel.desk.needsPlace")}</p>
      ) : (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="flex flex-col text-xs font-medium text-fg-muted">
            {t("travel.desk.perMonth")}
            <select value={perMonth} onChange={(e) => setPerMonth(Number(e.target.value))} className="mt-1 rounded-md border border-slate-300 px-2 py-1 text-sm">
              {Array.from({ length: rules.maxVisits }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy || perMonth === setting.perMonth}
            onClick={() => void save(perMonth)}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {setting.perMonth === null ? t("travel.desk.join") : t("travel.desk.save")}
          </button>
          {setting.perMonth !== null && (
            <button type="button" disabled={busy} onClick={() => void save(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
              {t("travel.desk.leave")}
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="mt-1 text-xs font-medium text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
