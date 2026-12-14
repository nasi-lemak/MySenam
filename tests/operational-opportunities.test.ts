import { describe, expect, it } from "vitest";
import { completedCollections, resourceOpportunity } from "../src/lib/operational-opportunities";
describe("operational opportunity evidence", () => {
  it("reuses past unpaid balances without counting today or future", () => {
    expect(completedCollections([
      {date:"2026-11-01",amount:10.2,bookings:1},
      {date:"2026-11-02",amount:30.3,bookings:2},
      {date:"2026-11-03",amount:100,bookings:3},
      {date:"2026-11-04",amount:100,bookings:4},
    ], "2026-11-03")).toEqual({amount:40.5,bookings:3,reviewDate:"2026-11-02"});
    expect(completedCollections([{date:"2026-11-03",amount:100,bookings:1}],"2026-11-03")).toBeNull();
  });
  const row = (id:number, used:number, available=100, capacity=1, sport="badminton") => ({id,name:"Court "+id,sport,capacity,soldHours:0,inUseHours:used,sellableHours:available});
  it("uses floor in-use hours and weighted comparable peers, excluding combined offers", () => {
    const result = resourceOpportunity([row(1,20),row(2,60),row(3,60,80),row(4,0),row(5,100,100,1,"tennis")],new Set([1,2,3,5]));
    expect(result).toMatchObject({id:1,fraction:0.2,peerCount:2,peerFraction:120/180});
  });
  it("does not compare mismatched capacities, small samples or different availability", () => {
    expect(resourceOpportunity([row(1,0),row(2,90),row(3,30,40)],new Set([1,2,3]))).toBeNull();
    expect(resourceOpportunity([row(1,0),row(2,90),row(3,80,100,2)],new Set([1,2]))).toBeNull();
    expect(resourceOpportunity([row(1,50),row(2,60),row(3,70)],new Set([1,2,3]))).toBeNull();
  });
});
