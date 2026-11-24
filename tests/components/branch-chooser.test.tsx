// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { BranchChooser } from "../../src/components/admin/BranchChooser";
import { LanguageProvider } from "../../src/components/Language";

/**
 * The question a login working at several branches is asked first (ADR 0092): each branch with the role held there, and
 * the choice sent to the server, which keeps it for the session; a refusal is said in the staff language.
 */

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body, text: async () => JSON.stringify(body), headers: new Headers({ "content-type": "application/json" }) });

beforeEach(() => {
  fetchMock = vi.fn(async () => json({ admin: {} }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const branches = [
  { venueId: 1, name: "Smash A", role: "desk" as const },
  { venueId: 2, name: "Smash B", role: "manager" as const },
];

describe("choosing the branch to work at", () => {
  it("shows each branch with the role there, and sends the one chosen", async () => {
    const chosen = vi.fn();
    render(
      <LanguageProvider locale="en">
        <BranchChooser branches={branches} current={null} onChosen={chosen} />
      </LanguageProvider>
    );
    expect(screen.getByText("Which branch are you working at?")).toBeTruthy();
    expect(screen.getByText("Front desk")).toBeTruthy();
    expect(screen.getByText("Manager")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Work at Smash B" }));
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/auth/branch", expect.objectContaining({ method: "POST", body: JSON.stringify({ venueId: 2 }) }));
    expect(chosen).toHaveBeenCalled();
  });

  it("says a refusal in the staff language, and stays", async () => {
    fetchMock.mockImplementation(async () => json({ error: "You do not work at that branch." }, false, 403));
    const chosen = vi.fn();
    render(
      <LanguageProvider locale="ms">
        <BranchChooser branches={branches} current={1} onChosen={chosen} />
      </LanguageProvider>
    );
    expect(screen.getByText("Kaunter hadapan")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Bertugas di Smash A" }));
    });
    expect(screen.getByText("Anda tidak bertugas di cawangan itu.")).toBeTruthy();
    expect(chosen).not.toHaveBeenCalled();
  });
});
