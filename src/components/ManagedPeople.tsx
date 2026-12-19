"use client";

import { readJson } from "@/lib/read-response";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ManagedPerson, Relationship } from "@/lib/managed-people";
import type { AccountRequests } from "@/lib/guardian-requests";
import { hasPhrase, type Phrase, type T } from "@/lib/i18n";
import { useT } from "@/components/Language";
import PublicNamesPanel from "@/components/PublicNames";
import EmergencyContactPanel from "@/components/EmergencyContact";
import FamilyChildLinks from "@/components/FamilyChildLinks";
import Dialog from "@/components/Dialog";
import { Button, buttonClass } from "@/components/ui/Button";
import { useAskText, useConfirm } from "@/components/ui/ConfirmDialog";
import { FormError } from "@/components/ui/FormError";
import { announce } from "@/components/ui/Announcer";
import { intlTag } from "@/lib/region";

const RELATIONSHIPS: Relationship[] = ["parent", "guardian", "other"];

/** A refusal about somebody managed, in the customer's language: by its code where it has one. */
export function explainGuard(t: T, body: { error?: string; code?: string; vars?: Record<string, string | number> } | null | undefined): string {
  for (const key of body?.code ? [`guard.err.${body.code}`, `ptc.err.${body.code}`, `pbk.err.${body.code}`, `gv.err.${body.code}`, `gw5.err.${body.code}`] : [])
    if (hasPhrase(key)) return t(key as Phrase, body?.vars);
  return body?.error || t("guard.failed");
}

const EMPTY = { displayName: "", birthYear: "", relationship: "parent" as Relationship, authority: false };
const EMPTY_CODE = { code: "", relationship: "parent" as Relationship, authority: false };

/**
 * People this account manages (lib/managed-people.ts; ADR 0022): a child, or
 * somebody else the adult has authority for, who needs no login of their
 * own. Add, change and stop managing; nothing but a name, a birth year if an
 * activity needs one, and the adult's declared relationship and authority.
 * Another adult's request to become a guardian waits here for this
 * guardian's answer, and recent changes to who acts for each person can be
 * reported as a mistake (lib/guardian-requests.ts).
 *
 * One card per person (FAM-16, SYS-A8 of the product redesign audit): what they are to the account, their links, and
 * two buttons, *Edit* and *More for …*. The consequential choices (another guardian, their own login, a code for a
 * guardian a venue recorded, stop managing, stop being their guardian) are in that secondary sheet, and the two that
 * end something are confirmed in a dialog that says what happens. Adding somebody and entering a code are folded until
 * asked for.
 */
