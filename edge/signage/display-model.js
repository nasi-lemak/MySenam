export const words={
 en:{offline:"Schedule unavailable — please ask staff",live:"Scheduled court use",scheduled:"Scheduled session",reserved:"Reserved",unavailable:"Unavailable",empty:"No scheduled session",until:"Next change",next:"Next scheduled use",minutes:"min",disclaimer:"Schedule only. Check with the venue before entering or booking."},
 ms:{offline:"Jadual tidak tersedia — sila tanya petugas",live:"Jadual penggunaan gelanggang",scheduled:"Sesi dijadualkan",reserved:"Ditempah",unavailable:"Tidak tersedia",empty:"Tiada sesi dijadualkan",until:"Perubahan seterusnya",next:"Penggunaan seterusnya",minutes:"min",disclaimer:"Jadual sahaja. Semak dengan pihak venue sebelum masuk atau menempah."},
 zh:{offline:"暂时无法显示时段，请询问工作人员",live:"球场使用时段",scheduled:"已安排活动",reserved:"已预留",unavailable:"暂停使用",empty:"暂无安排",until:"下次变化",next:"下次安排",minutes:"分钟",disclaimer:"仅供参考。入场或预订前请向场馆确认。"},
 ta:{offline:"அட்டவணை கிடைக்கவில்லை — பணியாளரிடம் கேட்கவும்",live:"மைதானப் பயன்பாட்டு அட்டவணை",scheduled:"திட்டமிட்ட அமர்வு",reserved:"முன்பதிவு செய்யப்பட்டது",unavailable:"பயன்படுத்த முடியாது",empty:"திட்டமிட்ட அமர்வு இல்லை",until:"அடுத்த மாற்றம்",next:"அடுத்த பயன்பாடு",minutes:"நிமி",disclaimer:"அட்டவணை மட்டும். நுழைவதற்கு அல்லது முன்பதிவு செய்வதற்கு முன் அரங்கில் உறுதிசெய்யவும்."}
};
export function statusAt(spans,now){
 const parsed=spans.map(s=>({lo:Date.parse(s.from),hi:Date.parse(s.to),kind:s.kind}));
 const active=parsed.filter(s=>s.lo<=now&&now<s.hi);
 const kind=["unavailable","reserved","scheduled"].find(k=>active.some(s=>s.kind===k))??"empty";
 // Next boundary, not a promise that the court becomes free.
 const until=active.length?Math.min(...active.map(s=>s.hi),...parsed.filter(s=>s.lo>now).map(s=>s.lo)):null;
 const next=parsed.filter(s=>s.lo>now).reduce((n,s)=>n===null?s.lo:Math.min(n,s.lo),null);
 return {kind,until,next};
}
