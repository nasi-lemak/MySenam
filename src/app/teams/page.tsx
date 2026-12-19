"use client";

import { readJson } from "@/lib/read-response";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { useOfferedSports } from "@/components/OfferedSports";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ActivityGlyph } from "@/components/Glyph";
import { sportLabel, translateError } from "@/lib/i18n";
import { longDate, momentDay, region } from "@/lib/region";
import type { PendingTeamInvitation, Team } from "@/lib/teams";
import { EnterTeam } from "./EnterTeam";
import "@/lib/phrases/competitions";

/**
 * The teams you are on, or look after a child on, where a team you captain can be entered, and starting one
 * (lib/teams.ts). A team is a name your players share from event to event; it holds no court and no money. A new
 * team's sport is chosen, never assumed. Above them, the invitations by email waiting for this account, to the address it
 * has proved: each opens the same invitation page as the emailed link, by its number, under the same rules, or is declined
 * here (lib/teams.ts `declineInvitation`: the invitee only, recorded, never rate-limited).
 */
export default function TeamsPage() {
  const t = useT();
  const sports = useOfferedSports();
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [invitations, setInvitations] = useState<PendingTeamInvitation[]>([]);
  const [signedIn, setSignedIn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", sport: "", published: false });
  const [declined, setDeclined] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async () => {
    const res = await fetch("/api/teams", { cache: "no-store" });
    if (res.status === 401) {
      setSignedIn(false);
      return setTeams([]);
    }
    const data = await readJson(res);
    setTeams(data.teams ?? []);
    // Signed in: invitations sent to this account's email, so one is answered without the email (staging sends none).
    const inv = await fetch("/api/team-invitations", { cache: "no-store" }).catch(() => null);
    if (inv?.ok) setInvitations(((await readJson(inv)) as { invitations?: PendingTeamInvitation[] }).invitations ?? []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setError(null);
    if (!form.sport) return setError(t("tm.ui.chooseSport"));
    const res = await fetch("/api/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: form.name, sport: form.sport, published: form.published }),
    });
    const data = await readJson(res);
    if (!res.ok) return setError(translateError(t, data) || data.error);
    window.location.href = `/teams/${data.team.id}`;
  }

  async function decline(i: PendingTeamInvitation) {
    setError(null);
    setDeclined(null);
    const yes = await ask({
      title: t("tm.inv.declineTitle", { team: i.team }),
      body: t("tm.inv.declineBody", { team: i.team, by: i.by }),
      confirmLabel: t("tm.inv.decline"),
      cancelLabel: t("tm.inv.keep"),
    });
    if (!yes) return;
    const res = await fetch("/api/team-invitations", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invitationId: i.id }),
    });
    const data = await readJson(res);
    if (!res.ok) setError(translateError(t, data) || data.error);
    else setDeclined(t("tm.inv.declined", { team: i.team }));
    await load();
  }

  const input = "rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none";
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("tm.ui.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("tm.ui.intro")}</p>
      </div>
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {!signedIn ? (
        <p className="text-sm text-slate-600">
          <Link href="/login?next=/teams" className="text-brand-700 underline">
            {t("tm.ui.signIn")}
          </Link>
        </p>
      ) : null}
      {confirmDialog}
      {declined && (
        <p role="status" className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          {declined}
        </p>
      )}
      {signedIn && invitations.length > 0 && (
        <section className="space-y-2 rounded-xl border border-brand-200 bg-brand-50/50 p-4 text-sm" data-testid="team-invitations">
          <h2 className="font-semibold">{t("tm.inv.waiting")}</h2>
          <p className="text-slate-600">{t("tm.inv.waitingIntro")}</p>
          <ul className="space-y-2">
            {invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{t("tm.inv.waitingLine", { by: i.by, team: i.team, sport: sportLabel(t, i.sport), date: longDate(momentDay(i.expiresAt, region().timeZone), t.locale) })}</span>
                <span className="flex items-center gap-3">
                  <Link href={`/team-invitation?invitation=${i.id}`} className="font-medium text-brand-700 underline">
                    {t("tm.inv.see")}
                  </Link>
                  <button type="button" onClick={() => void decline(i)} className="text-slate-600 underline hover:text-red-700">
                    {t("tm.inv.decline")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!signedIn ? null : teams === null ? null : teams.length === 0 ? (
        <p className="text-sm text-slate-500">{t("tm.ui.none")}</p>
      ) : (
        <ul className="space-y-2">
          {teams.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-sm">
              <Link href={`/teams/${x.id}`} className="font-medium underline">
                <ActivityGlyph sport={x.sport} /> {x.name}
              </Link>
              <span className="text-slate-500">
                {sportLabel(t, x.sport)} · {t.plural("tm.ui.members", x.members)}
                {x.isCaptain && ` · ${t("tm.ui.captain")}`}
                {x.status === "archived" && ` · ${t("tm.ui.archived")}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {signedIn && teams && <EnterTeam t={t} teams={teams} />}
      {signedIn && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm"
        >
          <h2 className="w-full font-semibold">{t("tm.ui.create")}</h2>
          <label className="flex flex-col text-xs text-slate-500">
            {t("tm.ui.name")}
            <input required minLength={3} maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} name="teamName" />
          </label>
          <label className="flex flex-col text-xs text-slate-500">
            {t("tm.ui.sport")}
            <select required value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value })} className={input} name="teamSport">
              <option value="" disabled>
                {t("tm.ui.chooseSport")}
              </option>
              {sports.map((s) => (
                <option key={s} value={s}>
                  {sportLabel(t, s)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 pb-2 text-slate-600">
            <input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} />
            {t("tm.ui.publish")}
          </label>
          <button className="rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white hover:bg-brand-700">{t("tm.ui.create")}</button>
          <p className="w-full text-xs text-slate-500">{t("tm.ui.publishNote")}</p>
        </form>
      )}
      <p className="text-sm text-slate-600">
        <Link href="/team-leagues" className="text-brand-700 underline">
          {t("tml.title")}
        </Link>{" "}
        ·{" "}
        <Link href="/tournaments" className="text-brand-700 underline">
          {t("nav.tournaments")}
        </Link>
      </p>
    </div>
  );
}
