import Link from "next/link";
import { serverT } from "@/lib/locale";

/** An expired, pruned or mistyped plan link: say so plainly, and where to go instead (never whether such a plan existed). */
export default async function PlanNotFound() {
  const t = await serverT();
  return <section className="mx-auto max-w-2xl space-y-3 py-8">
    <h1 className="text-2xl font-bold">{t("poll.goneTitle")}</h1>
    <p className="text-slate-700">{t("poll.goneBody")}</p>
    <div className="flex flex-wrap gap-x-4">
      <Link href="/search" className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.goneSearch")}</Link>
      <Link href="/my-plans" className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{t("poll.myPlans")}</Link>
    </div>
  </section>;
}
