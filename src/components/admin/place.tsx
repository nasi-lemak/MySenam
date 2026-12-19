"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { guardBack, guardLeave, noteShown } from "./unsaved";

/**
 * Where a member of staff is on the dashboard, kept in its address (audit R8
 * X2-13): the tab (`?tab=schedule`) and, on the screens that have them, the
 * venue and the day (`&venue=3&date=2026-10-31`), and the day list's filters
 * (`&unpaid=1`, `AddressedKey`), so a reload, the Back
 * button or a link someone was sent lands where they were. A tab is a step in
 * the browser's history; changing the venue or the day replaces the address
 * rather than piling up steps. Back and Forward between tabs ask first where
 * a form holds unsaved edits (`guardBack`, ./unsaved.tsx).
 */

/** The value of one of the dashboard's address parameters, or null (on the server, or not given). */
export function placeParam(key: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(key);
}

/** Set (or, with null, remove) address parameters, keeping the others and any #section. */
export function setPlaceParams(values: Record<string, string | null>, mode: "push" | "replace" = "replace"): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value === null || value === "") url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  if (url.href === window.location.href) return;
  if (mode === "push") window.history.pushState(window.history.state, "", url);
  else {
    window.history.replaceState(window.history.state, "", url);
    // The same screen, its venue or day changed: this is what the screen shows now (a step pushed is shown once read).
    noteShown();
  }
}

/**
 * The dashboard's tab, read from the address and written back to it: Back
 * and Forward move between tabs, and a tab this member of staff does not
 * have (a front desk's link to Reports) falls back to the first.
 */
