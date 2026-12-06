import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import RootLayout, { generateMetadata } from "../src/app/layout";
import { isSyntheticInstall } from "../src/lib/mode";
import { translator } from "../src/lib/i18n";

/**
 * A staging install (`MYSENAM_SYNTHETIC_DATA=on`, invented data only) is never mistaken for the real site: every page
 * says so, and search engines are told to leave it alone (docs/operations/deployment.md#staging-before-a-release).
 */
afterEach(() => {
  delete process.env.MYSENAM_SYNTHETIC_DATA;
});

describe("a staging install", () => {
  it("is one only when the setting says on", () => {
    expect(isSyntheticInstall({})).toBe(false);
    expect(isSyntheticInstall({ MYSENAM_SYNTHETIC_DATA: "off" })).toBe(false);
    expect(isSyntheticInstall({ MYSENAM_SYNTHETIC_DATA: " ON " })).toBe(true);
  });

  it("asks search engines not to index or follow any page; a real install asks nothing of the kind", async () => {
    expect((await generateMetadata()).robots).toBeUndefined();
    process.env.MYSENAM_SYNTHETIC_DATA = "on";
    expect((await generateMetadata()).robots).toEqual({ index: false, follow: false });
  });

  it("shows every page a banner saying the data is invented; a real install shows none", async () => {
    const banner = translator("en")("site.synthetic");
    expect(banner).toMatch(/^Test site/);
    const real = renderToStaticMarkup(await RootLayout({ children: <p>page</p> }));
    expect(real).not.toContain(banner);
    process.env.MYSENAM_SYNTHETIC_DATA = "on";
    const staging = renderToStaticMarkup(await RootLayout({ children: <p>page</p> }));
    expect(staging).toContain(banner);
    expect(staging.indexOf(banner)).toBeLessThan(staging.indexOf("<header"));
  });
});
