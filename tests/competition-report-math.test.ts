import { describe,expect,it } from "vitest";
import { recordedResultFraction } from "../src/lib/competition-report-math";
describe("competition result resolution",()=>{
  it("counts administrative outcomes without equating them to played matches",()=>{
    expect(recordedResultFraction({fixtures:10,results:6,administrative:2})).toBe(0.8);
    expect(recordedResultFraction({fixtures:2,results:0,administrative:2})).toBe(1);
    expect(recordedResultFraction({fixtures:4,results:0,administrative:0})).toBe(0);
  });
  it("does not invent a rate for empty or invalid fixtures",()=>{
    expect(recordedResultFraction({fixtures:0,results:0,administrative:0})).toBeNull();
    expect(recordedResultFraction({fixtures:1,results:1,administrative:1})).toBeNull();
    expect(recordedResultFraction({fixtures:2,results:-1,administrative:0})).toBeNull();
  });
});
