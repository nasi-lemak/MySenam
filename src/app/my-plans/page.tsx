import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { followedPlans } from "@/lib/group-plan-notices";
import { serverT } from "@/lib/locale";
import { sportLabel } from "@/lib/i18n";
import { shortDate } from "@/lib/region";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function FollowedPlansPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await getUserByToken(token) : null;
  if (!user) redirect("/login?next=%2Fmy-plans");
  const t = await serverT();
  const plans = await followedPlans(user.id);
  return <section className="mx-auto max-w-2xl space-y-4">
    <Link href="/account" className="text-sm font-medium text-brand-700 underline">{t("poll.backAccount")}</Link>
    <h1 className="text-2xl font-bold">{t("poll.followedPlans")}</h1>
    <p className="text-sm text-slate-600">{t("poll.followExplain")}</p>
    {plans.length === 0 ? <p>{t("poll.followEmpty")}</p> : <ul className="space-y-2">
      {plans.map(plan => <li key={plan.id} className="rounded-xl border border-slate-200 p-4">
        <Link href={`/plan/${plan.id}`} className="font-semibold text-brand-700 underline">{t("poll.title", { sport: sportLabel(t, plan.choices.sport) })}</Link>
        <p className="text-sm text-slate-600">{[plan.choices.area, ...plan.options.map(o => shortDate(o.date, t.locale, true))].filter(Boolean).join(" · ")}</p>
      </li>)}
    </ul>}
  </section>;
}
