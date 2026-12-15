"use client";

import Link from "next/link";
import { announce } from "@/components/ui/Announcer";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { ActivityGlyph } from "@/components/Glyph";
import { LevelHint } from "@/components/LevelHint";
import { MessagesLink } from "@/components/MessagesLink";
import { sportLabel, translateError, type T } from "@/lib/i18n";
import { levelFamily } from "@/lib/level-hints";
import { readJson } from "@/lib/read-response";
import { money, shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";
import type { Level } from "@/lib/games";
import type { BookerListing, MyOpponentRequest, OpponentListing, OpponentMoney } from "@/lib/opponents";
import { DateWords } from "@/components/DateWords";
import { useAskText, useConfirm } from "@/components/ui/ConfirmDialog";

/**
 * Finding an opposing team for a booked pitch (docs/features/matchmaking.md#finding-an-opponent; lib/opponents.ts):
 * `OpponentFinder` on the Play page (the list by activity, area and date, a shared link's request, asking to play, and the
 * captain's own requests), and `OpponentPanel` on the booker's own booking (listing it, the requests, accepting one,
 * declining, withdrawing). Adults only, signed in: the server refuses anybody else, and these say so.
 */

const LEVEL_CHOICES: Level[] = ["beginner", "intermediate", "advanced", "competitive"];
const button = "rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50";
const quiet = "rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:border-brand-400 disabled:opacity-50";

type Fail = { error?: string; code?: string };

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> & Fail }> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = ((await readJson(res).catch(() => ({}))) ?? {}) as Record<string, unknown> & Fail;
  return { ok: res.ok, status: res.status, data };
}

function when(t: T, l: Pick<OpponentListing, "date" | "startHour" | "endHour">): string {
  return `${shortDate(l.date, t.locale, true)}, ${formatHour(l.startHour, t.locale)}–${formatHour(l.endHour, t.locale)}`;
}

function moneyLine(t: T, l: Pick<OpponentListing, "money" | "half">): string {
  return l.money === "half" && l.half !== null ? t("opp.money.halfIs", { amount: money(l.half) }) : t("opp.money.freeIs");
}

/** What a listing is, as anybody allowed to see it reads it: the team, the level, who pays what, where and when. */
function ListingFacts({ t, l }: { t: T; l: OpponentListing }) {
  return (
    <div className="space-y-1">
      <div className="font-medium">
        <ActivityGlyph sport={l.sport} /> {sportLabel(t, l.sport)} · {when(t, l)}
      </div>
      <div className="text-slate-600">
        {l.courtName}, {l.venueName}
        {l.area ? ` · ${l.area}` : ""}
      </div>
      <div>
        <span className="font-semibold">{l.teamName}</span>
        {" · "}
        {l.level ? t(`games.level.${l.level}`) : t("opp.anyLevel")}
        {" · "}
        <span data-testid="opp-money">{moneyLine(t, l)}</span>
      </div>
      {l.note && <p className="text-slate-600">“{l.note}”</p>}
    </div>
  );
}