export default function ManagedPeople() {
  const t = useT();
  const [people, setPeople] = useState<ManagedPerson[] | null>(null);
  // The participant this account is the own login of, if any (lib/participants.ts).
  const [own, setOwn] = useState<{ id: number; displayName: string } | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codeForm, setCodeForm] = useState(EMPTY_CODE);
  const [requests, setRequests] = useState<AccountRequests | null>(null);
  // The person whose sheet of further choices is open.
  const [sheetFor, setSheetFor] = useState<ManagedPerson | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const [askDialog, askText] = useAskText();
  const formRef = useRef<HTMLDetailsElement>(null);

  const say = (text: string) => {
    setNotice(text);
    announce(text);
  };

  const load = useCallback(() => {
    fetch("/api/my/people?archived=1", { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((data) => {
        if (!data) return;
        setPeople(data.people);
        setOwn(data.own ?? null);
        setRequests(data.requests ?? null);
      })
      .catch(() => {});
  }, []);

  /** A code for another guardian, or for their own login: shown once (lib/participants.ts). */
  async function invite(p: ManagedPerson, purpose: "guardian" | "link" | "claim") {
    setSheetFor(null);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/my/people/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id, purpose }) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(explainGuard(t, data));
      const date = new Date(data.expiresAt).toLocaleDateString(intlTag(t.locale), { weekday: "short", day: "numeric", month: "short" });
      say(
        purpose === "guardian"
          ? t("ptc.invite.toGuardian", { code: data.code, date })
          : purpose === "claim"
            ? t("gw5.claim.code", { name: p.displayName, code: data.code, date })
            : t("ptc.invite.toLogin", { name: p.displayName, code: data.code, date })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("guard.failed"));
    } finally {
      setBusy(false);
    }
  }

  /** Stop managing them: archived, nothing deleted, and they can be brought back. Asked in a dialog first. */
  async function archive(p: ManagedPerson) {
    setSheetFor(null);
    const yes = await ask({
      title: t("hub.fam.archiveTitle", { name: p.displayName }),
      body: t("guard.archiveConfirm", { name: p.displayName }),
      confirmLabel: t("guard.archive"),
      cancelLabel: t("hub.fam.notNow"),
    });
    if (yes) await send("PATCH", { id: p.id, archived: true }, t("hub.fam.archived", { name: p.displayName }));
  }

  /** Stop being their guardian for good: nothing new from this account; what it made stays. The reason is optional. */
  async function end(p: ManagedPerson) {
    setSheetFor(null);
    const reason = { current: "" };
    const yes = await ask({
      title: t("hub.fam.endTitle", { name: p.displayName }),
      body: (
        <>
          <p>{t("ptc.endConfirm", { name: p.displayName })}</p>
          <ReasonField label={t("ptc.endReason")} onChange={(v) => (reason.current = v)} />
        </>
      ),
      confirmLabel: t("ptc.end"),
      cancelLabel: t("hub.fam.notNow"),
      tone: "danger",
    });
    if (yes) await send("PATCH", { id: p.id, end: true, reason: reason.current }, t("hub.fam.ended", { name: p.displayName }));
  }

  async function accept(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/my/people/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeForm.code, relationship: codeForm.relationship, ...(codeForm.authority ? { authority: true } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(explainGuard(t, data));
      say(
        data.as === "pending"
          ? t("gv.accept.pending", { name: data.person.displayName })
          : data.as === "guardian"
            ? t("ptc.accept.doneGuardian", { name: data.person.displayName })
            : data.as === "claimed"
              ? t("gw5.accept.claimed", { name: data.person.displayName })
              : t("ptc.accept.doneLinked", { name: data.person.displayName })
      );
      setCodeForm(EMPTY_CODE);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("guard.failed"));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => load(), [load]);

  /** An existing guardian's answer to another adult's request (lib/guardian-requests.ts answerRequest). */
  async function answer(id: number, name: string, agree: boolean) {
    // A refusal's reason is optional, asked in the page's own dialog (B132); closing it refuses nothing.
    const reason = agree
      ? undefined
      : await askText({
          title: t("gv.refuseTitle", { name }),
          label: t("gv.refuseReason"),
          multiline: true,
          confirmLabel: t("gv.refuse"),
          cancelLabel: t("hub.fam.notNow"),
          tone: "danger",
        });
    if (reason === null) return;
    await post("/api/my/people/requests", { id, agree, ...(reason ? { reason } : {}) }, agree ? t("gv.agreed", { name }) : t("gv.refused"));
  }

  /** Report a change to who acts for somebody as a mistake: flagged for a manager (lib/guardian-requests.ts reportMistake). */
  async function report(participantId: number, guardianshipId: number) {
    const note = await askText({
      title: t("gv.change.report"),
      body: t("gv.change.reportBody"),
      label: t("gv.change.reportPrompt"),
      multiline: true,
      confirmLabel: t("dlg.send"),
      cancelLabel: t("hub.fam.notNow"),
    });
    if (note === null) return;
    await post("/api/my/people/report", { id: participantId, guardianshipId, note }, t("gv.change.reportDone"));
  }

  async function post(url: string, body: Record<string, unknown>, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(explainGuard(t, data));
      say(done);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("guard.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>, done?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/my/people", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(explainGuard(t, data));
      setForm(EMPTY);
      setEditing(null);
      setAdding(false);
      if (done) say(done);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("guard.failed"));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const fields = {
      displayName: form.displayName,
      birthYear: form.birthYear.trim() === "" ? null : Number(form.birthYear),
      relationship: form.relationship,
      ...(form.authority ? { authority: true } : {}),
    };
    void (editing === null ? send("POST", fields) : send("PATCH", { id: editing, ...fields }));
  }

  if (people === null) return null;
  const live = people.filter((p) => !p.archivedAt);
  const archived = people.filter((p) => p.archivedAt);
  const field = "mt-1 block min-h-11 w-full rounded-md border border-slate-300 px-2 py-1.5 text-base";
  const formOpen = adding || editing !== null;
  return (
    <div id="people" className="scroll-mt-4 space-y-4" data-testid="managed-people">
      <div>
        <h3 className="text-base font-bold text-fg">{t("guard.title")}</h3>
        <p className="mt-1 text-sm text-fg-muted">{t("guard.intro")}</p>
      </div>
      <FormError id="people-error" message={error} />
      {notice && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-success-soft px-3 py-2 text-sm text-success">
          {notice}
        </p>
      )}
      {own && <p className="text-sm text-fg-muted">{t("ptc.own", { name: own.displayName })}</p>}
      {requests && requests.toAnswer.length > 0 && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-warning-soft p-3 text-sm">
          <p className="font-medium">{t("gv.toAnswer.title")}</p>
          {requests.toAnswer.map((r) => (
            <div key={r.id} className="space-y-1">
              <p>
                {t("gv.toAnswer.line", { proposed: r.proposedName, name: r.displayName, relationship: t(`guard.rel.${r.relationship}`) })}{" "}
                {r.venueName ? t("gv.toAnswer.by", { by: r.startedBy, venue: r.venueName }) : ""}
              </p>
              <p className="text-sm text-fg-muted">{t("gv.toAnswer.note", { name: r.displayName })}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="lg" disabled={busy} onClick={() => void answer(r.id, r.displayName, true)}>
                  {t("gv.agree")}
                </Button>
                <Button size="lg" variant="danger" disabled={busy} onClick={() => void answer(r.id, r.displayName, false)}>
                  {t("gv.refuse")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {requests?.pending.map((r) => (
        <p key={`pending-${r.id}`} className="text-sm text-fg-muted">
          {t("gv.pending.line", { name: r.displayName })}
        </p>
      ))}
      {requests?.paused.map((r, i) => (
        <p key={`paused-${i}`} className="text-sm text-warning">
          {t("gv.paused.line", { name: r.displayName })}
        </p>
      ))}
      {live.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {live.map((p) => (
            <li key={p.id} className="rounded-xl border border-line bg-surface p-4 shadow-sm" data-testid={`person-${p.id}`}>
              <p className="text-base font-semibold text-fg">{p.displayName}</p>
              <p className="text-sm text-fg-muted">
                {[
                  p.birthYear ? t("guard.born", { year: p.birthYear }) : null,
                  t(`guard.rel.${p.relationship}`),
                  p.otherGuardians > 0 ? t("ptc.others", { n: p.otherGuardians }) : null,
                  p.linked ? t("ptc.linked") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {requests?.changes
                .filter((c) => c.participantId === p.id)
                .map((c) => (
                  <p key={`${c.guardianshipId}-${c.kind}`} className="mt-1 text-sm text-fg-muted">
                    {t(c.kind === "added" ? "gv.change.added" : "gv.change.ended", { date: new Date(c.at).toLocaleDateString(intlTag(t.locale), { weekday: "short", day: "numeric", month: "short" }) })}{" "}
                    {c.kind === "added" &&
                      (c.reported ? (
                        t("gv.change.reported")
                      ) : (
                        <Button variant="link" size="lg" disabled={busy} onClick={() => void report(p.id, c.guardianshipId)}>
                          {t("gv.change.report")}
                        </Button>
                      ))}
                  </p>
                ))}
              <FamilyChildLinks person={p} />
              <PublicNamesPanel person={p} />
              <EmergencyContactPanel person={p} />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => {
                    setEditing(p.id);
                    setAdding(false);
                    setForm({ displayName: p.displayName, birthYear: p.birthYear ? String(p.birthYear) : "", relationship: p.relationship, authority: false });
                    window.requestAnimationFrame?.(() => formRef.current?.scrollIntoView?.({ block: "nearest" }));
                  }}
                >
                  {t("guard.edit")}
                </Button>
                <Button variant="quiet" size="lg" disabled={busy} onClick={() => setSheetFor(p)} aria-haspopup="dialog">
                  {t("hub.fam.more", { name: p.displayName })}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {sheetFor && (
        <PersonSheet
          t={t}
          person={sheetFor}
          busy={busy}
          onClose={() => setSheetFor(null)}
          onInvite={(purpose) => void invite(sheetFor, purpose)}
          onArchive={() => void archive(sheetFor)}
          onEnd={() => void end(sheetFor)}
        />
      )}
      {confirmDialog}
      {askDialog}
      {/* Adding somebody, or changing one: folded until asked for, open while a person is being changed. */}
      <details
        ref={formRef}
        open={formOpen}
        onToggle={(e) => {
          const open = (e.currentTarget as HTMLDetailsElement).open;
          if (open !== formOpen) {
            setAdding(open);
            if (!open) {
              setEditing(null);
              setForm(EMPTY);
            }
          }
        }}
        className="rounded-xl border border-line bg-surface px-4 py-2"
      >
        <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-primary">
          {editing === null ? (live.length === 0 ? t("hub.fam.addFirst") : t("hub.fam.addAnother")) : t("hub.fam.change", { name: form.displayName })}
        </summary>
        <form onSubmit={submit} className="space-y-3 pb-3 pt-1">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm text-fg-muted">
              {t("guard.name")}
              <input required maxLength={40} autoComplete="off" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} className={field} />
            </label>
            <label className="text-sm text-fg-muted">
              {t("guard.birthYear")}
              <input inputMode="numeric" maxLength={4} value={form.birthYear} onChange={(e) => setForm({ ...form, birthYear: e.target.value })} className={field} />
            </label>
            <label className="text-sm text-fg-muted">
              {t("guard.relationship")}
              <select value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value as Relationship })} className={field}>
                {RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {t(`guard.rel.${r}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.authority}
              onChange={(e) => setForm({ ...form, authority: e.target.checked })}
              className="mt-1 h-5 w-5"
              required={editing === null || people.find((p) => p.id === editing)?.relationship !== form.relationship}
            />
            {t("guard.authorityAdd")}
          </label>
          <p className="text-sm text-fg-subtle">
            {t("guard.declaredNote")} {t("guard.notDiscoverable")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="lg" busy={busy} busyLabel={t("auth.working")}>
              {editing === null ? t("guard.add") : t("guard.save")}
            </Button>
            {editing !== null && (
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  setEditing(null);
                  setForm(EMPTY);
                }}
              >
                {t("guard.cancel")}
              </Button>
            )}
          </div>
        </form>
      </details>
      {/* A code from another guardian, a venue or for one's own login: folded, as most accounts never have one. */}
      <details className="rounded-xl border border-line bg-surface px-4 py-2" data-testid="have-a-code">
        <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-primary">{t("ptc.accept.title")}</summary>
        <form onSubmit={accept} className="space-y-3 pb-3 pt-1">
          <p className="text-sm text-fg-muted">{t("gv.accept.intro")}</p>
          <p className="text-sm text-fg-muted">{t("gw5.accept.claimHint")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-fg-muted">
              {t("ptc.accept.code")}
              <input required maxLength={12} autoComplete="off" value={codeForm.code} onChange={(e) => setCodeForm({ ...codeForm, code: e.target.value })} className={field} />
            </label>
            <label className="text-sm text-fg-muted">
              {t("ptc.accept.relationship")}
              <select value={codeForm.relationship} onChange={(e) => setCodeForm({ ...codeForm, relationship: e.target.value as Relationship })} className={field}>
                {RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {t(`guard.rel.${r}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={codeForm.authority} onChange={(e) => setCodeForm({ ...codeForm, authority: e.target.checked })} className="mt-1 h-5 w-5" />
            {t("ptc.accept.authority")}
          </label>
          <Button type="submit" variant="secondary" size="lg" busy={busy} busyLabel={t("auth.working")}>
            {t("ptc.accept.submit")}
          </Button>
        </form>
      </details>
      {archived.length > 0 && (
        <details className="text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium text-fg-muted">{t("guard.archivedTitle")}</summary>
          <ul className="mt-1 space-y-1">
            {archived.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 text-fg-muted">
                {p.displayName}
                <Button variant="secondary" size="md" disabled={busy} onClick={() => void send("PATCH", { id: p.id, archived: false })}>
                  {t("guard.restore")}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** The optional reason for ending a guardianship, typed inside the confirming dialog. */
function ReasonField({ label, onChange }: { label: string; onChange: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <label className="mt-3 block text-sm text-fg-muted">
      {label}
      <textarea
        value={value}
        maxLength={300}
        rows={2}
        onChange={(e) => {
          setValue(e.target.value);
          onChange(e.target.value);
        }}
        className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-base text-fg"
      />
    </label>
  );
}

/**
 * The secondary sheet for one person: sharing them with another guardian, handing them over to their own login, a code
 * for a guardian a venue recorded, and the two choices that end something, each confirmed in a dialog after this closes.
 */
function PersonSheet({
  t,
  person: p,
  busy,
  onClose,
  onInvite,
  onArchive,
  onEnd,
}: {
  t: T;
  person: ManagedPerson;
  busy: boolean;
  onClose: () => void;
  onInvite: (purpose: "guardian" | "link" | "claim") => void;
  onArchive: () => void;
  onEnd: () => void;
}) {
  const id = useId();
  return (
    <Dialog labelledBy={`${id}-title`} onClose={onClose} className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
      <h2 id={`${id}-title`} className="text-lg font-bold text-fg">
        {t("hub.fam.more", { name: p.displayName })}
      </h2>
      <div className="mt-4 space-y-2">
        <Button variant="secondary" size="lg" full disabled={busy} onClick={() => onInvite("guardian")} data-autofocus>
          {t("ptc.invite.guardian")}
        </Button>
        {!p.linked && (
          <Button variant="secondary" size="lg" full disabled={busy} onClick={() => onInvite("link")}>
            {t("ptc.invite.link")}
          </Button>
        )}
        {(p.recordedGuardians ?? 0) > 0 && (
          <Button variant="secondary" size="lg" full disabled={busy} onClick={() => onInvite("claim")}>
            {t("gw5.claim.give")}
          </Button>
        )}
      </div>
      <div className="mt-4 space-y-2 border-t border-line pt-4">
        <Button variant="danger" size="lg" full disabled={busy} onClick={onArchive}>
          {t("guard.archive")}
        </Button>
        <Button variant="danger" size="lg" full disabled={busy} onClick={onEnd}>
          {t("ptc.end")}
        </Button>
      </div>
      <button type="button" onClick={onClose} className={`${buttonClass({ variant: "quiet", size: "lg", full: true })} mt-3`}>
        {t("hub.close")}
      </button>
    </Dialog>
  );
}
