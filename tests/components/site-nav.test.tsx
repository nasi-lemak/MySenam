// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
// Signing in has its own tests; here it is only in the way.
vi.mock("@/components/AuthNav", () => ({ default: () => null }));

import SiteNav from "../../src/components/SiteNav";
import { LanguageProvider } from "../../src/components/Language";

/** The site's navigation offers *Classes* when told to: always on MySenam's own site, elsewhere only while there is a class to find (ADR 0095). */

afterEach(cleanup);

const classesLinks = () => screen.queryAllByRole("link", { name: "Classes" });

describe("the site's navigation", () => {
  it("offers Classes, on a wide screen and in the phone's menu, while there are classes", async () => {
    render(
      <LanguageProvider locale="en">
        <SiteNav classes />
      </LanguageProvider>
    );
    expect(classesLinks().map((a) => a.getAttribute("href"))).toEqual(["/classes"]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(classesLinks()).toHaveLength(2);
  });

  it("leaves Classes out when there is none to find, and keeps the rest", async () => {
    render(
      <LanguageProvider locale="en">
        <SiteNav classes={false} />
      </LanguageProvider>
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(classesLinks()).toEqual([]);
    expect(screen.getAllByRole("link", { name: "Play" })).toHaveLength(2);
  });
});
