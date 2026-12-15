import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { PlayIntentAction } from "@/components/PlayIntentAction";
import { VenueDemandConsent } from "@/components/VenueDemandConsent";
import { myVenueDemandConsents } from "@/lib/court-fill-demand";
import { TellMeWhen } from "@/components/play/TellMeWhen";
import { ButtonLink, buttonClass } from "@/components/ui/Button";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { serverT } from "@/lib/locale";
import { sportLabel } from "@/lib/i18n";
import { isMarketplace } from "@/lib/mode";
import { currentStorefront } from "@/lib/storefront";
import { listAreas, sportsOfferedAt } from "@/lib/store";
import { INTENT_DAYS, INTENT_LENGTHS, intentFromQuery, intentQuery } from "@/lib/play-intent";
import { makeItHappen } from "@/lib/make-it-happen";
import { myPlayIntents } from "@/lib/play-intents";
import { myProposalConsents, myProposals, sessionCandidates, type CandidatesResult } from "@/lib/session-proposals";
import { ProposalConsent } from "@/components/play/ProposalConsent";
import { SessionPlayers } from "@/components/play/SessionPlayers";
import { SessionProposals } from "@/components/play/SessionProposals";
import { MakeItHappenAlternatives } from "@/components/play/MakeItHappenAlternatives";
import { addDays, formatHour, todayISO } from "@/lib/time";
import { currencySymbol, money, shortDate } from "@/lib/region";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

const field = "block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2";
const action = "inline-flex min-h-11 items-center font-semibold text-brand-700 underline";
const card = "space-y-2 rounded-xl border border-slate-200 bg-white p-4";

