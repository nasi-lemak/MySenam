"use client";

import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import { useRef, useState } from "react";
import { gamePlaces } from "@/components/games/GameCard";
import { buttonClass } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";
import { WhatsAppShare } from "@/components/WhatsAppShare";
import { accountDetour } from "@/lib/phone-detour";
import { sportLabel, translateError, type T } from "@/lib/i18n";
import { formatHour, slotStartsAt } from "@/lib/time";
import { momentClock, momentDay, shortDate } from "@/lib/region";
import type { GamePlayer, Level, OpenGame } from "@/lib/games";
import type { PlayerSuggestion } from "@/lib/matchmaking";
import type { Group } from "@/lib/groups";
import { reasonText } from "./Suggested";
import { LevelHint } from "@/components/LevelHint";
import { levelHintPhrase } from "@/lib/level-hints";
import { GAME_TITLE_MAX, LINK_MAX_HOURS, gameFormatsFor, gameKitFor, type GameFormat, type GameKit } from "@/lib/game-details";
import "@/lib/phrases/games";

type Act = (url: string, body: object, done?: string) => Promise<void>;
/** A link the host made (lib/games.ts createGameLink): its address, its short code, and when it stops working (UTC). */
type MadeLink = { url: string; code?: string; expiresAt: string };

/** Where a player stands who hears when their game is called off (lib/games.ts cancelGame): an unanswered invitation is only withdrawn. */
export const TOLD: string[] = ["requested", "accepted", "waitlisted", "offered"];

const LEVELS: Level[] = ["beginner", "intermediate", "advanced", "competitive"];

/**
 * A game as a WhatsApp message, in the sharer's language: its title where it has one; what is played, where and when,
 * in words; the level; what each player pays the venue (or that it is free); the places left; and the way in, which is
 * the game's own address or a link the host made, with its code. Nothing else: no booking code, no other token, nobody's
 * name or contact (components/WhatsAppShare.tsx).
 */
export function linkMessage(t: T, g: OpenGame, link: { url: string; code?: string }): string {
  const when = `${shortDate(g.date, t.locale, true)}, ${formatHour(g.startHour, t.locale)}–${formatHour(g.endHour, t.locale)}`;
  const level = `${g.level ? t(`games.level.${g.level}`) : t("games.allLevels")}${g.intensity !== "any" ? ` · ${t(`games.intensity.${g.intensity}`)}` : ""}`;
  const lines = [
    ...(g.title ? [g.title] : []),
    t("games.linkShareText", { sport: sportLabel(t, g.sport), venue: g.venueName, when }),
    t("games.linkShareLevel", { level }),
    g.share > 0 && !g.courtPaid ? t("games.linkShareCost", { amount: g.share.toFixed(2) }) : t("games.linkShareFree"),
    t("games.linkSharePlaces", { left: gamePlaces(g).left, link: link.url }),
    ...(link.code ? [t("games.linkShareCode", { code: link.code })] : []),
  ];
  return lines.join("\n");
}

/** When a link stops working, in the venue's time and the reader's language: "Sat, 21 Dec, 8:00 PM". */
function linkUntil(t: T, g: OpenGame, at: string): string {
  return `${shortDate(momentDay(at, g.timeZone), t.locale, true)}, ${momentClock(at, g.timeZone, t.locale)}`;
}

/**
 * How long a link may last, as the host chooses (docs/features/matchmaking.md#invitations-links-and-private-games): until
 * the game starts by default (fourteen days where it is further off), or a day, three days or a week where that is
 * sooner. Sent as hours; the server never lets one outlast the game's start.
 */
function linkChoices(t: T, g: OpenGame): { hours: number; label: string }[] {
  const left = (slotStartsAt(g.date, g.startHour, g.timeZone).getTime() - Date.now()) / 3_600_000;
  const shorter = [24, 72, 168].filter((h) => h < left && h < LINK_MAX_HOURS).map((h) => ({ hours: h, label: h === 24 ? t("games.linkLasts.day") : t("games.linkLasts.days", { n: h / 24 }) }));
  const last = left <= LINK_MAX_HOURS ? t("games.linkLasts.start") : t("games.linkLasts.days", { n: LINK_MAX_HOURS / 24 });
  return [{ hours: LINK_MAX_HOURS, label: last }, ...shorter];
}

