"use client";

import { readJson } from "@/lib/read-response";
import { setupComplete, setupSteps, type SetupStepId, type SetupStepState } from "@/lib/setup-steps";
import { useEffect, useState } from "react";
import { useStaffT } from "./StaffLanguage";
import { addressVenue, setPlaceParams } from "./place";
import { openAndReveal, revealWhenReady } from "./reveal";
import { guardLeave } from "./unsaved";
import { useTabName } from "./TabNames";
import { announce } from "@/components/ui/Announcer";
import { useAnnounce } from "./useAnnounce";
import { STAFF_TAP } from "@/components/ui/Button";

interface VenueSetup {
  venueId: number;
  courts: number;
  detailsChecked: boolean;
  testBooking: boolean;
  onlinePayment: boolean;
  photos: boolean;
  facilities: boolean;
  /** Something set up to sell at the counter (a pass, a membership plan); absent from an older server, read as not yet. */
  counterSells?: boolean;
  /** Money taken online, and the cancellation terms reviewed; absent from an older server, read as no. */
  onlineMoney?: boolean;
  cancellationReviewed?: boolean;
  /** Public holidays to come on its list, and the state its address names (Malaysia); absent from an older server, read as none. */
  holidays?: boolean;
  holidayState?: string | null;
  dismissed: boolean;
  /** The steps as the server's `setupSteps` made them (lib/setup-steps.ts); made here by the same function from an older server's facts. */
  steps?: SetupStepState[];
  complete: boolean;
}

type Tab = "courts" | "venues" | "bookings" | "guide" | "credit";

/** How the checklist words a step, by the plan's id. */
interface Shown {
  title: string;
  body: string;
  actions: React.ReactNode;
}

/**
 * Where a newly approved venue starts.
 *
 * Without it, the first thing an owner saw was an empty day list and eight
 * tabs. This says what to do, in order, and ticks itself off from what the
 * venue has actually done. Its steps, which are needed and which are done, are
 * the venue guide's plan's own (`setupSteps`, lib/setup-steps.ts; COM-04): it
 * only words them. It goes once the needed steps are done. When the owner says
 * they know their way round it folds to its one line, with *Show again*, and
 * is never hidden for good. It reads itself again when the page is looked at
 * again (a test booking made in another window ticks itself off).
 *
 * `compact` (a venue already live, on *Today*): one line, the steps left and a
 * way to open them, rather than the first screen of every tab (OPS-1).
 */