/** Asking to play one listing, with your own team's name; or where your request stands. */
function AskToPlay({ t, l, onDone }: { t: T; l: OpponentListing; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = l.myRequest;
  if (mine && (mine.status === "requested" || mine.status === "accepted" || mine.status === "declined"))
    return (
      <p className="text-sm font-medium text-slate-700" data-testid={`opp-mine-${l.id}`}>
        {t(`opp.req.status.${mine.status}`)}
      </p>
    );
  async function ask(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await send(`/api/opponents/${l.id}`, "POST", { teamName: team });
    setBusy(false);
    if (!r.ok) return setError(translateError(t, r.data) || t("opp.failed"));
    setOpen(false);
    onDone();
    // The list shows the request; a refusal is an alert (docs/development/design-system.md#announcing).
    announce(t("ann.done"));
  }
  if (!open)
    return (
      <button type="button" className={button} onClick={() => setOpen(true)} data-testid={`opp-ask-${l.id}`}>
        {t("opp.ask")}
      </button>
    );
  return (
    <form onSubmit={ask} className="space-y-2" data-testid={`opp-ask-form-${l.id}`}>
      <label className="block text-sm">
        {t("opp.yourTeam")}
        <input className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" value={team} onChange={(e) => setTeam(e.target.value)} maxLength={40} required />
      </label>
      <p className="text-xs text-slate-500">{l.money === "half" ? t("opp.askHalf", { amount: money(l.half ?? 0) }) : t("opp.askFree")}</p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className={button} disabled={busy}>
          {t("opp.send")}
        </button>
        <button type="button" className={quiet} onClick={() => setOpen(false)}>
          {t("opp.cancel")}
        </button>
      </div>
    </form>
  );
}

/** Blocking or reporting the other captain, through the players' own safety tools (lib/player-safety.ts). */
function Safety({ t, userId }: { t: T; userId: number }) {
  const [said, setSaid] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const [askDialog, askText] = useAskText();
  async function block() {
    if (!(await ask({ title: t("opp.blockTitle"), body: t("opp.blockSure"), confirmLabel: t("opp.block"), cancelLabel: t("dlg.notNow") }))) return;
    const r = await send("/api/players/blocks", "POST", { userId });
    setSaid(r.ok ? t("opp.blocked") : translateError(t, r.data) || t("opp.failed"));
  }
  async function report() {
    const note = await askText({ title: t("opp.reportTitle"), label: t("opp.reportWhy"), multiline: true, confirmLabel: t("opp.send"), cancelLabel: t("opp.cancel") });
    if (note === null) return;
    const r = await send("/api/players/reports", "POST", { userId, reason: "other", note });
    setSaid(r.ok ? t("opp.reported") : translateError(t, r.data) || t("opp.failed"));
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <button type="button" className="text-slate-500 underline" onClick={block}>
        {t("opp.block")}
      </button>
      <button type="button" className="text-slate-500 underline" onClick={report}>
        {t("opp.report")}
      </button>
      {said && <span role="status">{said}</span>}
      {confirmDialog}
      {askDialog}
    </span>
  );
}

/** One of the captain's own requests: where it stands; once accepted, who they play, where to talk, and the half to pay. */
function MyRequestCard({ t, r, onDone }: { t: T; r: MyOpponentRequest; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  async function withdraw() {
    // A match ends with the other team told and any half paid refunded by the venue; a request waiting just goes.
    const yes = await ask(
      r.status === "accepted"
        ? { title: t("opp.withdrawMatchTitle"), body: t("opp.withdrawMatchSure"), confirmLabel: t("opp.withdrawMatch"), cancelLabel: t("dlg.notNow"), tone: "danger" }
        : { title: t("opp.withdrawSure"), confirmLabel: t("opp.withdraw"), cancelLabel: t("dlg.notNow") }
    );
    if (!yes) return;
    const res = await send(`/api/opponents/requests/${r.id}`, "POST", { action: "withdraw" });
    if (!res.ok) return setError(translateError(t, res.data) || t("opp.failed"));
    onDone();
    announce(t("ann.done"));
  }
  return (
    <li className="space-y-2 rounded-lg bg-white p-3 text-sm shadow-sm" data-testid={`opp-request-${r.id}`}>
      <ListingFacts t={t} l={r.listing} />
      <p className="font-medium">
        {t("opp.asTeam", { team: r.teamName })} · {t(`opp.req.status.${r.status}`)}
      </p>
      {r.opponent && (
        <div className="space-y-1 rounded-md bg-emerald-50 p-2" data-testid="opp-matched">
          <p>{t("opp.matchedWith", { team: r.opponent.teamName, captain: r.opponent.captain })}</p>
          {r.share &&
            (r.share.paid ? (
              <p>{t("opp.halfPaid", { amount: money(r.share.amount) })}</p>
            ) : (
              <Link href={r.share.path} className="font-semibold text-brand-700 underline" data-testid="opp-pay-half">
                {t("opp.payHalf", { amount: money(r.share.amount) })}
              </Link>
            ))}
          <div className="flex flex-wrap items-center gap-3">
            <MessagesLink kind="opponent-match" id={r.id} what="match" />
            <Safety t={t} userId={r.opponent.userId} />
          </div>
        </div>
      )}
      {(r.status === "requested" || r.status === "accepted") && (
        <button type="button" className={quiet} onClick={withdraw} data-testid={`opp-withdraw-${r.id}`}>
          {t(r.status === "accepted" ? "opp.withdrawMatch" : "opp.withdraw")}
        </button>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {confirmDialog}
    </li>
  );
}

type Mine = { listings: BookerListing[]; requests: MyOpponentRequest[] };

/** The Play page's *Find an opponent*: adults signed in only; a shared link's request first, then the list and your own. */
export function OpponentFinder({ sharedId = null, sports = [], signedIn }: { sharedId?: number | null; sports?: string[]; signedIn?: boolean }) {
  const t = useT();
  const [listings, setListings] = useState<OpponentListing[] | null>(null);
  const [refused, setRefused] = useState<"signedOut" | "adult" | null>(null);
  const [shared, setShared] = useState<OpponentListing | "gone" | null>(null);
  const [mine, setMine] = useState<Mine | null>(null);
  const [sport, setSport] = useState("");
  const [area, setArea] = useState("");
  const [date, setDate] = useState("");
  const teamSports = sports.filter((s) => levelFamily(s) === "team");

  const load = useCallback(async () => {
    // The page knows nobody is signed in: asked to sign in, and nothing asked that could only be refused.
    if (signedIn === false) return setRefused("signedOut");
    const q = new URLSearchParams();
    if (sport) q.set("sport", sport);
    if (area.trim()) q.set("area", area.trim());
    if (date) q.set("date", date);
    const res = await fetch(`/api/opponents${q.size ? `?${q}` : ""}`, { cache: "no-store" });
    if (res.status === 401) return setRefused("signedOut");
    if (res.status === 403) return setRefused("adult");
    if (!res.ok) return;
    setRefused(null);
    setListings(((await readJson(res)) as { listings: OpponentListing[] }).listings);
    const m = await fetch("/api/opponents/mine", { cache: "no-store" });
    if (m.ok) setMine((await readJson(m)) as Mine);
    if (sharedId !== null) {
      const s = await fetch(`/api/opponents/${sharedId}`, { cache: "no-store" });
      setShared(s.ok ? ((await readJson(s)) as { listing: OpponentListing }).listing : "gone");
    }
  }, [sport, area, date, sharedId, signedIn]);

  useEffect(() => {
    void load();
  }, [load]);

  const signIn = `/login?next=${encodeURIComponent(sharedId !== null ? `/play?opponent=${sharedId}` : "/play")}`;
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="opponent-finder">
      <div>
        <h2 className="text-lg font-semibold">{t("opp.title")}</h2>
        <p className="text-sm text-slate-600">{t("opp.intro")}</p>
      </div>
      {refused === "signedOut" ? (
        <p className="text-sm" data-testid="opp-sign-in">
          {sharedId !== null ? t("opp.sharedSignIn") : t("opp.signIn")}{" "}
          <Link href={signIn} className="font-semibold text-brand-700 underline">
            {t("opp.signInLink")}
          </Link>
        </p>
      ) : refused === "adult" ? (
        <p className="text-sm text-slate-700" data-testid="opp-adults">
          {t("opp.adultsOnly")}{" "}
          <Link href="/games/preferences" className="font-semibold text-brand-700 underline">
            {t("opp.profileLink")}
          </Link>
        </p>
      ) : (
        <>
          {shared !== null && (
            <div className="rounded-lg border-2 border-brand-400 p-3 text-sm" data-testid="opp-shared">
              {shared === "gone" ? (
                <p>{t("opp.sharedGone")}</p>
              ) : (
                <div className="space-y-2">
                  <ListingFacts t={t} l={shared} />
                  <AskToPlay t={t} l={shared} onDone={load} />
                </div>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-end gap-2 text-sm">
            <label>
              {t("opp.filter.sport")}
              <select className="ml-1 rounded-md border border-slate-300 px-2 py-1" value={sport} onChange={(e) => setSport(e.target.value)} aria-label={t("opp.filter.sport")}>
                <option value="">{t("opp.filter.anySport")}</option>
                {teamSports.map((s) => (
                  <option key={s} value={s}>
                    {sportLabel(t, s)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("opp.filter.area")}
              <input className="ml-1 w-32 rounded-md border border-slate-300 px-2 py-1" value={area} onChange={(e) => setArea(e.target.value)} aria-label={t("opp.filter.area")} />
            </label>
            <label>
              {t("opp.filter.date")}
              <input type="date" className="ml-1 rounded-md border border-slate-300 px-2 py-1" value={date} onChange={(e) => setDate(e.target.value)} aria-label={t("opp.filter.date")} />
              <DateWords value={date} />
            </label>
          </div>
          {listings === null ? null : listings.length === 0 ? (
            <p className="text-sm text-slate-500" data-testid="opp-none">
              {t("opp.none")}
            </p>
          ) : (
            <ul className="space-y-2">
              {listings.map((l) => (
                <li key={l.id} className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm" data-testid={`opp-listing-${l.id}`}>
                  <ListingFacts t={t} l={l} />
                  <AskToPlay t={t} l={l} onDone={load} />
                </li>
              ))}
            </ul>
          )}
          {mine && mine.requests.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-semibold">{t("opp.yourRequests")}</h3>
              <ul className="space-y-2">
                {mine.requests.map((r) => (
                  <MyRequestCard key={r.id} t={t} r={r} onDone={load} />
                ))}
              </ul>
            </div>
          )}
          {mine && mine.listings.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-semibold">{t("opp.yourListings")}</h3>
              <ul className="space-y-2">
                {mine.listings.map((l) => (
                  <li key={l.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                    <ListingFacts t={t} l={l} />
                    <Link href={`/my-booking?code=${encodeURIComponent(l.bookingCode)}`} className="font-semibold text-brand-700 underline">
                      {t("opp.manage", { n: l.requests.filter((q) => q.status === "requested").length })}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** The WhatsApp message for a listing: what, when, where, and its link (which asks anybody signed out to sign in). */
export function shareText(t: T, l: OpponentListing, url: string): string {
  return t("opp.shareText", { sport: sportLabel(t, l.sport), team: l.teamName, when: when(t, l), venue: l.venueName, money: moneyLine(t, l), url });
}

/**
 * The booker's panel on their own booking of a team sport: list it as looking for an opponent (team name, level, note, who
 * pays), then the requests (accept one, decline), the match, its WhatsApp link, and withdrawing. The booking stays theirs.
 */
export function OpponentPanel({ code, sport }: { code: string; sport: string }) {
  const t = useT();
  const [listing, setListing] = useState<BookerListing | null | undefined>(undefined);
  const [form, setForm] = useState({ teamName: "", level: "" as Level | "", note: "", money: "free" as OpponentMoney });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async () => {
    const res = await fetch(`/api/opponents/mine?booking=${encodeURIComponent(code)}`, { cache: "no-store" });
    if (!res.ok) return setListing(null);
    setListing(((await readJson(res)) as { listing: BookerListing | null }).listing);
  }, [code]);
  useEffect(() => {
    void load();
  }, [load]);

  if (levelFamily(sport) !== "team" || listing === undefined) return null;
  const live = listing && (listing.status === "open" || listing.status === "matched") ? listing : null;

  async function list(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await send("/api/opponents", "POST", { bookingCode: code, teamName: form.teamName, level: form.level || null, note: form.note, money: form.money });
    setBusy(false);
    if (!r.ok) return setError(translateError(t, r.data) || t("opp.failed"));
    setListing((r.data as unknown as { listing: BookerListing }).listing);
    announce(t("ann.done"));
  }
  async function answer(id: number, action: "accept" | "decline") {
    setError(null);
    const r = await send(`/api/opponents/requests/${id}`, "POST", { action });
    if (!r.ok) return setError(translateError(t, r.data) || t("opp.failed"));
    setListing((r.data as unknown as { listing: BookerListing }).listing);
    announce(t("ann.done"));
  }
  async function withdraw() {
    if (!live) return;
    const yes = await ask({ title: t("opp.withdrawListingTitle"), body: t("opp.withdrawListingSure"), confirmLabel: t("opp.withdrawListing"), cancelLabel: t("dlg.notNow"), tone: "danger" });
    if (!yes) return;
    const r = await send(`/api/opponents/${live.id}`, "DELETE");
    if (!r.ok) return setError(translateError(t, r.data) || t("opp.failed"));
    await load();
    announce(t("ann.done"));
  }

  if (!live) {
    if (!opened)
      return (
        <button type="button" className={`${quiet} mt-3`} onClick={() => setOpened(true)} data-testid="opp-list-open">
          ⚽ {t("opp.lookFor")}
        </button>
      );
    return (
      <form onSubmit={list} className="mt-3 space-y-2 rounded-lg border border-slate-200 p-3 text-sm" data-testid="opp-list-form">
        <h3 className="font-semibold">{t("opp.lookFor")}</h3>
        <p className="text-slate-600">{t("opp.listIntro")}</p>
        <label className="block">
          {t("opp.yourTeam")}
          <input className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" value={form.teamName} onChange={(e) => setForm({ ...form, teamName: e.target.value })} maxLength={40} required />
        </label>
        <label className="block">
          {t("opp.level")}
          <select className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value as Level | "" })}>
            <option value="">{t("opp.anyLevel")}</option>
            {LEVEL_CHOICES.map((lv) => (
              <option key={lv} value={lv}>
                {t(`games.level.${lv}`)}
              </option>
            ))}
          </select>
        </label>
        <LevelHint level={form.level} sport={sport} />
        <label className="block">
          {t("opp.note")}
          <textarea className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} rows={2} />
        </label>
        <p className="text-xs text-slate-500">{t("opp.noteHint")}</p>
        <fieldset className="space-y-1">
          <legend>{t("opp.money")}</legend>
          {(["half", "free"] as const).map((m) => (
            <label key={m} className="flex items-center gap-2">
              <input type="radio" name="opp-money" checked={form.money === m} onChange={() => setForm({ ...form, money: m })} />
              {t(`opp.money.${m}`)}
            </label>
          ))}
        </fieldset>
        <p className="text-xs text-slate-500">{t("opp.bookingStays")}</p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button type="submit" className={button} disabled={busy}>
            {t("opp.list")}
          </button>
          <button type="button" className={quiet} onClick={() => setOpened(false)}>
            {t("opp.cancel")}
          </button>
        </div>
      </form>
    );
  }

  const url = typeof window === "undefined" ? `/play?opponent=${live.id}` : `${window.location.origin}/play?opponent=${live.id}`;
  const waiting = live.requests.filter((q) => q.status === "requested");
  const matched = live.requests.find((q) => q.status === "accepted") ?? null;
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-slate-200 p-3 text-sm" data-testid="opp-panel">
      <h3 className="font-semibold">{live.status === "matched" ? t("opp.matched") : t("opp.looking")}</h3>
      <ListingFacts t={t} l={live} />
      {matched ? (
        <div className="space-y-1 rounded-md bg-emerald-50 p-2" data-testid="opp-matched">
          <p>{t("opp.matchedWith", { team: matched.teamName, captain: matched.captain ?? "" })}</p>
          {live.share && <p>{live.share.paid ? t("opp.theirHalfPaid", { amount: money(live.share.amount) }) : t("opp.theirHalfDue", { amount: money(live.share.amount) })}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <MessagesLink kind="opponent-match" id={matched.id} what="match" />
            <Safety t={t} userId={matched.userId} />
          </div>
        </div>
      ) : (
        <>
          <a href={`https://wa.me/?text=${encodeURIComponent(shareText(t, live, url))}`} target="_blank" rel="noopener" className="font-semibold text-emerald-700 underline" data-testid="opp-whatsapp">
            {t("opp.share")}
          </a>
          {waiting.length === 0 ? (
            <p className="text-slate-500">{t("opp.noRequests")}</p>
          ) : (
            <ul className="space-y-2">
              {waiting.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 p-2" data-testid={`opp-req-${q.id}`}>
                  <span className="font-medium">{q.teamName}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    <button type="button" className={button} onClick={() => answer(q.id, "accept")} data-testid={`opp-accept-${q.id}`}>
                      {t("opp.accept")}
                    </button>
                    <button type="button" className={quiet} onClick={() => answer(q.id, "decline")} data-testid={`opp-decline-${q.id}`}>
                      {t("opp.decline")}
                    </button>
                    <Safety t={t} userId={q.userId} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p className="text-xs text-slate-500">{t("opp.bookingStays")}</p>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <button type="button" className={quiet} onClick={withdraw} data-testid="opp-withdraw-listing">
        {t("opp.withdrawListing")}
      </button>
      {confirmDialog}
    </div>
  );
}
