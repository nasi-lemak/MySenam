"use client";

import { readJson } from "@/lib/read-response";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { REGISTRATION_MINUTES, SIGN_UP_NEXT } from "@/lib/registration-shared";
import { customerNext, safePath, signInError } from "@/lib/safe-path";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { Button } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/PasswordInput";
import "@/lib/phrases/auth";

/** The id of the sign-in form's error, which its fields point to while there is one. */
const ERROR_ID = "sign-in-error";

export default function LoginPage() {
  const router = useRouter();
  const t = useT();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Nobody sees this field; a script filling in every field fills it too.
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  // Signing up asks for the address only, and always answers "check your email" (lib/registration.ts).
  const [sentTo, setSentTo] = useState<string | null>(null);
  // A forgotten password: where they were going, carried through the reset so it ends there (lib/safe-path.ts guards it at each step).
  const [forgotHref, setForgotHref] = useState("/forgot-password");

  // Whether this address offers Google; and a sign-in that came back refused says why.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = safePath(params.get("next"), "");
    if (next) setForgotHref(`/forgot-password?next=${encodeURIComponent(next)}`);
    // Only a code this page has words for: never text from the address (lib/safe-path.ts).
    const failed = signInError(params.get("error"));
    if (failed) setError(failed === "google" ? t("auth.failed") : t(`q8a.auth.${failed}`));
    // Sent here to make an account (an emailed guest invitation): open on that.
    if (params.get("mode") === "register") setMode("register");
    void fetch("/api/auth/providers", { cache: "no-store" })
      .then((r) => readJson(r))
      .then((p: { google?: boolean }) => setGoogle(Boolean(p.google)))
      .catch(() => {});
  }, [t]);
  const nextParam = () => {
    // Only a page on this site (lib/safe-path.ts).
    return customerNext(new URLSearchParams(window.location.search).get("next"));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Signing up, where to land once the account is made goes with the emailed link too, for another browser (B295).
        body: JSON.stringify(mode === "login" ? { email, password } : { email, website, locale: t.locale, ...(nextParam() !== "/" ? { next: nextParam() } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("auth.failed"));
      if (mode === "register") {
        // Where to go once the emailed link has made the account, if it is opened in this browser.
        rememberNext(nextParam());
        setSentTo(email.trim());
        setBusy(false);
        return;
      }
      // Back where they were, if they were sent here from somewhere on this site.
      router.push(nextParam());
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.failed"));
      setBusy(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none";

  return (
    <div className="mx-auto max-w-sm space-y-6">
      <div>
        <h1 className="text-2xl font-bold">
          {mode === "login" ? t("auth.welcomeBack") : t("auth.createAccount")}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {mode === "login" ? t("auth.signInIntro") : t("auth.registerIntro")}
        </p>
        {mode === "register" && !sentTo && <p className="mt-1 text-sm text-slate-600">{t("su7.intro")}</p>}
      </div>

      {/* Two buttons, the chosen one pressed: said to a screen reader, and shown by more than colour (raised, bold, underlined). */}
      <div className="flex rounded-lg border border-line bg-canvas p-1 text-sm font-medium" role="group" aria-label={t("auth.chooseMode")}>
        {(["login", "register"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
              setError(null);
              setSentTo(null);
            }}
            className={`min-h-11 flex-1 rounded-md transition motion-reduce:transition-none ${
              mode === m ? "bg-surface font-bold text-primary underline decoration-2 underline-offset-4 shadow-sm" : "text-fg-muted hover:text-fg"
            }`}
          >
            {m === "login" ? t("auth.signIn") : t("auth.register")}
          </button>
        ))}
      </div>

      {google && (
        <div className="space-y-3">
          <a
            href="/api/auth/google"
            onClick={(e) => {
              e.preventDefault();
              window.location.href = `/api/auth/google?next=${encodeURIComponent(nextParam())}`;
            }}
            className="flex w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white py-2.5 font-semibold text-slate-700 shadow-sm hover:border-slate-400"
          >
            <svg aria-hidden width="18" height="18" viewBox="0 0 48 48">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
            </svg>
            {t("auth.google")}
          </a>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="h-px flex-1 bg-slate-200" />
            {t("auth.or")}
            <span className="h-px flex-1 bg-slate-200" />
          </div>
        </div>
      )}

      {mode === "register" && sentTo ? (
        <div role="status" className="space-y-3 rounded-xl border border-brand-200 bg-brand-50 p-5 text-sm text-brand-900">
          <h2 className="text-base font-semibold">{t("su7.checkTitle")}</h2>
          <p>{t("su7.check", { email: sentTo, minutes: REGISTRATION_MINUTES })}</p>
          <p className="text-brand-800">{t("su7.notArrived")}</p>
          <button type="button" onClick={() => setSentTo(null)} className="text-brand-700 underline">
            {t("su7.otherAddress")}
          </button>
        </div>
      ) : (
      <form
        onSubmit={submit}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <input
          tabIndex={-1}
          aria-hidden
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          className="hidden"
          name="website"
        />
        <label className="block text-sm font-medium text-slate-700">
          {t("auth.email")}
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("auth.emailPlaceholder")} className={inputClass} {...invalidProps(ERROR_ID, error)} />
        </label>
        {mode === "login" && (
          <PasswordInput label={t("auth.password")} className="mt-1" inputClassName="w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none" text={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
            required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} {...invalidProps(ERROR_ID, error)} />
        )}
        {/* Said the moment it appears (role="alert"), the fields marked invalid and pointing to it (SYS-A1). */}
        <FormError id={ERROR_ID} message={error} />
        <Button type="submit" size="lg" full busy={busy} busyLabel={t("auth.working")}>
          {mode === "login" ? t("auth.signIn") : t("su7.send")}
        </Button>
        {mode === "login" && (
          <a href={forgotHref} className="block text-center text-sm text-brand-700 underline">
            {t("reset.forgot")}
          </a>
        )}
      </form>
      )}
    </div>
  );
}

/** Kept in this browser only, for the page the emailed link opens (src/app/register/page.tsx). */
function rememberNext(next: string): void {
  try {
    window.localStorage.setItem(SIGN_UP_NEXT, next);
  } catch {
    // No storage (a private window): the homepage, then.
  }
}
