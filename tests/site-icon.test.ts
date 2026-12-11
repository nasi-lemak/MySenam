import { describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { generateMetadata } from "../src/app/layout";
import { GET as appIcon } from "../src/app/app-icon/[size]/route";

/**
 * The browser's tab icon (B98): every page names the site's own icon (`/app-icon/192`, the home-screen icon drawn by
 * `app/app-icon/[size]/route.tsx`), so a first visit does not ask for a `/favicon.ico` there is none of and get a 404.
 */
describe("the site's icon in the browser's tab", () => {
  it("is named on every page, as the home screen's is, and is there to fetch", async () => {
    const icons = (await generateMetadata()).icons as { icon: { url: string; type: string }[]; apple: string };
    expect(icons.icon).toEqual([{ url: "/app-icon/192", type: "image/png", sizes: "192x192" }]);
    expect(icons.apple).toBe("/app-icon/192");
    const res = await appIcon(new Request("http://localhost/app-icon/192"), { params: Promise.resolve({ size: "192" }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
  });
});
