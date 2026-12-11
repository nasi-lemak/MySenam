// The Malay of the staff dictionary's guide-help area: the same keys as the English
// in ../guide-help.ts, which is authoritative. In the browser every area's Malay
// comes together, when the dashboard is read in it (lib/staff-i18n/deferred.ts).

import type en from "../guide-help";

const ms: Record<keyof typeof en, string> = {
  "gh.discoverHeading": "Terokai apa lagi yang MySenam boleh lakukan",

  "gh.tip.name": "Bantuan: {question}",
  "gh.tip.close": "Tutup",
  "gh.tip.loading": "Memuatkan bantuan…",
  "gh.tip.failed": "Bantuan tidak dapat dimuatkan.",
  "gh.tip.basis": "Ditulis daripada tetapan tersimpan pusat ini.",
  "gh.tip.openGuide": "Buka ini dalam panduan",

  "gh.q.buffers": "Bagaimana penampan tempahan berfungsi?",
  "gh.q.shared": "Bagaimana kemudahan berkongsi dan berpaut berfungsi?",
  "gh.q.unattended": "Bagaimana akses tanpa pengawasan berfungsi?",
  "gh.q.peak": "Bagaimana harga waktu puncak dan bukan puncak berfungsi?",
  "gh.q.dated": "Bagaimana harga dari tarikh kemudian berfungsi?",
  "gh.q.discounts": "Bagaimana diskaun, konsesi dan kod promosi berfungsi bersama?",
  "gh.q.plans": "Apakah yang dilakukan keahlian: keistimewaan tempahan atau penyertaan?",
  "gh.q.covers": "Apakah yang dilindungi oleh keahlian?",
  "gh.q.passes": "Bagaimana pas berfungsi?",
  "gh.q.guardians": "Bagaimana penjaga dan kelulusan berfungsi?",
  "gh.q.refunds": "Siapa yang membayar balik apa apabila tempahan dibatalkan?",
  "gh.q.cannot": "Mengapa pelanggan ini tidak boleh menempah ini?",
  "gh.q.coach": "Bagaimana saya menugaskan jurulatih lain?",
  "gh.q.tests": "Apakah tempahan ujian?",

  "gh.disc.intro":
    "Perkara yang MySenam boleh lakukan tetapi belum digunakan oleh pusat ini. Ini cadangan daripada peraturan mudah tentang tetapan dan jawapan anda: tiada apa-apa dihidupkan untuk anda, dan cadangan yang diketepikan tidak ditawarkan lagi.",
  "gh.disc.suggestions": "Cadangan ({n})",
  "gh.disc.setUp": "Sediakan ini",
  "gh.disc.notForUs": "Bukan untuk kami",
  "gh.disc.how": "Cara ia berfungsi",
  "gh.disc.needs": "Memerlukan {services}.",
  "gh.disc.instead": "Sebaliknya: {text}",
  "gh.disc.limit": "Had: {text}",
  "gh.disc.working": "Menyimpan…",

  "gh.catalog.heading": "Semua yang MySenam boleh lakukan",
  "gh.catalog.intro":
    "Setiap keupayaan MySenam, mengikut bidang, dan apa yang diperlukan oleh setiap satu. Yang ditandai belum disokong disenaraikan supaya anda tahu apa yang perlu dilakukan sebaliknya; ia tidak boleh disediakan di sini.",
  "gh.catalog.counts": "{inUse} digunakan, {available} tersedia, {unsupported} belum disokong",
  "gh.catalog.suggested": "Dicadangkan di atas",
  "gh.state.inUse": "Digunakan",
  "gh.state.available": "Tersedia",

  "gh.avail.now": "Tersedia sekarang",
  "gh.avail.configuration": "Tersedia dengan konfigurasi",
  "gh.avail.integration": "Memerlukan integrasi luaran",
  "gh.avail.approval": "Memerlukan kelulusan pengendali",
  "gh.avail.unsupported": "Belum disokong",

  "gh.integ.billplz": "Billplz",
  "gh.integ.stripe": "Stripe",
  "gh.integ.email": "perkhidmatan e-mel",
  "gh.integ.whatsapp": "WhatsApp",
  "gh.integ.myinvois": "MyInvois",
  "gh.integ.entry-device": "pintu atau pintu pusing anda sendiri",

  "gh.group.booking": "Tempahan",
  "gh.group.pricing": "Harga dan diskaun",
  "gh.group.memberships": "Keahlian, pas dan kredit",
  "gh.group.programmes": "Kelas, bimbingan dan pertandingan",
  "gh.group.access": "Akses dan keselamatan",
  "gh.group.people": "Orang dan kakitangan",
  "gh.group.money": "Pembayaran dan bayaran balik",
  "gh.group.communication": "Mesej",
  "gh.group.compliance": "Cukai dan pematuhan",
  "gh.group.multi-branch": "Cawangan dan mula beroperasi",
  "gh.group.reporting": "Laporan dan eksport",
  "gh.group.integrations": "Sambungan ke perkhidmatan lain",
  "gh.group.platform": "Bahasa dan aplikasi",
};

export default ms;
