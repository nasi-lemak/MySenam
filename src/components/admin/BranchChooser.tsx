"use client";

import { useState } from "react";
import { readJson } from "@/lib/read-response";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";

export interface HeldBranchChoice {
  venueId: number;
  name: string;
  role: "manager" | "desk";
}

/**
 * For a login that works at several branches (ADR 0092): which one this session works at, each shown with the role held
 * there. The choice is kept for the session by the server (POST /api/admin/auth/branch), which reads every request at
 * that branch with that role; the screen only asks.
 */
export function BranchChooser({
  branches,
  current,
  onChosen,
}: {
  branches: HeldBranchChoice[];
  current: number | null;
  onChosen: () => void | Promise<unknown>;
}) {
  const t = useStaffT();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  async function choose(venueId: number) {
    setBusy(venueId);
    setError(null);
    try {
      const res = await fetch("/api/admin/auth/branch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("vn.requestFailed")));
      await onChosen();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("vn.requestFailed"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="mx-auto max-w-lg space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t("sh.chooseBranch")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("sh.chooseBranchIntro")}</p>
      </div>
      <ul className="space-y-2">
        {branches.map((b) => (
          <li key={b.venueId}>
            <button
              onClick={() => void choose(b.venueId)}
              disabled={busy !== null}
              aria-current={current === b.venueId ? "true" : undefined}
              aria-label={t("sh.workAt", { branch: b.name })}
              className={`flex w-full items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3 text-left shadow-sm hover:border-brand-400 disabled:opacity-60 ${
                current === b.venueId ? "border-brand-500" : "border-slate-200"
              }`}
            >
              <span className="font-medium">{b.name}</span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                {busy === b.venueId ? t("sh.choosingBranch") : b.role === "desk" ? t("sh.frontDesk") : t("sh.manager")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </section>
  );
}
