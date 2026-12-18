import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { GroupPlanPanel } from "@/components/GroupPlanPanel";
import { getUserByToken, SESSION_COOKIE } from "@/lib/auth";
import { groupPlan, PLAN_VOTER_COOKIE } from "@/lib/group-plans";
import { groupCourtProposal } from "@/lib/group-plan-court";
import { currentStorefront } from "@/lib/storefront";
import { groupPlanPaymentShare } from "@/lib/group-plan-payment-share";
import { planFollowStatus } from "@/lib/group-plan-notices";
import { groupBookingReady } from "@/lib/group-plan-booking";
import { PlanFollow } from "@/components/PlanFollow";
import { groupPlanInterest } from "@/lib/group-plan-interest";
import { recruitmentAcceptingNewRequests } from "@/lib/recruitment-workflow-ready";
import { ownerRecruitmentView } from "@/lib/group-plan-recruitment-view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function GroupPlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jar = await cookies();
  const session = jar.get(SESSION_COOKIE)?.value;
  const user = session ? await getUserByToken(session) : null;
  const userId = user?.id ?? null;
  const plan = await groupPlan(id, userId, jar.get(PLAN_VOTER_COOKIE)?.value);
  if (!plan) notFound();
  const scope = (await currentStorefront())?.venueIds;
  const proposal = await groupCourtProposal(plan, scope, userId);
  const paymentShare = await groupPlanPaymentShare(plan, scope);
  const follow = await planFollowStatus(id, userId);
  const interest = await groupPlanInterest(id, userId, plan.revision);
  // Only the organiser's own session asks whether their booking is ready to show; the answer only changes their next step.
  const bookingReady = plan.owner && userId !== null ? await groupBookingReady(plan, userId, scope) : false;
  // The shareable plan never contains this private quote or recruitment state.
  const recruitment = plan.owner && user ? await ownerRecruitmentView(id, user, scope, await recruitmentAcceptingNewRequests()) : null;
  return (
    <GroupPlanPanel key={`${plan.id}:${plan.revision}`} plan={plan} proposal={proposal} paymentShare={paymentShare} bookingReady={bookingReady} interest={interest} recruitment={recruitment}>
      <PlanFollow key={id} id={id} status={follow} />
    </GroupPlanPanel>
  );
}
