"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/components/Language";
import { LocationAttribution } from "@/components/LocationAttribution";
import type { IndependentLocation } from "@/lib/independent-location";
import type { AddressDetails } from "@/lib/venue-address";
import type { ManagedVenue } from "./shared";

const COPY = {
  en: { title: "Fill missing address details from saved pin", hint: "Only missing city, state and postcode can be filled. Your street address, entrance pin and Google listing stay unchanged.", confirm: "This saved pin was obtained independently, not copied from Google Maps. I agree to send it to Geoapify.", find: "Find address details", result: "Check this nearby address", save: "Save suggested missing details", none: "No suitable compatible suggestion. You can still edit details manually.", error: "Could not complete lookup or save. Refresh and try again.", city: "City", state: "State", postcode: "Postcode", cancel: "Dismiss" },
  ms: { title: "Isi butiran alamat kosong daripada pin tersimpan", hint: "Hanya bandar, negeri dan poskod yang kosong boleh diisi. Alamat jalan, pin pintu masuk dan penyenaraian Google tidak berubah.", confirm: "Pin ini diperoleh secara bebas, bukan disalin daripada Google Maps. Saya bersetuju menghantarnya kepada Geoapify.", find: "Cari butiran alamat", result: "Semak alamat berdekatan ini", save: "Simpan butiran kosong yang dicadangkan", none: "Tiada cadangan sesuai. Anda masih boleh mengedit secara manual.", error: "Carian atau simpanan gagal. Muat semula dan cuba lagi.", city: "Bandar", state: "Negeri", postcode: "Poskod", cancel: "Tutup" },
  zh: { title: "使用已保存坐标补充地址", hint: "仅补充空白的城市、州和邮编。街道地址、入口坐标及 Google 商家列表保持不变。", confirm: "该坐标为独立获取，非复制自 Google 地图。我同意将其发送给 Geoapify。", find: "查找地址详情", result: "核对此附近地址", save: "保存建议的缺失资料", none: "没有合适且兼容的建议。您仍可手动编辑。", error: "查找或保存失败，请刷新重试。", city: "城市", state: "州", postcode: "邮编", cancel: "关闭" },
  ta: { title: "சேமித்த இருப்பிடத்திலிருந்து விடுபட்ட முகவரி விவரங்களை நிரப்பவும்", hint: "காலியான நகரம், மாநிலம், அஞ்சல் குறியீடு மட்டும் நிரப்பப்படும். தெரு முகவரி, நுழைவிடப் புள்ளி, Google பட்டியல் மாறாது.", confirm: "இந்தப் புள்ளி சுயாதீனமாகப் பெறப்பட்டது; Google Maps இலிருந்து நகலெடுக்கப்படவில்லை. Geoapify-க்கு அனுப்ப ஒப்புக்கொள்கிறேன்.", find: "முகவரி விவரங்களைக் கண்டறி", result: "அருகிலுள்ள முகவரியைச் சரிபார்", save: "பரிந்துரைத்த விவரங்களைச் சேமி", none: "பொருத்தமான பரிந்துரை இல்லை. கைமுறையாகத் திருத்தலாம்.", error: "தேடல் அல்லது சேமிப்பு தோல்வியடைந்தது. புதுப்பித்து மீண்டும் முயலவும்.", city: "நகரம்", state: "மாநிலம்", postcode: "அஞ்சல் குறியீடு", cancel: "மூடு" },
} as const;
type Match = { location: IndependentLocation; additions: AddressDetails; token: string };
export function VenueReverseAddress({ venue, onRefresh }: { venue: ManagedVenue; onRefresh: () => void }) {
  const t = useT(); const c = COPY[t.locale as keyof typeof COPY] ?? COPY.en;
  const [available, setAvailable] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [match, setMatch] = useState<Match | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  const url = "/api/admin/venues/" + venue.id + "/reverse-address";
  useLayoutEffect(() => {
    const controller = new AbortController();
    if (venue.lat !== null && venue.lng !== null)
      void fetch(url, { cache: "no-store", signal: controller.signal }).then(async r => {
        if (r.ok) { const data = await r.json(); if (!controller.signal.aborted) setAvailable(data.available === true); }
      }).catch(() => undefined);
    return () => { controller.abort(); active.current?.abort(); };
  }, [url, venue.lat, venue.lng]);
  async function act(save: boolean) {
    if (!confirmed || busy || (save && !match)) return;
    active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setMessage("");
    if (!save) setMatch(null);
    try {
      const res = await fetch(url, { method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(save
          ? { action: "save", confirmed: true, token: match!.token }
          : { action: "lookup", confirmed: true, address: venue.address, area: venue.area, lat: venue.lat, lng: venue.lng }) });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (save) { setMatch(null); setAvailable(false); onRefresh(); }
      else if (data.match) setMatch(data.match);
      else setMessage(c.none);
    } catch { if (!controller.signal.aborted) setMessage(c.error); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  if (!available) return null;
  return <details className="w-full rounded-lg border border-line p-3">
    <summary className="min-h-11 cursor-pointer text-sm font-medium">{c.title}</summary>
    <p className="text-sm text-fg-muted">{c.hint}</p>
    <label className="my-2 flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e => { setConfirmed(e.target.checked); setMatch(null); }} />{c.confirm}</label>
    <button type="button" disabled={!confirmed || busy} className="min-h-11 text-sm text-brand-700 underline disabled:opacity-40" onClick={() => void act(false)}>{c.find}</button>
    {match && <div className="space-y-2">
      <p className="text-sm font-medium">{c.result}</p>
      <p className="text-sm">{match.location.address}</p>
      <dl className="text-sm">{(["city", "state", "postcode"] as const).map(k => match.additions[k] ? <div key={k}><dt className="inline font-medium">{c[k]}: </dt><dd className="inline">{match.additions[k]}</dd></div> : null)}</dl>
      <LocationAttribution source={match.location} />
      <button type="button" disabled={busy || !confirmed} className="min-h-11 rounded bg-brand-600 px-3 text-sm text-white disabled:opacity-40" onClick={() => void act(true)}>{c.save}</button>
      <button type="button" disabled={busy} className="ml-3 min-h-11 text-sm underline" onClick={() => setMatch(null)}>{c.cancel}</button>
    </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </details>;
}