export function useTabInAddress<T extends string>(allowed: readonly T[], fallback: T): [T, (tab: T) => void] {
  const read = useCallback((): T => {
    const asked = placeParam("tab");
    return asked !== null && (allowed as readonly string[]).includes(asked) ? (asked as T) : fallback;
  }, [allowed, fallback]);
  const [tab, setTabState] = useState<T>(fallback);
  // Read once mounted, so the server's render (the first tab) and the browser's agree.
  useEffect(() => {
    setTabState(read());
    noteShown();
    // Back or Forward to another tab: asked first where a form holds unsaved edits.
    const back = () => guardBack(() => setTabState(read()));
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [read]);
  const setTab = useCallback((next: T) => {
    setTabState(next);
    // What was open on the last screen (a tournament's `id`, a ladder) is not the next screen's.
    setPlaceParams({ tab: next, ...NOTHING_OPENED }, "push");
    noteShown();
  }, []);
  return [tab, setTab];
}

/** What a screen keeps open in the address (`useOpenedInAddress`): a tournament or league, a ladder, a league of teams. */
export type OpenedKey = "id" | "ladder" | "teamLeague";

/** The address with nothing opened: what a change of tab writes, since what was open on one screen is not the next's. */
export const NOTHING_OPENED: Record<OpenedKey, null> = { id: null, ladder: null, teamLeague: null };

/** What `useAddressed` fires when it writes its key, so every screen and panel reading the same key follows at once. */
const PLACE_CHANGED = "place:changed";

/**
 * What the address keeps for a screen: the venue and the day every screen shares, and the day list's filters (B263):
 * *All venues* (`venues=all`), unpaid (`unpaid=1`), not checked in (`notin=1`) and one court (`court=`), kept, as the
 * venue and the day are, while staff work on other tabs.
 */
export type AddressedKey = "venue" | "date" | "venues" | "unpaid" | "notin" | "court";

/** Write `key` to the address and tell every screen and panel reading it. */
function writeAddressed(key: AddressedKey, value: string): void {
  // A venue chosen anywhere is the one the day list shows too: it ends the day list's *All venues* (B260).
  setPlaceParams(key === "venue" ? { venue: value, venues: null } : { [key]: value });
  window.dispatchEvent(new CustomEvent(PLACE_CHANGED, { detail: { key, value } }));
  if (key === "venue") window.dispatchEvent(new CustomEvent(PLACE_CHANGED, { detail: { key: "venues", value: "" } }));
}

/**
 * A venue or day a screen is on, or one of the day list's filters, kept in the address under `key`: read from
 * it when the screen opens (where `valid` accepts what is there), written to
 * it on every change. Leaving the screen leaves the value in the address for
 * the next screen that reads the same key, so the venue chosen on the day
 * list is the one the schedule opens on. Every screen and panel open at the
 * same time on the same key follows a change made in any of them, so two
 * panels of one tab never show two different branches.
 */
export function useAddressed<V extends string | number>(
  key: AddressedKey,
  initial: V | (() => V),
  valid: (value: V) => boolean = () => true
): [V, (value: V) => void] {
  const validRef = useRef(valid);
  validRef.current = valid;
  const [value, setValue] = useState<V>(() => {
    const start = typeof initial === "function" ? (initial as () => V)() : initial;
    const asked = placeParam(key);
    if (asked === null) return start;
    const read = (typeof start === "number" ? Number(asked) : asked) as V;
    return (typeof read !== "number" || Number.isFinite(read)) && valid(read) ? read : start;
  });
  const numeric = typeof value === "number";
  useEffect(() => {
    const follow = (e: Event) => {
      const { key: changed, value: raw } = (e as CustomEvent<{ key: string; value: string }>).detail;
      if (changed !== key) return;
      const read = (numeric ? Number(raw) : raw) as V;
      if ((typeof read !== "number" || Number.isFinite(read)) && validRef.current(read)) setValue(read);
    };
    window.addEventListener(PLACE_CHANGED, follow);
    return () => window.removeEventListener(PLACE_CHANGED, follow);
  }, [key, numeric]);
  const set = useCallback(
    (next: V) => {
      setValue(next);
      writeAddressed(key, String(next));
    },
    [key]
  );
  return [value, set];
}

/**
 * Put a venue in the address from outside the screens (the set-up checklist, the go-live banner, the guide's links),
 * with every screen and panel already open on another following it, as when it is chosen on one of them.
 */
export function addressVenue(venueId: number): void {
  if (typeof window === "undefined") return;
  writeAddressed("venue", String(venueId));
}

/**
 * A customer handed to *Credit & passes* by another screen (B262): held here, in memory, until that tab takes it, and for
 * a minute at most, so a number handed over and never taken is not looked up when Credit & passes is opened later.
 */
let handedCustomer: { phone: string; at: number } | null = null;
const HANDED_FOR_MS = 60_000;

/**
 * Open *Credit & passes* on a customer's credit and passes, their number already looked up there, at `venueId` (the
 * booking's venue, whose credit it is): a booking's *Credit & passes* on the day list. The number is handed over in
 * memory, never in the address, where the browser's history, a link copied from it or a log in front of the app would
 * keep it; the tab is a step in history as any tab is, so Back returns to the day list as it was. Leaving asks first
 * where a form holds unsaved edits, as a change of tab does.
 */
export function openCreditFor(phone: string, venueId: number): void {
  if (typeof window === "undefined") return;
  guardLeave(() => {
    handedCustomer = { phone, at: Date.now() };
    setPlaceParams({ tab: "credit", ...NOTHING_OPENED }, "push");
    addressVenue(venueId);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

/** The number handed to *Credit & passes* (`openCreditFor`): null where none was, it was taken already, or it is a minute old. */
export function customerHanded(): string | null {
  return handedCustomer && Date.now() - handedCustomer.at < HANDED_FOR_MS ? handedCustomer.phone : null;
}

/** *Credit & passes* has taken the number handed to it: opened again, it starts empty. */
export function takeHandedCustomer(): void {
  handedCustomer = null;
}

/**
 * The dashboard's one venue (a branch, for a business's manager): every tab and panel that works on one venue opens
 * on the one in the address and writes its own choice back to it, so a branch chosen on one screen is the one the
 * next opens on, and the set-up checklist's and the guide's links land on the branch they are about. A panel with
 * its own venue list (cash-up, a sale) keeps it, showing and changing this same venue, so nothing is done at a branch
 * nobody picked. Changing it asks first where a form holds unsaved edits (`guardLeave`, ./unsaved.tsx).
 */
export function useDashboardVenue(venues: readonly { id: number }[]): [number, (id: number) => void] {
  const [venueId, setVenueId] = useAddressed<number>("venue", venues[0]?.id ?? 0, (id) => venues.some((v) => v.id === id));
  const choose = useCallback((id: number) => guardLeave(() => setVenueId(id)), [setVenueId]);
  return [venueId, choose];
}

/**
 * The competition open on a screen (a tournament or league as `&id=`, a
 * ladder as `&ladder=`, a league of teams as `&teamLeague=`), kept in the address while the address is on that
 * screen's `tab`: opened from it once when the screen first shows, written on
 * every open and removed on close, so a reload or a link someone was sent
 * opens the same one (audit OPS-8). Changing tab takes it out.
 */
export function useOpenedInAddress(tab: string, key: OpenedKey, openId: number | null, show: (id: number) => unknown): void {
  const asked = useRef(false);
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => {
    if (placeParam("tab") !== tab) return;
    if (!asked.current) {
      asked.current = true;
      const id = Number(placeParam(key));
      if (Number.isInteger(id) && id > 0) {
        if (openId === null) void showRef.current(id);
        return;
      }
    }
    setPlaceParams({ [key]: openId === null ? null : String(openId) });
  }, [tab, key, openId]);
}

/** Whether the address, on `tab`, names something under `key` to open (a ladder panel opens itself for it). */
export const addressNames = (tab: string, key: OpenedKey): boolean => placeParam("tab") === tab && placeParam(key) !== null;

/** A day as the address keeps it: YYYY-MM-DD. */
export const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** How often an open day list or schedule reads itself again (audit R8 X2-14). */
export const REFRESH_MS = 60_000;

/** What a panel outside the day list fires when it changed bookings the list shows (clearing or keeping test bookings, B90). */
export const BOOKINGS_CHANGED = "bookings:changed";

/** Tells the open day list or schedule that bookings changed elsewhere on the dashboard, so they read themselves again at once. */
export function bookingsChanged(): void {
  window.dispatchEvent(new Event(BOOKINGS_CHANGED));
}

/**
 * A screen that keeps itself up to date while it is in front of somebody
 * (audit R8 X2-14): `load` again every minute while the page is visible, at
 * once when it becomes visible again after a while hidden, and not at all
 * while it is hidden. It also reads itself again at once when another panel of the dashboard
 * changes bookings (`bookingsChanged`), so nothing needs a reload to show (B90). Only the screen's data is read again; anything being
 * typed is the screen's own state and stays. The screens' loads already
 * throw a late answer for an earlier day or venue away (B19), so a refresh
 * racing a change of day cannot show the wrong one.
 *
 * Returns when the data was last read, for `UpdatedNote`; `loaded()` is for
 * the screen to call after a load of its own (a change of day, an action).
 */
export function useAutoRefresh(load: () => unknown, ms: number = REFRESH_MS): { updatedAt: Date | null; loaded: () => void } {
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const latest = useRef(load);
  const last = useRef(0);
  useEffect(() => {
    latest.current = load;
  }, [load]);
  const loaded = useCallback(() => {
    last.current = Date.now();
    setUpdatedAt(new Date(last.current));
  }, []);
  useEffect(() => {
    const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
    const run = async () => {
      if (!visible()) return;
      last.current = Date.now();
      try {
        await latest.current();
      } finally {
        setUpdatedAt(new Date());
      }
    };
    const timer = window.setInterval(() => void run(), ms);
    const shown = () => {
      if (visible() && Date.now() - last.current >= Math.min(ms, 15_000)) void run();
    };
    document.addEventListener("visibilitychange", shown);
    const changed = () => void run();
    window.addEventListener(BOOKINGS_CHANGED, changed);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener(BOOKINGS_CHANGED, changed);
    };
  }, [ms]);
  return { updatedAt, loaded };
}

/**
 * A list that could not be read, said as such with a way to try again (audit
 * R8 X2-7): never the list's "None yet", which tells staff their tournaments
 * or leagues are gone when the server only failed to answer.
 */
export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useStaffT();
  return (
    <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
      <span>{message}</span>
      <button type="button" onClick={onRetry} className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100">
        {t("q8b.tryAgain")}
      </button>
    </div>
  );
}

/** "Updated 6:31 PM": when an auto-refreshing screen last read its data, in the venue's clock. */
export function UpdatedNote({ at, venueId }: { at: Date | null; venueId?: number | null }) {
  const t = useStaffT();
  const clock = useStaffClock();
  if (!at) return null;
  return (
    <span className="text-xs text-slate-500" data-testid="updated-note">
      {t("q8b.updated", { time: clock.time(at, venueId) })}
    </span>
  );
}
