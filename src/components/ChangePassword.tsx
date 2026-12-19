"use client";

import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { STAFF_TAP } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/PasswordInput";

/**
 * Change the password while signed in — or set one, for an account made with
 * Google. `endpoint` is `/api/my/password` for customers and
 * `/api/admin/auth/password` for staff. Closed until asked for.
 */
export function ChangePassword({ endpoint }: { endpoint: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [has, setHas] = useState<boolean | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open || has !== null) return;
    void fetch(endpoint, { cache: "no-store" })
      .then((r) => readJson(r))
      .then((d: { hasPassword?: boolean }) => setHas(d.hasPassword !== false))
      .catch(() => setHas(true));
  }, [open, has, endpoint]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current, next }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("auth.failed"));
      setDone(true);
      setOpen(false);
      setHas(true);
      setCurrent("");
      setNext("");
    } catch (err) {
      const message = err instanceof Error ? err.message : t("auth.failed");
      setError(message);
      announce(message);
    } finally {
      setBusy(false);
    }
  }

  const boxClass = "rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none";

  if (!open)
    return (
      <div className="space-y-1">
        <button
          onClick={() => {
            setOpen(true);
            setDone(false);
          }}
          className={`inline-flex min-h-9 ${STAFF_TAP} items-center rounded-md px-2 text-sm text-slate-500 underline hover:text-brand-700`}
        >
          {t("reset.change")}
        </button>
        {done && <p role="status" className="px-2 text-sm text-brand-700">{t("reset.changed")}</p>}
      </div>
    );

  return (
    <form onSubmit={save} className="max-w-sm space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="font-semibold">{has === false ? t("reset.set") : t("reset.change")}</p>
      {has === false ? (
        <p className="text-sm text-slate-600">{t("reset.noPassword")}</p>
      ) : (
        <PasswordInput label={t("reset.current")} className="mt-1" inputClassName={boxClass} text={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
          required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      )}
      <PasswordInput
        label={t("reset.newPassword")}
        className="mt-1"
        inputClassName={boxClass}
        text={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
        required
        minLength={8}
        maxLength={200}
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        placeholder={t("auth.passwordHint")}
      />
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy || has === null} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
          {busy ? t("auth.working") : has === false ? t("reset.set") : t("reset.change")}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-slate-500 underline">
          {t("reset.cancel")}
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}
