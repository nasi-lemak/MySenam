"use client";

import { useCallback, useEffect, useId, useState, type Dispatch, type SetStateAction } from "react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useStaffT } from "./StaffLanguage";

/**
 * Edits typed into a form and not yet saved, kept from being lost without a word (docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields).
 *
 * A form registers itself while it holds unsaved edits (`useUnsaved`, or `useDraft` for a form that keeps what it last
 * read or saved beside what is being typed); the dashboard asks before anything that would throw them away goes ahead:
 * a change of tab or of venue (`guardLeave`), the browser's Back or Forward between the dashboard's own addresses
 * (`guardBack`), and closing or reloading the page (the browser's own question, on `beforeunload`). Nothing dirty,
 * nothing asked: the change happens at once. One registry for the whole dashboard, so a form only says whether it is
 * dirty, and the question is asked in one place, in the site's own dialog (`LeaveGuard`, drawn once by the dashboard page).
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

/** Whether two drafts hold the same values: plain data (text, numbers, lists, records), whatever the order of the keys. */
export function sameDraft(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b as object).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameDraft((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * A form's values as typed, beside what it last read or saved: `[draft, setDraft, take, dirty]`. `setDraft` is the
 * staff member's typing; `take(value)` is what the server said (a read, or the answer to a save), which the draft
 * then holds and is measured against. The form is registered as unsaved (`useUnsaved`) while the two differ, so
 * typing a value and then putting it back counts as nothing changed.
 */
export function useDraft<T>(initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>, (saved: T) => void, boolean] {
  const [state, setState] = useState<{ draft: T; saved: T }>(() => {
    const value = typeof initial === "function" ? (initial as () => T)() : initial;
    return { draft: value, saved: value };
  });
  const setDraft = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => setState((s) => ({ ...s, draft: typeof next === "function" ? (next as (was: T) => T)(s.draft) : next })),
    []
  );
  const take = useCallback((saved: T) => setState({ draft: saved, saved }), []);
  const dirty = !sameDraft(state.draft, state.saved);
  useUnsaved(dirty);
  return [state.draft, setDraft, take, dirty];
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

/** The dashboard's address as its screen shows it now: where Back is undone to while the question is asked. */
let shown: string | null = null;
/** A Back agreed to: the next move through history goes through without asking. */
let passing = false;
/** The question is on the screen: a second Back puts the address back again and does not ask twice. */
let asking = false;

/** The address the dashboard shows now (a tab chosen, a venue or day written to it), for `guardBack`. */
export function noteShown(): void {
  if (typeof window !== "undefined") shown = window.location.href;
}

/**
 * The browser's Back or Forward between the dashboard's own addresses (`popstate`): `go` reads the new address
 * (another tab) at once where nothing is unsaved. With unsaved edits the address is put back to what the screen
 * shows (`pushState`), so the edits stay on the screen and in the address, and the site's own dialog asks; *Leave
 * without saving* then makes the same move (`history.back()`, through once without asking), *Stay here* leaves things
 * as they are. It cannot trap anybody: the dialog always offers the way out, a second Back while it is open does
 * not ask again, and a move to another page (not one of the dashboard's own addresses) is the browser's
 * `beforeunload` question instead.
 */
export function guardBack(go: () => void): void {
  if (typeof window === "undefined") return go();
  const target = window.location.href;
  if (passing || agreed || dirty.size === 0 || !asker || shown === null || shown === target) {
    passing = false;
    shown = target;
    go();
    return;
  }
  window.history.pushState(window.history.state, "", shown);
  if (asking) return;
  asking = true;
  void asker().then((yes) => {
    asking = false;
    if (!yes) return;
    passing = true;
    window.history.back();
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
