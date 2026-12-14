import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { GroupPlanPanel } from "@/components/GroupPlanPanel";
import { getUserByToken, SESSION_COOKIE } from "@/lib/auth";
import { groupPlan, PLAN_VOTER_COOKIE } from "@/lib/group-plans";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function GroupPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jar = await cookies();
  const session = jar.get(SESSION_COOKIE)?.value;
  const userId = session ? ((await getUserByToken(session))?.id ?? null) : null;
  const plan = await groupPlan(id, userId, jar.get(PLAN_VOTER_COOKIE)?.value);
  if (!plan) notFound();
  return <GroupPlanPanel plan={plan} />;
}
