"use client";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import VenueDiscovery, { discoveryCopy } from "@/components/VenueDiscovery";
import GoogleListingPreview from "@/components/GoogleListingPreview";
import { GoogleVenueMap } from "@/components/GoogleVenueMap";
import { directionsUrl } from "@/lib/booking-links";
import type { ListingHealth } from "@/lib/google-listing-preview";
import type { ManagedVenue } from "./shared";

const COPY = {
  en: { connect: "Connect Google Maps listing", pending: "Listing change awaiting owner review", request: "Request listing change", save: "Save listing", approve: "Approve listing", reject: "Reject request", failed: "Could not update listing.", optional: "Independent location is optional" },
  ms: { connect: "Sambungkan penyenaraian Google Maps", pending: "Perubahan menunggu semakan pemilik", request: "Mohon perubahan", save: "Simpan penyenaraian", approve: "Luluskan penyenaraian", reject: "Tolak permohonan", failed: "Penyenaraian tidak dapat dikemas kini.", optional: "Lokasi bebas adalah pilihan" },
  zh: { connect: "关联 Google 地图商家", pending: "商家变更等待平台审核", request: "申请变更", save: "保存商家", approve: "批准商家", reject: "拒绝申请", failed: "无法更新商家。", optional: "独立来源位置为选填" },
  ta: { connect: "Google Maps பட்டியலை இணைக்கவும்", pending: "பட்டியல் மாற்றம் உரிமையாளர் மதிப்பாய்வுக்குக் காத்திருக்கிறது", request: "மாற்றத்தைக் கோருங்கள்", save: "பட்டியலைச் சேமி", approve: "ஒப்புதல் அளி", reject: "நிராகரி", failed: "பட்டியலைப் புதுப்பிக்க முடியவில்லை.", optional: "சுயாதீன இருப்பிடம் விருப்பமானது" },
} as const;

export function GoogleLocationChoice({ placeId, address, onChange }: { placeId: string | null; address?: string; onChange: (id: string | null, typedName?: string) => void }) {
  const t = useT();
  const c = COPY[t.locale as keyof typeof COPY] ?? COPY.en;
  const d = discoveryCopy(t.locale);
  const [searching, setSearching] = useState(false);
  return <div className="space-y-2">
    {searching ? <VenueDiscovery onSelect={(id, name) => { onChange(id, name); setSearching(false); }}
      onManual={() => { setSearching(false); }} /> : <>
      {placeId && <><GoogleListingPreview key={placeId} placeId={placeId} /><GoogleVenueMap placeId={placeId} address={address} />
        <p className="text-sm text-slate-600">{c.optional}</p></>}
      <button type="button" className="min-h-11 text-sm font-medium text-brand-700 underline" onClick={() => setSearching(true)}>{placeId ? d.change : c.connect}</button>
      {placeId && <button type="button" className="ml-3 min-h-11 text-sm underline" onClick={() => onChange(null)}>{d.manual}</button>}
    </>}
  </div>;
}

const HEALTH_COPY = {
  en: { check: "Check listing", use: "Review suggested listing", note: "Google listing status only. MySenam bookings and venue details are unchanged.", operational: "Google reports this listing as operational.", "temporary-closure": "Google reports a temporary closure. Verify with the venue.", "permanent-closure": "Google reports a permanent closure. Find the current listing.", moved: "Google returned a different or relocated listing. Verify it before changing.", obsolete: "Google could not find this listing. Search for the current one.", "different-country": "The listing is outside this installation's country.", unknown: "Google did not confirm the listing status.", unavailable: "Google is unavailable. Try again later." },
  ms: { check: "Semak penyenaraian", use: "Semak cadangan penyenaraian", note: "Status Google sahaja. Tempahan dan butiran MySenam tidak berubah.", operational: "Google melaporkan penyenaraian ini beroperasi.", "temporary-closure": "Google melaporkan penutupan sementara. Sahkan dengan venue.", "permanent-closure": "Google melaporkan penutupan kekal. Cari penyenaraian semasa.", moved: "Google menemui penyenaraian lain atau berpindah. Sahkan sebelum menukar.", obsolete: "Google tidak menemui penyenaraian ini. Cari penyenaraian semasa.", "different-country": "Penyenaraian di luar negara pemasangan ini.", unknown: "Google tidak mengesahkan status.", unavailable: "Google tidak tersedia. Cuba lagi kemudian." },
  zh: { check: "检查商家", use: "查看建议商家", note: "仅为 Google 商家状态；MySenam 预订及场馆资料不变。", operational: "Google 显示该商家正在营业。", "temporary-closure": "Google 显示暂时停业，请向场馆核实。", "permanent-closure": "Google 显示永久停业，请查找当前商家。", moved: "Google 返回不同或已搬迁的商家，请核实后再更改。", obsolete: "Google 找不到此商家，请搜索当前商家。", "different-country": "该商家不在本系统的国家范围内。", unknown: "Google 未确认商家状态。", unavailable: "Google 暂不可用，请稍后重试。" },
  ta: { check: "பட்டியலைச் சரிபார்", use: "பரிந்துரைத்த பட்டியலை மதிப்பாய்வு செய்", note: "Google நிலை மட்டுமே. MySenam முன்பதிவுகளும் விவரங்களும் மாறாது.", operational: "Google இந்தப் பட்டியல் செயல்படுவதாகக் கூறுகிறது.", "temporary-closure": "Google தற்காலிக மூடலைக் காட்டுகிறது. அரங்குடன் உறுதிப்படுத்தவும்.", "permanent-closure": "Google நிரந்தர மூடலைக் காட்டுகிறது. தற்போதைய பட்டியலைத் தேடவும்.", moved: "Google வேறு அல்லது இடம் மாறிய பட்டியலைக் காட்டுகிறது. மாற்றும் முன் சரிபார்க்கவும்.", obsolete: "Google இப்பட்டியலைக் கண்டறியவில்லை. தற்போதைய பட்டியலைத் தேடவும்.", "different-country": "பட்டியல் இந்த நாட்டிற்கு வெளியே உள்ளது.", unknown: "Google பட்டியல் நிலையை உறுதிப்படுத்தவில்லை.", unavailable: "Google கிடைக்கவில்லை. பின்னர் முயலவும்." },
} as const;