/** A link made, to pass on: until when it works, the address and its code, each to copy, and the message for WhatsApp. */
function LinkShare({ t, g, link }: { t: T; g: OpenGame; link: MadeLink }) {
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700" data-testid="recruit-share">
      <p data-testid="game-link-until">{t("games.linkMade", { time: linkUntil(t, g, link.expiresAt) })}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <input readOnly aria-label={t("games.shareLink")} value={link.url} onFocus={(e) => e.target.select()} className="w-full rounded border border-slate-200 px-2 py-1 font-mono" data-testid="game-link" />
        <CopyButton text={link.url} label={t("share.copyLink")} copiedLabel={t("share.copied")} failedLabel={t("share.copyFailed")} testId="game-link-copy" />
      </div>
      {link.code && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            {t("games.codeMade")} <strong className="font-mono text-slate-900" data-testid="game-code">{link.code}</strong>
          </span>
          <CopyButton text={link.code} label={t("share.copyCode")} copiedLabel={t("share.copied")} failedLabel={t("share.copyFailed")} testId="game-code-copy" />
        </p>
      )}
      <WhatsAppShare text={linkMessage(t, g, link)} label={t("games.linkShare")} className="font-medium text-brand-700 underline" testId="game-link-share" />
    </div>
  );
}

/**
 * Passing a game on the moment it is open (the hosting screen's *Your game is open*): a public game by its own address,
 * which opens it for anybody, with *Share on WhatsApp* and *Copy*; a private one has no such address, so one tap makes
 * its link (until the game starts) and then offers the same. Nothing is made or sent until the host asks.
 */
