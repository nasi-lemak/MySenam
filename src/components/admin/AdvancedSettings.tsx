"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useStaffT } from "./StaffLanguage";

/** Told by a setting inside that it is already set, to open the fold. */
const OpenIfSet = createContext<(() => void) | null>(null);

/**
 * The settings most venues never need (its sales tax, the time zone, a calendar feed), folded under *Advanced* on the
 * venue's page (B321; docs/features/venue-operations.md#branches-and-staff). Each is still there and still fetched, so a
 * setting already made opens the fold itself and nothing set is hidden from staff; the fold remembers nothing.
 */
export function AdvancedSettings({ venueId, children }: { venueId: number; children: ReactNode }) {
  const t = useStaffT();
  const [open, setOpen] = useState(false);
  // One function for the fold's life: a setting closed again by hand is not opened again on the next render.
  const openFold = useCallback(() => setOpen(true), []);
  return (
    <OpenIfSet.Provider value={openFold}>
      <details
        className="w-full rounded-xl border border-slate-200 bg-white"
        open={open}
        onToggle={(e) => setOpen(e.currentTarget.open)}
        data-testid={`venue-advanced-${venueId}`}
      >
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-800">
          {t("vn.advanced")}
          <span className="ml-2 font-normal text-slate-500">{t("vn.advancedHint")}</span>
        </summary>
        <div className="flex flex-col gap-3 px-4 pb-4">{children}</div>
      </details>
    </OpenIfSet.Provider>
  );
}

/** For a setting under *Advanced*: opens the fold once it is known to be set. Does nothing outside one. */
export function useOpenAdvancedIf(set: boolean) {
  const open = useContext(OpenIfSet);
  useEffect(() => {
    if (set) open?.();
  }, [set, open]);
}
