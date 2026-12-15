"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { safePath } from "@/lib/safe-path";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { Button } from "@/components/ui/Button";
import "@/lib/phrases/auth";

/** Ask for a link to set a new password. `?kind=admin` is for venue staff. */
export default function ForgotPasswordPage() {
  const t = useT();
  const [kind, setKind] = useState<"user" | "admin">("user");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Where a customer was going when they signed in: the emailed link carries it, and the reset ends there (lib/safe-path.ts).
  const [next, setNext] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("kind") === "admin") setKind("admin");
    else setNext(safePath(params.get("next"), ""));
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(kind === "admin" ? "/api/admin/auth/forgot" : "/api/auth/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "user" && next ? { email, next } : { email }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("auth.failed"));
      setSentTo(email.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("reset.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("reset.intro")}</p>
      </div>
      {sentTo ? (
        <p role="status" className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-800">
          {t("reset.sent", { email: sentTo })}
        </p>
      ) : (
        <form onSubmit={send} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <label className="block text-sm font-medium text-slate-700">
            {t("auth.email")}
            <input
              type="email"
              required
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
              {...invalidProps("forgot-error", error)}
            />
          </label>
          <FormError id="forgot-error" message={error} />
          <Button type="submit" size="lg" full busy={busy} busyLabel={t("auth.working")}>
            {t("reset.send")}
          </Button>
        </form>
      )}
      <a href={kind === "admin" ? "/admin" : next ? `/login?next=${encodeURIComponent(next)}` : "/login"} className="block text-center text-sm text-brand-700 underline">
        {t("reset.back")}
      </a>
    </div>
  );
}
