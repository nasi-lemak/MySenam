import { beforeAll, describe, expect, it } from "vitest";

process.env.MYSENAM_DB = ":memory:";

import { normaliseBookingCode } from "../src/lib/booking-code";
import { createBooking, findBooking, findBookingByCode, listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";

/**
 * A booking's code as a person types it (lib/booking-code.ts; docs/features/booking.md#my-booking): case, spaces and the
 * dash forgiven, a single booking's `MS-` optional; a weekly booking's `SR-` still typed; anything else left to be
 * refused as before.
 */

describe("a typed booking code", () => {
  it("is made the code it is", () => {
    expect(normaliseBookingCode("ms-7k2pqx")).toBe("MS-7K2PQX");
    expect(normaliseBookingCode(" MS 7K2PQX ")).toBe("MS-7K2PQX");
    expect(normaliseBookingCode("ms7k2pqx")).toBe("MS-7K2PQX");
    expect(normaliseBookingCode("7k2pqx")).toBe("MS-7K2PQX");
    expect(normaliseBookingCode("MS–7K2PQX")).toBe("MS-7K2PQX");
    expect(normaliseBookingCode("sr-abc234")).toBe("SR-ABC234");
    expect(normaliseBookingCode("hello")).toBe("hello");
    expect(normaliseBookingCode("MS-7K2PQX9")).toBe("MS-7K2PQX9");
  });

  let code: string;
  const phone = "0137771234";
  beforeAll(async () => {
    const v = (await listVenues()).find((x) => x.courts.length > 0)!;
    const made = await createBooking({ courtId: v.courts[0].id, date: addDays(todayISO(), 4), hours: [10], name: "Loose Typer", phone });
    if (!made.ok) throw new Error(made.error);
    code = made.booking.code;
  });

  it("finds the booking however it was typed, and only with its number", async () => {
    const bare = code.slice(3).toLowerCase();
    expect((await findBooking(bare, phone))?.code).toBe(code);
    expect((await findBooking(` ${code.toLowerCase().replace("-", " ")} `, phone))?.code).toBe(code);
    expect((await findBookingByCode(bare))?.code).toBe(code);
    expect(await findBooking(bare, "0130000000")).toBeNull();
  });
});