const UNLINK_COPY = {
  en: { disconnect: "Disconnect Google listing", request: "Request disconnection", approve: "Approve disconnection", cancel: "Withdraw / reject request", pending: "Disconnection awaiting platform owner review", pin: "Directions will use the independent venue pin.", address: "Directions will use the venue address only. Exact map placement may be less reliable.", draft: "Without a pin or listing, the draft cannot be published until a location is supplied.", confirm: "I have checked the fallback destination. Existing bookings will not be changed.", back: "Back" },
  ms: { disconnect: "Putuskan sambungan Google", request: "Mohon putus sambungan", approve: "Luluskan putus sambungan", cancel: "Tarik balik / tolak permohonan", pending: "Menunggu semakan pemilik platform", pin: "Arah menggunakan pin bebas venue.", address: "Arah menggunakan alamat venue sahaja. Kedudukan peta mungkin kurang tepat.", draft: "Draf tanpa pin atau penyenaraian tidak boleh diterbitkan sehingga lokasi diberikan.", confirm: "Saya telah menyemak destinasi gantian. Tempahan sedia ada tidak berubah.", back: "Kembali" },
  zh: { disconnect: "解除 Google 商家关联", request: "申请解除关联", approve: "批准解除关联", cancel: "撤回／拒绝申请", pending: "解除关联等待平台审核", pin: "导航将使用场馆独立坐标。", address: "导航仅使用场馆地址，地图定位可能不够准确。", draft: "没有坐标或商家关联的草稿必须补充位置才能发布。", confirm: "我已核对备用目的地。现有预订不会改变。", back: "返回" },
  ta: { disconnect: "Google பட்டியலைத் துண்டிக்கவும்", request: "துண்டிப்பைக் கோரவும்", approve: "துண்டிப்பை அங்கீகரிக்கவும்", cancel: "கோரிக்கையைத் திரும்பப் பெறவும் / நிராகரிக்கவும்", pending: "தள உரிமையாளர் மதிப்பாய்வுக்காகக் காத்திருக்கிறது", pin: "வழிகாட்டுதல் அரங்கின் சுயாதீன இருப்பிடத்தைப் பயன்படுத்தும்.", address: "அரங்கின் முகவரி மட்டுமே பயன்படுத்தப்படும். வரைபடத் துல்லியம் குறையலாம்.", draft: "இருப்பிடம் அல்லது பட்டியல் இல்லாத வரைவை வெளியிட முடியாது.", confirm: "மாற்று இலக்கைச் சரிபார்த்தேன். தற்போதைய முன்பதிவுகள் மாறாது.", back: "திரும்பு" },
} as const;
type Status = { placeId: string | null; pendingId: string | null; pendingUnlinkId: string | null; address: string; area: string; lat: number | null; lng: number | null; live: boolean; independent: boolean; enabled?: boolean };
export function VenueGoogleLocationEditor({ venue, isOwner, onRefresh }: { venue: ManagedVenue; isOwner: boolean; onRefresh: () => void | Promise<unknown> }) {
  const t = useT();
  const c = COPY[t.locale as keyof typeof COPY] ?? COPY.en;
  const h = HEALTH_COPY[t.locale as keyof typeof HEALTH_COPY] ?? HEALTH_COPY.en;
  const u = UNLINK_COPY[t.locale as keyof typeof UNLINK_COPY] ?? UNLINK_COPY.en;
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [health, setHealth] = useState<{ placeId: string; health: ListingHealth } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = "/api/admin/venues/" + venue.id + "/google-location";
  useEffect(() => {
    let gone = false;
    void fetch(url, { cache: "no-store" }).then(async res => { if (res.ok && !gone) { const data = await res.json(); if (!gone) setStatus(data); } }).catch(() => undefined);
    return () => { gone = true; };
  }, [url]);
  async function save(action: string, id: string) {
    setBusy(true); setError(""); setHealth(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, placeId: id, confirmed, address: status?.address, area: status?.area, independent: status?.independent, lat: status?.lat, lng: status?.lng }) });
      if (!res.ok) throw new Error(c.failed);
      const data = await res.json();
      setStatus(old => ({ ...data.location, enabled: old?.enabled }));
      setChoice(null); setDisconnecting(false); setConfirmed(false);
      await onRefresh();
    } catch { setError(c.failed); } finally { setBusy(false); }
  }
  async function check(id: string) {
    setBusy(true); setError(""); setHealth(null);
    try {
      const res = await fetch(url, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check", placeId: id }) });
      if (!res.ok) throw new Error(c.failed);
      const data = await res.json();
      if (data.placeId === id) setHealth(data);
    } catch { setError(c.failed); } finally { setBusy(false); }
  }
  if (!status || (!status.enabled && !status.placeId && !status.pendingId)) return null;
  const fallback = directionsUrl({ address: status.address, lat: status.lat, lng: status.lng });
  return <section className="w-full space-y-3 rounded-lg border border-line p-3">
    <h3 className="font-semibold">Google Maps</h3>
    {status.placeId && <GoogleVenueMap placeId={status.placeId} address={venue.address} />}
    {status.placeId && status.enabled && <button type="button" disabled={busy} className="min-h-11 text-sm underline" onClick={() => void check(status.placeId!)}>{h.check}</button>}
    {health && health.placeId === status.placeId && <div role="status" className="space-y-2 rounded-lg border border-line p-2 text-sm">
      <p>{h[health.health.status]}</p><p>{h.note}</p><p translate="no" className="text-right text-xs">Google Maps</p>
      {health.health.replacementId && status.enabled && <button type="button" disabled={busy} className="min-h-11 underline" onClick={() => setChoice(health.health.replacementId!)}>{h.use}</button>}
    </div>}
    {status.pendingId && <div className="space-y-2 rounded-lg border border-line p-2">
      <p className="font-medium">{c.pending}</p>
      <GoogleListingPreview key={status.pendingId} placeId={status.pendingId} />
      <GoogleVenueMap placeId={status.pendingId} address={venue.address} />
      {isOwner && <div className="flex gap-3">
        <button type="button" disabled={busy || !status.enabled} className="min-h-11 rounded bg-brand-600 px-3 text-white" onClick={() => void save("approve", status.pendingId!)}>{c.approve}</button>
        <button type="button" disabled={busy} className="min-h-11 underline" onClick={() => void save("reject", status.pendingId!)}>{c.reject}</button>
      </div>}
    </div>}
    {status.placeId && !status.pendingId && !status.pendingUnlinkId && !disconnecting && <button type="button" disabled={busy} className="min-h-11 text-sm underline" onClick={() => { setConfirmed(false); setDisconnecting(true); }}>{u.disconnect}</button>}
    {(disconnecting || status.pendingUnlinkId) && status.placeId && <div className="space-y-2 rounded-lg border border-line p-3">
      <p className="font-semibold">{status.pendingUnlinkId ? u.pending : u.disconnect}</p>
      <p className="text-sm">{status.independent ? u.pin : u.address}</p>
      <p className="text-sm">{status.address} {status.area}</p>
      {fallback && <a href={fallback} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-flex min-h-11 items-center text-sm underline">Google Maps</a>}
      {!status.live && !status.independent && <p className="text-sm">{u.draft}</p>}
      {(!status.pendingUnlinkId || isOwner) && <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />{u.confirm}
      </label>}
      {!status.pendingUnlinkId && <button type="button" disabled={busy || !confirmed} className="min-h-11 rounded bg-brand-600 px-3 text-white" onClick={() => void save("request-unlink", status.placeId!)}>{status.live ? u.request : u.disconnect}</button>}
      {status.pendingUnlinkId && isOwner && <button type="button" disabled={busy || !confirmed} className="min-h-11 rounded bg-brand-600 px-3 text-white" onClick={() => void save("approve-unlink", status.pendingUnlinkId!)}>{u.approve}</button>}
      {status.pendingUnlinkId ? <button type="button" disabled={busy} className="ml-3 min-h-11 underline" onClick={() => void save("cancel-unlink", status.pendingUnlinkId!)}>{u.cancel}</button> : <button type="button" className="ml-3 min-h-11 underline" disabled={busy} onClick={() => { setDisconnecting(false); setConfirmed(false); }}>{u.back}</button>}
    </div>}
    {status.enabled && !status.pendingUnlinkId && !disconnecting && <GoogleLocationChoice placeId={choice} address={venue.address} onChange={setChoice} />}
    {choice && !status.pendingUnlinkId && !disconnecting && <button type="button" disabled={busy} className="min-h-11 rounded bg-brand-600 px-3 text-white" onClick={() => void save("propose", choice)}>{status.live ? c.request : c.save}</button>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
