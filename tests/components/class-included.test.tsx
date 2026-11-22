// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import ClassIncluded from "../../src/components/ClassIncluded";
import { PlanClassesIncluded } from "../../src/components/admin/PlanClassesIncluded";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";
import { staffTranslator } from "../../src/lib/staff-i18n";

/**
 * The class form's line for classes a membership includes (components/ClassIncluded.tsx;
 * docs/features/pricing.md#classes-included-in-a-membership): before confirming, how many of the month are left, the place
 * at nothing and the form told so; a month used up says the place is at the class's price; nothing for a guest; the
 * manager's *Classes included* setting on a plan.
 */

let bodies: Record<string, unknown>[];
let answer: unknown;
beforeEach(() => {
  bodies = [];
  answer = { places: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: { body?: string }) => {
      bodies.push(init?.body ? JSON.parse(init.body) : {});
      return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => answer, text: async () => JSON.stringify(answer) };
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = async (node: React.ReactNode, locale: "en" | "ms" = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const en = translator("en");

describe("the line on the class's form", () => {
  it("says how many classes of the month are left and tells the form the place costs nothing", async () => {
    answer = { places: [{ participantId: null, name: "Aisyah", included: true, kind: "monthly", perMonth: 8, left: 2, month: "2026-12", why: null }] };
    const onFree = vi.fn();
    await show(<ClassIncluded t={en} classId={9} phone="0123456789" signedIn ids={[]} meToo={false} onFree={onFree} />);
    expect(screen.getByTestId("class-included").textContent).toContain("You have 2 of 8 classes left in December: this place is included in your membership.");
    expect(screen.getByTestId("class-included").textContent).toContain("a late cancellation or a no-show uses it");
    expect(onFree).toHaveBeenLastCalledWith(1);
    expect(bodies[0]).toEqual({ classId: 9, phone: "0123456789" });
  });

  it("a month used up: the place is at the class's price, and nothing is free; a child's unlimited place; in Malay", async () => {
    answer = {
      places: [
        { participantId: null, name: "Aisyah", included: false, kind: "monthly", perMonth: 8, left: 0, month: "2026-12", why: "used-up" },
        { participantId: 5, name: "Adam", included: true, kind: "unlimited", perMonth: null, left: null, month: "2026-12", why: null },
      ],
    };
    const onFree = vi.fn();
    await show(<ClassIncluded t={translator("ms")} classId={9} phone="0123456789" signedIn ids={[5]} meToo onFree={onFree} />, "ms");
    const text = screen.getByTestId("class-included").textContent ?? "";
    expect(text).toContain("Anda telah menggunakan kesemua 8 kelas yang termasuk pada bulan Disember: tempat ini dikenakan harga kelas.");
    expect(text).toContain("Tempat Adam termasuk dalam keahliannya: tiada bayaran.");
    expect(onFree).toHaveBeenLastCalledWith(1);
    expect(bodies[0]).toEqual({ classId: 9, phone: "0123456789", participantIds: [5], customerTakesPart: true });
  });

  it("says nothing, and asks nothing, for a guest", async () => {
    const onFree = vi.fn();
    await show(<ClassIncluded t={en} classId={9} phone="0123456789" signedIn={false} ids={[]} meToo={false} onFree={onFree} />);
    expect(screen.queryByTestId("class-included")).toBeNull();
    expect(bodies).toEqual([]);
    expect(onFree).toHaveBeenLastCalledWith(0);
  });
});

describe("the plan's setting", () => {
  it("chooses none, unlimited or a number a month, and the activities", async () => {
    const onChange = vi.fn();
    const t = staffTranslator("en");
    const { rerender } = render(
      <LanguageProvider locale="en">
        <PlanClassesIncluded t={t} value={{ kind: "none", perMonth: null, activities: null }} sports={["gym", "yoga"]} onChange={onChange} />
      </LanguageProvider>
    );
    fireEvent.change(screen.getByLabelText("classes included:"), { target: { value: "monthly" } });
    expect(onChange).toHaveBeenLastCalledWith({ kind: "monthly", perMonth: 8, activities: null });
    rerender(
      <LanguageProvider locale="en">
        <PlanClassesIncluded t={t} value={{ kind: "monthly", perMonth: 8, activities: null }} sports={["gym", "yoga"]} onChange={onChange} />
      </LanguageProvider>
    );
    const n = screen.getByLabelText("Classes a month");
    fireEvent.change(n, { target: { value: "12" } });
    fireEvent.blur(n);
    expect(onChange).toHaveBeenLastCalledWith({ kind: "monthly", perMonth: 12, activities: null });
    fireEvent.click(screen.getByLabelText("Yoga"));
    expect(onChange).toHaveBeenLastCalledWith({ kind: "monthly", perMonth: 8, activities: ["yoga"] });
  });
});
