import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { followedPlans } from "@/lib/group-plan-notices";
import { ownedPlans, type GroupPlanView } from "@/lib/group-plans";
import { serverT } from "@/lib/locale";
import { sportLabel, type T } from "@/lib/i18n";
import { shortDate } from "@/lib/region";
import { PlanFollow } from "@/components/PlanFollow";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

function PlanRow({ t, plan, following }: { t: T; plan: GroupPlanView; following: boolean }) {
  return <li className="space-y-1 rounded-xl border border-slate-200 p-4">
    <Link href={`/plan/${plan.id}`} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t("poll.title", { sport: sportLabel(t, plan.choices.sport) })}</Link>
    <p className="text-sm text-slate-600">{[plan.choices.area, ...plan.options.map(o => shortDate(o.date, t.locale, true))].filter(Boolean).join(" · ")}</p>
    {following && <PlanFollow id={plan.id} status="on" compact />}
  </li>;
}

/** The account's own way back to a plan: the ones it organises and the ones it follows (the notice email links here). */
export default async function MyPlansPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await getUserByToken(token) : null;
  if (!user) redirect("/login?next=%2Fmy-plans");
  const t = await serverT();
  const [organised, followed] = await Promise.all([ownedPlans(user.id), followedPlans(user.id)]);
  return <section className="mx-auto max-w-2xl space-y-4">
    <Link href="/play#your-plans" className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline">← {t("nav.play")}</Link>
    <h1 className="text-2xl font-bold">{t("poll.myPlans")}</h1>
    <h2 className="font-semibold">{t("poll.organisedPlans")}</h2>
    {organised.length === 0 ? <p className="text-sm text-slate-600">{t("poll.organisedEmpty")}</p> : <ul className="space-y-2">
      {organised.map(plan => <PlanRow key={plan.id} t={t} plan={plan} following={false} />)}
    </ul>}
    <h2 className="font-semibold">{t("poll.followedPlans")}</h2>
    <p className="text-sm text-slate-600">{t("poll.followExplain")}</p>
    {followed.length === 0 ? <p className="text-sm text-slate-600">{t("poll.followEmpty")}</p> : <ul className="space-y-2">
      {followed.map(plan => <PlanRow key={plan.id} t={t} plan={plan} following />)}
    </ul>}
  </section>;
}
