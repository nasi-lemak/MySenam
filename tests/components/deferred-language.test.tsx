// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

/**
 * In the browser the Chinese and Tamil dictionaries come when a page needs
 * one (lib/i18n-deferred.ts; mobile audit, 25 November 2026). Here the tests
 * hold all four, so the stand-in's answers are played: not there yet, then
 * there.
 */
const state = vi.hoisted(() => ({ loaded: false, asked: [] as string[], release: () => {} }));
vi.mock("../../src/lib/i18n-deferred", () => {
  let arrived: Promise<void> | null = null;
  return {
    dictionaryLoaded: (locale: string) => locale === "en" || locale === "ms" || state.loaded,
    loadDictionary: (locale: string) => {
      state.asked.push(locale);
      arrived ??= new Promise<void>((resolve) => {
        state.release = () => {
          state.loaded = true;
          resolve();
        };
      });
      return arrived;
    },
  };
});

import { LanguageProvider, useT } from "../../src/components/Language";
import { replySubject } from "../../src/components/admin/EnquiriesPanel";

afterEach(cleanup);

function Says() {
  const t = useT();
  return <p data-testid="says">{t("nav.signIn")}</p>;
}

describe("a page in a language whose dictionary comes when needed", () => {
  it("waits for it, then renders in it; English and Malay never wait", async () => {
    render(
      <LanguageProvider locale="ms">
        <Says />
      </LanguageProvider>
    );
    expect(screen.getByTestId("says").textContent).toBe("Log masuk");
    expect(state.asked).toEqual([]);
    cleanup();

    await act(async () =>
      void render(
        <LanguageProvider locale="zh">
          <Says />
        </LanguageProvider>
      )
    );
    // Nothing in the wrong language, nor the names of phrases, while it comes.
    expect(screen.queryByTestId("says")).toBeNull();
    expect([...new Set(state.asked)]).toEqual(["zh"]);
    await act(async () => state.release());
    expect(screen.getByTestId("says").textContent).toBe("登录");
  });

  it("gives an enquiry's reply the staff's own subject until the customer's language is here", () => {
    state.loaded = false;
    expect(replySubject({ replyLocale: "zh", venueName: "Arena" }, "Your private hire enquiry")).toBe("Your private hire enquiry");
    state.loaded = true;
    expect(replySubject({ replyLocale: "zh", venueName: "Arena" }, "Your private hire enquiry")).toBe("您的包场询问 — Arena");
  });
});
