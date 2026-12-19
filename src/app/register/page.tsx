"use client";

import { readJson } from "@/lib/read-response";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { SIGN_UP_NEXT } from "@/lib/registration-shared";
import { customerNext } from "@/lib/safe-path";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { Button } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { rememberedGuest } from "@/lib/guest-memory";
import "@/lib/phrases/auth";

/**
 * Where an emailed sign-up link lands (lib/registration.ts): the address it
 * proved, then the name, phone number and password the account needs. The
 * token is read from the address and sent only in a request's body; the
 * page the sign-up started from comes with it (`&next=`). A link
 * that cannot be used gets the one neutral answer, which says to sign in or
 * ask for a new link.
 */
export default function RegisterPage() {
  const router = useRouter();
  const t = useT();
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [dead, setDead] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The name and number this device booked with last as a guest, as the booking form starts with them (lib/guest-memory.ts):
  // only fields still empty, every one editable. A counter device keeps none (the booking form forgets them there).
  useEffect(() => {
    const guest = rememberedGuest();
    if (!guest) return;
    setName((v) => v || guest.name);
    setPhone((v) => v || guest.phone);
  }, []);

  useEffect(() => {
    const found = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(found);
    if (!found) return;
    void fetch("/api/auth/register/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: found }) })
      .then(async (res) => {
        const data = await readJson(res);
        if (res.ok) setEmail(String(data.email));
        else setDead(translateError(t, data) || t("auth.failed"));
      })
      .catch(() => setDead(t("auth.failed")));
  }, [t]);

  async function finish(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name, phone, password }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        if (data?.code === "REGISTRATION_INVALID") {
          setDead(translateError(t, data));
          setBusy(false);
          return;
        }
        throw new Error(translateError(t, data) || t("auth.failed"));
      }
      router.push(takeNext(new URLSearchParams(window.location.search).get("next")));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.failed"));
      setBusy(false);
    }
  }

  const inputClass = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none";
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-bold">{t("su7.finishTitle")}</h1>
      {token === "" || dead ? (
        // No link, or one that no longer works: say so, and the two ways on (signing in, or asking for a new link).
        <div className="space-y-4">
          <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {token === "" ? t("su7.noToken") : dead}
          </p>
          <a href="/login" className="block w-full rounded-lg bg-brand-600 py-2.5 text-center font-semibold text-white hover:bg-brand-700">
            {t("su7.signIn")}
          </a>
          <a href="/login?mode=register" className="block text-center text-sm text-brand-700 underline">
            {t("su7.startAgain")}
          </a>
        </div>
      ) : email === null ? (
        <p role="status" className="text-sm text-slate-600">{t("su7.checking")}</p>
      ) : (
        <form onSubmit={finish} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-600">{t("su7.finishIntro", { email })}</p>
          <label className="block text-sm font-medium text-slate-700">
            {t("auth.name")}
            <input required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("auth.namePlaceholder")} className={inputClass} {...invalidProps("register-error", error)} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            {t("auth.phone")}
            <input required type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("auth.phonePlaceholder")} className={inputClass} {...invalidProps("register-error", error)} />
          </label>
          <PasswordInput label={t("auth.password")} className="mt-1" inputClassName="w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none" text={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
            required minLength={8} maxLength={200} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t("auth.passwordHint")} {...invalidProps("register-error", error)} />
          <FormError id="register-error" message={error} />
          <Button type="submit" size="lg" full busy={busy} busyLabel={t("auth.working")}>
            {t("auth.creating")}
          </Button>
        </form>
      )}
    </div>
  );
}

/**
 * Where the sign-up started from: the page the emailed link carries (`&next=`, lib/registration.ts), so another browser
 * or device lands there too; else the one remembered in this browser (src/app/login/page.tsx); else the homepage. Only
 * ever a page on this site (lib/safe-path.ts): the address and storage are the browser's, not ours. Used once.
 */
function takeNext(fromLink: string | null): string {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(SIGN_UP_NEXT);
    window.localStorage.removeItem(SIGN_UP_NEXT);
  } catch {
    // No storage: the link's, or the homepage.
  }
  const carried = customerNext(fromLink);
  return carried !== "/" ? carried : customerNext(stored);
}
