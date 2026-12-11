// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

/**
 * In the browser every dictionary but English comes when a page needs it:
 * the customer's Malay, Chinese and Tamil (lib/i18n-deferred.ts), and the
 * staff dashboard's Malay and Chinese (lib/staff-i18n/load.ts; mobile audit,
 * 25 November 2026). Here the tests hold them all, so the stand-ins' answers
 * are played: not there yet, then there.
 */
const state = vi.hoisted(() => {
  /** A stand-in loader: a language is "here" once released; each is asked for once. */
  const loader = () => {
    const here = new Set<string>(["en"]);
    const asked: string[] = [];
    const arriving = new Map<string, { promise: Promise<void>; release: () => void }>();
    const load = (locale: string) => {
      asked.push(locale);
      if (!arriving.has(locale)) {
        let release = () => {};
        const promise = new Promise<void>((resolve) => {
          release = () => {
            here.add(locale);
            resolve();
          };
        });
        arriving.set(locale, { promise, release });
      }
      return arriving.get(locale)!.promise;
    };
    return { here, asked, load, release: (locale: string) => arriving.get(locale)?.release() };
  };
  return { customer: loader(), staff: loader() };
});
vi.mock("../../src/lib/i18n-deferred", () => ({
  dictionaryLoaded: (locale: string) => state.customer.here.has(locale),
  loadDictionary: (locale: string) => state.customer.load(locale),
}));
vi.mock("../../src/lib/staff-i18n/load", () => ({
  staffDictionaryLoaded: (locale: string) => state.staff.here.has(locale),
  loadStaffDictionary: (locale: string) => state.staff.load(locale),
}));

import { LanguageProvider, useT } from "../../src/components/Language";
import { useStaffT } from "../../src/components/admin/StaffLanguage";
import { replySubject } from "../../src/components/admin/EnquiriesPanel";

afterEach(cleanup);

function Says() {
  const t = useT();
  return <p data-testid="says">{t("nav.signIn")}</p>;
}

function StaffSays() {
  const t = useStaffT();
  return <p data-testid="staff">{t("c.save")}</p>;
}

describe("a page in a language whose dictionary comes when needed", () => {
  it("waits for it, then renders in it; English never waits", async () => {
    render(
      <LanguageProvider locale="en">
        <Says />
      </LanguageProvider>
    );
    expect(screen.getByTestId("says").textContent).toBe("Sign in");
    expect(state.customer.asked).toEqual([]);
    cleanup();

    for (const [locale, said] of [
      ["ms", "Log masuk"],
      ["zh", "登录"],
    ] as const) {
      await act(async () =>
        void render(
          <LanguageProvider locale={locale}>
            <Says />
          </LanguageProvider>
        )
      );
      // Nothing in the wrong language, nor the names of phrases, while it comes.
      expect(screen.queryByTestId("says")).toBeNull();
      expect(state.customer.asked.at(-1)).toBe(locale);
      await act(async () => state.customer.release(locale));
      expect(screen.getByTestId("says").textContent).toBe(said);
      cleanup();
    }
  });

  it("gives an enquiry's reply the staff's own subject until the customer's language is here", () => {
    expect(replySubject({ replyLocale: "ta", venueName: "Arena" }, "Your private hire enquiry")).toBe("Your private hire enquiry");
    expect(replySubject({ replyLocale: "zh", venueName: "Arena" }, "Your private hire enquiry")).toBe("您的包场询问 — Arena");
  });
});

describe("the staff dashboard in a language that comes when chosen", () => {
  it("draws nothing until the staff dictionary has arrived, then draws it in that language, never English first", async () => {
    render(
      <LanguageProvider locale="en">
        <StaffSays />
      </LanguageProvider>
    );
    expect(screen.getByTestId("staff").textContent).toBe("Save");
    expect(state.staff.asked).toEqual([]);
    cleanup();

    // The customer's Malay is here already (the page is in it); the staff's is not.
    await act(async () =>
      void render(
        <LanguageProvider locale="ms">
          <StaffSays />
        </LanguageProvider>
      )
    );
    expect(screen.queryByTestId("staff")).toBeNull();
    expect([...new Set(state.staff.asked)]).toEqual(["ms"]);
    await act(async () => state.staff.release("ms"));
    expect(screen.getByTestId("staff").textContent).toBe("Simpan");
    cleanup();

    // Switching to Chinese asks for Chinese alone.
    await act(async () =>
      void render(
        <LanguageProvider locale="zh">
          <StaffSays />
        </LanguageProvider>
      )
    );
    expect(screen.queryByTestId("staff")).toBeNull();
    expect([...new Set(state.staff.asked)]).toEqual(["ms", "zh"]);
    await act(async () => state.staff.release("zh"));
    expect(screen.getByTestId("staff").textContent).toBe("保存");
  });
});
