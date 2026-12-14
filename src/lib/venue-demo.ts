/** Synthetic, browser-only sample. Amounts are illustrative major currency units.
 * Never import the booking store, session, integrations or real venue data here.
 */
export type Role = "customer" | "desk" | "owner";
export type Status = "free" | "reserved" | "paid" | "arrived";
export interface DemoSlot {
  id: number;
  court: number;
  hour: number;
  price: number;
  status: Status;
  discount: boolean;
}
export type Action = { type: "reset" } | { type: "book" | "pay" | "arrive" | "offer"; id: number };

export function initialSlots(): DemoSlot[] {
  return [
    { id: 1, court: 1, hour: 10, price: 40, status: "free", discount: false },
    { id: 2, court: 1, hour: 11, price: 40, status: "reserved", discount: false },
    { id: 3, court: 1, hour: 18, price: 60, status: "arrived", discount: false },
    { id: 4, court: 2, hour: 10, price: 40, status: "free", discount: false },
    { id: 5, court: 2, hour: 11, price: 40, status: "free", discount: false },
    { id: 6, court: 2, hour: 18, price: 60, status: "paid", discount: false },
  ];
}
export function demoPrice(slot: DemoSlot): number {
  return slot.discount ? slot.price * 0.8 : slot.price;
}
export function demoReducer(slots: DemoSlot[], action: Action): DemoSlot[] {
  if (action.type === "reset") return initialSlots();
  return slots.map((slot) => {
    if (slot.id !== action.id) return slot;
    if (action.type === "book" && slot.status === "free") return { ...slot, status: "reserved" };
    if (action.type === "pay" && slot.status === "reserved") return { ...slot, status: "paid" };
    if (action.type === "arrive" && slot.status === "paid") return { ...slot, status: "arrived" };
    if (action.type === "offer" && slot.status === "free" && slot.hour < 12 && !slot.discount)
      return { ...slot, discount: true };
    return slot;
  });
}
export function demoTotals(slots: DemoSlot[]) {
  const booked = slots.filter((slot) => slot.status !== "free").length;
  return {
    booked,
    capacity: slots.length,
    paid: slots.filter((slot) => slot.status === "paid" || slot.status === "arrived").reduce((sum, slot) => sum + demoPrice(slot), 0),
    arrived: slots.filter((slot) => slot.status === "arrived").length,
  };
}
