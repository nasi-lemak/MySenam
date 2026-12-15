"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/Language";
import { announce } from "@/components/ui/Announcer";
import type { PlanFollowStatus } from "@/lib/group-plan-notices";
import "@/lib/phrases/account";

/** `compact`: the switch alone, for a row of the account's plans (one tap to stop, as the notice email promises). */
export function PlanFollow({ id, status, compact = false }: { id: string; status: PlanFollowStatus; compact?: boolean }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function change(on: boolean) {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/plans/${id}/follow`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on }),
      });
      if (!res.ok) throw new Error();
      router.refresh();
      // The switch turning is all that shows (docs/development/design-system.md#announcing).
      announce(t("ann.done"));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const toggle = (
    <button type="button" aria-pressed={status === "on"} disabled={busy} onClick={() => void change(status !== "on")}
      className="min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-medium text-brand-700 disabled:opacity-60">
      {t(status === "on" ? "poll.unfollow" : "poll.follow")}
    </button>
  );
  if (compact) return <div>{toggle}{error && <p role="alert" className="text-sm text-red-700">{t("poll.followError")}</p>}</div>;
  return <div className="space-y-2 rounded-lg border border-slate-200 p-3">
    <h2 className="font-semibold">{t("poll.followTitle")}</h2>
    <p className="text-sm text-slate-600">{t("poll.followExplain")}</p>
    {status === "signedOut" ? (
      <Link className="inline-flex min-h-11 items-center font-medium text-brand-700 underline" href={`/login?next=${encodeURIComponent("/plan/" + id)}`}>{t("auth.signIn")}</Link>
    ) : status === "unverified" ? (
      <p className="text-sm">{t("poll.followVerify")}</p>
    ) : toggle}
    {error && <p role="alert" className="text-sm text-red-700">{t("poll.followError")}</p>}
    {status === "on" && <Link href="/my-plans" className="block text-sm font-medium text-brand-700 underline">{t("poll.myPlans")}</Link>}
  </div>;
}
