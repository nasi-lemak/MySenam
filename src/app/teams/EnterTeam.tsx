"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { sportLabel, type T } from "@/lib/i18n";
import { todayISO } from "@/lib/time";
import type { Team } from "@/lib/teams";
import "@/lib/phrases/competitions";

/** What is taking teams for one sport: team leagues still forming and team tournaments open, before entries close. */
type Open = { leagues: { id: number; name: string }[]; tournaments: { id: number; name: string }[] };
type ListedLeague = { id: number; name: string; status: string; entriesCloseOn: string | null; startsOn: string };
type ListedTournament = ListedLeague & { entryKind: string };

/** Shown for each sport: enough to choose from, the rest on the lists. */
const SHOWN = 3;

/** Taking entries today: entries close on their own day, else on the first day (a team league's and a tournament's own rule). */
const takingEntries = (x: ListedLeague, status: string) => x.status === status && (x.entriesCloseOn ?? x.startsOn) >= todayISO();

async function openFor(sport: string): Promise<Open> {
  const q = `sport=${encodeURIComponent(sport)}`;
  const [l, tr] = await Promise.all([fetch(`/api/team-leagues?${q}`, { cache: "no-store" }), fetch(`/api/tournaments?${q}`, { cache: "no-store" })]);
  const leagues = ((l.ok ? (await readJson(l)).leagues : null) ?? []) as ListedLeague[];
  const tournaments = ((tr.ok ? (await readJson(tr)).tournaments : null) ?? []) as ListedTournament[];
  return {
    leagues: leagues.filter((x) => takingEntries(x, "forming")).slice(0, SHOWN).map(({ id, name }) => ({ id, name })),
    tournaments: tournaments.filter((x) => x.entryKind === "team" && takingEntries(x, "open")).slice(0, SHOWN).map(({ id, name }) => ({ id, name })),
  };
}

/**
 * Where a team can be entered (docs/features/tournaments.md#teams-enter): for each active team this account captains,
 * the team leagues and team tournaments of its sport taking entries now, each linking to its own page, where the
 * captain enters it with a roster (the entry's own checks apply there); with nothing open, the lists for the sport.
 * Entering is the captain's alone, so a member who captains none is only told the captain does it. Public lists only:
 * nothing here enters anything.
 */
export function EnterTeam({
  t,
  teams,
  oneTeam = false,
}: {
  t: T;
  teams: Pick<Team, "id" | "name" | "sport" | "status" | "isCaptain">[];
  /** On the team's own page: its name is the page's heading already. */
  oneTeam?: boolean;
}) {
  const captained = teams.filter((x) => x.isCaptain === true && x.status === "active");
  const sportsKey = [...new Set(captained.map((x) => x.sport))].sort().join(",");
  const [open, setOpen] = useState<Record<string, Open>>({});

  useEffect(() => {
    let live = true;
    const sports = sportsKey ? sportsKey.split(",") : [];
    void Promise.all(sports.map(async (s) => [s, await openFor(s).catch(() => ({ leagues: [], tournaments: [] }))] as const)).then((found) => {
      if (live) setOpen(Object.fromEntries(found));
    });
    return () => {
      live = false;
    };
  }, [sportsKey]);

  if (teams.length === 0) return null;
  if (captained.length === 0)
    return (
      <p className="text-sm text-slate-600" data-testid="enter-team">
        {t("tm.ui.captainEnters")}
      </p>
    );
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="enter-team">
      <h2 className="font-semibold">{t("tm.ui.enterTitle")}</h2>
      <p className="mt-1 text-sm text-slate-600">{t("tm.ui.enterIntro")}</p>
      <ul className="mt-3 space-y-3 text-sm">
        {captained.map((x) => {
          const o = open[x.sport];
          const sport = sportLabel(t, x.sport);
          const q = `?sport=${encodeURIComponent(x.sport)}`;
          return (
            <li key={x.id}>
              {!oneTeam && (
                <>
                  <span className="font-medium">{x.name}</span> <span className="text-slate-500">· {sport}</span>
                </>
              )}
              {o && o.leagues.length + o.tournaments.length > 0 ? (
                <ul className="mt-1 space-y-1">
                  {o.leagues.map((l) => (
                    <li key={`l${l.id}`}>
                      <Link href={`/team-leagues/${l.id}`} className="text-brand-700 underline">
                        {t("tm.ui.enterLeague", { name: l.name })}
                      </Link>
                    </li>
                  ))}
                  {o.tournaments.map((tr) => (
                    <li key={`t${tr.id}`}>
                      <Link href={`/tournaments/${tr.id}`} className="text-brand-700 underline">
                        {t("tm.ui.enterTournament", { name: tr.name })}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                o && (
                  <p className="mt-1 text-slate-600">
                    {t("tm.ui.enterNone", { sport })}{" "}
                    <Link href={`/team-leagues${q}`} className="text-brand-700 underline">
                      {t("tml.title")}
                    </Link>{" "}
                    ·{" "}
                    <Link href={`/tournaments${q}`} className="text-brand-700 underline">
                      {t("nav.tournaments")}
                    </Link>
                  </p>
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
