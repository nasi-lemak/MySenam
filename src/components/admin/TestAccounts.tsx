"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { useStaffT } from "./StaffLanguage";
import { announce } from "@/components/ui/Announcer";

interface State {
  offered: boolean;
  made: boolean;
}

interface Made {
  sheet: string;
  missed: string[];
}

/**
 * Test accounts on a staging install (lib/personas.ts): shown to the platform owner only where the install holds
 * invented data. One button makes them; the sheet that comes back carries their password, shown this once.
 */
export function TestAccounts() {
  const t = useStaffT();
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/admin/personas", { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d) => setState(d as State | null))
      .catch(() => setState(null));
  }, []);

  async function make() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const res = await fetch("/api/admin/personas", { method: "POST" });
      const body = (await readJson(res)) as (Made & { error?: string }) | null;
      if (!res.ok || !body) setError(body?.error ?? t("ta.title"));
      else {
        setMade({ sheet: body.sheet, missed: body.missed ?? [] });
        setState({ offered: true, made: true });
        announce(t("ta.sheet"));
      }
    } catch {
      setError(t("ta.title"));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.sheet);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (!state?.offered) return null;

  return (
    <section className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-4" data-testid="test-accounts" aria-labelledby="test-accounts-title">
      <h2 id="test-accounts-title" className="text-base font-bold text-amber-950">
        {t("ta.title")}
      </h2>
      <p className="mt-1 max-w-2xl text-sm text-amber-950/80">{state.made ? t("ta.madeBody") : t("ta.body")}</p>
      <button
        type="button"
        onClick={make}
        disabled={busy}
        className="mt-3 min-h-11 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
      >
        {busy ? t("fr.writing") : state.made ? t("ta.again") : t("ta.make")}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      {made && (
        <div className="mt-4">
          <label htmlFor="test-accounts-sheet" className="text-sm font-semibold text-amber-950">
            {t("ta.sheet")}
          </label>
          <textarea
            id="test-accounts-sheet"
            readOnly
            value={made.sheet}
            rows={14}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900"
            data-testid="test-accounts-sheet"
          />
          <div className="mt-2 flex items-center gap-3">
            <button type="button" onClick={copy} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:border-brand-500">
              {t("ta.copy")}
            </button>
            {copied && (
              <span role="status" className="text-sm text-slate-700">
                {t("ta.copied")}
              </span>
            )}
          </div>
          {made.missed.length > 0 && (
            <div className="mt-3 text-sm text-slate-700">
              <p className="font-semibold">{t("ta.missed")}</p>
              <ul className="list-disc pl-5">
                {made.missed.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
