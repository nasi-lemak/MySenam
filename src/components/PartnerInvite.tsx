"use client";

import { useState } from "react";
import type { T } from "@/lib/i18n";
import type { PartnerState } from "@/lib/entry-partners";
import { shortDate } from "@/lib/region";
import { useConfirm, type ConfirmOptions } from "@/components/ui/ConfirmDialog";
import "@/lib/phrases/competitions";

/** Ending a partnership, asked in the page's own dialog: what stops, what stays, and that the other side is told (lib/entry-partners.ts, lib/place-partners.ts). */
export function partnerEndWords(t: T, title: "ptn.ui.removeTitle" | "ptn.ui.leaveTitle", body: "ptn.ui.removeConfirm" | "ptp.ui.removeConfirm" | "ptn.ui.leaveConfirm" | "ptp.ui.leaveConfirm", label: "ptn.ui.remove" | "ptn.ui.leave"): ConfirmOptions {
  return {
    title: t(title),
    body: `${t(body)} ${t("ptn.ui.otherTold")}`,
    confirmLabel: t(label),
    cancelLabel: t("dlg.notNow"),
    tone: "danger",
  };
}

/**
 * What the card is about: a tournament pair's entry (lib/entry-partners.ts), a league's or a ladder's pair's place
 * (lib/place-partners.ts), or a league place a guardian holds for a child, whose adult partner is named to them.
 */
export type PartnerWords = "entry" | "place" | "childPlace";

/**
 * A pair's entry or place of the account's own: its partner invited by email to see it with an account of their own, the
 * invitation out, or the partner who accepted, never named, except to the guardian of a child's place, who sees who
 * accepted. Optional: the typed name stays.
 */
export function PartnerInvite({ t, state, act, words = "entry" }: { t: T; state: PartnerState; act: (body: object) => Promise<void>; words?: PartnerWords }) {
  const [email, setEmail] = useState("");
  const [confirmDialog, ask] = useConfirm();
  const input = "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  const plain = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-brand-500";
  return (
    <section data-testid="partner-invite" className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
      <h2 className="font-semibold">{t("ptn.ui.title")}</h2>
      {state.accepted ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-slate-700">
            {words === "entry" ? t("ptn.ui.accepted") : words === "childPlace" && state.accepted.name ? t("ptp.ui.acceptedBy", { name: state.accepted.name }) : t("ptp.ui.accepted")}
          </p>
          <button
            type="button"
            className={plain}
            onClick={async () => {
              if (await ask(partnerEndWords(t, "ptn.ui.removeTitle", words === "entry" ? "ptn.ui.removeConfirm" : "ptp.ui.removeConfirm", "ptn.ui.remove"))) void act({ action: "end_partner" });
            }}
          >
            {t("ptn.ui.remove")}
          </button>
        </div>
      ) : (
        <>
          <p className="text-xs text-slate-500">{t(words === "entry" ? "ptn.ui.intro" : words === "childPlace" ? "ptp.ui.introChild" : "ptp.ui.intro")}</p>
          {state.invited && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="status" className="flex-1 text-slate-700">
                {t("ptn.ui.invited", { date: shortDate(state.invited.expiresAt.slice(0, 10), t.locale, true) })}
              </p>
              <button type="button" className={plain} onClick={() => void act({ action: "withdraw_partner_invitation" })}>
                {t("ptn.ui.withdraw")}
              </button>
            </div>
          )}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act({ action: "invite_partner", email }).then(() => setEmail(""));
            }}
          >
            <label className="flex flex-col text-xs font-medium text-slate-500">
              {t("ptn.ui.email")}
              <input required type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} className={`mt-1 ${input}`} />
            </label>
            <button className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">{t("ptn.ui.send")}</button>
          </form>
        </>
      )}
      {confirmDialog}
    </section>
  );
}

/** The entries this account is the partner on, having accepted: which, and a way to stop. */
export function PartneredEntries({
  t,
  entries,
  names,
  act,
}: {
  t: T;
  entries: { entryId: number; childName: string | null }[];
  names: Map<number, string>;
  act: (body: object) => Promise<void>;
}) {
  const [confirmDialog, ask] = useConfirm();
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map((p) => (
        <section key={p.entryId} data-testid="partnered-entry" className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm">
          <p className="flex-1 font-medium text-brand-900">
            {p.childName ? t("ptn.ui.partnerOnFor", { child: p.childName, name: names.get(p.entryId) ?? "" }) : t("ptn.ui.partnerOn", { name: names.get(p.entryId) ?? "" })}
          </p>
          <button
            type="button"
            className="text-slate-600 underline"
            onClick={async () => {
              if (await ask(partnerEndWords(t, "ptn.ui.leaveTitle", "ptn.ui.leaveConfirm", "ptn.ui.leave"))) void act({ action: "end_partner", entryId: p.entryId });
            }}
          >
            {t("ptn.ui.leave")}
          </button>
        </section>
      ))}
      {confirmDialog}
    </>
  );
}

/** The league or ladder places this account is the partner on, having accepted (lib/place-partners.ts): which, by its public name, and a way to stop. */
export function PartneredPlaces({ t, places, act }: { t: T; places: { playerId: number; name: string }[]; act: (body: object) => Promise<void> }) {
  const [confirmDialog, ask] = useConfirm();
  if (places.length === 0) return null;
  return (
    <>
      {places.map((p) => (
        <section key={p.playerId} data-testid="partnered-place" className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm">
          <p className="flex-1 font-medium text-brand-900">{t("ptp.ui.partnerOn", { name: p.name })}</p>
          <button
            type="button"
            className="text-slate-600 underline"
            onClick={async () => {
              if (await ask(partnerEndWords(t, "ptn.ui.leaveTitle", "ptp.ui.leaveConfirm", "ptn.ui.leave"))) void act({ action: "end_partner", playerId: p.playerId });
            }}
          >
            {t("ptn.ui.leave")}
          </button>
        </section>
      ))}
      {confirmDialog}
    </>
  );
}
