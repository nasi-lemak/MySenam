import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { ownedRecruitmentStatuses } from "@/lib/group-plan-recruitment-notices";
import type { RecruitmentRequestState } from "@/lib/group-plan-recruitment-state";
import { followedPlans } from "@/lib/group-plan-notices";
import { ownedPlans, type GroupPlanView } from "@/lib/group-plans";
import { serverT } from "@/lib/locale";
import { sportLabel, type T } from "@/lib/i18n";
import { shortDate } from "@/lib/region";
import { PlanFollow } from "@/components/PlanFollow";
import { BACK_LINK } from "@/components/ui/player-surface";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

const recruitmentLabel = {
  pending: "recruit.pending", held: "recruit.held", expired: "recruit.expired", withdrawn: "recruit.withdrawn",
  declined: "recruit.declined", released: "recruit.released", invalidated: "recruit.invalidated", converted: "recruit.converted",
} as const;

function PlanRow({ t, plan, following, recruitment }: { t: T; plan: GroupPlanView; following: boolean; recruitment?: RecruitmentRequestState }) {
  return <li className="space-y-1 rounded-xl border border-slate-200 p-4">
    <Link href={`/plan/${plan.id}`} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{plan.name || t("poll.title", { sport: sportLabel(t, plan.choices.sport) })}</Link>
    <p className="text-sm text-slate-600">{[plan.choices.area, ...plan.options.map(o => shortDate(o.date, t.locale, true))].filter(Boolean).join(" · ")}</p>
    {!following && recruitment && <p className="text-sm font-medium text-slate-700">{t("recruit.title")}: {t(recruitmentLabel[recruitment])}</p>}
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
  const recruitment = await ownedRecruitmentStatuses(user.id, organised.map(plan => plan.id));
  return <section className="mx-auto max-w-2xl space-y-4">
    <Link href="/play#your-plans" className={BACK_LINK}>← {t("nav.play")}</Link>
    <h1 className="text-2xl font-bold">{t("poll.myPlans")}</h1>
    <h2 className="font-semibold">{t("poll.organisedPlans")}</h2>
    {organised.length === 0 ? <div className="space-y-1" data-testid="plans-empty">
      <p className="text-sm text-slate-600">{t("poll.organisedEmpty")}</p>
      {/* Where a plan starts: the court search's times, with *Create a date poll* under them (B300). */}
      <Link href="/search?way=times" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline">{t("poll.startOne")}</Link>
    </div> : <ul className="space-y-2">
      {organised.map(plan => <PlanRow key={plan.id} t={t} plan={plan} following={false} recruitment={recruitment.get(plan.id)} />)}
    </ul>}
    <h2 className="font-semibold">{t("poll.followedPlans")}</h2>
    <p className="text-sm text-slate-600">{t("poll.followExplain")}</p>
    {followed.length === 0 ? <p className="text-sm text-slate-600">{t("poll.followEmpty")}</p> : <ul className="space-y-2">
      {followed.map(plan => <PlanRow key={plan.id} t={t} plan={plan} following />)}
    </ul>}
  </section>;
}
