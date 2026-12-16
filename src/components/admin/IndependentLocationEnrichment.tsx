"use client";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import type { ManagedVenue } from "./shared";
import { LocationAttribution } from "@/components/LocationAttribution";
import type { IndependentLocation } from "@/lib/independent-location";

const COPY = {
  en: { title: "Improve nearby discovery (optional)", intro: "Your venue can operate without independent coordinates. Add them to enable more precise nearby searches.", lookup: "Find using venue address", gps: "Use GPS at the venue", manual: "Use venue-owned coordinates", confirm: "I confirm this is the venue's location, independently obtained, not copied from Google Maps.", save: "Save independent location", none: "No suitable independent match. Your venue remains usable.", failed: "Could not add location. Try again or leave this for later.", done: "Independent location saved.", lat: "Latitude", lng: "Longitude", accuracy: "Estimated GPS accuracy" },
  ms: { title: "Tingkatkan carian berdekatan (pilihan)", intro: "Venue anda boleh beroperasi tanpa koordinat bebas. Tambah koordinat untuk carian jarak yang lebih tepat.", lookup: "Cari menggunakan alamat venue", gps: "Gunakan GPS di venue", manual: "Gunakan koordinat milik venue", confirm: "Saya mengesahkan lokasi venue ini diperoleh secara bebas, bukan disalin daripada Google Maps.", save: "Simpan lokasi bebas", none: "Tiada padanan yang sesuai. Venue masih boleh digunakan.", failed: "Lokasi tidak dapat ditambah. Cuba lagi atau buat kemudian.", done: "Lokasi bebas disimpan.", lat: "Latitud", lng: "Longitud", accuracy: "Anggaran ketepatan GPS" },
  zh: { title: "改善附近搜索（选填）", intro: "无需独立坐标即可运营场馆。添加坐标可提高附近搜索的精确度。", lookup: "使用场馆地址查找", gps: "在场馆使用 GPS", manual: "使用场馆自有坐标", confirm: "我确认此位置为独立获取的场馆位置，并非复制自 Google 地图。", save: "保存独立位置", none: "未找到合适的独立匹配。场馆仍可正常使用。", failed: "无法添加位置，请重试或稍后处理。", done: "独立位置已保存。", lat: "纬度", lng: "经度", accuracy: "GPS 估计精度" },
  ta: { title: "அருகிலுள்ள தேடலை மேம்படுத்தவும் (விருப்பம்)", intro: "சுயாதீன ஆயத்தொலைவுகள் இல்லாமலும் அரங்கை இயக்கலாம். துல்லியமான அருகாமைத் தேடலுக்கு அவற்றைச் சேர்க்கவும்.", lookup: "அரங்கின் முகவரியைப் பயன்படுத்தித் தேடவும்", gps: "அரங்கில் GPS பயன்படுத்தவும்", manual: "அரங்கின் சொந்த ஆயத்தொலைவுகளைப் பயன்படுத்தவும்", confirm: "இது Google Maps இலிருந்து நகலெடுக்கப்படாத, சுயாதீனமாகப் பெறப்பட்ட அரங்கின் இருப்பிடம் என உறுதிப்படுத்துகிறேன்.", save: "இருப்பிடத்தைச் சேமிக்கவும்", none: "பொருத்தமான இருப்பிடம் கிடைக்கவில்லை. அரங்கை தொடர்ந்து பயன்படுத்தலாம்.", failed: "இருப்பிடத்தைச் சேர்க்க முடியவில்லை. மீண்டும் முயலவும் அல்லது பின்னர் செய்யவும்.", done: "இருப்பிடம் சேமிக்கப்பட்டது.", lat: "அட்சரேகை", lng: "தீர்க்கரேகை", accuracy: "மதிப்பிடப்பட்ட GPS துல்லியம்" },
} as const;
type Status = { available: boolean; lookupEnabled: boolean; address: string; area: string };
type Candidate = { method: "geoapify"; location: IndependentLocation; token: string } |
  { method: "gps"; lat: number; lng: number; accuracy: number } | { method: "manual" };