export function ShareGame({ t, g }: { t: T; g: OpenGame }) {
  const [link, setLink] = useState<MadeLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const big = buttonClass({ variant: "primary", size: "lg" });
  if (g.visibility === "public") {
    const url = `${typeof window === "undefined" ? "" : window.location.origin}/games?game=${g.id}`;
    return (
      <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm" data-testid="host-share-now">
        <p className="font-medium">{t("games.shareNow")}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <WhatsAppShare text={linkMessage(t, g, { url })} label={t("games.linkShare")} className={big} testId="host-share-whatsapp" />
          <CopyButton text={url} label={t("share.copyLink")} copiedLabel={t("share.copied")} failedLabel={t("share.copyFailed")} testId="host-share-copy-link" />
        </div>
      </div>
    );
  }
  async function make() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/games/${g.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "link" }) });
      const data = await readJson(res);
      if (!res.ok || typeof data.url !== "string" || typeof data.expiresAt !== "string") {
        const message = (!res.ok && (translateError(t, data) || data.error)) || t("err.SITE_BUSY");
        setError(message);
        announce(message);
        return;
      }
      setLink(data as MadeLink);
      announce(t("ann.done"));
    } catch {
      setError(t("err.SITE_BUSY"));
      announce(t("err.SITE_BUSY"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm" data-testid="host-share-now">
      <p className="font-medium">{t("games.shareNowPrivate")}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {link ? <LinkShare t={t} g={g} link={link} /> : (
        <button type="button" disabled={busy} onClick={() => void make()} className={big}>{t("games.shareLink")}</button>
      )}
    </div>
  );
}

/**
 * A host's tools for one open game beyond saying yes or no: players who might
 * suit it (only those who opted in), inviting by email, a link to share (for as
 * long as the host chooses), changing its details, and calling the game off,
 * which asks first. On a game that has stopped taking players, only what still
 * works there: withdrawing its links, changing its details and calling it off.
 */
export function HostTools({ t, g, act, refresh, focused = false }: { t: T; g: OpenGame; act: Act; refresh?: () => Promise<void>; focused?: boolean }) {
  const [candidates, setCandidates] = useState<PlayerSuggestion[] | null>(null);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<MadeLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<{ id: number; name: string }[] | null>(null);
  const [cancelAsk, setCancelAsk] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [withdrawAsk, setWithdrawAsk] = useState(false);
  const [hours, setHours] = useState(LINK_MAX_HOURS);
  const lock = useRef(false);
  const places = gamePlaces(g);
  const small = "rounded-md border border-slate-300 px-2 py-0.5 text-xs font-medium hover:border-brand-500";
  if (g.status === "cancelled") return null;
  const open = g.status === "open";
  const choices = linkChoices(t, g);

  // Only explicit actions send invitations or create/withdraw a share link.
  // Keep inputs and suggestions intact on refusal or an uncertain network result.
  async function request(url: string, body?: object) {
    if (lock.current) return null;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, body ? {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      } : { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) {
        if (accountDetour(data)) return null;
        const message = translateError(t, data) || data.error;
        setError(message);
        announce(message);
        return null;
      }
      return data;
    } catch {
      const message = t("err.SITE_BUSY");
      setError(message);
      announce(message);
      return null;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function said(message: string) {
    setNotice(message);
    announce(message);
  }

  async function showGroups() {
    const data = await request("/api/groups?mine=1");
    if (data) setGroups(((data.groups ?? []) as Group[]).filter((x) => x.mine?.status === "member").map((x) => ({ id: x.id, name: x.name })));
  }

  async function showCandidates() {
    const data = await request(`/api/games/${g.id}/candidates`);
    if (data) setCandidates(data.players ?? []);
  }

  async function makeLink() {
    const data = await request(`/api/games/${g.id}`, { action: "link", hours: choices.some((c) => c.hours === hours) ? hours : LINK_MAX_HOURS });
    if (data && typeof data.url === "string" && typeof data.expiresAt === "string") {
      setLink(data);
      announce(t("ann.done"));
    }
  }

  async function withdrawLinks() {
    const data = await request(`/api/games/${g.id}`, { action: "unlink" });
    if (data) {
      setLink(null);
      setWithdrawAsk(false);
      said(t("games.linksWithdrawn"));
    }
  }

  async function invite(url: string, body: object, onSuccess?: () => void) {
    const data = await request(url, body);
    if (!data) return;
    onSuccess?.();
    said(t("games.inviteSent"));
    try { await refresh?.(); } catch { /* Invitation already succeeded; do not ask the host to send it again. */ }
  }

  return (
    <div className="mt-2 space-y-2 border-t border-slate-100 pt-2" data-testid={`host-tools-${g.id}`}>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-brand-700">{notice}</p>}
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={() => void makeLink()} className={focused && !places.full ? buttonClass({ variant: "primary", size: "lg" }) : small}>
            {t("games.shareLink")}
          </button>
          {choices.length > 1 && (
            <label className="flex items-center gap-1 text-xs text-slate-600">
              {t("games.linkLasts")}
              <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="rounded-md border border-slate-300 px-2 py-1 text-xs" name="linkHours">
                {choices.map((c) => (
                  <option key={c.hours} value={c.hours}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {link && open && <LinkShare t={t} g={g} link={link} />}
      {!open && <p className="text-xs text-slate-600" data-testid={`closed-tools-${g.id}`}>{t("games.closedTools")}</p>}
      {open && <details open={focused ? undefined : true} className="rounded-lg border border-slate-200 p-3" data-testid="recruit-invite-options">
        <summary className="cursor-pointer font-medium">{t("games.inviteOptions")}</summary>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy} onClick={() => void showCandidates()} className={focused ? buttonClass({ variant: "secondary", size: "lg" }) : small}>{t("games.suggestedPlayers")}</button>
            <button type="button" disabled={busy} onClick={() => void showGroups()} className={focused ? buttonClass({ variant: "secondary", size: "lg" }) : small}>{t("groups.inviteToGame")}</button>
            {g.seriesId !== null && <button type="button" disabled={busy} onClick={() => void invite(`/api/games/${g.id}`, { action: "inviteRegulars" })} className={small}>{t("games.inviteRegulars")}</button>}
          </div>
      {groups && (
        <div className="flex flex-wrap gap-2" data-testid="my-groups">
          {groups.length === 0 ? (
            <span className="text-xs text-slate-500">{t("groups.none")}</span>
          ) : (
            groups.map((x) => (
              <button
                key={x.id}
                disabled={busy}
                onClick={() => void invite(`/api/groups/${x.id}`, { action: "inviteToGame", gameId: g.id }, () => setGroups(null))}
                className={small}
              >
                {x.name}
              </button>
            ))
          )}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void invite(`/api/games/${g.id}`, { action: "invite", email }, () => setEmail(""));
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <input
          type="email"
          required
          placeholder={t("games.inviteEmail")}
          aria-label={t("games.inviteEmail")}
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-md border border-slate-300 px-2 py-1 text-xs"
          name="inviteEmail"
        />
        <button disabled={busy} className={small}>{t("games.invite")}</button>
      </form>
      {candidates &&
        (candidates.length === 0 ? (
          <p className="text-xs text-slate-500">{t("games.noCandidates")}</p>
        ) : (
          <ul className="space-y-1" data-testid="candidates">
            {candidates.map((c) => (
              <li key={c.userId} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium">
                  {c.name} ({t(`games.level.${c.level}`)}){c.withinKm !== null && ` · ${t("games.withinKm", { km: c.withinKm })}`}
                </span>
                <span className="text-slate-500">{c.reasons.map((r) => reasonText(t, r)).join(" · ")}</span>
                <button
                  disabled={busy}
                  onClick={() => void invite(`/api/games/${g.id}`, { action: "invite", userId: c.userId }, () => setCandidates((list) => list?.filter((x) => x.userId !== c.userId) ?? null))}
                  className={small}
                >
                  {t("games.invite")}
                </button>
              </li>
            ))}
          </ul>
        ))}
        </div>
      </details>}
      <details open={focused ? undefined : true} className="rounded-lg border border-slate-200 p-3" data-testid="recruit-management-options">
        <summary className="cursor-pointer font-medium">{t("games.manageOptions")}</summary>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={() => setWithdrawAsk(true)} className={small}>{t("games.unlink")}</button>
          <button type="button" onClick={() => setEditing((on) => !on)} className={small} aria-expanded={editing}>{t("games.edit.button")}</button>
          <button type="button" onClick={() => setCancelAsk(true)} className={`${small} text-red-700`}>{t("games.cancelGame")}</button>
        </div>
        {withdrawAsk && <div className="mt-2 space-y-2 rounded-lg border border-slate-200 p-2 text-sm">
          <p>{t("games.unlinkConfirm")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void withdrawLinks()} className={small}>{t("games.unlink")}</button>
            <button type="button" disabled={busy} onClick={() => setWithdrawAsk(false)} className={small}>{t("dlg.notNow")}</button>
          </div>
        </div>}
        {cancelAsk && <CancelAsk t={t} g={g} act={act} close={() => setCancelAsk(false)} />}
        {editing && <EditGame t={t} g={g} refresh={refresh} />}
      </details>
    </div>
  );
}

/**
 * Calling one game off tells everybody in it and has the venue refund every share paid, so it asks first, in the page,
 * saying how many are told and how many paid shares go back; Cancel leaves everything as it was. Counted from the
 * players' own rows where the host's view has them, else from the counts the game carries.
 */
function CancelAsk({ t, g, act, close }: { t: T; g: OpenGame; act: Act; close: () => void }) {
  const players = g.players;
  const told = players ? players.filter((p: GamePlayer) => TOLD.includes(p.status)).length : g.joined + g.held + g.waiting;
  const paid = players ? players.filter((p: GamePlayer) => p.status === "accepted" && p.paid).length : 0;
  return (
    <div role="group" aria-labelledby={`cancel-ask-${g.id}`} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm" data-testid={`cancel-ask-${g.id}`}>
      <p id={`cancel-ask-${g.id}`} className="font-semibold text-red-900">
        {t("games.cancelAsk.title")}
      </p>
      <p className="mt-1 text-red-900">
        {told > 0 ? t.plural("games.cancelAsk.players", told) : t("games.cancelAsk.nobody")}
        {paid > 0 && ` ${t.plural("games.cancelAsk.paid", paid)}`} {t("games.cancelAsk.court")}
      </p>
      <div className="mt-2 flex gap-2">
        <button
          onClick={() => {
            close();
            void act(`/api/games/${g.id}`, { action: "cancel" }, t("games.cancelledGame"));
          }}
          className="rounded-md bg-red-700 px-3 py-1 text-xs font-semibold text-white hover:bg-red-800"
        >
          {t("games.cancelGame")}
        </button>
        <button onClick={close} className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium hover:border-slate-400">
          {t("queue.cancel")}
        </button>
      </div>
    </div>
  );
}

/**
 * Changing an open game's places, share, level, note, title, format or what to bring (lib/games.ts editGame); for a
 * weekly game's date, this date only or this and later dates. Only what was changed is sent, so a title, format or kit
 * left as it was is kept as it is. The share cannot change once anybody has paid theirs: the field says so and stays as it
 * is. What was saved, what the server refused, and what was left as it was on later dates, is said in the form.
 */
function EditGame({ t, g, refresh }: { t: T; g: OpenGame; refresh?: () => Promise<void> }) {
  const [spots, setSpots] = useState(g.spots);
  const [share, setShare] = useState(String(g.share));
  const [level, setLevel] = useState<Level | "">(g.level ?? "");
  const [note, setNote] = useState(g.note ?? "");
  const [title, setTitle] = useState(g.title ?? "");
  const [format, setFormat] = useState<GameFormat | "">(g.format ?? "");
  const [kit, setKit] = useState<GameKit[]>(g.equipment ?? []);
  const formats = gameFormatsFor(g.sport);
  const kits = gameKitFor(g.sport);
  const [later, setLater] = useState(false);
  const [said, setSaid] = useState<{ error?: string; notice?: string } | null>(null);
  const paid = (g.players ?? []).some((p: GamePlayer) => p.paid);
  const input = "rounded-md border border-slate-300 px-2 py-1 text-xs";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaid(null);
    const res = await fetch(`/api/games/${g.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "edit",
        spots,
        share: Number(share),
        level: level || null,
        note,
        ...(title.trim() !== (g.title ?? "") ? { title: title.trim() || null } : {}),
        ...((format || null) !== (g.format ?? null) ? { format: format || null } : {}),
        ...(kit.join() !== (g.equipment ?? []).join() ? { equipment: kit } : {}),
        later,
      }),
    });
    const data = await readJson(res);
    if (!res.ok) return setSaid({ error: translateError(t, data) || data.error });
    const done = data.later as { changed: number; skipped: { date: string; reason: string }[] } | undefined;
    const lines = [later && g.seriesId !== null ? t.plural("games.edit.savedLater", done?.changed ?? 0) : t("games.edit.saved")];
    for (const x of done?.skipped ?? []) lines.push(t("games.edit.skipped", { dates: shortDate(x.date, t.locale, true), reason: translateError(t, x.reason) }));
    setSaid({ notice: lines.join(" ") });
    await refresh?.();
  }

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 p-2 text-xs" data-testid={`edit-game-${g.id}`}>
      <label className="flex flex-col text-slate-500">
        {t("games.spots")}
        <input type="number" min={1} value={spots} onChange={(e) => setSpots(Number(e.target.value))} className={`w-16 ${input}`} name="spots" />
      </label>
      <label className="flex flex-col text-slate-500">
        {t("games.shareEach")}
        <input type="number" min={0} step="0.5" value={share} disabled={paid} onChange={(e) => setShare(e.target.value)} className={`w-20 ${input}`} name="share" />
      </label>
      <div className="flex max-w-xs flex-col gap-1">
        <label className="flex flex-col text-slate-500">
          {t("games.levelWanted")}
          <select value={level} onChange={(e) => setLevel(e.target.value as Level | "")} className={input} name="level">
            <option value="">{t("games.allLevels")}</option>
            {LEVELS.map((l) => (
              <option key={l} value={l} title={t(levelHintPhrase(l, g.sport))}>
                {t(`games.level.${l}`)}
              </option>
            ))}
          </select>
        </label>
        <LevelHint level={level} sport={g.sport} className="text-slate-500" />
      </div>
      <label className="flex min-w-0 flex-1 flex-col text-fg-muted">
        {t("games.note")}
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className={`min-w-0 ${input}`} name="note" />
      </label>
      <label className="flex basis-full flex-col text-slate-500 sm:basis-auto">
        {t("games.titleField")}
        <input value={title} maxLength={GAME_TITLE_MAX} placeholder={t("games.titlePlaceholder")} onChange={(e) => setTitle(e.target.value)} className={`sm:w-64 ${input}`} name="title" />
      </label>
      {formats.length > 0 && (
        <label className="flex flex-col text-slate-500">
          {t("games.format")}
          <select value={format} onChange={(e) => setFormat(e.target.value as GameFormat | "")} className={input} name="format">
            <option value="">{t("games.format.none")}</option>
            {formats.map((f) => (
              <option key={f} value={f}>
                {t(`games.format.${f}`)}
              </option>
            ))}
          </select>
        </label>
      )}
      {kits.length > 0 && (
        <fieldset className="flex basis-full flex-wrap gap-x-3 gap-y-1 text-slate-600">
          <legend className="text-slate-500">{t("games.sum.kit")}</legend>
          {kits.map((k) => (
            <label key={k} className="flex min-h-8 pointer-coarse:min-h-11 items-center gap-1">
              <input type="checkbox" checked={kit.includes(k)} onChange={(e) => setKit(e.target.checked ? kits.filter((x) => x === k || kit.includes(x)) : kit.filter((x) => x !== k))} name={`kit-${k}`} />
              {t(`games.kit.${k}`)}
            </label>
          ))}
        </fieldset>
      )}
      {g.seriesId !== null && (
        <fieldset className="flex gap-3 text-slate-600">
          <label className="flex items-center gap-1">
            <input type="radio" name={`edit-scope-${g.id}`} checked={!later} onChange={() => setLater(false)} />
            {t("games.edit.thisDate")}
          </label>
          <label className="flex items-center gap-1">
            <input type="radio" name={`edit-scope-${g.id}`} checked={later} onChange={() => setLater(true)} />
            {t("games.edit.later")}
          </label>
        </fieldset>
      )}
      <button className="rounded-md bg-brand-600 px-3 py-1 font-semibold text-white hover:bg-brand-700">{t("games.edit.save")}</button>
      {paid && <p className="w-full text-slate-600">{t("games.edit.paidNote")}</p>}
      {said?.error && (
        <p role="alert" className="w-full text-red-700">
          {said.error}
        </p>
      )}
      {said?.notice && (
        <p role="status" className="w-full text-emerald-700">
          {said.notice}
        </p>
      )}
    </form>
  );
}

/**
 * Block or report somebody in a game: shown to its host for each player, and to players for the host, under *More*, apart
 * from the answers (accept, decline, keep a place), so neither is tapped for the other.
 */
export function SafetyButtons({ t, userId, gameId, done }: { t: T; userId: number; gameId: number; done: (msg: string | null, error?: string) => void }) {
  const [reporting, setReporting] = useState(false);
  const small = "inline-flex min-h-11 items-center rounded-md border border-slate-200 px-3 text-sm text-slate-600 hover:border-red-400 sm:min-h-8";
  async function send(url: string, body: object, ok: string) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await readJson(res);
    done(res.ok ? ok : null, res.ok ? undefined : data.error);
  }
  return (
    <details className="inline-block text-sm" data-testid="safety-more">
      <summary className="inline-flex min-h-11 cursor-pointer items-center px-1 text-sm text-slate-600 underline sm:min-h-8">{t("games.more")}</summary>
      <span className="mt-1 flex flex-wrap items-center gap-2">
        <button onClick={() => void send("/api/players/blocks", { userId }, t("games.blockedDone"))} className={small}>
          {t("games.block")}
        </button>
        {reporting ? (
          <select
            autoFocus
            defaultValue=""
            onChange={(e) => {
              setReporting(false);
              if (e.target.value) void send("/api/players/reports", { userId, gameId, reason: e.target.value }, t("games.reportDone"));
            }}
            className="min-h-11 rounded border border-slate-300 text-sm sm:min-h-8"
            aria-label={t("games.reportReason")}
          >
            <option value="">{t("games.reportReason")}</option>
            {(["no_show", "abuse", "spam", "safety", "other"] as const).map((r) => (
              <option key={r} value={r}>
                {t(`games.reason.${r}`)}
              </option>
            ))}
          </select>
        ) : (
          <button onClick={() => setReporting(true)} className={small}>
            {t("games.report")}
          </button>
        )}
      </span>
    </details>
  );
}
