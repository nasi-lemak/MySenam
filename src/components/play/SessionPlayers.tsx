"use client";

import { useT } from "@/components/Language";
import { money } from "@/lib/region";
import type { SessionCandidate } from "@/lib/session-proposals";
import { ProposeButton } from "./ProposeButton";
import { reasonText, whenText } from "./session-text";
import "@/lib/phrases/games";

/**
 * Players with a compatible saved request who also asked for proposals, for one of the person's own requests: a first
 * name and initial, the reasons (a level, how far apart or the area, the hours both are free), and the session that suits
 * both, from court search now. Never a time window of theirs, a point or a contact.
 */
export function SessionPlayers({ intentId, date, players, gameFirst }: { intentId: string; date: string; players: SessionCandidate[]; gameFirst: boolean }) {
  const t = useT();
  return <div className="min-w-0 space-y-2 rounded-lg border border-slate-200 p-3" data-testid="session-players">
    <h3 className="font-semibold">{t("session.playersTitle")}</h3>
    <p className="text-sm text-slate-600">{t("session.playersExplain")}</p>
    {gameFirst ? <p className="text-sm">{t("session.gameFirst")}</p> : players.length === 0 ? <p className="text-sm">{t("session.noPlayers")}</p> :
      <ul className="divide-y divide-slate-200">
        {players.map(p => <li key={p.userId} className="min-w-0 space-y-1 py-3">
          <p className="break-words font-semibold">{p.name}</p>
          <ul className="list-disc space-y-0.5 pl-5 text-sm">{p.reasons.map(r => <li key={r.code} className="break-words">{reasonText(t, r)}</li>)}</ul>
          <p className="break-words text-sm">{t("session.court", { venue: p.session.venue, court: p.session.court, when: whenText(t, date, p.session.startMin) })}</p>
          <p className="text-sm">{t("session.price", { price: money(p.session.price), share: money(p.session.share) })}</p>
          <ProposeButton intentId={intentId} userId={p.userId} name={p.name} />
        </li>)}
      </ul>}
  </div>;
}
