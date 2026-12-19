"use client";

import { readJson } from "@/lib/read-response";
import { WhatsAppShare } from "@/components/WhatsAppShare";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { ActivityGlyph } from "@/components/Glyph";
import { sportLabel, translateError } from "@/lib/i18n";
import type { Group } from "@/lib/groups";
import { MessagesLink } from "@/components/MessagesLink";
import { YouthGroupPanel } from "@/components/YouthGroupPanel";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import "@/lib/phrases/games";
import { BACK_LINK } from "@/components/ui/player-surface";

/** One community group: asking to join or answering an invitation; for its organiser, who is in and who is asking. */
export default function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useT();
  const [group, setGroup] = useState<Group | null>(null);
  const [missing, setMissing] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async (): Promise<Group | null> => {
    const res = await fetch(`/api/groups/${id}`, { cache: "no-store" });
    if (!res.ok) {
      setMissing(true);
      return null;
    }
    const data = await readJson(res);
    setGroup(data.group);
    setSignedIn(Boolean(data.signedIn));
    return data.group as Group;
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  /** One change, then the group read again; `done` is what to say once it is made (a sentence, or read from the group as it now is). */
  async function post(url: string, body: object, done?: string | ((now: Group) => string | null)) {
    setError(null);
    setNotice(null);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await readJson(res);
    if (!res.ok) {
      const message = translateError(t, data) || data.error;
      setError(message);
      announce(message);
      return;
    }
    if (typeof done === "string") {
      setNotice(done);
      announce(done);
    }
    const now = await load();
    // Asking to join changes the button to where the request stands: said, as it is shown; any other change, that it worked.
    if (typeof done !== "string") announce((typeof done === "function" && now ? done(now) : null) ?? t("ann.done"));
  }

  const joined = (now: Group) => (now.mine?.status === "requested" ? t("groups.asked") : now.mine?.status === "member" ? t("groups.member") : null);

  if (missing) return <p className="text-slate-500">{t("groups.none")}</p>;
  if (!group) return null;
  const organiser = group.mine?.role === "organiser" && group.mine.status === "member";
  const small = "rounded-md border border-slate-300 px-2 py-0.5 text-xs font-medium hover:border-brand-500";
  const button = "rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700";

  return (
    <div className="max-w-2xl space-y-5">
      <Link href="/games/groups" className={BACK_LINK}>
        ← {t("groups.title")}
      </Link>
      <div>
        <h1 className="text-2xl font-bold">
          <ActivityGlyph sport={group.sport} /> {group.name}
        </h1>
        <p className="text-sm text-slate-600">
          {sportLabel(t, group.sport)}
          {group.area && ` · ${group.area}`} · {t.plural("groups.members", group.members)} · {t("groups.organiser")}: {group.organiserName}
        </p>
        {group.description && <p className="mt-2 text-sm">{group.description}</p>}
        {group.privacy === "public" && group.status === "active" && (
          // A public group is listed for anybody to ask to join; a private one is joined only by its organiser's invitation.
          <p className="mt-2">
            <WhatsAppShare
              testId="group-share"
              label={t("share.whatsapp")}
              text={t("groups.shareText", {
                name: group.name,
                sport: sportLabel(t, group.sport),
                area: group.area ? `, ${group.area}` : "",
                link: `${window.location.origin}/games/groups/${group.id}`,
              })}
            />
          </p>
        )}
      </div>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      {!signedIn ? (
        <Link href={`/login?next=/games/groups/${group.id}`} className={button}>
          {t("games.signInToJoin")}
        </Link>
      ) : !group.mine || ["left", "declined"].includes(group.mine.status) ? (
        group.status === "active" && (
          <button onClick={() => void post(`/api/groups/${group.id}`, { action: "join" }, joined)} className={button}>
            {t("groups.ask")}
          </button>
        )
      ) : group.mine.status === "requested" ? (
        <p className="text-sm text-slate-600">{t("groups.asked")}</p>
      ) : group.mine.status === "invited" ? (
        <div className="flex items-center gap-3 text-sm">
          {t("groups.invited")}
          <button onClick={() => void post(`/api/groups/${group.id}`, { action: "join" }, joined)} className={button}>
            {t("groups.join")}
          </button>
          <button onClick={() => void post(`/api/groups/${group.id}`, { action: "leave" })} className="underline">
            {t("games.declineInvite")}
          </button>
        </div>
      ) : (
        group.mine.status === "member" &&
        !organiser && (
          <button onClick={() => void post(`/api/groups/${group.id}`, { action: "leave" })} className={small}>
            {t("groups.leave")}
          </button>
        )
      )}

      {group.mine?.status === "member" && group.status === "active" && <MessagesLink kind="group" id={group.id} what="group" />}

      {/* A member hosting a game for the group: the ordinary way, a game opened from their own booking with this group's roll call (lib/roll-call.ts). */}
      {group.mine?.status === "member" && group.status === "active" && (
        <p className="text-sm text-slate-600" data-testid="organise-group-game">
          {/* The hosting form with this group already chosen for the roll call (B298). */}
          <Link href={`/games/host?group=${group.id}`} className="font-semibold text-brand-700 underline">
            {t("groups.organiseGame")}
          </Link>{" "}
          {t("groups.organiseHint")}
        </p>
      )}

      {group.roster && (
        <ul className="space-y-1 rounded-xl border border-slate-200 bg-white p-3 text-sm" data-testid="roster">
          {group.roster.map((m) => (
            <li key={m.memberId} className="flex flex-wrap items-center gap-2">
              <span>
                {m.name} ·{" "}
                {m.role === "organiser"
                  ? t("groups.organiser")
                  : m.status === "requested"
                    ? t("groups.wants")
                    : m.status === "invited"
                      ? t("games.status.invited")
                      : t("groups.member")}
              </span>
              {organiser && m.role !== "organiser" && m.status === "requested" && (
                <>
                  <button onClick={() => void post(`/api/groups/${group.id}/members/${m.memberId}`, { action: "accept" })} className={small}>
                    {t("games.accept")}
                  </button>
                  <button onClick={() => void post(`/api/groups/${group.id}/members/${m.memberId}`, { action: "decline" })} className={small}>
                    {t("games.decline")}
                  </button>
                </>
              )}
              {organiser && m.role !== "organiser" && m.status !== "requested" && (
                <button onClick={() => void post(`/api/groups/${group.id}/members/${m.memberId}`, { action: "remove" })} className={small}>
                  {t("games.remove")}
                </button>
              )}
            </li>
          ))}
          {/* Invited by email: nothing about who until they accept; the organiser withdraws one on a confirm, until then. */}
          {(group.emailInvites ?? []).map((x) => (
            <li key={`email-${x.id}`} className="flex flex-wrap items-center gap-2 text-slate-500" data-testid="email-invite">
              <span>{x.withdrawn ? t("rv7.withdrawnEmail") : t("gi7.invitedEmail")}</span>
              {/* The address the organiser typed, theirs only (B298): which one this is, and whether it was mistyped. */}
              {x.address && <span className="break-all font-medium text-slate-700" data-testid="email-invite-address">{x.address}</span>}
              {organiser && !x.withdrawn && (
                <button
                  onClick={async () => {
                    if (await ask({ title: t("rv7.withdrawTitle"), body: t("rv7.withdrawConfirm"), confirmLabel: t("rv7.withdraw"), cancelLabel: t("dlg.notNow"), tone: "danger" }))
                      void post(`/api/groups/${group.id}`, { action: "withdrawInvitation", invitationId: x.id }, t("rv7.withdrawnOk"));
                  }}
                  className={small}
                >
                  {t("rv7.withdraw")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {organiser && group.status === "active" && (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void post(`/api/groups/${group.id}`, { action: "invite", email }, t("games.inviteSent")).then(() => setEmail(""));
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input type="email" required placeholder={t("games.inviteEmail")} aria-label={t("games.inviteEmail")} autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm" name="groupInviteEmail" />
            <button className={small}>{t("games.invite")}</button>
          </form>
          <button onClick={() => void post(`/api/groups/${group.id}`, { action: "close" })} className={`${small} text-red-700`}>
            {t("groups.close")}
          </button>
          <YouthGroupPanel groupId={group.id} />
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
