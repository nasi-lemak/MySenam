"use client";
import { readJson } from "@/lib/read-response";
import { useLayoutEffect, useRef, useState } from "react";
import { useT } from "./Language";
import { LocationAttribution } from "./LocationAttribution";
import type { IndependentLocation } from "@/lib/independent-location";

type Match = { location: IndependentLocation; token: string };
const COPY = {
  en: { lookup: "Find address from this pin", hint: "Optional: sends this independent venue pin to Geoapify. Do not use coordinates copied from Google Maps.", busy: "Finding address…", none: "No suitable address found. Enter it yourself.", use: "Fill missing address fields", cancel: "Dismiss", found: "Suggested nearby address (check before using)" },
  ms: { lookup: "Cari alamat daripada pin ini", hint: "Pilihan: menghantar pin bebas venue ini kepada Geoapify. Jangan gunakan koordinat yang disalin daripada Google Maps.", busy: "Mencari alamat…", none: "Tiada alamat sesuai. Masukkan sendiri.", use: "Isi ruangan alamat kosong", cancel: "Tutup", found: "Cadangan alamat berdekatan (semak dahulu)" },
  zh: { lookup: "通过此坐标查找地址", hint: "选填：将此独立场馆坐标发送给 Geoapify。请勿使用从 Google 地图复制的坐标。", busy: "正在查找地址…", none: "未找到合适地址，请手动填写。", use: "填写空白地址栏", cancel: "关闭", found: "附近地址建议（使用前请核实）" },
  ta: { lookup: "இந்த இடத்திலிருந்து முகவரியைக் கண்டறி", hint: "விருப்பம்: இந்த சுயாதீன அரங்க இருப்பிடம் Geoapify-க்கு அனுப்பப்படும். Google Maps இலிருந்து நகலெடுத்த ஆயத்தொலைவுகளைப் பயன்படுத்த வேண்டாம்.", busy: "முகவரியைத் தேடுகிறது…", none: "பொருத்தமான முகவரி இல்லை. நீங்களே உள்ளிடவும்.", use: "காலியான முகவரி புலங்களை நிரப்பு", cancel: "மூடு", found: "அருகிலுள்ள முகவரி பரிந்துரை (சரிபார்க்கவும்)" },
} as const;

/** A new keyed instance per pin prevents a late lookup from filling a different destination. */
export function ReverseVenueAddress({ pin, onAccept }: { pin: { lat: number; lng: number }; onAccept: (match: Match) => void }) {
  const t = useT();
  const c = COPY[t.locale as keyof typeof COPY] ?? COPY.en;
  const [match, setMatch] = useState<Match | null>(null);
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState(false);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), [pin.lat, pin.lng]);
  async function lookup() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setMatch(null); setEmpty(false);
    try {
      const res = await fetch("/api/venue-reverse-fill", { method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lat: pin.lat, lng: pin.lng }) });
      const data = res.ok ? await readJson(res) : null;
      if (!controller.signal.aborted) {
        if (data?.match?.location && typeof data.match.token === "string") setMatch(data.match);
        else setEmpty(true);
      }
    } catch { if (!controller.signal.aborted) setEmpty(true); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <div className="w-full space-y-2 rounded-lg border border-line p-3">
    <p className="text-xs text-fg-muted">{c.hint}</p>
    <button type="button" disabled={busy} className="min-h-11 text-sm font-medium text-brand-700 underline disabled:opacity-50" onClick={() => void lookup()}>{busy ? c.busy : c.lookup}</button>
    {empty && <p role="status" className="text-sm">{c.none}</p>}
    {match && <div className="space-y-2">
      <p className="text-sm font-medium">{c.found}</p>
      <p className="text-sm">{match.location.address}</p>
      <LocationAttribution source={match.location} />
      <button type="button" className="min-h-11 rounded bg-brand-600 px-3 text-sm text-white" onClick={() => { onAccept(match); setMatch(null); }}>{c.use}</button>
      <button type="button" className="ml-3 min-h-11 text-sm underline" onClick={() => setMatch(null)}>{c.cancel}</button>
    </div>}
  </div>;
}
