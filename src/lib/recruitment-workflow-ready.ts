import { RECRUITMENT_APPROVAL_READY } from "./group-plan-recruitment-approval";
import { RECRUITMENT_HOLDS_READY } from "./recruitment-hold-policy";

/** No environment, URL, account or venue setting overrides these gates. */
export function recruitmentWorkflowReady(): boolean {
  return RECRUITMENT_APPROVAL_READY && RECRUITMENT_HOLDS_READY;
}
