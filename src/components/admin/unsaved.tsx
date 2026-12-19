"use client";

import { useEffect, useId } from "react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useStaffT } from "./StaffLanguage";

/**
 * Edits typed into a form and not yet saved, kept from being lost without a word (docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields).
 *
 * A form registers itself while it holds unsaved edits (`useUnsaved`); the dashboard asks before anything that would
 * throw them away goes ahead: a change of tab or of venue (`guardLeave`), and closing or reloading the page (the
 * browser's own question, on `beforeunload`). Nothing dirty, nothing asked: the change happens at once. One registry
 * for the whole dashboard, so a form only says whether it is dirty, and the question is asked in one place, in the
 * site's own dialog (`LeaveGuard`, drawn once by the dashboard page).
 */

const dirty = new Set<string>();
/** The dashboard's own dialog, once `LeaveGuard` is drawn; without one (a screen shown on its own) nothing is asked. */
let asker: (() => Promise<boolean>) | null = null;
/** A leave agreed to just now: a second guard for the same move (a step's link that changes venue and tab) does not ask again. */
let agreed = false;

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.size === 0) return;
  e.preventDefault();
  // Older browsers ask only when a value is set; what it says is the browser's own.
  e.returnValue = "";
}

function sync() {
  if (typeof window === "undefined") return;
  window.removeEventListener("beforeunload", onBeforeUnload);
  if (dirty.size > 0) window.addEventListener("beforeunload", onBeforeUnload);
}

/** Whether any form on the dashboard holds unsaved edits. */
export function hasUnsaved(): boolean {
  return dirty.size > 0;
}

/** Marks a form as holding unsaved edits while `isDirty` is true, and no longer once it is saved, reset or gone. */
export function useUnsaved(isDirty: boolean): void {
  const id = useId();
  useEffect(() => {
    if (!isDirty) return;
    dirty.add(id);
    sync();
    return () => {
      dirty.delete(id);
      sync();
    };
  }, [id, isDirty]);
}

/**
 * Runs `go` (a change of tab or venue) at once where nothing is unsaved, and otherwise only once the member of staff
 * agrees to leave their edits. Synchronous when nothing is dirty, so a click changes the screen in the same turn.
 */
export function guardLeave(go: () => void): void {
  if (dirty.size === 0 || agreed || !asker) {
    go();
    return;
  }
  void asker().then((yes) => {
    if (!yes) return;
    agreed = true;
    // Only for this one move: the next change asks again if edits are still there.
    setTimeout(() => {
      agreed = false;
    }, 0);
    go();
  });
}

/** The dashboard's question before unsaved edits are left: drawn once, by the dashboard page. */
export function LeaveGuard() {
  const t = useStaffT();
  const [dialog, ask] = useConfirm();
  useEffect(() => {
    const mine = () =>
      ask({
        title: t("c.unsavedTitle"),
        body: t("c.unsavedBody"),
        confirmLabel: t("c.unsavedLeave"),
        cancelLabel: t("c.unsavedStay"),
        tone: "danger",
      });
    asker = mine;
    return () => {
      if (asker === mine) asker = null;
    };
  }, [ask, t]);
  return <>{dialog}</>;
}

/** "Unsaved changes", said beside a form's Save while it holds edits. */
export function UnsavedNote({ when }: { when: boolean }) {
  const t = useStaffT();
  if (!when) return null;
  return (
    <span className="text-xs font-medium text-amber-700" data-testid="unsaved-note">
      {t("c.unsaved")}
    </span>
  );
}
