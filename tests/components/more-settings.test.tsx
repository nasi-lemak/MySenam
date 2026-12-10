// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MoreSettings, offeringFacts, useInUse } from "../../src/components/admin/MoreSettings";

/**
 * Settings a venue like this one does not usually need fold under "More
 * settings (n)" on Courts & rates and Venue details (audit COM-03, OPS-4;
 * docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields):
 * decided by what its courts offer, and never hiding what is set up, since a
 * section that holds something opens the fold.
 */

const court = (sport: string) => ({ sport, activities: [] }) as never;

function Section({ name, used }: { name: string; used: boolean }) {
  useInUse(name, used);
  return <p>{name}</p>;
}

describe("which settings are a venue's own", () => {
  it("a badminton hall has no supervision or sign-offs; a pool is supervised; a climbing wall asks for sign-offs", () => {
    expect(offeringFacts([court("badminton"), court("futsal")])).toEqual({ supervised: false, signOff: false });
    expect(offeringFacts([court("badminton"), court("swimming")]).supervised).toBe(true);
    expect(offeringFacts([court("climbing")]).signOff).toBe(true);
  });
});

describe("More settings", () => {
  it("is closed with its count when nothing inside is set up, and opens on a click", async () => {
    render(
      <MoreSettings count={2}>
        <Section name="Approvals" used={false} />
        <Section name="Integrations" used={false} />
      </MoreSettings>
    );
    const fold = screen.getByTestId("more-settings") as HTMLDetailsElement;
    expect(fold.open).toBe(false);
    expect(screen.getByText("More settings (2)")).toBeTruthy();
    await act(async () => {
      fold.open = true;
      fireEvent(fold, new Event("toggle"));
    });
    expect(fold.open).toBe(true);
  });

  it("opens by itself, saying how many are in use, when a section inside holds something", async () => {
    render(
      <MoreSettings count={3}>
        <Section name="Roster" used />
        <Section name="Approvals" used={false} />
        <Section name="Keys" used />
      </MoreSettings>
    );
    await act(async () => {});
    expect((screen.getByTestId("more-settings") as HTMLDetailsElement).open).toBe(true);
    expect(screen.getByText(/2 in use/)).toBeTruthy();
  });

  it("is not shown at all with nothing to hold", () => {
    render(<MoreSettings count={0}>{null}</MoreSettings>);
    expect(screen.queryByTestId("more-settings")).toBeNull();
  });
});
