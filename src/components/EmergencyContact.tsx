"use client";

import { useCallback, useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { translateError } from "@/lib/i18n";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import type { StoredContact } from "@/lib/emergency-contacts";

const EMPTY = { name: "", phone: "", relationship: "" };

/**
 * A guardian's emergency contact for one person they manage (lib/emergency-contacts.ts;
 * docs/features/programmes.md#an-emergency-contact-for-a-child): one second person to call, by name, number and relationship, which
 * the venue's staff and the session's coach see on the register on the day. Optional; changed or removed at any time, and removing
 * it deletes it. There is no free-text field, and the page says plainly that MySenam keeps no medical details.
 */
export default function EmergencyContactPanel({
  person,
}: {
  person: { id: number; displayName: string };
}) {
  const t = useT();
  const [contact, setContact] = useState<StoredContact | null | undefined>(
    undefined,
  );
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/my/people/emergency-contact?id=${person.id}`,
      { cache: "no-store" },
    );
    if (!res.ok) return;
    const body = await readJson(res);
    if (body && "contact" in body)
      setContact((body.contact as StoredContact | null) ?? null);
  }, [person.id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/my/people/emergency-contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const out = await readJson(res);
      if (!res.ok)
        throw new Error(
          translateError(t, out) || out?.error || t("emc.failed"),
        );
      setNotice(done);
      setEditing(false);
      setForm(EMPTY);
      await load();
    } catch (err) {
      setError(
        err instanceof Error && err.message ? err.message : t("emc.failed"),
      );
    } finally {
      setBusy(false);
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    void send({ action: "set", id: person.id, ...form }, t("emc.saved"));
  }

  if (contact === undefined) return null;
  const field =
    "mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm";
  const showForm = editing || contact === null;
  return (
    <div className="mt-1 text-xs" data-testid="emergency-contact-panel">
      {/* Said where the guardian sees it without opening anything: no medical details are kept (lib/emergency-contacts.ts). */}
      <p className="font-medium text-slate-800">{t("emc.medical")}</p>
      <details className="mt-1 rounded-lg border border-slate-100 bg-slate-50 p-2">
        <summary className="cursor-pointer font-medium text-brand-700">
          {t("emc.open")}
          <span className="sr-only"> — {person.displayName}</span>
        </summary>
        <div className="mt-2 space-y-2 text-slate-600">
          <p>{t("emc.intro", { name: person.displayName })}</p>
          {error && (
            <p
              role="alert"
              className="rounded border border-red-200 bg-red-50 px-2 py-1 text-red-700"
            >
              {error}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-800"
            >
              {notice}
            </p>
          )}
          {contact && !editing && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-800">
                {t("emc.current", {
                  name: contact.name,
                  relationship: contact.relationship,
                  phone: contact.phone,
                })}
              </span>
              <span className="flex gap-3">
                <button
                  type="button"
                  disabled={busy}
                  className="text-brand-700 underline"
                  onClick={() => {
                    setForm({
                      name: contact.name,
                      phone: contact.phone,
                      relationship: contact.relationship,
                    });
                    setEditing(true);
                    setNotice(null);
                  }}
                >
                  {t("emc.change")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="text-red-700 underline"
                  onClick={async () => {
                    const yes = await ask({
                      title: t("emc.removeTitle", { name: person.displayName }),
                      body: t("emc.removeConfirm"),
                      confirmLabel: t("emc.remove"),
                      cancelLabel: t("dlg.notNow"),
                      tone: "danger",
                    });
                    if (yes)
                      void send(
                        { action: "remove", id: person.id },
                        t("emc.removed"),
                      );
                  }}
                >
                  {t("emc.remove")}
                </button>
              </span>
            </div>
          )}
          {contact === null && !notice && <p>{t("emc.none")}</p>}
          {showForm && (
            <form onSubmit={save} className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="block text-slate-600">
                  {t("emc.name")}
                  <input
                    required
                    maxLength={60}
                    autoComplete="off"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className={field}
                  />
                </label>
                <label className="block text-slate-600">
                  {t("emc.phone")}
                  <input
                    required
                    type="tel"
                    inputMode="tel"
                    maxLength={24}
                    autoComplete="off"
                    value={form.phone}
                    onChange={(e) =>
                      setForm({ ...form, phone: e.target.value })
                    }
                    className={field}
                  />
                </label>
                <label className="block text-slate-600">
                  {t("emc.relationship")}
                  <input
                    required
                    maxLength={30}
                    autoComplete="off"
                    placeholder={t("emc.relationshipHint")}
                    value={form.relationship}
                    onChange={(e) =>
                      setForm({ ...form, relationship: e.target.value })
                    }
                    className={field}
                  />
                </label>
              </div>
              <p>{t("emc.who")}</p>
              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={
                    busy ||
                    !form.name.trim() ||
                    !form.phone.trim() ||
                    !form.relationship.trim()
                  }
                  className="rounded-lg border border-brand-600 px-3 py-1.5 text-sm font-semibold text-brand-700 disabled:opacity-50"
                >
                  {t("emc.save")}
                </button>
                {editing && (
                  <button
                    type="button"
                    className="text-slate-600 underline"
                    onClick={() => {
                      setEditing(false);
                      setForm(EMPTY);
                    }}
                  >
                    {t("emc.cancel")}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </details>
      {confirmDialog}
    </div>
  );
}
