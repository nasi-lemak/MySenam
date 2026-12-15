"use client";
import { useCallback, useEffect, useState } from "react";
import type { ApiKey } from "@/lib/api-keys";
import type { Gateway, GatewayCapability } from "@/lib/venue-gateways";
import { readJson } from "@/lib/read-response";
import { StatusPill } from "@/components/StatusPill";
import { announce } from "@/components/ui/Announcer";
import { STAFF_TAP } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useStaffClock, useStaffT } from "./StaffLanguage";

/**
 * A venue's gateways and their own keys (lib/venue-gateways.ts, ADR 0106): making one with only what it needs (reading occupancy for
 * chosen courts, reporting its health, letting people in at one door), each key shown once; rotating or revoking one key; adding
 * a key for a job it has no working key for; decommissioning the gateway, which stops all its keys at once. Lists the venue's
 * venue-wide occupancy and entry keys still working, to be replaced. A manager's, as the API keys are.
 */

interface Data {
  gateways: Gateway[];
  courts: { id: number; name: string }[];
  broad: { id: number; name: string; scope: string; prefix: string }[];
  max: number;
}

export default function GatewaysPanel({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const [confirmDialog, ask] = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secrets, setSecrets] = useState<{ capability: GatewayCapability; key: string }[] | null>(null);
  const [name, setName] = useState("");
  const [courts, setCourts] = useState<number[]>([]);
  const [health, setHealth] = useState(true);
  const [door, setDoor] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/gateways?venueId=${venueId}`, { cache: "no-store" });
    const d = await readJson(res).catch(() => ({}));
    if (!res.ok) return setError(t.err(d, t("gw.failed")));
    const got = d as Partial<Data>;
    // An answer without the lists (an older server, a proxy's page) shows nothing rather than breaking the screen it sits in.
    if (!Array.isArray(got.gateways)) return;
    setData({ gateways: got.gateways, courts: got.courts ?? [], broad: got.broad ?? [], max: got.max ?? 0 });
  }, [venueId, t]);
  useEffect(() => {
    void load();
  }, [load]);

  async function post(url: string, body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ venueId, ...body }) });
      const d = await readJson(res).catch(() => ({}));
      if (!res.ok) {
        setError(t.err(d, t("gw.failed")));
        return null;
      }
      return d;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const d = await post("/api/admin/gateways", {
      action: "create",
      name,
      ...(courts.length ? { occupancy: { courts } } : {}),
      health,
      ...(door ? { entry: { door: Number(door) } } : {}),
    });
    if (!d) return;
    setSecrets(d.secrets);
    setName("");
    setCourts([]);
    setDoor("");
    await load();
    announce(t("c.saved"));
  }

  async function keyAction(k: ApiKey, action: "rotate" | "revoke") {
    const yes = await ask({
      title: t(action === "rotate" ? "gw.rotateTitle" : "gw.revokeTitle", { name: k.name }),
      body: t(action === "rotate" ? "gw.rotateBody" : "gw.revokeBody"),
      confirmLabel: t(action === "rotate" ? "gw.rotate" : "gw.revoke"),
      cancelLabel: t("c.neverMind"),
      tone: action === "revoke" ? "danger" : undefined,
    });
    if (!yes) return;
    const d = await post("/api/admin/integrations", action === "rotate" ? { action: "rotate", kind: "key", id: k.id } : { action: "revoke", id: k.id });
    if (!d) return;
    if (action === "rotate" && d.key) setSecrets([{ capability: k.scope as GatewayCapability, key: d.key }]);
    await load();
    announce(t("c.saved"));
  }

  async function decommission(g: Gateway) {
    const yes = await ask({ title: t("gw.decomTitle", { name: g.name }), body: t("gw.decomBody"), confirmLabel: t("gw.decom"), cancelLabel: t("c.neverMind"), tone: "danger" });
    if (!yes) return;
    if (await post("/api/admin/gateways", { action: "decommission", gatewayId: g.id })) {
      await load();
      announce(t("c.saved"));
    }
  }

  async function addKey(g: Gateway, capability: GatewayCapability) {
    const d = await post("/api/admin/gateways", {
      action: "add",
      gatewayId: g.id,
      // The courts ticked in the form below, never the whole venue by default: none ticked, the server asks for them.
      ...(capability === "occupancy" ? { occupancy: { courts } } : {}),
      ...(capability === "health" ? { health: true } : {}),
      ...(capability === "entry" ? { entry: { door: Number(door || data?.courts[0]?.id) } } : {}),
    });
    if (!d) return;
    setSecrets(d.secrets);
    await load();
  }

  const courtName = (id: number) => data?.courts.find((c) => c.id === id)?.name ?? `#${id}`;
  const field = `min-h-10 ${STAFF_TAP} rounded-md border border-slate-300 bg-white px-2 text-sm`;
  const button = `min-h-10 ${STAFF_TAP} rounded-md border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50`;
  return (
    <section className="mt-5 rounded-xl border border-slate-200 p-4" aria-labelledby="gateways-title" data-testid="gateways">
      <h3 id="gateways-title" className="font-semibold">
        {t("gw.title")}
      </h3>
      <p className="mt-1 text-sm text-slate-600">{t("gw.intro")}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-rose-700">
          {error}
        </p>
      )}
      {secrets && (
        <div className="mt-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm" data-testid="gateway-secrets">
          <p className="font-semibold">{t("gw.copyNow")}</p>
          {secrets.map((s) => (
            <p key={s.capability} className="mt-1 break-all">
              <span className="font-medium">{t(`gw.cap.${s.capability}`)}: </span>
              <code className="font-mono text-xs">{s.key}</code>
            </p>
          ))}
          <button type="button" className="mt-1 font-medium text-brand-700 underline" onClick={() => setSecrets(null)}>
            {t("int.done")}
          </button>
        </div>
      )}
      {data && data.broad.length > 0 && (
        <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="broad-keys">
          <p className="font-medium">{t("gw.broadTitle")}</p>
          <ul className="mt-1 list-inside list-disc">
            {data.broad.map((k) => (
              <li key={k.id}>
                {k.name} (<code>{k.prefix}…</code>): {t(k.scope === "entry" ? "gw.broadEntry" : "gw.broadOccupancy")}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data && (
        <ul className="mt-3 space-y-3">
          {data.gateways.map((g) => (
            <li key={g.id} className="rounded-lg border border-slate-200 p-3" data-testid="gateway">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold break-all">{g.name}</span>
                <StatusPill tone={g.decommissionedAt ? "neutral" : "success"}>{t(g.decommissionedAt ? "gw.decommissioned" : "gw.active")}</StatusPill>
              </div>
              {g.decommissionedAt && (
                <p className="text-xs text-slate-600">{t("gw.decommissionedBy", { name: g.decommissionedBy ?? "", date: clock.day(g.decommissionedAt, venueId) })}</p>
              )}
              <ul className="mt-2 space-y-1 text-sm">
                {g.credentials.map((k) => (
                  <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 p-2">
                    <span>
                      <span className="font-medium">{t(`gw.cap.${k.scope as GatewayCapability}`)}</span> · <code>{k.prefix}…</code>
                      {k.scope === "occupancy" && <span className="block text-xs text-slate-600">{t("gw.reads", { courts: k.courtIds.map(courtName).join(", ") || t("gw.noCourts") })}</span>}
                      {k.scope === "entry" && k.entryCourtId && <span className="block text-xs text-slate-600">{t("int.doorOnly", { door: courtName(k.entryCourtId) })}</span>}
                      <span className="block text-xs text-slate-600">
                        {k.revokedAt ? t("int.revokedOn", { date: clock.day(k.revokedAt, venueId) }) : k.lastUsedAt ? t("int.lastUsed", { date: clock.when(k.lastUsedAt, venueId) }) : t("int.notUsedYet")}
                      </span>
                      {!k.revokedAt && k.oldKeyUntil && <span className="block text-xs text-amber-700">{t("sec.oldKeyUntil", { prefix: k.oldPrefix ?? "", date: clock.when(k.oldKeyUntil, venueId) })}</span>}
                    </span>
                    {!k.revokedAt && (
                      <span className="flex gap-2">
                        <button type="button" disabled={busy} className={button} onClick={() => void keyAction(k, "rotate")}>
                          {t("gw.rotate")}
                        </button>
                        <button type="button" disabled={busy} className={`${button} text-rose-700`} onClick={() => void keyAction(k, "revoke")}>
                          {t("gw.revoke")}
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {!g.decommissionedAt && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["occupancy", "health", "entry"] as const)
                    .filter((c) => !g.credentials.some((k) => k.scope === c && !k.revokedAt))
                    .map((c) => (
                      <button key={c} type="button" disabled={busy} className={button} onClick={() => void addKey(g, c)}>
                        {t("gw.add", { what: t(`gw.cap.${c}`) })}
                      </button>
                    ))}
                  <button type="button" disabled={busy} className={`${button} text-rose-700`} onClick={() => void decommission(g)}>
                    {t("gw.decom")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {data && (
        <form onSubmit={create} className="mt-4 space-y-2 rounded-lg border border-dashed border-slate-300 p-3 text-sm">
          <p className="font-medium">{t("gw.new")}</p>
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t("gw.name")}
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`mt-1 ${field}`} />
          </label>
          <fieldset>
            <legend className="text-xs font-medium text-slate-600">{t("gw.courts")}</legend>
            <div className="mt-1 flex flex-wrap gap-3">
              {data.courts.map((c) => (
                <label key={c.id} className={`flex items-center gap-1 ${STAFF_TAP}`}>
                  <input type="checkbox" checked={courts.includes(c.id)} onChange={() => setCourts((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))} />
                  {c.name}
                </label>
              ))}
            </div>
          </fieldset>
          <label className={`flex items-center gap-2 ${STAFF_TAP}`}>
            <input type="checkbox" checked={health} onChange={(e) => setHealth(e.target.checked)} />
            {t("gw.health")}
          </label>
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t("gw.door")}
            <select value={door} onChange={(e) => setDoor(e.target.value)} className={`mt-1 ${field}`}>
              <option value="">{t("gw.noDoor")}</option>
              {data.courts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-slate-600">{t("gw.outbound")}</p>
          <button type="submit" disabled={busy || name.trim().length < 2 || (!courts.length && !health && !door)} className={`${button} bg-brand-600 text-white`}>
            {t("gw.make")}
          </button>
        </form>
      )}
      {confirmDialog}
    </section>
  );
}
