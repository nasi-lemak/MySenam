// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { CompetitionAttendancePanel } from "../../src/components/admin/CompetitionAttendancePanel";
import type { CompetitionAttendanceReport } from "../../src/lib/competition-report-math";
afterEach(cleanup);
const data:CompetitionAttendanceReport={
  competitions:[{kind:"team",sport:"badminton",events:2,cancelled:0,entries:10,waiting:0,withdrawn:1,fixtures:10,results:6,administrative:2,pending:1,disputed:1}],
  attendanceThrough:"2026-12-12",
  bookings:[{sport:"badminton",bookings:10,checkedIn:6,noShow:1,unrecorded:3}],
  registers:[{kind:"class",sport:"badminton",sessions:5,markedSessions:3,present:10,late:2,absent:1,excused:1,customerExcused:2}],
};
describe("competition and attendance analytics",()=>{
  it("distinguishes result resolution from play and preserves venue context",()=>{
    render(<CompetitionAttendancePanel data={data} venueId={17}/>);
    expect(screen.getByText(/80% resolved/)).toBeTruthy();
    expect(screen.getByText(/6 recorded results \+ 2 administrative\/retired outcomes of 10 fixtures/)).toBeTruthy();
    expect(screen.getByRole("link",{name:"Review competitions"}).getAttribute("href")).toBe("/admin?tab=leagues&venue=17");
  });
  it("keeps unrecorded check-ins and customer absence notices separate",()=>{
    render(<CompetitionAttendancePanel data={data} venueId={17}/>);
    expect(screen.getByText("Unrecorded")).toBeTruthy();
    expect(screen.getByText(/Missing or pruned records are unrecorded, not no-shows/)).toBeTruthy();
    expect(screen.getByText("3 of 5 sessions have recorded marks")).toBeTruthy();
    expect(screen.getByText("2 customer absence notices (separate)")).toBeTruthy();
  });
  it("hides irrelevant empty sections",()=>{
    render(<CompetitionAttendancePanel data={{competitions:[],attendanceThrough:null,bookings:[],registers:[]}} venueId={17}/>);
    expect(screen.queryByTestId("competition-attendance")).toBeNull();
  });
});