export default async function MakeItHappenPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isMarketplace() || await currentStorefront()) notFound();
  const q = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await getUserByToken(token).catch(() => null) : null;
  const [t, sports, areas, saved] = await Promise.all([serverT(), sportsOfferedAt(undefined, { courtsOnly: true }), listAreas(), user ? myPlayIntents(user.id) : Promise.resolve([])]);
  const demandConsents = new Set(user ? await myVenueDemandConsents(user.id) : []);
  const pairing = new Set(user ? await myProposalConsents(user.id) : []);
  const proposals = user ? await myProposals(user.id) : [];
  // Players for the person's own requests they let compatible players propose on: the three soonest, each a court search.
  const candidates = new Map<string, CandidatesResult>();
  if (user) for (const s of saved.filter(s => pairing.has(s.id) && s.people === 1).slice(0, 3)) candidates.set(s.id, await sessionCandidates(user.id, s.id));
  const intent = intentFromQuery(q, sports, areas);
  const run = q.run === "1";
  const result = run && intent ? await makeItHappen(intent, user?.id ?? null) : null;
  const today = todayISO();
  const startSport = typeof q.sport === "string" && sports.includes(q.sport) ? q.sport : "";
  const startArea = typeof q.area === "string" && areas.includes(q.area) ? q.area : "";
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const time = (a: number, b: number) => formatHour(a, t.locale) + " – " + formatHour(b, t.locale);
  const form = (
    <form action="/make-it-happen" method="get" className="space-y-2">
      <input type="hidden" name="run" value="1" />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">{t("intent.sport")}
          <select required name="sport" defaultValue={intent?.sport ?? startSport} className={field}>
            <option value="">{t("intent.choose")}</option>
            {sports.map(s => <option key={s} value={s}>{sportLabel(t, s)}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">{t("intent.area")}
          <select required name="area" defaultValue={intent?.area ?? startArea} className={field}>
            <option value="">{t("intent.choose")}</option>
            {areas.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">{t("intent.date")}
          <input required type="date" name="date" min={today} max={addDays(today, INTENT_DAYS)} defaultValue={intent?.date ?? addDays(today, 1)} className={field}/>
        </label>
        <label className="text-sm font-medium">{t("intent.people")}
          <select name="people" defaultValue={intent?.people ?? 1} className={field}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">{t("intent.from")}
          <select name="from" defaultValue={intent?.fromHour ?? 18} className={field}>{hours.map(h => <option key={h} value={h}>{formatHour(h, t.locale)}</option>)}</select>
        </label>
        <label className="text-sm font-medium">{t("intent.to")}
          <select name="to" defaultValue={intent?.toHour ?? 21} className={field}>{hours.map(h => <option key={h} value={h}>{formatHour(h, t.locale)}</option>)}</select>
        </label>
        <label className="text-sm font-medium">{t("intent.duration")}
          <select name="minutes" defaultValue={intent?.minutes ?? 60} className={field}>{INTENT_LENGTHS.map(n => <option key={n} value={n}>{t("intent.minutes", { n })}</option>)}</select>
        </label>
        <label className="text-sm font-medium">{t("intent.budget", { currency: currencySymbol() })}
          <input name="budget" type="number" min="0" max="10000" step="0.01" defaultValue={intent?.maxShare ?? ""} className={field} />
        </label>
      </div>
      <p className="text-sm text-slate-600">{t("intent.budgetExplain")}</p>
      {run && !intent && <p role="alert" className="text-sm text-red-700">{t("intent.invalid")}</p>}
      <button type="submit" className={buttonClass({ full: true })}>{t("intent.search")}</button>
    </form>
  );
  return <div className="mx-auto max-w-3xl space-y-6 py-4">
    <header className="space-y-2">
      <Link href="/play" className={action}>{t("nav.play")}</Link>
      <h1 className="text-3xl font-extrabold">{t("intent.title")}</h1>
      <p className="text-slate-600">{t("intent.intro")}</p>
    </header>
    {/* With results showing, the choices fold to one line, so a phone opens on what was found, not on eight fields. */}
    {result && intent ? <details className={card}>
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="font-semibold">{[sportLabel(t, intent.sport), intent.area, shortDate(intent.date, t.locale, true), time(intent.fromHour, intent.toHour), t.plural("cmp.players", intent.people)].join(" · ")}</span>
        <span className="text-sm font-semibold text-brand-700 underline">{t("intent.change")}</span>
      </summary>
      <div className="pt-3">{form}</div>
    </details> : <div className={card}>{form}</div>}
    {result && intent && <>
      {result.nothing && <MakeItHappenAlternatives intent={intent} alternatives={result.alternatives} />}
      <p className="text-sm text-slate-600">{t("intent.liveExplain")}</p>
      {/* With nothing found as asked, the empty lists are left out: the sentence and the alternatives above say it. */}
      {!result.nothing && <><section className={card}>
        <h2 className="text-xl font-bold">{t("intent.joinTitle")}</h2>
        <p className="text-sm text-slate-600">{t("intent.joinExplain")}</p>
        {result.games.length === 0 ? <p>{t("intent.noGames")}</p> : <ul className="divide-y divide-slate-200">
          {result.games.map(g => <li key={g.id} className="space-y-1 py-3">
            <p className="font-semibold">{g.venue} · {g.court}</p>
            <p className="text-sm">{time(g.start, g.end)} · {t("intent.gamePrice", { price: money(g.share), n: g.places })}</p>
            <Link href={g.href} className={action}>{t(g.autoAccept ? "intent.reviewGame" : "intent.requestGame")}</Link>
          </li>)}
        </ul>}
      </section>
      <section className={card}>
        <h2 className="text-xl font-bold">{t("intent.classTitle")}</h2>
        <p className="text-sm text-slate-600">{t("intent.classExplain")}</p>
        {result.classes.length === 0 ? <p>{t("intent.noClasses")}</p> : <ul className="divide-y divide-slate-200">
          {result.classes.map(c => <li key={c.id} className="space-y-1 py-3">
            <p className="font-semibold">{c.name} · {c.venue}</p>
            <p className="text-sm">{time(c.start, c.end)} · {t("intent.classPrice", { price: money(c.price), n: c.places })}</p>
            <Link href={c.href} className={action}>{t("intent.reviewClass")}</Link>
          </li>)}
        </ul>}
      </section>
      <section className={card}>
        <h2 className="text-xl font-bold">{t("intent.courtTitle")}</h2>
        <p className="text-sm text-slate-600">{t("intent.courtExplain")}</p>
        {result.tooBroad ? <p>{t("intent.tooBroad")}</p> : result.courts.length === 0 ? <p>{t("intent.noCourts")}</p> : <ul className="divide-y divide-slate-200">
          {result.courts.map(c => <li key={c.href} className="space-y-1 py-3">
            <p className="font-semibold">{c.venue} · {c.court}</p>
            <p className="text-sm">{time(c.start, c.end)} · {t("intent.courtPrice", { price: money(c.total) })}</p>
            <Link href={c.href} className={action}>{t("intent.reviewCourt")}</Link>
          </li>)}
        </ul>}
        <div className="flex flex-wrap gap-4">
          <Link href={result.courtSearch} className={action}>{t("intent.allCourts")}</Link>
        </div>
      </section></>}
      {result.venues.length > 0 && <section className={card}>
        <h2 className="font-semibold">{t("intent.venues")}</h2>
        <p className="text-sm text-slate-600">{t("intent.venuesExplain")}</p>
        {result.venues.map(v => <Link key={v.id} href={`/venue/${v.id}?sport=${encodeURIComponent(intent.sport)}`} className={action + " block"}>{v.name}</Link>)}
      </section>}
      <section className={card}>
        <h2 className="font-semibold">{t("intent.notFound")}</h2>
        {/* Other players are found by the ways that feed the one game system (ADR 0016, 0111): a game hosted and opened to
            them, the suggested-game emails a player turns on, being suggested to hosts, and a saved request's own yes to
            sessions proposed by compatible players; each opt-in, for declared adults. */}
        <p className="text-sm">{t("intent.hostExplain")}</p>
        <ButtonLink href={result.hostSearch} variant="secondary">{t("intent.host")}</ButtonLink>
        {user ? <>
          <TellMeWhen sport={intent.sport} />
          <p className="text-sm text-slate-600">{t("intent.beFound")} <Link href="/games/preferences" className="font-semibold text-brand-700 underline">{t("games.preferences")}</Link></p>
          <PlayIntentAction key={intentQuery(intent)} intent={intent}/>
        </> : <>
          <p className="text-sm">{t("intent.saveExplain")}</p>
          <Link href={`/login?next=${encodeURIComponent("/make-it-happen?run=1&" + intentQuery(intent))}`} className={action}>{t("auth.signIn")}</Link>
        </>}
      </section>
    </>}
    {user && proposals.length > 0 && <SessionProposals proposals={proposals} />}
    {user && <section id="saved" className={card}>
      <h2 className="text-xl font-bold">{t("intent.savedTitle")}</h2>
      {saved.length === 0 ? <p className="text-sm">{t("intent.savedEmpty")}</p> : <ul className="divide-y divide-slate-200">
        {saved.map(s => <li key={s.id} className="min-w-0 space-y-2 py-3">
          <p className="font-semibold">{sportLabel(t, s.sport)} · {s.area}</p>
          <p className="text-sm">{shortDate(s.date, t.locale, true)} · {time(s.fromHour, s.toHour)} · {t("intent.people")}: {s.people}</p>
          <Link href={"/make-it-happen?run=1&" + intentQuery(s)} className={action}>{t("intent.searchAgain")}</Link>
          <VenueDemandConsent key={s.id + ":" + demandConsents.has(s.id)} id={s.id} on={demandConsents.has(s.id)} />
          <ProposalConsent key={s.id + ":pair:" + pairing.has(s.id)} id={s.id} on={pairing.has(s.id)} people={s.people} />
          {(() => {
            const found = candidates.get(s.id);
            return found?.ok ? <SessionPlayers intentId={s.id} date={s.date} players={found.players} gameFirst={found.gameFirst} /> : null;
          })()}
          <PlayIntentAction removeId={s.id} />
        </li>)}
      </ul>}
    </section>}
  </div>;
}
