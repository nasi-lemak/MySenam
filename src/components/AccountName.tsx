"use client";

import { useId, useState, type FormEvent } from "react";
import { readJson } from "@/lib/read-response";
import { translateError, type T } from "@/lib/i18n";
import { Button, buttonClass } from "@/components/ui/Button";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { announce } from "@/components/ui/Announcer";
import { forgetSignedInUser } from "@/components/signed-in";
import "@/lib/phrases/account";

/**
 * The account's name, on the account page's *Your details*, with *Change* opening a field to correct it
 * (`PATCH /api/my/name`, lib/account-name.ts). Only the account's name changes: bookings already made keep the name they
 * were booked with, which the field says. `onChanged` is told the name the server kept (trimmed).
 */
export function AccountName({ t, name, onChanged }: { t: T; name: string; onChanged: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const errorId = `${id}-error`;

  const open = () => {
    setDraft(name);
    setError(null);
    setEditing(true);
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/my/name", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: draft }) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("name.failed"));
      // Whatever on this page asks who is signed in next (a booking form's name) asks afresh.
      forgetSignedInUser();
      onChanged(typeof data?.name === "string" ? data.name : draft.trim());
      setEditing(false);
      announce(t("name.saved"));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("name.failed"));
    } finally {
      setBusy(false);
    }
  }

  if (!editing)
    return (
      <div className="flex flex-wrap items-center gap-x-2">
        <dt className="text-fg-muted">{t("form.name")}</dt>
        <dd className="flex flex-wrap items-center gap-x-2">
          <span className="break-words">{name}</span>
          <button type="button" onClick={open} aria-label={t("name.changeLabel")} className={buttonClass({ variant: "link", size: "lg" })}>
            {t("name.change")}
          </button>
        </dd>
      </div>
    );

  return (
    <div>
      <dt className="sr-only">{t("form.name")}</dt>
      <dd>
        <form onSubmit={save} className="space-y-2">
          <label className="block text-sm font-medium text-fg-muted">
            {t("form.name")}
            <input
              required
              minLength={2}
              maxLength={100}
              autoComplete="name"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              {...invalidProps(errorId, error)}
              aria-describedby={error ? `${errorId} ${id}-note` : `${id}-note`}
              className="mt-1 block w-full max-w-sm rounded-lg border border-line-strong bg-surface px-3 py-2 text-base text-fg pointer-coarse:min-h-11"
              autoFocus
            />
          </label>
          <p id={`${id}-note`} className="text-sm text-fg-muted">
            {t("name.note")}
          </p>
          <FormError id={errorId} message={error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="md" busy={busy}>
              {t("name.save")}
            </Button>
            <Button variant="secondary" size="md" onClick={() => setEditing(false)} disabled={busy}>
              {t("name.cancel")}
            </Button>
          </div>
        </form>
      </dd>
    </div>
  );
}
