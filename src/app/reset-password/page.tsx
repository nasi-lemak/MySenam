"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { customerNext, safePath } from "@/lib/safe-path";
import { invalidProps } from "@/components/ui/FormError";
import { Button } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/PasswordInput";
import "@/lib/phrases/auth";

/**
 * Where the emailed link lands: choose a new password, and be signed in.
 * The token is read from the address, not sent anywhere until the form is.
 * A staff invitation (`kind=invite`, lib/staff-accounts.ts) lands here too:
 * the invitee chooses their first password, and the account is made.
 */
export default function ResetPasswordPage() {
  const t = useT();
  const [kind, setKind] = useState<"user" | "admin" | "invite">("user");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A customer's: where they were going when they asked (carried in the emailed link), only ever a page on this site.
  const [next, setNext] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("kind") === "admin") setKind("admin");
    if (params.get("kind") === "invite") setKind("invite");
    setToken(params.get("token") ?? "");
    setNext(safePath(params.get("next"), ""));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(kind === "invite" ? "/api/admin/auth/invitation" : kind === "admin" ? "/api/admin/auth/reset" : "/api/auth/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("auth.failed"));
      setDone(true);
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.failed"));
    } finally {
      setBusy(false);
    }
  }

  const home = kind === "user" ? customerNext(next) : "/admin";
  const invite = kind === "invite";
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-bold">{invite ? t("r9a.page.title") : t("reset.newTitle")}</h1>
      {invite && !done && <p className="text-sm text-slate-600">{t("r9a.page.intro")}</p>}
      {done ? (
        <div className="space-y-4">
          <p role="status" className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-800">
            {invite ? t("r9a.page.done") : t("reset.done")}
          </p>
          <a href={home} className="block w-full rounded-lg bg-brand-600 py-2.5 text-center font-semibold text-white hover:bg-brand-700">
            {t("reset.continue")}
          </a>
        </div>
      ) : (
        <form onSubmit={save} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <PasswordInput
            label={t("reset.newPassword")}
            className="mt-1"
            inputClassName="w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
            text={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
            required
            autoFocus
            minLength={8}
            maxLength={200}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("auth.passwordHint")}
            {...invalidProps("reset-error", error)}
          />
          {/* An alert as FormError draws one, with the way on (a new link) beside the words. */}
          {error && (
            <p id="reset-error" role="alert" className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {error}{" "}
              {invite ? (
                t("r9a.page.expired")
              ) : (
                <a
                  href={`/forgot-password${kind === "admin" ? "?kind=admin" : next ? `?next=${encodeURIComponent(next)}` : ""}`}
                  className="underline"
                >
                  {t("reset.forgot")}
                </a>
              )}
            </p>
          )}
          <Button type="submit" size="lg" full busy={busy} busyLabel={t("auth.working")}>
            {invite ? t("r9a.page.save") : t("reset.save")}
          </Button>
        </form>
      )}
    </div>
  );
}
