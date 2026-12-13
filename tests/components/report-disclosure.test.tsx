// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ReportDisclosure } from "../../src/components/admin/ReportDisclosure";
afterEach(cleanup);
describe("report progressive disclosure",()=>{
  it("keeps controls mounted and preserves their state after closing and reopening",()=>{
    function Example(){const [value,setValue]=useState("initial");return <ReportDisclosure id="example" title="Finance" description="Details"><input aria-label="Note" value={value} onChange={e=>setValue(e.target.value)}/></ReportDisclosure>}
    render(<Example/>);
    const details=screen.getByTestId("example") as HTMLDetailsElement;
    const summary=details.querySelector("summary")!;
    expect(details.open).toBe(false);
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    fireEvent.change(screen.getByLabelText("Note"),{target:{value:"edited"}});
    fireEvent.click(summary);
    expect(details.open).toBe(false);
    fireEvent.click(summary);
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("edited");
  });
  it("supports opening accounting returns by default",()=>{
    render(<ReportDisclosure id="accounting" title="Accounting" initiallyOpen><p>Callback result</p></ReportDisclosure>);
    expect((screen.getByTestId("accounting") as HTMLDetailsElement).open).toBe(true);
  });
});