export function SetupChecklist({
  venueId,
  venueName,
  startOpen = true,
  compact = false,
  refreshKey,
  onGo,
}: {
  venueId: number;
  /** Shown in full, or as one line to open — for the second branch on. */
  startOpen?: boolean;
  /** Shown when there is more than one branch to set up. */
  venueName?: string | null;
  /** One line to open (a live venue's, on Today), with less around it. */
  compact?: boolean;
  /** Changes whenever something on the dashboard might have completed a step. */
  refreshKey: string;
  onGo: (tab: Tab) => void;
}) {
  const t = useStaffT();
  // The venue's tab by the name this account's tab bar gives it: Branches & staff to a business's manager (B92).
  const tabName = useTabName();
  const place = tabName("venues");
  const [setup, setSetup] = useState<VenueSetup | null>(null);
  const [open, setOpen] = useState(startOpen && !compact);
  // Bumped when something is saved under Venue details ("setup:refresh"), which changes no tab or court count.
  const [saved, setSaved] = useState(0);
  // A refused *details checked* or *dismiss*: shown and said, the same words (docs/development/design-system.md#announcing).
  const [refused, setRefused] = useState<string | null>(null);
  useAnnounce(refused);

  useEffect(() => {
    const bump = () => setSaved((n) => n + 1);
    // Back on the dashboard after its booking page, or another window: what was done there is ticked off.
    const shown = () => {
      if (document.visibilityState === "visible") bump();
    };
    window.addEventListener("setup:refresh", bump);
    document.addEventListener("visibilitychange", shown);
    return () => {
      window.removeEventListener("setup:refresh", bump);
      document.removeEventListener("visibilitychange", shown);
    };
  }, []);

  useEffect(() => {
    fetch(`/api/admin/setup?venueId=${venueId}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then(setSetup)
      .catch(() => setSetup(null));
  }, [venueId, refreshKey, saved]);

  /** The public holidays to come for the state the address names, filled in from the calendar (B322), as *Fill in* does under the peak hours. */
  async function fillHolidays(state: string) {
    setRefused(null);
    const res = await fetch("/api/admin/holidays", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId, fill: true, state }),
    });
    const data = await readJson(res);
    if (!res.ok) return setRefused(t.err(data, t("c.tryAgain")));
    announce(t.plural("set.holidays.filled", Number(data.added) || 0));
    setSaved((n) => n + 1);
  }

  async function act(action: "detailsChecked" | "dismiss" | "restore") {
    setRefused(null);
    const res = await fetch("/api/admin/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId, action }),
    });
    const data = await readJson(res);
    if (!res.ok) return setRefused(t.err(data, t("c.tryAgain")));
    setSetup(data);
    if (action === "restore") setOpen(true);
    announce(action === "dismiss" ? t("set.folded") : t("c.saved"));
  }

  if (!setup) return null;
  // The one list of steps (lib/setup-steps.ts): as the server made it, or made here by the same function from its facts.
  const states =
    setup.steps ??
    setupSteps({
      ...setup,
      counterSells: setup.counterSells === true,
      onlineMoney: setup.onlineMoney === true,
      cancellationReviewed: setup.cancellationReviewed === true,
      holidays: setup.holidays === true,
    });
  if (setupComplete(states)) return null;

  /**
   * To the form a step is about: its tab, on this venue, scrolled to the form with its first field ready to type in.
   * Asked first where a form holds unsaved edits (./unsaved.tsx); `open` opens a part that starts shut (the map).
   */
  const go = (tab: Tab, target: string, open = false) =>
    guardLeave(() => {
      addressVenue(venueId);
      onGo(tab);
      if (open) openAndReveal(target);
      else revealWhenReady(target);
    });
  /** To the guide's setup plan, open at one of its steps (a review is said there, where it is recorded). */
  const toGuide = (step: SetupStepId) =>
    guardLeave(() => {
      addressVenue(venueId);
      setPlaceParams({ view: "setup", stage: "plan", focus: null, step });
      onGo("guide");
    });

  const shown: Record<SetupStepId, Shown> = {
    courts: {
      title: t("set.courts.title"),
      body: t("set.courts.body"),
      actions: <Go onClick={() => go("courts", "add-courts")}>{tabName("courts")}</Go>,
    },
    details: {
      title: t("set.hours.title"),
      body: t("set.hours.body", { place }),
      actions: (
        <>
          <Go onClick={() => go("venues", `venue-hours-${venueId}`)}>{place}</Go>
          {/* Going live needs the venue on the map (lib/applications.ts goLiveNeeds): the map, opened. */}
          <button onClick={() => go("venues", `venue-pin-${venueId}`, true)} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline hover:text-brand-800 sm:min-h-0">
            {t("set.pinIt")}
          </button>
          {/* A thumb's target on a phone (44 px), a line of text on a screen. */}
          <button onClick={() => act("detailsChecked")} className="inline-flex min-h-11 items-center text-sm text-slate-500 underline hover:text-brand-700 sm:min-h-0">
            {t("set.hoursRight")}
          </button>
        </>
      ),
    },
    "test-booking": {
      title: t("set.test.title"),
      body: t("set.test.body"),
      actions: (
        <a
          href={`/venue/${venueId}`}
          target="_blank"
          rel="noopener"
          className={`inline-flex min-h-9 ${STAFF_TAP} items-center rounded-md bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700`}
        >
          {t("set.openPage")}
        </a>
      ),
    },
    // Needed where money is taken online: reviewed in the guide, where the review is recorded with who and when.
    "cancellation-terms": {
      title: t("gd.step.cancellation.title"),
      body: t("gd.step.cancellation.why"),
      actions: <Go onClick={() => toGuide("cancellation-terms")}>{tabName("guide")}</Go>,
    },
    "online-payment": {
      title: t("set.pay.title"),
      body: t("set.pay.body", { place }),
      actions: <Go onClick={() => go("venues", "online-payments")}>{place}</Go>,
    },
    photos: {
      title: t("set.photos.title"),
      body: t("set.photos.body", { place, courts: tabName("courts") }),
      actions: <Go onClick={() => go("venues", `venue-photos-${venueId}`)}>{place}</Go>,
    },
    // The holidays priced like the weekend: filled in for the state the address names, or chosen under the peak hours (B322).
    holidays: {
      title: t("set.holidays.title"),
      body: setup.holidayState
        ? t("set.holidays.body", { state: setup.holidayState, courts: tabName("courts") })
        : t("set.holidays.bodyNoState", { courts: tabName("courts") }),
      actions: (
        <>
          {setup.holidayState && <Go onClick={() => void fillHolidays(setup.holidayState!)}>{t("set.holidays.fill", { state: setup.holidayState })}</Go>}
          {setup.holidayState ? (
            <button onClick={() => go("courts", "peak-holidays")} className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline hover:text-brand-800 sm:min-h-0">
              {t("set.holidays.open", { courts: tabName("courts") })}
            </button>
          ) : (
            <Go onClick={() => go("courts", "peak-holidays")}>{t("set.holidays.open", { courts: tabName("courts") })}</Go>
          )}
        </>
      ),
    },
    // What the desk can sell at the counter: until there is a pass or a plan, nothing (OPS-14).
    memberships: {
      title: t("set.sells.title"),
      body: t("set.sells.body", { place: tabName("credit") }),
      actions: <Go onClick={() => go("credit", "pass-products")}>{tabName("credit")}</Go>,
    },
  };

  // Every step of the list, but the cancellation review only where it is needed (the guide lists it for every venue).
  const steps = states
    .filter((s) => s.required || s.id !== "cancellation-terms")
    .map((s) => ({ ...shown[s.id], id: s.id, done: s.done, optional: !s.required }));
  const left = states.filter((s) => s.required && !s.done).length;

  // Folded by "I know my way round": its one line, and the way to have it back in full.
  if (setup.dismissed)
    return (
      <section className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-2" data-testid="setup-folded">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-brand-900">{venueName ? t("set.titleNamed", { venue: venueName }) : t("set.title")}</h2>
          <span className="text-sm text-brand-800">
            {t.plural("set.stepsLeft", left)}
            <button onClick={() => act("restore")} className={`ml-3 inline-flex min-h-8 ${STAFF_TAP} items-center font-medium underline`}>
              {t("set.showAgain")}
            </button>
          </span>
        </div>
        {refused && <p className="mt-2 text-sm font-medium text-red-700">{refused}</p>}
      </section>
    );

  return (
    <section className={`rounded-xl border border-brand-200 bg-brand-50/60 ${compact && !open ? "px-4 py-2" : "p-5"}`} data-testid={compact ? "setup-line" : "setup-checklist"}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={`${compact && !open ? "text-sm" : "text-lg"} font-semibold text-brand-900`}>{venueName ? t("set.titleNamed", { venue: venueName }) : t("set.title")}</h2>
        <span className="text-sm text-brand-800">
          {t.plural("set.stepsLeft", left)}
          {!open && (
            <button onClick={() => setOpen(true)} className={`ml-3 inline-flex min-h-8 ${STAFF_TAP} items-center font-medium underline`}>
              {t("c.show")}
            </button>
          )}
        </span>
      </div>
      {open && (
        <>
      <ol className="mt-3 space-y-3">
        {steps.map((step, i) => (
          <li key={step.id} className="flex gap-3">
            <span
              aria-hidden
              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                step.done ? "bg-brand-600 text-white" : "bg-white text-brand-700 ring-1 ring-brand-300"
              }`}
            >
              {step.done ? "✓" : i + 1}
            </span>
            <div className="min-w-0">
              <p className={`font-medium ${step.done ? "text-slate-700 line-through" : "text-slate-900"}`}>
                {step.title}
                <span className="sr-only">{step.done ? ` ${t("set.done")}` : ""}</span>
              </p>
              {!step.done && (
                <>
                  <p className="mt-0.5 text-sm text-slate-600">{step.body}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-3">{step.actions}</div>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
      <button onClick={() => onGo("guide")} className="mt-3 block text-sm font-medium text-brand-700 underline hover:text-brand-800">
        {t("gd.checklistLink")}
      </button>
      <button
        onClick={() => act("dismiss")}
        className="mt-4 text-xs text-slate-500 underline hover:text-brand-700"
      >
        {t("set.hide")}
      </button>
      {refused && <p className="mt-2 text-sm font-medium text-red-700">{refused}</p>}
        </>
      )}
    </section>
  );
}

function Go({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex min-h-9 ${STAFF_TAP} items-center rounded-md bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700`}
    >
      {children}
    </button>
  );
}
