"use client";

import { readJson } from "@/lib/read-response";
import { useCallback, useEffect, useState } from "react";
import type { Admin } from "@/lib/admin-auth";
import type { ManagedVenue } from "./shared";
import { useUnsaved } from "./unsaved";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { LanguageChoice } from "./LanguageChoice";
import { staffLocales } from "@/lib/staff-locales";
import { useAskText, useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

type Account = Admin & { manageable?: boolean };
interface Invitation {
  id: number;
  adminId: number | null;
  name: string;
  email: string;
  venueId: number | null;
  businessId: number | null;
  role: "manager" | "desk";
  invitedBy: string | null;
  sentAt: string;
  expired: boolean;
  manageable?: boolean;
}

/**
 * Staff accounts under *Venues & staff* (lib/staff-accounts.ts): who works
 * where, in what role, and the invitations not yet accepted. The platform
 * owner manages every account, a business manager their business's, and a
 * branch manager their own branch's front desk; the server says which rows
 * the signed-in account may change (`manageable`).
 *
 * New staff are invited by email to choose their own password; only where
 * the install cannot send email does the manager give one.
 */
export function StaffAccounts({ admin, venues, onError, onNotice }: { admin: Admin; venues: ManagedVenue[]; onError: (e: string | null) => void; onNotice: (n: string | null) => void }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const isOwner = admin.venueId === null && admin.businessId === null;
  const isManager = admin.businessId !== null;
  const branchManager = admin.venueId !== null && admin.role === "manager";
  // "" another platform owner, "business" a manager of the whole business, an id that branch. A business with one branch starts
  // on that branch's front desk, the least a new person needs, never on a manager of everything (B91); with several, the
  // manager chooses, starting from the business as before.
  const staffDefault = branchManager ? String(admin.venueId) : isManager ? (venues.length === 1 ? String(venues[0].id) : "business") : "";
  const blank = { name: "", email: "", password: "", venueId: staffDefault, role: "desk", locale: "" };
  const [newStaff, setNewStaff] = useState(blank);
  // A person typed in and not yet added: asked about before it is thrown away (./unsaved.tsx).
  useUnsaved(newStaff.name.trim() !== "" || newStaff.email.trim() !== "" || newStaff.password !== "");
  // The branches can arrive after the form: an untouched form follows the default they give.
  useEffect(() => {
    setNewStaff((n) => (n.name === "" && n.email === "" ? { ...n, venueId: staffDefault } : n));
  }, [staffDefault]);
  const [admins, setAdmins] = useState<Account[] | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [options, setOptions] = useState<{ invitations: boolean; typedPassword: boolean }>({ invitations: true, typedPassword: false });
  const [editing, setEditing] = useState<{ id: number; name: string; email: string } | null>(null);
  // A name or email being changed and not yet saved.
  const editedFrom = editing ? admins?.find((a) => a.id === editing.id) : undefined;
  useUnsaved(!!editing && !!editedFrom && (editing.name !== editedFrom.name || editing.email !== editedFrom.email));
  // Giving an account another branch, with its role there (ADR 0092): the owner's and a business manager's.
  const mayBranch = isOwner || isManager;
  const [adding, setAdding] = useState<{ id: number; venueId: string; role: "manager" | "desk" } | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const [askDialog, askText] = useAskText();
  // The reset asks two things in turn: the second in its own dialog, so it opens empty.
  const [askCodeDialog, askCode] = useAskText();
  const nameOfVenue = (id: number) => venues.find((v) => v.id === id)?.name ?? t("vn.venueN", { id });

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/admins", { cache: "no-store" });
    if (!res.ok) return;
    const data = await readJson(res);
    setAdmins(data.admins);
    setInvitations(data.invitations ?? []);
    setOptions({ invitations: data.invitationsPossible !== false, typedPassword: !!data.typedPassword });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(url: string, method: string, body: unknown, okMessage: string | ((data: Record<string, unknown>) => string), after?: () => void) {
    onError(null);
    onNotice(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("vn.requestFailed")));
      const said = typeof okMessage === "string" ? okMessage : okMessage(data);
      onNotice(said);
      announce(said);
      after?.();
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : t("vn.requestFailed"));
    }
  }

  const inputClass = "rounded-md border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 focus:border-brand-500 focus:outline-none";
  const labelClass = "flex flex-col text-xs font-medium text-fg-muted";
  const placeOf = (a: { venueId: number | null; businessId: number | null; businessName?: string | null }) =>
    a.businessId !== null ? (
      <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">{t("vn.managerOf", { business: a.businessName ?? admin.businessName ?? "" })}</span>
    ) : a.venueId === null ? (
      <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-700">{t("vn.platformOwner")}</span>
    ) : (
      <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
        {venues.find((v) => v.id === a.venueId)?.name ?? t("vn.venueN", { id: a.venueId })}
      </span>
    );
  // Typing a password is offered only where the install cannot email an invitation; blank then invites if it can.
  const typed = options.typedPassword;

  return (
    <section>
      {confirmDialog}
      {askDialog}
      {askCodeDialog}
      <h2 className="text-lg font-bold">{t("vn.staffAccounts")}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {isOwner ? t("vn.staffIntroOwner") : isManager ? t("vn.staffIntroManager") : t("r9a.staffIntroBranch")}
      </p>
      {admins && (
        <ScrollRegion label={t("vn.staffAccounts")} className="mt-3 rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                {[t("c.name"), t("c.email"), t("vn.scope"), ""].map((h, i) => (
                  <th key={i} className="px-3 py-2 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {admins.map((a) => (
                <tr key={a.id} className="border-b border-slate-100 last:border-0">
                  {editing?.id === a.id ? (
                    <>
                      <td className="px-3 py-2">
                        <input autoComplete="off" aria-label={t("r9a.nameOf", { name: a.name })} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={`w-36 ${inputClass}`} />
                      </td>
                      <td className="px-3 py-2">
                        <input type="email" autoComplete="off" aria-label={t("r9a.emailOf", { name: a.name })} value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} className={`w-52 ${inputClass}`} />
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-2 font-medium">{a.name}</td>
                      <td className="px-3 py-2">{a.email}</td>
                    </>
                  )}
                  <td className="px-3 py-2">
                    {a.heldBranches && (a.heldBranches.length > 1 || (mayBranch && a.manageable)) ? (
                      /* Branch staff of a business: each branch they work at with the role there; the owner and a business manager give
                         another, change a role and take one off (lib/staff-accounts.ts). */
                      <span className="flex flex-col gap-1">
                        {a.heldBranches.map((b) => (
                          <span key={b.venueId} className="inline-flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">{nameOfVenue(b.venueId)}</span>
                            {a.manageable && mayBranch ? (
                              <select
                                aria-label={t("vn.roleAtOf", { name: a.name, branch: nameOfVenue(b.venueId) })}
                                value={b.role}
                                onChange={(e) => void send(`/api/admin/admins/${a.id}`, "PATCH", { role: e.target.value, venueId: b.venueId }, t("vn.roleChanged"))}
                                className="rounded-md border border-slate-300 px-1.5 py-0.5 text-xs"
                              >
                                <option value="manager">{t("vn.manager")}</option>
                                <option value="desk">{t("vn.desk")}</option>
                              </select>
                            ) : (
                              <span className="text-xs text-slate-500">{b.role === "desk" ? t("vn.desk") : t("vn.manager")}</span>
                            )}
                            {a.manageable && mayBranch && (a.heldBranches?.length ?? 0) > 1 && (
                              <button
                                aria-label={t("vn.removeBranch", { name: a.name, branch: nameOfVenue(b.venueId) })}
                                title={t("vn.removeBranch", { name: a.name, branch: nameOfVenue(b.venueId) })}
                                onClick={async () => {
                                  if (
                                    !(await ask({
                                      title: t("vn.removeBranchConfirm", { name: a.name, branch: nameOfVenue(b.venueId) }),
                                      body: t("vn.removeBranchBody"),
                                      confirmLabel: t("vn.removeBranch", { name: a.name, branch: nameOfVenue(b.venueId) }),
                                      cancelLabel: t("c.neverMind"),
                                    }))
                                  )
                                    return;
                                  void send(`/api/admin/admins/${a.id}/branches`, "DELETE", { venueId: b.venueId }, t("vn.branchRemoved"));
                                }}
                                className="rounded-md px-1 text-xs text-red-600 hover:bg-red-50"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                        {a.manageable && mayBranch && venues.some((v) => !a.heldBranches?.some((b) => b.venueId === v.id)) &&
                          (adding?.id === a.id ? (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <select
                                aria-label={t("vn.addBranchFor", { name: a.name })}
                                value={adding.venueId}
                                onChange={(e) => setAdding({ ...adding, venueId: e.target.value })}
                                className="rounded-md border border-slate-300 px-1.5 py-0.5 text-xs"
                              >
                                <option value="">—</option>
                                {venues
                                  .filter((v) => !a.heldBranches?.some((b) => b.venueId === v.id))
                                  .map((v) => (
                                    <option key={v.id} value={v.id}>
                                      {v.name}
                                    </option>
                                  ))}
                              </select>
                              <select
                                aria-label={t("vn.addBranchRole")}
                                value={adding.role}
                                onChange={(e) => setAdding({ ...adding, role: e.target.value === "manager" ? "manager" : "desk" })}
                                className="rounded-md border border-slate-300 px-1.5 py-0.5 text-xs"
                              >
                                <option value="desk">{t("vn.desk")}</option>
                                <option value="manager">{t("vn.manager")}</option>
                              </select>
                              <button
                                disabled={adding.venueId === ""}
                                onClick={() =>
                                  void send(`/api/admin/admins/${a.id}/branches`, "POST", { venueId: Number(adding.venueId), role: adding.role }, t("vn.branchAdded"), () => setAdding(null))
                                }
                                className="rounded-md bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                              >
                                {t("c.save")}
                              </button>
                              <button onClick={() => setAdding(null)} className="rounded-md border border-slate-300 px-2 py-0.5 text-xs text-slate-600">
                                {t("c.cancel")}
                              </button>
                            </span>
                          ) : (
                            <button
                              onClick={() => setAdding({ id: a.id, venueId: "", role: "desk" })}
                              className="self-start text-xs font-medium text-brand-700 underline"
                            >
                              {t("vn.addBranch")}
                            </button>
                          ))}
                      </span>
                    ) : (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      {placeOf(a)}
                      {/* What they may do there: run the day, or set the venue up too. A branch manager changes no role. */}
                      {a.venueId !== null &&
                        (a.manageable && !branchManager ? (
                          <select
                            aria-label={t("vn.roleOf", { name: a.name })}
                            value={a.role}
                            onChange={(e) => void send(`/api/admin/admins/${a.id}`, "PATCH", { role: e.target.value }, t("vn.roleChanged"))}
                            className="rounded-md border border-slate-300 px-1.5 py-0.5 text-xs"
                          >
                            <option value="manager">{t("vn.manager")}</option>
                            <option value="desk">{t("vn.desk")}</option>
                          </select>
                        ) : (
                          <span className="text-xs text-slate-500">{a.role === "desk" ? t("vn.desk") : t("vn.manager")}</span>
                        ))}
                    </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {a.manageable &&
                      (editing?.id === a.id ? (
                        <>
                          <button
                            onClick={() =>
                              void send(
                                `/api/admin/admins/${a.id}`,
                                "PATCH",
                                { name: editing.name, email: editing.email },
                                (data) => (data.invited ? t("r9a.addressInvited", { email: editing.email }) : t("r9a.corrected")),
                                () => setEditing(null)
                              )
                            }
                            className="rounded-md bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-700"
                          >
                            {t("c.save")}
                          </button>
                          <button onClick={() => setEditing(null)} className="ml-1.5 rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600">
                            {t("c.cancel")}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => setEditing({ id: a.id, name: a.name, email: a.email })}
                            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                          >
                            {t("r9a.correct")}
                          </button>
                          <button
                            onClick={async () => {
                              if (!(await ask({ title: t("vn.removeConfirm", { email: a.email }), body: t("vn.removeBody"), confirmLabel: t("c.remove"), cancelLabel: t("c.neverMind"), tone: "danger" }))) return;
                              void send(`/api/admin/admins/${a.id}`, "DELETE", undefined, (data) => {
                                // What happened to the API keys and webhook addresses around the account (ADR 0064).
                                const c = data.credentials as { stopped: number; review: { keys: number; webhooks: number } } | undefined;
                                const review = (c?.review.keys ?? 0) + (c?.review.webhooks ?? 0);
                                return c && c.stopped + review > 0 ? t("sec.removedNote", { stopped: c.stopped, review }) : t("vn.removed");
                              });
                            }}
                            className="ml-1.5 rounded-md border border-red-300 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            {t("c.remove")}
                          </button>
                          {/* Two-factor resets are the owner's and a business manager's (lib/two-factor-reset.ts). */}
                          {!branchManager && (
                            <button
                              onClick={async () => {
                                // Only when they have lost both their authenticator and recovery codes (lib/two-factor-reset.ts).
                                const title = t("vn.resetPrompt", { email: a.email });
                                const reason = await askText({
                                  title,
                                  body: t("vn.resetBody"),
                                  label: t("vn.resetHow"),
                                  required: true,
                                  multiline: true,
                                  confirmLabel: t("vn.resetNext"),
                                  cancelLabel: t("c.cancel"),
                                });
                                if (!reason) return;
                                const code = await askCode({ title, label: t("vn.ownCode"), required: true, confirmLabel: t("vn.resetButton"), cancelLabel: t("c.cancel"), tone: "danger" });
                                if (!code) return;
                                void send(`/api/admin/admins/${a.id}/two-factor-reset`, "POST", { reason, code }, t("vn.resetDone"));
                              }}
                              className="ml-1.5 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              {t("vn.resetButton")}
                            </button>
                          )}
                        </>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      {invitations.length > 0 && (
        <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-700">{t("r9a.invitations")}</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{i.name}</span>
                <span className="text-slate-600">{i.email}</span>
                {placeOf(i)}
                {i.venueId !== null && <span className="text-xs text-slate-500">{i.role === "desk" ? t("vn.desk") : t("vn.manager")}</span>}
                <span className="text-xs text-slate-500">
                  {i.adminId !== null ? t("r9a.newAddress") : t("r9a.pending")} · {t("r9a.sentAt", { when: clock.when(i.sentAt, i.venueId) })}
                  {i.invitedBy ? ` · ${t("r9a.invitedBy", { name: i.invitedBy })}` : ""}
                </span>
                {i.expired && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">{t("r9a.expired")}</span>}
                {i.manageable && (
                  <span className="ml-auto flex gap-1.5">
                    <button
                      onClick={() => void send(`/api/admin/admins/invitations/${i.id}`, "POST", {}, t("r9a.resent", { email: i.email }))}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      {t("r9a.resend")}
                    </button>
                    <button
                      onClick={async () => {
                        if (!(await ask({ title: t("r9a.withdrawConfirm", { email: i.email }), body: t("r9a.withdrawBody"), confirmLabel: t("r9a.withdraw"), cancelLabel: t("c.neverMind") }))) return;
                        void send(`/api/admin/admins/invitations/${i.id}`, "DELETE", undefined, t("r9a.withdrawn"));
                      }}
                      className="rounded-md border border-red-300 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      {t("r9a.withdraw")}
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const body =
            newStaff.venueId === "business"
              ? { ...newStaff, venueId: null, businessId: admin.businessId }
              : { ...newStaff, venueId: newStaff.venueId ? Number(newStaff.venueId) : null };
          // A branch manager adds front desk; nobody's password is sent when there is none to send.
          const { password, ...rest } = { ...body, role: branchManager ? "desk" : body.role };
          void send(
            "/api/admin/admins",
            "POST",
            typed && password !== "" ? { ...rest, password } : rest,
            (data) => (data.invitation ? t("r9a.invited", { email: newStaff.email }) : t("vn.added", { name: newStaff.email })),
            () => setNewStaff(blank)
          );
        }}
        className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-slate-300 bg-white p-4"
      >
        <p className="w-full text-xs text-slate-500">{typed ? (options.invitations ? t("r9a.typedOrInvite") : t("r9a.noEmail")) : t("r9a.inviteHelp")}</p>
        {/* A new colleague's name and email, with the words above each box: never the manager's own, filled in by the browser. */}
        <label className={labelClass}>
          {t("c.name")}
          <input
            required minLength={2} autoComplete="off" value={newStaff.name}
            onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })}
            className={`mt-1 w-40 ${inputClass}`}
          />
        </label>
        <label className={labelClass}>
          {t("c.email")}
          <input
            required type="email" autoComplete="off" value={newStaff.email}
            onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
            className={`mt-1 w-52 ${inputClass}`}
          />
        </label>
        {typed && (
          <PasswordInput
            required={!options.invitations} minLength={8}
            // A new colleague's password: never the manager's own, filled in by the browser.
            autoComplete="new-password"
            label={t("vn.password")}
            labelClassName={labelClass}
            value={newStaff.password}
            onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
            className="mt-1 w-56"
            inputClassName={inputClass}
            text={{ show: t("c.showPassword"), hide: t("c.hidePassword") }}
          />
        )}
        {!branchManager && (
          <label className={labelClass}>
            {t("q8b.l.venue")}
            <select
              value={newStaff.venueId}
              onChange={(e) => setNewStaff({ ...newStaff, venueId: e.target.value })}
              className={`mt-1 ${inputClass}`}
            >
              {isOwner ? <option value="">{t("vn.ownerAll")}</option> : <option value="business">{t("vn.managerAll")}</option>}
              {venues.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </select>
          </label>
        )}
        {!branchManager && newStaff.venueId !== "" && newStaff.venueId !== "business" && (
          <label className={labelClass}>
            {t("vn.role")}
            <select
              value={newStaff.role}
              onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}
              title={t("vn.roleHelp")}
              className={`mt-1 ${inputClass}`}
            >
              <option value="desk">{t("vn.desk")}</option>
              <option value="manager">{t("vn.manager")}</option>
            </select>
          </label>
        )}
        {/* Their language, where known: the invitation, the dashboard and their emails are in it; they can change it. */}
        {staffLocales().length > 1 && (
          <label className={labelClass}>
            {t("sl8.lang.staff")}
            <LanguageChoice
              label={t("sl8.lang.staff")}
              value={newStaff.locale}
              onChange={(locale) => setNewStaff({ ...newStaff, locale })}
              locales={staffLocales()}
              className={`mt-1 ${inputClass}`}
            />
          </label>
        )}
        <button type="submit" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          {t("vn.addStaff")}
        </button>
      </form>
    </section>
  );
}
