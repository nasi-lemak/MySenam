"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import type { StaffActionName } from "@/lib/roles";
import { useStaffT } from "./StaffLanguage";

/**
 * What the member of staff signed in may do from the dashboard (audit R8
 * X1-5), as `/api/admin/auth/me` answers it from lib/roles.ts (`staffMay`):
 * front desk is shown what only a manager changes read-only, with one line
 * saying so and no buttons, rather than shown a form and then refused.
 * The server refuses the desk regardless (`MANAGER_ONLY`).
 *
 * Given once, by the dashboard page. A screen shown on its own (a component
 * test) with no answers given offers everything, as a manager's does.
 */
const MayContext = createContext<Partial<Record<StaffActionName, boolean>> | null>(null);

export function StaffMayProvider({ may, children }: { may: Partial<Record<StaffActionName, boolean>> | null | undefined; children: ReactNode }) {
  return <MayContext.Provider value={may ?? null}>{children}</MayContext.Provider>;
}

/** `may("courts")`: whether this account may do that. */
export function useStaffMay(): (action: StaffActionName) => boolean {
  const may = useContext(MayContext);
  return useCallback((action: StaffActionName) => may === null || may[action] !== false, [may]);
}

/**
 * A manager's settings as front desk sees them: plain text that reads, not
 * white boxes that look typeable but refuse (audit OPS-7). The fields stay
 * disabled underneath; only their frame goes.
 */
const READ_ONLY = [
  "[&_input]:border-transparent [&_input]:bg-transparent [&_input]:px-0 [&_input]:shadow-none",
  "[&_select]:appearance-none [&_select]:border-transparent [&_select]:bg-transparent [&_select]:px-0 [&_select]:shadow-none",
  "[&_textarea]:resize-none [&_textarea]:border-transparent [&_textarea]:bg-transparent [&_textarea]:px-0 [&_textarea]:shadow-none",
  "[&_:disabled]:cursor-default [&_:disabled]:text-slate-900 [&_:disabled]:opacity-100",
].join(" ");

/**
 * Children as they are where `may` is allowed; otherwise read-only: inside a
 * disabled fieldset (every field and button in it disabled), its buttons
 * hidden except those whose pressed state is the setting (`aria-pressed`, such
 * as the weekend's days), which are shown disabled, under one line saying a manager changes this (`note`, unless a
 * line above already says so).
 *
 * What only shows or hides something stays outside it, so the desk can still
 * read what is behind it: a section opened by a button wraps only what opens
 * (the button stays out), and a `<details>` summary works inside it as it is.
 * `tests/components/desk-sees-what-it-may.test.tsx` opens every one as the desk.
 */
export function ManagerOnly({ may, note = true, className = "", children }: { may: StaffActionName; note?: boolean; className?: string; children: ReactNode }) {
  const t = useStaffT();
  const allowed = useStaffMay()(may);
  if (allowed) return <>{children}</>;
  return (
    <div data-manager-only={may} className="w-full">
      {note && <p className="mb-1 text-xs text-slate-500">{t("r9a.managerChanges")}</p>}
      <fieldset disabled className={`m-0 min-w-0 border-0 p-0 [&_button:not([aria-pressed])]:hidden ${READ_ONLY} ${className}`}>
        {children}
      </fieldset>
    </div>
  );
}

/** One line saying a manager changes what follows, for front desk only. */
export function ManagerChangesNote({ may }: { may: StaffActionName }) {
  const t = useStaffT();
  if (useStaffMay()(may)) return null;
  return <p className="text-xs text-slate-500">{t("r9a.managerChanges")}</p>;
}