export function IndependentLocationEnrichment({ venue, onRefresh }: { venue: ManagedVenue; onRefresh: () => void | Promise<unknown> }) {
  const t = useT();
  const c = COPY[t.locale as keyof typeof COPY] ?? COPY.en;
  const [status, setStatus] = useState<Status | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [manual, setManual] = useState({ lat: "", lng: "" });
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const url = "/api/admin/venues/" + venue.id + "/location-enrichment";
  useEffect(() => {
    let stale = false;
    setCandidate(null); setConfirmed(false);
    if (venue.lat != null || venue.lng != null) return;
    void fetch(url, { cache: "no-store" }).then(async res => {
      if (res.ok && !stale) { const data = await res.json(); if (!stale) setStatus(data); }
    }).catch(() => undefined);
    return () => { stale = true; };
  }, [url, venue.lat, venue.lng, venue.address, venue.area]);
  function select(value: Candidate | null) { setCandidate(value); setConfirmed(false); setMessage(""); }
  async function lookup() {
    select(null); setBusy(true);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "lookup" }) });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (data.match) select({ method: "geoapify", ...data.match }); else setMessage(c.none);
    } catch { setMessage(c.failed); } finally { setBusy(false); }
  }
  function gps() {
    select(null); setBusy(true);
    if (!navigator.geolocation) { setBusy(false); setMessage(c.failed); return; }
    navigator.geolocation.getCurrentPosition(pos => {
      const { latitude, longitude, accuracy } = pos.coords;
      setBusy(false);
      if (accuracy > 100) { setMessage(c.failed); return; }
      select({ method: "gps", lat: latitude, lng: longitude, accuracy });
    }, () => { setBusy(false); setMessage(c.failed); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }
  async function save() {
    if (!status || !candidate || !confirmed) return;
    const payload = candidate.method === "geoapify" ? { token: candidate.token } :
      candidate.method === "gps" ? { lat: candidate.lat, lng: candidate.lng, accuracy: candidate.accuracy } :
      { lat: Number(manual.lat), lng: Number(manual.lng) };
    setBusy(true); setMessage("");
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        action: "save", method: candidate.method, ...payload, confirmed, address: status.address, area: status.area,
      }) });
      if (!res.ok) throw new Error();
      setStatus(old => old ? { ...old, available: false } : old);
      setMessage(c.done); setCandidate(null); setConfirmed(false);
      await onRefresh();
    } catch { setMessage(c.failed); } finally { setBusy(false); }
  }
  if (venue.lat != null || venue.lng != null || !status?.available) return null;
  return <details className="w-full rounded-lg border border-line p-3">
    <summary className="min-h-11 cursor-pointer font-medium">{c.title}</summary>
    <p className="mb-2 text-sm text-slate-600">{c.intro}</p>
    <p className="text-sm">{status.address}, {status.area}</p>
    <div className="flex flex-wrap gap-3">
      {status.lookupEnabled && <button type="button" disabled={busy} className="min-h-11 text-sm text-brand-700 underline" onClick={() => void lookup()}>{c.lookup}</button>}
      <button type="button" disabled={busy} className="min-h-11 text-sm text-brand-700 underline" onClick={gps}>{c.gps}</button>
      <button type="button" disabled={busy} className="min-h-11 text-sm text-brand-700 underline" onClick={() => select({ method: "manual" })}>{c.manual}</button>
    </div>
    {candidate && <div className="space-y-2">
      {candidate.method === "geoapify" && <><p className="text-sm">{candidate.location.address}</p><p className="text-sm">{candidate.location.lat}, {candidate.location.lng}</p><LocationAttribution source={candidate.location} /></>}
      {candidate.method === "gps" && <p className="text-sm">{candidate.lat.toFixed(6)}, {candidate.lng.toFixed(6)} · {c.accuracy}: {Math.round(candidate.accuracy)} m</p>}
      {candidate.method === "manual" && <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">{c.lat}<input type="number" step="any" min={-90} max={90} className="w-full rounded border px-2 py-2" value={manual.lat} onChange={e => { setManual(old => ({ ...old, lat: e.target.value })); setConfirmed(false); }} /></label>
        <label className="text-sm">{c.lng}<input type="number" step="any" min={-180} max={180} className="w-full rounded border px-2 py-2" value={manual.lng} onChange={e => { setManual(old => ({ ...old, lng: e.target.value })); setConfirmed(false); }} /></label>
      </div>}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{c.confirm}</label>
      <button type="button" disabled={busy || !confirmed || (candidate.method === "manual" && (!manual.lat.trim() || !manual.lng.trim()))}
        className="min-h-11 rounded bg-brand-600 px-3 text-sm text-white disabled:opacity-40" onClick={() => void save()}>{c.save}</button>
    </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </details>;
}
