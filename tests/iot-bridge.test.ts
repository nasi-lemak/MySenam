import { describe, expect, it } from "vitest";
import { configOf, controller, desiredLights, homeAssistant, jsonClient, readAll } from "../scripts/iot-bridge.mjs";

const cfg = configOf({ venueId: 9, mysenamUrl: "https://booking.example", homeAssistantUrl: "http://127.0.0.1:8123",
  outputs: [{ entity: "switch.court", courtIds: [1, 2], override: "input_boolean.manual", autoOff: true }] },
  { MYSENAM_IOT_KEY: "ms_o_" + "a".repeat(32), MYSENAM_HA_TOKEN: "fake" } as unknown as NodeJS.ProcessEnv);
const now = Date.parse("2026-12-14T10:00:00Z");
const booking = { courtId: 1, status: "confirmed", test: false, noShow: false, holdUntil: null,
  startsAt: "2026-12-14T10:00:00Z", endsAt: "2026-12-14T11:00:00Z" };
const active = (b: Record<string, unknown>[] = [], occupancy: Record<string, unknown>[] = []) => desiredLights({ bookings: b, occupancy }, cfg, now)[0].on;

describe("venue lighting bridge", () => {
  it("honours firm bookings and excludes test, cancelled, held and no-show bookings", () => {
    expect(active([booking])).toBe(true);
    for (const patch of [{ test: true }, { status: "cancelled" }, { holdUntil: booking.endsAt }, { noShow: true }])
      expect(active([{ ...booking, ...patch }])).toBe(false);
    expect(active([{ ...booking, courtId: 2 }])).toBe(true);
    expect(active([{ ...booking, courtId: 3 }])).toBe(false);
    expect(() => active([{ ...booking, startsAt: null }])).toThrow();
  });
  it("uses actual class/competition spans, not blocks/outages", () => {
    const claim = { courtId: 2, status: "active", kind: "class",
      spans: [{ occupiedFrom: booking.startsAt, occupiedUntil: booking.endsAt }] };
    expect(active([], [claim])).toBe(true);
    expect(active([], [{ ...claim, kind: "outage" }])).toBe(false);
    expect(active([], [{ ...claim, kind: "block" }])).toBe(false);
    expect(() => active([], [{ ...claim, spans: [] }])).toThrow();
  });
  it("uses explicit HA service commands and rejects locks and unknown states", async () => {
    const calls: [string, unknown][] = [];
    const ha = homeAssistant(async (path: string, body: unknown) => { calls.push([path, body]); return { entity_id: "switch.court", state: "on" }; });
    expect(await ha.read("switch.court")).toBe(true);
    await ha.set("switch.court", false);
    expect(calls[1]).toEqual(["/api/services/switch/turn_off", { entity_id: "switch.court" }]);
    await expect(ha.set("lock.door", true)).rejects.toThrow();
    await expect(homeAssistant(async () => ({ entity_id: "switch.court", state: "unavailable" })).read("switch.court")).rejects.toThrow();
  });
  it("does not follow redirects or send the cloud key to local devices", async () => {
    const calls: { url: string; opts?: RequestInit }[] = [];
    const fetcher: typeof fetch = async (url, opts) => {
      calls.push({ url: String(url), opts }); return Response.json({});
    };
    const cloud = jsonClient("https://booking.example", "cloud-token", fetcher);
    await cloud("/api/v1/venue");
    expect(calls[0].url).toBe("https://booking.example/api/v1/venue");
    expect(calls[0].opts?.redirect).toBe("error");
    expect(new Headers(calls[0].opts?.headers).get("Authorization")).toBe("Bearer cloud-token");
  });
  it("fails on repeated or missing pagination cursors", async () => {
    await expect(readAll(async () => ({ bookings: [], next: "repeat" }), "/api/v1/bookings", "bookings", {})).rejects.toThrow();
    await expect(readAll(async () => ({ bookings: [] }), "/api/v1/bookings", "bookings", {})).rejects.toThrow();
  });
  it("dry run, manual override, incomplete snapshots and two successful empty reads never blindly switch", async () => {
    let bookings = [booking], fail = false, override = false, on = false, venueId = 9;
    const commands: boolean[] = [];
    const cloud = async (path: string) => {
      if (path === "/api/v1/venue") return { venue: { id: venueId, timeZone: "Asia/Kuala_Lumpur", courts: [{ id: 1 }, { id: 2 }] } };
      if (fail) throw new Error("offline");
      return path.includes("bookings") ? { bookings, next: null } : { occupancy: [], next: null };
    };
    const adapter = { read: async (id: string) => id.startsWith("input_boolean") ? override : on,
      set: async (_: string, value: boolean) => { commands.push(value); on = value; } };
    let time = now;
    const options = { config: cfg, cloud, adapter, log: () => {}, clock: () => time };
    await controller(options)();
    expect(commands).toEqual([]);
    const tick = controller({ ...options, dryRun: false });
    override = true; await tick(); expect(commands).toEqual([]);
    override = false; await tick(); expect(commands).toEqual([true]);
    // Cancelled while in progress: the circuit stays on until the session's end and tail (11:10).
    bookings = []; await tick(); await tick(); expect(commands).toEqual([true]);
    time = Date.parse("2026-12-14T11:10:00Z");
    // An outage clears the count of empty observations: two new ones are needed after it.
    fail = true; expect(await tick()).toBe(false);
    fail = false; await tick(); expect(commands).toEqual([true]);
    await tick(); expect(commands).toEqual([true, false]);
    venueId = 10; bookings = [booking]; expect(await tick()).toBe(false);
    expect(commands).toEqual([true, false]);
  });
});
