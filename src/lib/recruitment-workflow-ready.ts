import { RECRUITMENT_APPROVAL_READY } from "./group-plan-recruitment-approval";
import { recruitmentAdmissionsPaused } from "./recruitment-operations";
import { RECRUITMENT_HOLDS_READY } from "./recruitment-hold-policy";

/** No environment, URL, account or venue setting overrides these gates. */
export function recruitmentWorkflowReady(): boolean {
  return RECRUITMENT_APPROVAL_READY && RECRUITMENT_HOLDS_READY;
}

/** New work needs both code gates AND the shared database admission switch.
 * Recovery of already committed work deliberately does not use this check. */
export async function recruitmentAcceptingNewRequests(): Promise<boolean> {
  return recruitmentWorkflowReady() && !(await recruitmentAdmissionsPaused());
}
