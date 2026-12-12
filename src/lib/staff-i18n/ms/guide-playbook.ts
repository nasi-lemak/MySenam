// The Malay of the staff dictionary's guide-playbook area: the same keys as the English
// in ../guide-playbook.ts, which is authoritative. In the browser every area's Malay
// comes together, when the dashboard is read in it (lib/staff-i18n/deferred.ts).

import type en from "../guide-playbook";

const ms: Record<keyof typeof en, string> = {
  // ---- the guide's own words: sections, links, lists
  "gp.heading": "Cara mengendalikan pusat anda",
  "gp.section.start": "Bermula",
  "gp.section.coach": "Pelajaran dan jadual anda",
  "gp.section.before": "Sebelum dibuka",
  "gp.section.booking": "Mengendalikan tempahan pelanggan",
  "gp.section.during": "Semasa operasi",
  "gp.section.cancel": "Pembatalan dan bayaran balik",
  "gp.section.eod": "Akhir hari",
  "gp.section.manager": "Tanggungjawab pengurus",
  "gp.section.specialised": "Aliran kerja khusus",
  "gp.section.quick": "Kad rujukan pantas",
  "gp.link.open": "Buka {screen}",
  "gp.list.join": ", ",
  // ---- values said in facts
  "gp.v.n": "{n}",
  "gp.v.list": "{list}",
  "gp.v.hours": "{from} hingga {to}",
  "gp.v.ratesPeak": "{low} hingga {high} sejam, dengan kadar waktu puncak dan bukan puncak",
  "gp.v.rateOne": "{low} sejam",
  "gp.v.ratesRange": "{low} hingga {high} sejam",
  "gp.v.staff": "{managers} pengurus dan {desk} kaunter hadapan",
  "gp.v.counter": "Kakitangan yang telah log masuk mengambil tempahan dan bayaran di sini.",
  "gp.v.page.draft": "Belum dibuka kepada pelanggan: draf yang hanya boleh dilihat kakitangan anda",
  "gp.v.page.suspended": "Digantung",
  "gp.v.page.public": "Dibuka kepada pelanggan",
  "gp.v.page.members": "Dibuka kepada ahli",
  "gp.v.page.private": "Persendirian: hanya orang dalam senarai pusat",
  "gp.v.payOnline": "Pelanggan boleh membayar dalam talian ke akaun {provider} anda.",
  "gp.v.payOnlineTest": "Bayaran dalam talian dihidupkan dalam mod ujian dengan {provider}: tiada wang sebenar bergerak.",
  "gp.v.payOnlineOff": "Akaun {provider} telah disimpan tetapi bayaran dalam talian dimatikan: pelanggan membayar di kaunter.",
  "gp.v.payCounterOnly": "Bayaran dalam talian dimatikan: pelanggan membayar di kaunter.",
  "gp.method.cash": "Tunai",
  "gp.method.qr": "{qr} / e-dompet",
  "gp.method.transfer": "Pindahan bank",
  "gp.method.card": "Terminal kad",
  "gp.chan.online": "halaman tempahan dalam talian anda",
  "gp.chan.counter": "kaunter",
  // ---- the summary at the top
  "gp.sum.resources": "Pusat anda mempunyai {n} sumber yang boleh ditempah, menawarkan {activities}.",
  "gp.sum.resourcesOnly": "Pusat anda mempunyai {n} sumber yang boleh ditempah.",
  "gp.sum.none": "Belum ada gelanggang atau sumber lain yang disediakan, jadi tiada apa yang boleh ditempah.",
  "gp.sum.hours": "Ia dibuka dari {from} hingga {to} hari ini.",
  "gp.sum.ratesPeak": "Kadar hari ini ialah {low} hingga {high} sejam, dengan kadar waktu puncak dan bukan puncak.",
  "gp.sum.ratesRange": "Kadar hari ini ialah {low} hingga {high} sejam.",
  "gp.sum.rateOne": "Kadar hari ini ialah {low} sejam.",
  "gp.sum.channels": "Tempahan diambil melalui {list}.",
  "gp.sum.memberships": "Ahli mendapat faedah yang diberikan oleh pelan keahlian.",
  "gp.sum.coach": "Ini ialah panduan anda sebagai jurulatih.",
  "gp.sum.coachAt": "Ini ialah panduan anda sebagai jurulatih di {venue}.",
  // ---- the features a venue uses
  "gp.feat.peak": "kadar waktu puncak dan bukan puncak",
  "gp.feat.memberRates": "kadar ahli",
  "gp.feat.lastMinute": "harga saat akhir",
  "gp.feat.concessions": "harga konsesi",
  "gp.feat.promos": "kod promo",
  "gp.feat.memberships": "pelan keahlian",
  "gp.feat.passes": "pas",
  "gp.feat.extras": "tambahan yang dijual bersama tempahan",
  "gp.feat.credit": "kredit tersimpan",
  "gp.feat.vouchers": "baucar hadiah",
  "gp.feat.online": "bayaran dalam talian",
  "gp.feat.hold": "membayar dalam talian untuk menahan tempahan",
  "gp.feat.limits": "had tempahan dan peraturan pusat",
  "gp.feat.signoff": "kelulusan sebelum menempah",
  "gp.feat.shared": "kemudahan berkongsi",
  "gp.feat.linked": "gelanggang yang berkongsi lantai",
  "gp.feat.buffers": "penampan antara tempahan",
  "gp.feat.perPlayer": "gelanggang berharga mengikut pemain",
  "gp.feat.classes": "kelas",
  "gp.feat.coaching": "latihan jurulatih",
  "gp.feat.tournaments": "kejohanan",
  "gp.feat.leagues": "liga",
  "gp.feat.openGames": "permainan terbuka",
  "gp.feat.family": "keahlian keluarga",
  "gp.feat.approvals": "kelulusan sebelum seseorang boleh menempah",
  "gp.feat.unstaffed": "waktu atau sumber tanpa kakitangan",
  "gp.feat.hire": "sewaan peralatan dengan deposit",
  "gp.feat.accounts": "akaun syarikat dan sekolah",
  "gp.feat.branches": "beberapa cawangan",
  "gp.feat.einvoicing": "e-invois",
  "gp.feat.api": "kunci API pusat",
  // ---- facts labels
  "gp.f.resources": "Sumber yang boleh ditempah",
  "gp.f.activities": "Aktiviti",
  "gp.f.hours": "Waktu operasi hari ini",
  "gp.f.rates": "Kadar berkuat kuasa hari ini",
  "gp.f.page": "Halaman tempahan dalam talian",
  "gp.f.counter": "Kaunter",
  "gp.f.payments": "Bayaran",
  "gp.f.methods": "Diambil di kaunter setakat ini",
  "gp.f.staff": "Akaun kakitangan",
  "gp.f.invitations": "Jemputan menunggu untuk diterima",
  "gp.f.branches": "Cawangan dalam perniagaan anda",
  // ---- where things are
  "gp.where.bookings": "Tempahan, bayaran dan daftar masuk hari ini.",
  "gp.where.schedule": "Hari setiap gelanggang sebagai papan: tempah slot kosong atau sekat masa.",
  "gp.where.occupancy": "Sejauh mana setiap sumber penuh.",
  "gp.where.reports": "Kutipan, tempahan dan pelanggan bagi sesuatu tempoh.",
  "gp.where.courts": "Gelanggang, kadar, peraturan tempahan dan apa yang ditawarkan pusat.",
  "gp.where.classes": "Kelas: belum ada yang disediakan.",
  "gp.where.classesUsed": "Kelas anda dan senarai pesertanya.",
  "gp.where.classesCoaching": "Kelas dan senarai peserta anda, serta jurulatih anda.",
  "gp.where.tournaments": "Kejohanan: penyertaan, undian dan keputusan.",
  "gp.where.leagues": "Liga: pemain, musim dan keputusan.",
  "gp.where.credit": "Tutup kira, pas, keahlian, kredit dan resit.",
  "gp.where.venues": "Butiran pusat, waktu, peraturan, akaun bayaran dan kakitangan.",
  "gp.where.guideManager": "Penyediaan, meneroka apa lagi yang MySenam boleh lakukan, dan panduan ini.",
  "gp.where.guideDesk": "Panduan ini.",
  // ---- getting started
  "gp.start.overview.h": "Pusat anda hari ini",
  "gp.start.overview.intro": "Inilah yang dinyatakan oleh tetapan pusat anda yang disimpan hari ini. Ia berubah apabila tetapan berubah.",
  "gp.start.weekdayHours": "Sesetengah hari bekerja mempunyai waktu operasi tersendiri.",
  "gp.start.closedDays": "{n} hari tutup akan datang.",
  "gp.start.draft.note":
    "Pusat anda masih draf: pelanggan belum dapat mencapainya. Kakitangan yang telah log masuk boleh menempah di kaunter untuk mencubanya, dan tempahan yang dibuat sekarang ialah tempahan ujian.",
  "gp.start.draft.go": "Apabila anda bersedia, mohon untuk beroperasi daripada paparan penyediaan.",
  "gp.start.draft.desk": "Sehingga pengurus menghidupkan pusat, apa yang anda tempah ialah ujian.",
  "gp.start.features.h": "Apa yang digunakan pusat anda",
  "gp.start.features.used": "Daripada tetapan anda, pusat anda menggunakan: {list}.",
  "gp.start.features.discover": "Untuk melihat apa lagi yang MySenam boleh lakukan untuk jenis pusat anda, buka Terokai.",
  "gp.start.where.h": "Di mana letaknya",
  "gp.start.roles.h": "Siapa melakukan apa",
  "gp.start.roles.desk":
    "Kaunter hadapan menjalankan hari itu: mengambil tempahan, menandakannya dibayar dan cara bayaran, mendaftar masuk orang, memindah, mengubah dan membatalkan tempahan, mengeluarkan peralatan, menjual pas, keahlian dan kredit daripada senarai pusat sendiri, dan menyekat gelanggang selama sejam.",
  "gp.start.roles.manager":
    "Pengurus juga menyediakan pusat dan mengendalikan wang yang keluar semula: gelanggang dan harga, butiran dan peraturan pusat, untuk siapa pusat itu, tetapan bayaran, bayaran balik dan pembatalan, kod promo, notis, gambar dan laporan.",
  "gp.start.roles.pending": "{n} jemputan kepada kakitangan menunggu untuk diterima.",
  "gp.start.roles.invite": "Untuk memberi kakitangan baharu akaun sendiri, jemput mereka.",
  "gp.start.deskLimits.h": "Apa yang menjadi tugas anda, dan apa yang bukan",
  "gp.start.deskLimits.text":
    "Anda menjalankan hari itu: tempahan, bayaran di kaunter, daftar masuk, peralatan dan soalan pelanggan. Apa-apa yang mengubah cara pusat disediakan atau harga sesuatu, dan apa-apa bayaran balik yang butangnya tidak ditunjukkan kepada anda, adalah tugas pengurus: tanya seorang.",
  // ---- coming changes
  "gp.sched.h": "Perubahan akan datang",
  "gp.sched.intro": "Ini telah ditetapkan tetapi belum berkuat kuasa. Semua yang lain dalam panduan ini menerangkan apa yang terpakai hari ini.",
  "gp.sched.title": "Akan datang pada {date}",
  "gp.sched.hours":
    "Waktu operasi biasa bertukar kepada {from} hingga {to}. Sehingga itu waktu hari ini kekal, dan tempahan yang telah dibuat kekal seperti sedia ada.",
  "gp.sched.rates": "Kadar berubah pada {n} sumber anda. Sehingga itu kadar hari ini kekal, dan tempahan yang telah dibuat mengekalkan harga ketika ia dijual.",
  "gp.sched.changeHours": "Untuk mengubah atau menarik balik waktu baharu sebelum tarikhnya, gunakan bahagian waktu dari tarikh tertentu.",
  "gp.sched.changeRates": "Untuk mengubah atau menarik balik kadar baharu sebelum tarikhnya, gunakan bahagian kadar dari tarikh tertentu.",
  // ---- before opening
  "gp.before.day.h": "Lihat hari itu",
  "gp.before.day.s1": "Buka {screen}. Senarai hari itu menunjukkan tempahan mengikut masa, dengan wang yang dijangka, dikutip dan tertunggak pada hari itu.",
  "gp.before.day.s2": "Gunakan penapis untuk mengecilkannya kepada tempahan yang masih belum dibayar, belum didaftar masuk, atau satu gelanggang.",
  "gp.before.day.s3":
    "Buka {screen} untuk melihat hari setiap gelanggang sebagai papan. Mengetik sel kosong bertanya sama ada hendak menempahnya atau menyekatnya.",
  "gp.before.day.s4": "Buka {screen} untuk melihat sejauh mana penuhnya hari itu.",
  "gp.before.day.s5": "Untuk mendapatkan senarai di atas kertas, pilih {print}: ia mencetak senarai sahaja, tanpa tindakannya.",
  "gp.before.attention.h": "Apa yang memerlukan seseorang",
  "gp.before.attention.text": "{attention} menyenaraikan pelanggan yang diberitahu pusat tentang perubahan tetapi belum melihat berita itu: hubungi mereka.",
  "gp.before.attention.approvals":
    "Di bahagian atas senarai hari itu, MySenam juga menunjukkan permohonan yang menunggu kelulusan, dan tempahan untuk diputuskan selepas kelulusan ditarik balik atau keahlian tidak lagi meliputi seseorang, apabila ada.",
  "gp.before.owed.h": "Wang terhutang kembali di kaunter",
  "gp.before.owed.text":
    "Di atas senarai hari itu, \"{owed}\" menunjukkan setiap bayaran kaunter yang masih terhutang bagi tempahan yang dibatalkan pusat, tidak kira hari yang mana. Selesaikan setiap satu apabila pelanggan datang.",
  "gp.before.classes.h": "Kelas hari ini",
  "gp.before.classes.s1": "{n} kelas masih akan datang. Buka {screen}: setiap kelas mempunyai senarai peserta dengan status daftar masuk setiap orang.",
  "gp.before.unstaffed.h": "Waktu tiada sesiapa di kaunter",
  "gp.before.unstaffed.text":
    "Sesetengah waktu di pusat anda tiada kakitangan. Tempahan yang jatuh dalam waktu itu dibenarkan masuk dengan kod pintu yang diberikan kepada pelanggan, bukan oleh kaunter; lihat bahagian akses tanpa kakitangan.",
  // ---- handling a customer booking
  "gp.booking.counter.h": "Menempah di kaunter",
  "gp.booking.counter.s1":
    "Buka {screen} dan pilih {newBooking}. Helaian tempahan dibuka pada senarai untuk hari yang dipaparkan (kakitangan beberapa pusat memilih pusat di dalamnya): pilih gelanggang dan salah satu masa kosongnya. Untuk tempahan mingguan, kanak-kanak, beberapa gelanggang, tambahan, kod atau pas, Borang tempahan penuh di dalamnya membuka halaman tempahan pusat sendiri.",
  "gp.booking.counter.s2": "Taip nama dan nombor pelanggan. Pelanggan ialah sesiapa yang berdiri di hadapan anda.",
  "gp.booking.counter.s3":
    "Tempahan tertakluk kepada dasar yang sama seperti yang dibuat dalam talian: untuk siapa pusat itu, peraturan pusat, nombor yang disekat, tanda tidak hadir dan had tempahan belum bayar. Penolakan memberitahu apa yang boleh anda lakukan.",
  "gp.booking.counter.s4":
    "Untuk mengambil bayaran, tandakan tempahan sebagai dibayar daripada senarai hari itu dan pilih cara ia dibayar. Jika borang tempahan menawarkan Ambil bayaran sekarang, anda boleh melakukannya semasa menempah. Tempahan yang anda biarkan belum dibayar tetap sah.",
  "gp.booking.online.h": "Tempahan yang dibuat dalam talian",
  "gp.booking.online.text":
    "Pelanggan menempah di halaman pusat anda. Setiap tempahan bermula belum dibayar dan kekal sah sama ada ia dibayar dalam talian atau tidak.",
  "gp.booking.online.pay":
    "Pelanggan boleh membayar dalam talian. Tempahan yang dibayar dalam talian ditunjukkan sebagai dibayar dalam talian pada senarai hari itu; wang itu berada dalam get laluan bayaran, bukan dalam laci tunai, dan tidak boleh dinyahtanda dengan tidak sengaja.",
  "gp.booking.online.counterOnly":
    "Bayaran dalam talian dimatikan, jadi pelanggan membayar di kaunter: tandakan tempahan sebagai dibayar apabila mereka berbuat demikian.",
  "gp.booking.online.hold":
    "Tempahan yang dibuat dalam talian mesti dibayar dalam talian dalam beberapa minit atau ia dilepaskan untuk orang lain, dan pelanggan tidak dikenakan apa-apa. Senarai hari itu menyatakan \"ditahan\" sehingga itu dan \"dilepaskan\" selepasnya. Tempahan yang dibuat kakitangan di kaunter tidak pernah ditahan.",
  "gp.booking.online.who":
    "Pusat ini tidak dibuka kepada semua orang. Dalam talian, hanya akaun yang menjadi ahli atau berada dalam senarai pusat boleh menempah. Di kaunter anda menempah sesiapa sahaja atas kata mereka.",
  "gp.booking.behalf.h": "Menempah untuk orang lain",
  "gp.booking.behalf.s1":
    "Di kaunter dalam {screen}, taip nombor penjaga dan pilih \"untuk seseorang pada nombor ini\". Peserta yang dikenali pusat dan penjaganya berada pada nombor itu ditawarkan; setiap satu yang anda tandakan mengambil satu tempat, dan \"pemegang nombor turut mengambil bahagian\" menambah tempat penjaga sendiri.",
  "gp.booking.behalf.s2":
    "Seseorang yang baharu ditambah dengan nama penjaga, nombor, hubungan yang diisytiharkan dan pengisytiharan kuasa yang dibuat kepada anda. Ia direkodkan sebagaimana diisytiharkan, tidak pernah disahkan, dan tiada dokumen pengenalan diminta.",
  "gp.booking.behalf.s3": "Nombor yang tiada penjaga peserta itu padanya ditolak: menaip nombor tidak pernah menjadikan sesiapa sebagai penjaga.",
  "gp.booking.behalf.s4":
    "Tempahan itu milik penjaga: mereka diberitahu dan membayar seperti pelanggan lain. Kanak-kanak kekal sebagai peserta, dan kelayakan mereka sendiri yang diperiksa oleh tempahan dan pintu.",
  "gp.booking.eligibility.h": "Siapa boleh menempah, dan mengapa seseorang tidak boleh",
  "gp.booking.changes.h": "Memindah dan membetulkan tempahan",
  "gp.booking.changes.s1":
    "Untuk meletakkan tempahan di gelanggang lain, buka tindakan tempahan dalam {screen} dan pilih {move}. Anda memilih daripada gelanggang yang benar-benar kosong sepanjang tempahan. Kod, bayaran dan daftar masuknya kekal, dan harga tidak berubah.",
  "gp.booking.changes.s2":
    "Untuk memindahkannya ke hari atau masa lain, pilih {change}: tempoh sama, pusat sama, aktiviti sama, dengan kod, bayaran, tambahan dan promo kekal.",
  "gp.booking.changes.s3":
    "Untuk membetulkan nama, nombor atau e-mel, pilih {fix}. Ia membetulkan butiran pada tempahan; ia tidak menukar siapa pelanggan itu.",
  "gp.booking.changes.s4":
    "Sesetengah tempahan tidak boleh dipindahkan: tempat kelas (ia berpindah bersama kelasnya), tempahan yang telah didaftar masuk, atau yang peralatannya masih disewa.",
  "gp.booking.payments.h": "Bayaran dan resit",
  "gp.booking.payments.s1":
    "Dalam {screen}, tandakan tempahan sebagai dibayar daripada senarai hari itu dan pilih cara dengan satu ketikan: tunai, QR atau e-dompet, pindahan bank atau terminal kad. Satu siri mingguan penuh boleh diselesaikan dengan cara yang sama.",
  "gp.booking.payments.s2": "Bayaran yang dibuat dengan pas atau kredit tersimpan merekodkan diri sendiri.",
  "gp.booking.payments.s2online": "Bayaran yang dibuat dalam talian, dengan pas atau dengan kredit tersimpan merekodkan diri sendiri.",
  "gp.booking.payments.s3": "Setiap bayaran mempunyai resit dan setiap bayaran balik mempunyai nota kredit. Cari, carian dan cetak semula di bawah {screen}.",
  "gp.booking.payments.s4":
    "Tandakan belum dibayar adalah untuk bayaran yang diambil hari ini. Bayaran kaunter yang ditandakan pada hari sebelumnya ialah tugas pengurus untuk mengambilnya semula.",
  "gp.booking.prices.h": "Cara harga anda berfungsi",
  "gp.booking.availability.h": "Mengapa satu masa tidak tersedia",
  // ---- cancellations and refunds
  "gp.cancel.policy.h": "Terma pembatalan anda",
  "gp.cancel.policy.intro": "Ini ialah terma pusat anda sendiri, dibaca daripada tetapannya. Inilah yang dihadapi oleh pelanggan yang membatalkan.",
  "gp.cancel.policy.cutoff":
    "Pelanggan boleh membatalkan tanpa caj sehingga {n} jam sebelum tempahan bermula. Dalam tempoh itu, pembatalan dalam talian ditolak dengan mesej yang menyatakan masa akhir. Kakitangan masih boleh membatalkan.",
  "gp.cancel.policy.late":
    "Selepas masa akhir, pelanggan masih boleh membatalkan dalam talian sehingga tempahan bermula. Pusat menyimpan {percent}% daripada yang dibayar, dan bakinya dikembalikan mengikut cara ia dibayar. Pelanggan diberitahu apa yang disimpan pusat sebelum mereka mengesahkan.",
  "gp.cancel.policy.noLate":
    "Selepas masa akhir, pelanggan tidak boleh membatalkan dalam talian untuk bayaran balik. Kakitangan masih boleh membatalkan selepasnya, dan memilih cara bayaran diselesaikan.",
  "gp.cancel.policy.strikes":
    "Tidak hadir, atau pembatalan lewat bagi tempahan yang tidak dibayar sesiapa, ialah satu tanda terhadap nombor pelanggan. Selepas {n} tanda dalam tempoh pusat, nombor itu mesti membayar dalam talian untuk menempah, atau, jika tiada apa-apa diambil dalam talian, menempah di kaunter. Pembatalan lewat yang dibayar bukan satu tanda.",
  "gp.cancel.policy.onlineH": "Wang yang dibayar dalam talian",
  "gp.cancel.policy.noOnline":
    "Pelanggan membayar di kaunter, jadi tiada wang dikembalikan melalui get laluan. Bayaran kaunter diserahkan semula oleh kakitangan di laci, seperti yang diterangkan di bawah membatalkan tempahan sebagai kakitangan.",
  "gp.cancel.policy.staff":
    "Apabila pelanggan membatalkan tempahan yang dibayar dalam talian, jumlah yang terhutang dimasukkan ke dalam barisan untuk pengurus bayar balik secara manual: satu klik jika get laluan membenarkannya, atau dalam papan pemuka get laluan itu sendiri dan kemudian ditandakan telah dibayar balik.",
  "gp.cancel.policy.gateway":
    "Apabila pelanggan membatalkan tempahan yang dibayar dalam talian, ia dihantar balik melalui get laluan serta-merta, ketika pelanggan membatalkan, jika get laluan boleh membayar balik. Apa yang tidak boleh melalui cara itu (bayaran Billplz, penolakan) dimasukkan ke dalam barisan untuk pengurus bayar balik secara manual.",
  "gp.cancel.policy.credit":
    "Apabila pelanggan membatalkan tempahan yang dibayar dalam talian, ia dikembalikan sebagai kredit tersimpan di pusat untuk akaun yang menempah. Bagi tempahan tanpa akaun, ia dimasukkan ke dalam barisan untuk pengurus bayar balik secara manual.",
  "gp.cancel.policy.customersOnly":
    "Tetapan ini hanya untuk pembatalan oleh pelanggan sendiri. Apabila pusat yang membatalkan, dasar seluruh pusat di bawah terpakai.",
  "gp.cancel.policy.within":
    "Bayaran balik secara manual dijanjikan dalam {n} hari daripada ia mula dilihat terhutang. Tarikh itu ialah janji pusat kepada pelanggan, bukan had ke atas apa yang terhutang kepada mereka: bayaran balik selepasnya masih terhutang.",
  "gp.cancel.policy.change": "Untuk mengubah terma ini, buka {cxl} di bawah {screen}. Perubahan terpakai mulai ketika itu.",
  "gp.cancel.venue.h": "Apabila pusat yang membatalkan",
  "gp.cancel.venue.what":
    "Menutup satu hari, mengeluarkan gelanggang daripada perkhidmatan, hujan menyebabkan pembatalan dan apa-apa lagi yang dibatalkan pusat sendiri adalah tindakan pusat, bukan pelanggan. Tetapan di atas tidak terpakai: semua yang dibayar dikembalikan. Pembatalan oleh kakitangan membolehkan anda memilih cara ia diselesaikan.",
  "gp.cancel.venue.online":
    "Wang yang dibayar dalam talian dikembalikan melalui get laluan yang digunakan untuk membayar jika get laluan itu boleh membayar balik (Stripe), diminta sekali. Jika tidak boleh (Billplz), menolak, atau pusat tidak lagi menyambungkannya, wang kekal terhutang pada bayaran untuk pengurus bayar balik secara manual, dan tidak pernah dilaporkan telah dibayar balik sebelum ia benar-benar dibayar balik.",
  "gp.cancel.venue.due":
    "Bayaran balik yang terhutang dengan cara ini perlu dibayar {n} hari selepas ia mula dilihat terhutang, seperti yang dijanjikan pusat.",
  "gp.cancel.venue.credit": "Kredit tersimpan dikembalikan kepada kredit pelanggan, dan satu kemasukan pas dikembalikan kepada pas.",
  "gp.cancel.venue.counter":
    "Wang yang dibayar di kaunter belum keluar daripada laci, jadi ia tidak ditulis sebagai telah dikembalikan. Ia terhutang kembali di kaunter sehingga orang yang dinamakan menyerahkannya semula, mengikut cara ia dibayar atau, bagi tempahan yang dibuat daripada akaun, sebagai kredit tersimpan. Setiap bayaran kaunter yang masih terhutang disenaraikan di atas senarai hari itu di bawah \"{owed}\", tidak kira hari yang mana.",
  "gp.cancel.venue.who": "Kaunter hadapan menyerahkan semula bayaran kaunter yang diambil hari ini. Yang diambil pada hari sebelumnya ialah tugas pengurus.",
  "gp.cancel.venue.books": "Resit tempahan kekal sehingga wang diselesaikan; nota kredit bertarikh pada hari wang dikembalikan.",
  "gp.cancel.staff.h": "Membatalkan tempahan sebagai kakitangan",
  "gp.cancel.staff.s1":
    "Dalam {screen}, buka {actions} tempahan dan pilih Batal. Sebelum apa-apa berlaku anda ditunjukkan apa yang dibayar untuknya, bagaimana dan bila, dan terma pusat seperti yang akan dihadapi pelanggan yang membatalkan sekarang.",
  "gp.cancel.staff.s2":
    "Pilih cara apa yang dibayar diselesaikan: dikembalikan mengikut cara ia dibayar, atau, bagi bayaran kaunter pada tempahan yang dibuat daripada akaun, sebagai kredit tersimpan pada akaun itu.",
  "gp.cancel.staff.s2late":
    "Selepas masa akhir anda boleh sebaliknya menyimpan bahagian lewat pusat ({percent}%): bakinya dikembalikan mengikut cara ia dibayar.",
  "gp.cancel.staff.s3":
    "Sahkan. Pelanggan diberitahu, dan nota kredit tempahan menyatakan bagaimana ia diselesaikan. Bayaran kaunter yang dikembalikan daripada laci ditulis sebagai diserahkan semula, dengan siapa yang memberikannya.",
  "gp.cancel.staff.s4":
    "Untuk membatalkan minggu dalam satu siri mingguan, gunakan pilihan siri: setiap minggu yang masih akan dimainkan disenaraikan dengan terma tersendiri, dan anda menandakan minggu-minggunya.",
  "gp.cancel.staff.pastCutoff":
    "Kakitangan boleh membatalkan selepas masa akhir, dan semasa tempahan sedang dimainkan, supaya pusat boleh membuat pengecualian.",
  "gp.cancel.staff.deskWho":
    "Anda mengembalikan kutipan kaunter hari ini. Wang yang dibayar dalam talian, dengan kredit atau dengan pas dibatalkan dengan cara yang sama. Bayaran kaunter daripada hari sebelumnya ialah tugas pengurus untuk dikembalikan: tanya seorang.",
  "gp.cancel.staff.managerWho":
    "Bayaran kaunter yang diambil pada hari sebelumnya ialah tugas pengurus untuk dikembalikan, dengan cara mana pun, seperti mengambil semula dengan Tandakan belum dibayar. Kaunter hadapan hanya mengembalikan kutipannya sendiri pada hari itu.",
  "gp.cancel.staff.kit": "Tempahan yang peralatannya masih disewa tidak boleh dibatalkan atau dipindahkan sehingga peralatan dipulangkan.",
  "gp.cancel.partial.h": "Seorang meninggalkan tempahan",
  "gp.cancel.partial.s1":
    "Dalam {screen}, gunakan tanda silang di sebelah nama seseorang pada tempahan (tolak satu tempat) untuk mengeluarkan seorang, dengan sebab jika ada.",
  "gp.cancel.partial.s2":
    "Pada sesi berkongsi, tempat itu dilepaskan dan ditawarkan kepada sesiapa yang menunggu paling lama. Jika tempat berharga satu demi satu, bahagian orang itu ditolak daripada apa yang terhutang; jika ia telah dibayar, ia dikembalikan mengikut cara ia dibayar, mengikut terma pembatalan pusat.",
  "gp.cancel.partial.s3": "Pusat yang menjual tempat bersama-sama tidak membenarkan seorang dikeluarkan secara bersendirian.",
  "gp.cancel.partial.class":
    "Tempat kelas ialah tempahan tersendiri bagi setiap orang, jadi seorang kanak-kanak ditarik balik dengan membatalkan pendaftaran kanak-kanak itu mengikut terma pusat; pendaftaran adik-beradik kekal dan tempat yang dikosongkan diberikan kepada senarai menunggu.",
  "gp.cancel.reschedule.h": "Menjadual semula",
  "gp.cancel.reschedule.customers":
    "Pelanggan mengubah tarikh atau masa tempahan mereka sendiri sehingga {n} jam sebelum ia bermula. Dalam tempoh itu tiada masa baharu ditawarkan dan halaman menyatakan supaya menghubungi pusat.",
  "gp.cancel.reschedule.staff": "Kakitangan boleh menggunakan {change} pada mana-mana tempahan sehingga ia selesai.",
  "gp.cancel.reschedule.price":
    "Harga mengikut masa gelanggang. Tempahan yang belum dibayar dinilai semula pada kadar masa baharu. Tempahan yang telah dibayar mengekalkan apa yang dibayar: pelanggan tidak boleh memindahkannya ke tempat yang lebih mahal.",
  "gp.cancel.manual.h": "Membayar balik secara manual",
  "gp.cancel.manual.s1":
    "Buka {screen}, kemudian {online}. \"{owed}\" menyenaraikan setiap tempahan, penyertaan, keahlian atau tambah nilai yang dibayar dalam talian dan kini terhutang, dengan siapa yang perlu dibayar balik.",
  "gp.cancel.manual.stripe":
    "Melalui Stripe, bayar balik dengan satu klik. Ia diminta sekali, dengan kunci pusat sendiri, jadi klik dua kali membayar balik sekali sahaja.",
  "gp.cancel.manual.billplz":
    "Billplz tiada API bayaran balik: bayar balik dalam papan pemuka Billplz sendiri, kemudian tandakan ia telah dibayar balik di sini.",
  "gp.cancel.manual.log": "Setiap bayaran balik dimasukkan ke dalam log aktiviti dengan siapa yang membuatnya.",
  "gp.cancel.manual.pending":
    "Bayaran balik melalui Stripe yang jawapannya belum kembali kekal dikira sedang dalam perjalanan, dan diminta semula selepas sepuluh minit di bawah kunci yang sama: ia dibuat sekali sahaja.",
  "gp.cancel.manualDesk.h": "Bayaran balik wang yang dibayar dalam talian",
  "gp.cancel.manualDesk.text":
    "Apabila anda membatalkan tempahan yang dibayar dalam talian, apa yang terhutang dikembalikan pada bayaran, bukan daripada laci. Pengurus membayar baliknya. Jika pelanggan bertanya, beritahu mereka pusat akan membayar balik, dan tanya pengurus.",
  "gp.cancel.obligations.h": "Wang terhutang kembali",
  "gp.cancel.obligations.counter":
    "Bayaran kaunter yang terhutang kembali kekal disenaraikan di atas senarai hari itu di bawah \"{owed}\" sehingga orang yang dinamakan menyerahkan setiap satu. Tiada apa yang dilupakan apabila hari berakhir.",
  "gp.cancel.obligations.online":
    "Wang terhutang kembali pada bayaran dalam talian kekal di bawah \"{owed}\", perlu dibayar {n} hari selepas ia mula dilihat terhutang, sehingga ia dibayar balik.",
  "gp.cancel.obligations.onlineDesk":
    "Wang terhutang kembali pada bayaran dalam talian ialah tugas pengurus untuk dibayar balik, perlu dibayar {n} hari selepas ia mula dilihat terhutang.",
  "gp.cancel.obligations.count": "{n} bayaran balik dalam talian terhutang sekarang.",
  // ---- during operations
  "gp.during.checkin.h": "Mendaftar masuk pelanggan",
  "gp.during.checkin.s1":
    "Dalam {screen}, cari tempahan pada senarai hari itu dan gunakan lajur {attendance} untuk mendaftar masuk pelanggan (dan keluar semula, jika anda mahu).",
  "gp.during.checkin.s2": "Daftar masuk dibuka 60 minit sebelum tempahan bermula dan ditutup apabila ia tamat.",
  "gp.during.checkin.s3":
    "Pelanggan juga boleh mengimbas kod QR pada pengesahan mereka, halaman akaun mereka atau halaman carian tempahan: mengimbas mendaftar masuk tempahan mereka tanpa kakitangan.",
  "gp.during.checkin.s4":
    "Pada sesi untuk ahli sahaja, meja bertanya semula sama ada keahlian setiap orang meliputi tarikh sesi. Jika ada yang tidak, anda melihat amaran yang menamakan setiap orang dan sebabnya. Putuskan: benarkan mereka dengan catatan, atau biarkan dan batalkan atau kekalkan tempahan mengikut terma pusat.",
  "gp.during.checkin.s5":
    "Jika tempahan menamakan orang yang mengambil bahagian, lajur kehadiran juga menyenaraikan setiap orang: tandakan siapa yang tiba, siapa yang tidak, atau kosongkannya.",
  "gp.during.checkin.exclusive":
    "Daftar masuk dan tidak hadir tidak boleh kedua-duanya kekal: mendaftar masuk seseorang menghapuskan rekod tidak hadir untuk kedatangan lewat.",
  "gp.during.walkins.h": "Pelanggan tanpa tempahan",
  "gp.during.walkins.s1":
    "Buka {screen} dan ketik sel kosong untuk gelanggang dan masa yang pelanggan mahu. Pilih Tempah ini: helaian tempahan dibuka pada jadual dengan gelanggang, hari dan masa itu sudah dipilih. Untuk tempahan mingguan, beberapa gelanggang, tambahan, kod atau pas, tekan Borang tempahan penuh pada helaian itu: nama dan nombor yang anda taip dibawa bersama.",
  "gp.during.walkins.s2":
    "Taip nombor mereka dahulu: pelanggan yang sudah dikenali pusat pada nombor itu ditawarkan, bersama nota, kesalahan dan penepian pusat, untuk diisi dengan satu ketikan; jika tidak, taip nama mereka. Pelanggan tanpa tempahan ialah tempahan kaunter biasa, tertakluk kepada dasar yang sama seperti yang lain.",
  "gp.during.walkins.s3":
    "Tekan Tempah & sudah bayar dengan cara mereka membayar (tunai, QR, pindahan atau kad), atau Tempah, belum bayar: tempahan tetap sah dalam kedua-dua keadaan. Tandakan Daftar masuk sekarang untuk mendaftar masuk mereka sebaik sahaja ditempah. Tempahan baharu itu kemudian ditandakan di tempat anda menempahnya, pada senarai hari atau pada jadual, yang kekal pada pusat dan hari yang sama.",
  "gp.during.walkins.s4":
    "Kelas memegang waktunya: pelanggan tanpa tempahan yang diberitahu kelas sedang berlangsung diminta mendaftar dalam kelas itu sebaliknya.",
  "gp.during.hire.h": "Pengambilan dan pemulangan peralatan",
  "gp.during.hire.s1":
    "Buka tempahan dalam {screen}. Jika sumber disewa dengan deposit, penyerahan merekodkan deposit yang dipegang bagi tempahan itu dan mendaftar masuk pelanggan: itu satu tindakan di meja.",
  "gp.during.hire.s2":
    "Peralatan tidak boleh keluar lebih sejam sebelum slot miliknya. Anda boleh menukar jumlah deposit, termasuk mengetepikannya; rekod disimpan dalam kedua-dua keadaan kerana peralatan sudah keluar.",
  "gp.during.hire.s3":
    "Apabila ia dipulangkan, rekodkan keadaannya (baik, rosak, tidak dipulangkan), apa-apa yang ditahan daripada deposit, dan satu catatan. Tiada apa boleh ditahan yang tidak dipegang, dan apa-apa yang kurang daripada pemulangan bersih memerlukan catatan.",
  "gp.during.hire.s4":
    "Wang yang ditahan daripada deposit direkodkan sebagai jualan bagi setiap sebab yang anda berikan (kerosakan, kehilangan, disimpan melebihi masa tempahan), jadi nyatakan sebabnya.",
  "gp.during.hire.out": "Semasa peralatan keluar, tempahan tidak boleh dibatalkan atau dipindahkan, oleh kakitangan atau pelanggan.",
  "gp.during.classes.h": "Kehadiran kelas",
  "gp.during.classes.text":
    "Setiap pendaftaran ialah tempahan dengan kod sendiri, jadi anda mendaftar masuk orang, menandakan tidak hadir dan mengambil bayaran seperti mana-mana tempahan. Senarai peserta kelas menunjukkan status daftar masuk setiap peserta.",
  "gp.during.classes.s1": "Buka {screen} untuk melihat senarai peserta kelas.",
  "gp.during.coaching.h": "Pelajaran dan jurulatih",
  "gp.during.coaching.text":
    "Pelajaran ialah tempahan dengan jurulatih padanya: ia berada pada senarai hari itu bersama yang lain. Setiap jurulatih mempunyai halaman peribadi bagi pelajaran mereka sendiri.",
  "gp.during.coaching.manager": "Pengurus membuat pautan jadual jurulatih, dan boleh menggantikan atau menariknya balik.",
  "gp.during.coaching.desk":
    "Anda boleh memindahkan pelajaran hanya bersama jurulatihnya sendiri, ke masa jurulatih mengambil pelajaran dan kosong. Untuk menukar jurulatih, tanya pengurus.",
  "gp.during.noshows.h": "Tidak hadir",
  "gp.during.noshows.s1":
    "Selepas masa tempahan berlalu, tandakan tidak hadir daripada senarai hari itu dalam {screen}. Tanda itu boleh dibatalkan, dan tidak pernah terpakai pada tempahan yang dibatalkan.",
  "gp.during.noshows.s2": "Lencana amaran pada senarai hari itu mengira berapa kali nombor telefon itu tidak hadir sebelum ini.",
  "gp.during.noshows.s3":
    "Jika tempahan menamakan orang yang mengambil bahagian, tempahan hanya dikira tidak hadir apabila semua yang dinamakan tidak hadir dan tiada siapa mendaftar masuk.",
  "gp.during.noshows.strikes":
    "Pusat anda mengira tanda: tidak hadir ialah satu tanda terhadap nombor telefon, dan selepas {n} tanda dalam tempoh pusat nombor itu mesti membayar dalam talian untuk menempah.",
  "gp.during.noshows.noLimit": "Pusat anda tidak menetapkan had tanda, jadi tidak hadir tidak memberi kesan kepada tempahan kemudian.",
  "gp.during.requests.h": "Permintaan pelanggan",
  "gp.during.requests.s1": "Cari tempahan dalam {screen}: cari mengikut kod, nombor, e-mel atau nama.",
  "gp.during.requests.s2": "Untuk menukar hari atau masa, gunakan {change}. Bahagian tentang memindah dan membetulkan tempahan menyatakan apa yang kekal sama.",
  "gp.during.requests.s3": "Untuk membetulkan nama, nombor atau e-mel, gunakan {fix}.",
  "gp.during.requests.s4": "Untuk membatalkan, ikut bahagian pembatalan: anda melihat apa yang dibayar dan terma pusat dahulu.",
  "gp.during.outage.h": "Kemudahan tidak boleh digunakan",
  "gp.during.outage.s1": "Untuk beberapa jam, sekat gelanggang pada {screen} dengan satu sebab.",
  "gp.during.outage.s2":
    "Jika gelanggang luar terhenti kerana hujan, gunakan \"{rain}\" pada {screen}. Ia mula-mula menyenaraikan setiap tempahan dan kelas yang akan dibatalkan, kemudian membatalkannya, membayar balik setiap satu sebagai pembatalan pusat, memberitahu setiap pelanggan dan menyekat baki waktu itu.",
  "gp.during.outage.s3":
    "Untuk beberapa hari, atau sehingga diberitahu, gunakan \"{out}\" di bawah {screen}: ia menyenaraikan mana-mana tempahan yang menghalang dan berhenti sehingga anda memindahkannya atau memilih untuk membatalkannya.",
  "gp.during.outage.deskDays": "Untuk penutupan beberapa hari atau lebih lama, tanya pengurus.",
  "gp.during.outage.money":
    "Apabila pusat membatalkan, apa yang dibayar pelanggan dikembalikan: lihat apabila pusat membatalkan, di bawah pembatalan dan bayaran balik.",
  "gp.during.outage.manager": "Pelanggan melihat sebab yang anda berikan bagi tempoh tidak beroperasi pada halaman pusat.",
  // ---- end of day
  "gp.eod.cashup.h": "Tutup kira",
  "gp.eod.cashup.s1":
    "Buka {screen} dan pilih {cashup} untuk hari itu. Ia menyenaraikan setiap resit dan nota kredit daripada setiap sumber, dijumlahkan mengikut cara: diambil, dikembalikan dan di tangan.",
  "gp.eod.cashup.s2":
    "Kira laci berbanding dengannya, cara demi cara. Di bawah jumlah, setiap catatan disenaraikan mengikut urutan ia ditulis, dengan siapa yang mengambil atau memulangkan wang.",
  "gp.eod.cashup.deskSees": "Anda melihat apa yang anda ambil dan pulangkan sendiri, hari ini atau semalam (syif melepasi tengah malam).",
  "gp.eod.cashup.managerSees": "Anda melihat milik semua orang, atau seorang, pada mana-mana hari.",
  "gp.eod.cashup.s4": "{print} membuka helaian dengan ruang untuk siapa yang mengira dan siapa yang menyemak.",
  "gp.eod.cashup.tests":
    "Tempahan ujian sebelum pusat beroperasi ditunjukkan dalam blok tersendiri dan tidak ditambah ke dalam jumlah. Jika mana-mana daripadanya wang sebenar, kekalkan tempahan itu sebagai sebenar.",
  "gp.eod.unpaid.h": "Bayaran belum selesai",
  "gp.eod.unpaid.s1": "Dalam {screen}, tapis senarai hari itu kepada tempahan yang masih belum dibayar.",
  "gp.eod.unpaid.s2":
    "Tempahan yang belum dibayar kekal sehingga ia dibayar atau dibatalkan. Ambil bayaran dan tandakan caranya, atau batalkannya mengikut terma pusat.",
  "gp.eod.unpaid.s3": "Angka tertunggak hari itu ialah apa yang masih terhutang oleh tempahan yang disahkan.",
  "gp.eod.owedCounter.h": "Bayaran kaunter untuk diserahkan semula",
  "gp.eod.owedCounter.text":
    "Semak \"{owed}\" di atas senarai hari itu. Setiap bayaran kaunter yang masih ada ialah wang dalam laci yang terhutang kepada pelanggan. Selesaikan apabila mereka datang: serahkan semula mengikut cara ia dibayar, atau, bagi tempahan daripada akaun, berikan sebagai kredit tersimpan.",
  "gp.eod.owedCounter.desk":
    "Anda menyerahkan semula bayaran kaunter yang diambil hari ini. Yang daripada hari sebelumnya ialah tugas pengurus: tinggalkan untuk mereka.",
  "gp.eod.owedCounter.manager":
    "Bayaran kaunter daripada hari sebelumnya ialah tugas anda untuk diserahkan semula, dengan cara mana pun. Orang yang menyerahkannya direkodkan, jadi ia berada dalam bayaran keluar dan tutup kira hari itu atas namanya.",
  "gp.eod.owedOnline.h": "Bayaran balik dalam talian terhutang",
  "gp.eod.owedOnline.some": "{n} bayaran balik dalam talian terhutang sekarang.",
  "gp.eod.owedOnline.none": "Tiada bayaran balik dalam talian terhutang sekarang.",
  "gp.eod.owedOnline.s1":
    "Buka {screen}, kemudian \"{owed}\": bayar balik setiap satu, atau tandakan telah dibayar balik selepas membayar balik dalam papan pemuka get laluan sendiri.",
  "gp.eod.exceptions.h": "Pengecualian tempahan",
  "gp.eod.exceptions.s1":
    "Semak senarai hari itu dalam {screen} untuk pengecualian: tempahan yang masih belum dibayar, tempahan yang belum didaftar masuk, dan tidak hadir untuk ditandakan kerana masanya telah berlalu.",
  "gp.eod.exceptions.s2": "Lihat \"{attention}\" untuk pelanggan yang belum melihat perubahan yang dibuat pusat.",
  "gp.eod.exceptions.s3": "{print} jika anda mahu hari itu di atas kertas untuk fail.",
  "gp.eod.reports.h": "Laporan dan penyesuaian",
  "gp.eod.reports.s1": "Buka {screen} dan pilih tempoh.",
  "gp.eod.reports.s2":
    "Ditempah dan dikutip diasingkan, jadi jurang antara keduanya ialah nombor untuk dikejar. Dikutip dibahagikan mengikut cara bayaran, jadi laci dan akaun bank boleh diselaraskan pada akhir bulan.",
  "gp.eod.reports.s3":
    "Pembatalan ialah angka tersendiri, tidak dicampur ke dalam hasil; apa yang pusat simpan daripada pembatalan lewat ialah baris tersendiri dalam dikutip.",
  "gp.eod.reports.s4":
    "Tempahan ujian ditinggalkan daripada angka, tetapi tidak pernah disembunyikan: satu baris di bawah dikutip menyatakan berapa ujian berbayar dalam tempoh dan apa yang dibayar padanya.",
  "gp.eod.reports.note": "Laporan menyatakan apa yang pusat telah ambil dan terhutang. Membayar sesiapa daripadanya berlaku di luar MySenam.",
  // ---- manager responsibilities
  "gp.manager.prices.h": "Harga dan waktu operasi",
  "gp.manager.prices.s1":
    "Buka {screen} untuk menetapkan kadar setiap sumber (bukan puncak, puncak dan ahli) dan {rules}nya: bila tempahan bermula, berapa lama ia berjalan, penampan dan notis.",
  "gp.manager.prices.s3": "Waktu operasi, waktu hari bekerja dan hari tutup berada di bawah {screen}.",
  "gp.manager.prices.s4":
    "Untuk menukar waktu operasi dari tarikh kemudian, gunakan \"{hours}\". Ia ditolak selagi tempahan yang disahkan akan jatuh di luar waktu baharu, dan penolakan menyenaraikan setiap satu untuk anda pindahkan atau batalkan.",
  "gp.manager.staff.h": "Kakitangan dan kebenaran",
  "gp.manager.staff.s1":
    "Buka {screen}, kemudian \"{staff}\", untuk menambah kakitangan dan memilih pengurus atau kaunter hadapan. Biarkan kata laluan kosong untuk e-mel jemputan supaya mereka memilih sendiri.",
  "gp.manager.staff.s2": "Jemputan yang belum diterima disenaraikan di tempat yang sama, dan boleh ditarik balik.",
  "gp.manager.staff.s3":
    "Kaunter hadapan boleh menjalankan hari itu tetapi tidak menyediakan pusat atau membayar balik bayaran kaunter hari sebelumnya. Berikan peranan yang sesuai dengan tugas.",
  "gp.manager.staff.who":
    "Pemilik, pengurus perniagaan, atau pengurus cawangan untuk kaunter hadapan sendiri boleh menambah kakitangan. Kakitangan cawangan hanya melihat cawangan mereka sendiri.",
  "gp.manager.commerce.h": "Promosi, pas dan konsesi",
  "gp.manager.commerce.void":
    "Membatalkan keahlian, pas, kod promo, baucar hadiah atau jualan kaunter mengembalikan apa yang dibayar, jadi ia tugas pengurus. Kaunter hadapan menjual daripada senarai pusat dan tidak boleh membatalkan.",
  "gp.manager.memberships.h": "Perubahan keahlian",
  "gp.manager.memberships.s1": "Pelan disediakan di bawah {screen}: berapa kos pelan, berapa bulan ia berjalan dan apa yang diliputinya.",
  "gp.manager.memberships.s2": "Anda boleh melanjutkan keahlian. Kaunter hadapan menjual keahlian daripada pelan pusat tetapi tidak boleh melanjutkannya.",
  "gp.manager.memberships.s3":
    "Anda boleh menggantung keahlian dan mengaktifkannya semula. Menggantung mengambil balik apa yang dibayar mulai hari itu, jadi ia tugas pengurus; meja membaca sejarahnya.",
  "gp.manager.memberships.s4": "Anda boleh membetulkan seseorang yang dimasukkan salah pada keahlian, dengan sebab yang disimpan.",
  "gp.manager.overrides.h": "Pengecualian",
  "gp.manager.overrides.what":
    "Pusat boleh membenarkan pengurusnya, dan hanya pengurusnya, melepasi beberapa sekatan operasi bagi satu tempahan di kaunter. Setiap satu dimatikan sehingga pengurus menghidupkannya.",
  "gp.manager.overrides.s1": "Buka {screen}, kemudian \"{overrides}\", untuk memilih dasar pusat yang boleh dilepasi pengurusnya.",
  "gp.manager.overrides.s2":
    "Di kaunter, apabila tempahan ditolak oleh salah satunya, anda ditawarkan pengecualian bagi tempahan itu. Berikan sebab antara 5 hingga 300 aksara.",
  "gp.manager.overrides.s3": "Pengecualian direkodkan bersama tempahan, dan dalam log aktiviti, dengan siapa yang membuatnya dan mengapa.",
  "gp.manager.overrides.s4": "Kaunter hadapan ditunjukkan \"tanya pengurus\" dan tidak boleh mengecualikan.",
  "gp.manager.overrides.never":
    "Tidak boleh dikecualikan, apa pun yang dibenarkan pusat: nombor yang disekat, had tempahan belum bayar, untuk siapa pusat khas ahli atau persendirian, pusat dibuka dan tetingkap tempahan, waiver, serta kapasiti dan ketersediaan.",
  "gp.manager.overrides.rules":
    "Anda juga boleh menempah, memindah atau menjadual semula di luar peraturan tempahan gelanggang (pelajaran 50 minit pada gelanggang yang dijual mengikut jam). Tempahan ditandakan sebagai pengecualian dan log merekodkan peraturan yang dilepasi. Tiada sesiapa boleh menempah di atas tempahan lain, sekatan, kelas, gangguan atau penampan.",
  "gp.manager.incidents.h": "Insiden",
  "gp.manager.incidents.s1": "Gelanggang tidak beroperasi selama beberapa hari atau sehingga diberitahu: \"{out}\" di bawah {screen}.",
  "gp.manager.incidents.s2": "Hari tutup: di bawah {screen}. Menutup satu hari membatalkan apa yang ditempah padanya, sebagai pembatalan oleh pusat sendiri.",
  "gp.manager.incidents.s3":
    "Nombor yang sentiasa menyebabkan masalah boleh disekat. Mengeluarkan nombor daripada senarai sekatan ialah tugas pengurus, dan menanyakan sebab.",
  "gp.manager.incidents.s4": "Notis meletakkan mesej pada halaman pusat untuk pelanggan.",
  "gp.manager.incidents.s5": "Log aktiviti kakitangan merekodkan siapa mengubah apa dan bila.",
  "gp.manager.incidents.money":
    "Apabila pusat membatalkan, apa yang dibayar dikembalikan: wang dalam talian melalui get laluan atau terhutang untuk anda bayar balik, dan wang kaunter terhutang kembali di kaunter sehingga seseorang menyerahkannya.",
  "gp.manager.finance.h": "Pelaporan kewangan",
  "gp.manager.finance.s1": "{screen} menunjukkan kutipan, tempahan dan pelanggan bagi sesuatu tempoh, berdasarkan hari slot dimainkan, bukan hari ia ditempah.",
  "gp.manager.finance.s2": "Buka {cashup} di bawah {screen} untuk melihat laci semua orang bagi mana-mana hari, atau seorang.",
  "gp.manager.finance.s3": "Eksport memberikan hamparan bagi tempoh itu: tempahan, bayaran dalam talian, jurnal jualan dan ringkasan jualan.",
  "gp.manager.finance.s4": "Log aktiviti kakitangan ialah jejak audit apa yang kakitangan ubah.",
  "gp.manager.finance.einvoice": "E-invois dihidupkan untuk pusat ini: skrinnya menunjukkan apa yang telah dihantar dan apa yang perlu disemak.",
  "gp.manager.finance.coaches":
    "Bagi latihan jurulatih, laporan menyenaraikan pelajaran setiap jurulatih yang diteruskan dan yuran mereka; membayar jurulatih berlaku di luar MySenam.",
  "gp.manager.finance.deductionReviewed":
    "Wang yang ditahan daripada deposit sewaan direkodkan dengan layanan cukai sementara, dan semakan penasihat anda terhadapnya direkodkan.",
  "gp.manager.finance.deductionNot":
    "Wang yang ditahan daripada deposit sewaan direkodkan dengan layanan cukai sementara. Semakan penasihat anda terhadapnya belum direkodkan: minta mereka menyemaknya.",
  "gp.manager.finance.tax":
    "Apa-apa layanan cukai yang dicadangkan MySenam ialah titik permulaan sementara. Sama ada sesuatu mesti diinvois atau dicukai adalah untuk anda dan akauntan anda.",
  "gp.manager.test.h": "Tempahan ujian",
  "gp.manager.future.h": "Perubahan masa depan",
  "gp.manager.future.safe":
    "Sebelum mengubah sesuatu yang telah ditempah orang, ingat apa yang dilindungi: menukar peraturan tempahan tidak memindahkan apa-apa yang telah ditempah, tempahan mengekalkan penampan dan harga ketika ia dibuat, waktu dari tarikh tertentu ditolak selagi tempahan akan jatuh di luarnya, dan kapasiti sumber tidak boleh kurang daripada tempat yang telah ditempah.",
  "gp.manager.future.s1": "Untuk menyelesaikan apa yang masih perlu disediakan, buka paparan penyediaan.",
  "gp.manager.future.s2":
    "Untuk melihat apa lagi yang MySenam boleh lakukan untuk pusat anda, buka Terokai. Tambah program atau aktiviti apabila anda mahu; tiada apa dipaksakan kepada anda.",
  "gp.manager.future.s3": "Pengurus perniagaan boleh menambah cawangan lain, dan boleh memulakannya daripada penyediaan cawangan sedia ada.",
  // ---- specialised workflows
  "gp.spec.coaching.h": "Latihan jurulatih",
  "gp.spec.coaching.text":
    "Pelajaran ialah tempahan: peraturan pusat, tanda, penahanan, kredit, resit, pembatalan, bayaran balik dan laporan semuanya terpakai, dan waktu serta cuti jurulatih sendiri menentukan masa yang ditawarkan kepada pelanggan.",
  "gp.spec.coaching.fee": "Yuran jurulatih ditambah kepada harga pelajaran dan menjadi baris tersendiri pada resit.",
  "gp.spec.coaching.s1":
    "Jurulatih disenaraikan di bawah {screen}, kemudian \"{coaches}\": nama, sukan yang mereka latih, yuran sejam, dan hari serta waktu mereka mengambil pelajaran.",
  "gp.spec.coaching.s2": "Siapa yang memilih jurulatih ialah satu tetapan di situ: pelanggan memilih (lalai), atau pusat menetapkan seorang yang kosong.",
  "gp.spec.coaching.s3":
    "Buat pautan jadual untuk setiap jurulatih: halaman peribadi bagi pelajaran mereka sendiri untuk 30 hari akan datang, dan suapan kalendar untuk telefon mereka. Ia ditunjukkan kepada anda sekali, apabila dibuat; gantikan atau tarik balik pada bila-bila masa. Ia luput setahun selepas dibuat.",
  "gp.spec.coaching.s4": "Buka {screen} untuk pelajaran setiap jurulatih yang diteruskan dan yuran padanya, bagi sesuatu tempoh.",
  "gp.spec.coaching.desk":
    "Anda menerima tempahan pelajaran seperti tempahan lain. Jurulatih mana yang mengajar diputuskan semasa ia ditempah, dan pelajaran berpindah hanya bersama jurulatihnya sendiri.",
  "gp.spec.coaching.noHours":
    "{n} jurulatih anda tidak mempunyai waktu mingguan ditetapkan. Pelanggan hanya ditawarkan masa apabila jurulatih bekerja, jadi tiada siapa boleh menempah pelajaran dengan mereka lagi.",
  "gp.spec.classes.h": "Kelas",
  "gp.spec.classes.text":
    "Kelas ialah sesi yang dikendalikan pengajar pada kemudahan berkongsi. Semasa ia berjalan, masa itu ditempah: ia hilang daripada tempahan umum, dan pelanggan tanpa tempahan diminta mendaftar. Kelas boleh berulang setiap minggu untuk satu penggal sehingga 12 minggu. Membatalkan kelas melepaskan setiap pendaftaran dan membayar balik sebagai pembatalan pusat.",
  "gp.spec.classes.m1": "Sediakan kelas di bawah {screen}: tempat, harga setiap orang dan minggunya.",
  "gp.spec.classes.m2": "Ubah tempat atau harga kelas selepas ia disediakan. Itu tugas pengurus.",
  "gp.spec.classes.m3": "Batalkan kelas. Itu tugas pengurus, kerana ia membayar balik setiap pendaftaran.",
  "gp.spec.classes.d1": "Buka {screen} untuk melihat senarai peserta setiap kelas dan mendaftar orang.",
  "gp.spec.classes.d2":
    "Daftar masuk orang, tandakan tidak hadir dan ambil bayaran seperti mana-mana tempahan. Untuk menukar atau membatalkan kelas, tanya pengurus.",
  "gp.spec.classes.enrol":
    "Orang dewasa mendaftarkan diri sendiri, orang yang mereka uruskan, atau kedua-duanya. Di kaunter anda mendaftarkan kanak-kanak yang dikenali pusat dengan penjaga pada nombor yang diberikan. Setiap orang mendapat tempat dan pendaftaran sendiri, pada harga kelas, jadi setiap orang didaftar masuk, dibatalkan dan dibayar balik sebagai diri mereka sendiri.",
  "gp.spec.tournaments.h": "Kejohanan",
  "gp.spec.tournaments.text":
    "Pengurus pusat menyediakan kejohanan, membetulkannya, menyingkirkan dan menyelesaikan masalah. Kaunter hadapan memasukkan keputusan, mendaftar masuk peserta dan memasukkan pemain di kaunter; pegawai boleh memasukkan keputusan melalui pautan peribadi untuk satu kejohanan.",
  "gp.spec.tournaments.s1": "Sediakan satu di bawah {screen}: siapa boleh menyertai, penyertaan dan yuran, dan masa gelanggang yang dipegangnya.",
  "gp.spec.tournaments.s2":
    "Jalankan dari halamannya sendiri: undian (kalah mati dengan undian saguhati jika anda memilihnya, kumpulan, round robin, kalah mati dua kali atau saringan), jadual dan keputusan.",
  "gp.spec.tournaments.s3":
    "Selesaikan apa yang dibiarkan salah oleh pembetulan selepas kalah mati bermula: biarkan atau main semula. Dalam kalah mati dua kali atau undian saguhati, satu pembetulan boleh menyalahkan dua laluan, dan keduanya dimainkan semula bersama. Itu tugas pengurus.",
  "gp.spec.tournaments.s4": "Memindahkan perlawanan, membetulkan keputusan lewat dan menyingkirkan peserta ialah tugas pengurus, bukan meja.",
  "gp.spec.tournaments.s5":
    "Pada hari kejohanan, papan Sekarang dan seterusnya pada halaman kejohanan menunjukkan setiap gelanggang, apa yang seterusnya dan siapa yang menunggu. Peserta yang perlawanannya seterusnya dimaklumkan; anda memanggil perlawanan ke gelanggangnya selepas pemain didaftarkan masuk dan sudah berehat, dan memutuskan apa yang berlaku apabila tiada sesiapa hadir. Pegawai boleh memanggil perlawanan di tempat ia diadakan. Meja hadapan mendaftarkan pemain masuk dan memasukkan keputusan.",
  "gp.spec.tournaments.s6":
    "Acara Swiss memasangkan satu pusingan pada satu masa, sebaik sahaja setiap perlawanan pusingan sebelumnya diputuskan; halaman menyatakan sebab setiap pasangan dibuat. Keputusan yang dibetulkan selepas pusingan kemudian dipasangkan disemak dahulu: kekalkan pasangan (hanya kedudukan berubah) atau pasangkan semula pusingan seterusnya, yang hanya mungkin selagi pusingan itu belum mempunyai keputusan. Jika satu pusingan tidak dapat dipasangkan, atau pemain tidak hadir, tutup pusingan atau tamatkan acara selepas pusingan terakhir yang dipasangkan. Pasangan dipercepat, dipilih sebelum cabutan, memasangkan separuh terbaik susunan awal dengan satu mata maya dalam pusingan awal (ia bukan keputusan). Susunan pemutus seri dipilih pada skrin pemutus seri dan dikunci sebaik sahaja pusingan 1 dipasangkan; pengurus boleh mengubahnya dengan sebab selepas melihat jadual. Acara panjat berkira boleh dimainkan dalam pusingan Swiss, setiap satu dikumpulkan daripada kedudukan: pembetulan menandakan pusingan kemudian untuk disemak dan tidak pernah memindahkan sesiapa.",
  "gp.spec.tournaments.calloff": "Membatalkan kejohanan membayar balik setiap penyertaan.",
  "gp.spec.tournaments.counted":
    "Pertandingan bouldering atau panjat ialah acara prestasi yang disusun mengikut kiraan: pilih templat bouldering atau panjat, kemudian hakim menandakan zon dan top setiap bouldering, atau pegangan tertinggi satu laluan, pada telefon. Ia tidak pernah dinilai, dan separuh akhir belum dibina.",
  "gp.spec.leagues.h": "Liga",
  "gp.spec.leagues.text":
    "Pengurus menyediakan liga, menjalankan musimnya dan menghentikannya. Kaunter hadapan mengendalikan pemain, bayaran dan keputusan; pemain mengendalikan perlawanan liga mereka sendiri.",
  "gp.spec.leagues.s1": "Sediakan liga di bawah {screen}.",
  "gp.spec.leagues.s2": "Jalankan musimnya dari halamannya sendiri, dan hentikannya di situ jika ia perlu ditamatkan.",
  "gp.spec.desk.h": "Kejohanan dan liga",
  "gp.spec.desk.t": "Dalam {screen}, masukkan keputusan, daftar masuk peserta, dan masukkan pemain di kaunter.",
  "gp.spec.desk.l": "Dalam {screen}, kendalikan pemain, bayaran dan keputusan.",
  "gp.spec.desk.rest": "Apa-apa lagi tentang kejohanan atau liga ialah tugas pengurus: tanya seorang.",
  "gp.spec.open.h": "Permainan terbuka",
  "gp.spec.open.text":
    "Pemain yang telah menempah gelanggang boleh membuka permainan padanya. Pemain lain memerlukan akaun untuk menyertai, dijemput atau dicadangkan. Tuan rumah memutuskan siapa yang menyertai.",
  "gp.spec.open.money":
    "Menyertai permainan tidak menempah gelanggang dan tidak memindahkan wang dengan sendirinya: bahagian pemain dibayar kepada pusat, untuk tempahan itu.",
  "gp.spec.open.staff": "Kakitangan melihat bahagian yang perlu dibayar pada tempahan, dan boleh memindahkan tempahan ke gelanggang lain.",
  "gp.spec.family.h": "Keahlian keluarga",
  "gp.spec.family.text":
    "{n} pelan anda ialah pelan keluarga. Keahlian keluarga menamakan orang yang diliputinya, dan tempat setiap orang diperiksa untuk tarikh sesi, bukan hari ini.",
  "gp.spec.family.manager": "Untuk membetulkan seseorang yang dimasukkan salah pada keahlian, dengan sebab, buka {screen}.",
  "gp.spec.family.desk": "Di meja, semak siapa yang dinamakan pada keahlian sebelum anda membenarkan seseorang di bawahnya.",
  "gp.spec.guardians.h": "Penjaga dan kelulusan",
  "gp.spec.guardians.deciding":
    "Memutuskan permohonan juga tugas meja, seperti kelulusan, dalam had yang ditetapkan pusat bagi setiap aktiviti (kad tentang mengendalikan permintaan kelulusan menyatakan apa).",
  "gp.spec.unstaffed.h": "Akses tanpa kakitangan",
  "gp.spec.accounts.h": "Akaun syarikat dan sekolah",
  "gp.spec.accounts.text":
    "{n} akaun syarikat atau sekolah dibuka. Orang yang menempah bukan orang yang membayar: tempahan kekal belum dibayar pada akaun, dan akaun diinvois setiap bulan.",
  "gp.spec.accounts.manager":
    "Buka {screen} untuk membuka akaun, menyenaraikan siapa boleh menempah padanya, menginvoisnya dan menandakan invois dibayar. Membuka akaun memberikan kredit, jadi ia tugas pengurus.",
  "gp.spec.accounts.desk":
    "Anda boleh meletakkan tempahan belum dibayar pada akaun daripada senarai hari itu, dan mengambil bayaran akaun. Membuka akaun ialah tugas pengurus.",
  "gp.spec.branches.h": "Beberapa cawangan",
  "gp.spec.branches.text": "Perniagaan anda mempunyai {n} cawangan. Setiap cawangan mempunyai tetapan, panduan dan kakitangan sendiri.",
  "gp.spec.branches.copied":
    "Cawangan ini dimulakan daripada penyediaan cawangan lain. Akaun bayaran, kakitangan, jurulatih dan tempahan ujiannya tidak disalin, dan tiada pelanggan, wang atau rahsia disalin.",
  "gp.spec.branches.scope":
    "Pengurus cawangan hanya melihat cawangan mereka sendiri; pengurus perniagaan melihat setiap cawangan perniagaan mereka, dan hanya milik mereka.",
  "gp.spec.branches.add": "Untuk menambah cawangan, buka {screen}.",
  // ---- the coach's guide
  "gp.coach.start.h": "Halaman peribadi anda",
  "gp.coach.start.text":
    "Anda bekerja daripada pautan peribadi yang diberikan pusat. Ia menunjukkan pelajaran anda sendiri untuk 30 hari akan datang, dan membolehkan anda menetapkan waktu dan cuti anda sendiri.",
  "gp.coach.start.lessons": "Anda mempunyai {n} pelajaran dalam 30 hari akan datang.",
  "gp.coach.start.hoursSet": "Anda telah menetapkan waktu anda mengambil pelajaran.",
  "gp.coach.start.hoursNone": "Anda belum menetapkan waktu anda mengambil pelajaran, jadi tiada siapa boleh menempah anda.",
  "gp.coach.start.private": "Halaman ini menunjukkan nama dan nombor pelajar anda. Ia untuk anda seorang: jangan kongsi pautan.",
  "gp.coach.start.link":
    "Pautan berfungsi selama setahun sejak pusat membuatnya. Pusat boleh menggantikannya dengan yang baharu atau menariknya balik serta-merta. Jika ia tersebar, minta pusat untuk yang baharu.",
  "gp.coach.schedule.h": "Pelajaran anda",
  "gp.coach.schedule.s1": "Buka pautan anda untuk melihat pelajaran anda hari demi hari untuk 30 hari akan datang: masa, gelanggang dan pelajar.",
  "gp.coach.schedule.s2":
    "Setiap pelajaran menunjukkan nombor orang yang menempahnya, dilabel sebagai nombor mereka, supaya anda boleh menghubungi mereka; dan, jika orang lain menempahnya untuk pelajar, siapa orang itu dan hubungan mereka, seperti yang diisytiharkan.",
  "gp.coach.schedule.s3":
    "Tambah suapan kalendar ke kalendar telefon anda supaya pelajaran ada di situ tanpa membuka halaman. Alamatnya tersendiri: ia menunjukkan pelajaran anda dan tidak membuka apa-apa lagi, dan pautan baharu daripada pusat memberi alamat baharu.",
  "gp.coach.schedule.s4":
    "Jika pusat mempunyai alamat e-mel anda, anda dihantar e-mel apabila pelajaran ditempah dengan anda, apabila satu dibatalkan, dan apabila satu dipindahkan atau diserahkan kepada jurulatih lain, dalam bahasa anda.",
  "gp.coach.schedule.changes":
    "Pusat memindahkan pelajaran, atau memberikannya kepada jurulatih lain: anda tidak boleh mengubah pelajaran sendiri. Tanya pusat.",
  "gp.coach.hours.h": "Waktu dan cuti anda",
  "gp.coach.hours.s1": "Pada halaman anda, tetapkan waktu anda mengambil pelajaran setiap minggu: beberapa tempoh sehari, hingga minit.",
  "gp.coach.hours.s2": "Tambah cuti: sehari atau beberapa hari, sehingga setahun ke hadapan. Tiada sesiapa boleh menempah pelajaran dengan anda semasa cuti.",
  "gp.coach.hours.s3": "Setiap perubahan yang anda buat ditulis ke log aktiviti pusat atas nama anda, supaya pusat boleh melihat siapa yang menukar waktu.",
  "gp.coach.hours.timeOff": "Anda mempunyai {n} cuti yang telah ditetapkan yang masih akan datang.",
  "gp.coach.hours.booked":
    "Pelajaran yang telah ditempah dalam masa yang kemudian anda ambil cuti kekal, dan anda diberitahu berapa banyak. Minta pusat memindahkannya.",
  "gp.coach.language.h": "Bahasa anda",
  "gp.coach.language.text":
    "Anda boleh memilih bahasa halaman anda, kalendarnya dan e-mel anda, pada halaman anda. Jika anda belum memilih, ia menggunakan bahasa pertama yang ditawarkan laman ini kepada kakitangan. Pusat juga boleh menetapkannya di sebelah alamat e-mel anda.",
  "gp.coach.privacy.h": "Apa yang anda boleh lihat, dan apa yang tidak",
  "gp.coach.privacy.sees":
    "Anda melihat orang yang mengambil bahagian dalam pelajaran anda sendiri, siapa yang menempah setiap satu jika orang lain yang menempah (nama pertama mereka, dan ibu bapa atau penjaga seperti yang diisytiharkan), sama ada pelajar berumur bawah 18 tahun mengikut tahun lahir yang diisytiharkan (tidak pernah disahkan), dan nombor sesiapa yang menempah, supaya anda boleh menghubungi mereka. Anda tidak pernah melihat kod tempahan.",
  "gp.coach.privacy.notSees":
    "Anda tidak melihat pelajar jurulatih lain, kanak-kanak lain di pusat, rekod lain penjaga atau apa-apa di pusat lain. Pusat tidak menyimpan butiran perubatan untuk jurulatih; satu-satunya butiran kecemasan yang anda lihat ialah orang untuk dihubungi di bawah, pada hari itu.",
  "gp.coach.privacy.emergency":
    "Pada hari sesi, sehingga sesi tamat, daftar kehadirannya menunjukkan orang untuk dihubungi ketika kecemasan yang diberikan oleh penjaga kanak-kanak, jika ada: nama, hubungan dan nombor untuk dihubungi. Tiada butiran perubatan: keluarga akan memaklumkan sebarang keperluan perubatan terus kepada anda.",
  "gp.coach.privacy.reviews":
    "Jika pusat telah menamakan anda untuk menyemak permohonan bagi sesuatu aktiviti, anda melakukannya setelah log masuk ke akaun MySenam anda sendiri, bukan pada pautan ini.",
  // ---- quick reference cards
  "gp.quick.create.h": "Cipta tempahan",
  "gp.quick.create.s1": "Buka {screen} dan pilih {newBooking}.",
  "gp.quick.create.s2": "Pilih gelanggang, hari dan masa; atau ketik sel kosong pada jadual gelanggang dan pilih untuk menempahnya.",
  "gp.quick.create.s3": "Taip nama dan nombor pelanggan.",
  "gp.quick.create.s4": "Jika pelanggan membayar sekarang, ambil bayaran dan nyatakan caranya; jika tidak tempahan kekal belum dibayar.",
  "gp.quick.create.s5": "Sahkan. Jika ditolak, mesej menyatakan sebabnya dan apa yang boleh anda lakukan.",
  "gp.quick.cancel.h": "Kendalikan pembatalan",
  "gp.quick.cancel.s1": "Buka {screen} dan cari tempahan: cari mengikut kod, nombor, e-mel atau nama.",
  "gp.quick.cancel.s2": "Buka {actions}nya dan pilih Batal.",
  "gp.quick.cancel.s3": "Baca apa yang dibayar dan terma pusat, kemudian pilih cara ia diselesaikan.",
  "gp.quick.cancel.s4": "Sahkan. Pelanggan diberitahu.",
  "gp.quick.cancel.s5": "Jika wang dikembalikan daripada laci, serahkannya; ia ditulis sebagai diserahkan semula, dengan nama anda.",
  "gp.quick.pay.h": "Kutip bayaran",
  "gp.quick.pay.s1": "Buka {screen} dan cari tempahan pada senarai hari itu.",
  "gp.quick.pay.s2": "Tandakan ia dibayar dan pilih cara dengan satu ketikan: tunai, QR atau e-dompet, pindahan bank atau terminal kad.",
  "gp.quick.pay.s3": "Bagi siri mingguan, selesaikan setiap sesi belum dibayar sekali gus.",
  "gp.quick.pay.s4": "Resit disimpan di bawah {screen}, di mana anda boleh mencetak semulanya.",
  "gp.quick.unpaid.h": "Selesaikan tempahan belum dibayar",
  "gp.quick.unpaid.s1": "Buka {screen} dan tapis senarai hari itu kepada tempahan yang masih belum dibayar.",
  "gp.quick.unpaid.s2": "Jika pelanggan boleh membayar sekarang, ambil bayaran dan tandakan caranya.",
  "gp.quick.unpaid.online": "Pelanggan juga boleh membayar dalam talian daripada halaman tempahan mereka.",
  "gp.quick.unpaid.s3":
    "Jika mereka tidak mahu membayar, batalkannya mengikut terma pusat. Pembatalan lewat bagi tempahan yang tidak dibayar sesiapa dikira satu tanda jika pusat mengira tanda.",
  "gp.quick.unpaid.hold":
    "Tempahan yang dibuat dalam talian dilepaskan sendiri jika tidak dibayar tepat pada masanya, jadi hanya tempahan yang anda buat, atau yang telah dibayar, memerlukan perhatian anda.",
  "gp.quick.checkin.h": "Daftar masuk pelanggan",
  "gp.quick.checkin.s1": "Buka {screen} dan cari tempahan pada senarai hari itu.",
  "gp.quick.checkin.s2": "Gunakan lajur {attendance} untuk mendaftar masuk mereka.",
  "gp.quick.checkin.s3": "Jika amaran menamakan seseorang yang keahliannya tidak meliputi sesi, putuskan sama ada hendak membenarkan mereka, dengan catatan.",
  "gp.quick.checkin.s4": "Jika mereka tidak pernah datang, tandakan tidak hadir selepas masa berlalu.",
  "gp.quick.outage.h": "Tindak balas terhadap gangguan",
  "gp.quick.outage.s1": "Untuk beberapa jam, sekat gelanggang pada {screen} dengan satu sebab.",
  "gp.quick.outage.s2":
    "Jika kerana cuaca, gunakan \"{rain}\" pada skrin yang sama: ia menyenaraikan apa yang akan dibatalkan, kemudian membatalkan, membayar balik dan memberitahu setiap pelanggan.",
  "gp.quick.outage.s3": "Untuk beberapa hari, atau sehingga diberitahu, gunakan \"{out}\" di bawah {screen}.",
  "gp.quick.outage.deskDays": "Untuk beberapa hari, atau sehingga diberitahu, tanya pengurus.",
  "gp.quick.outage.s4": "Pelanggan diberitahu, dan apa yang mereka bayar dikembalikan sebagai pembatalan pusat.",
  "gp.quick.invite.h": "Jemput kakitangan",
  "gp.quick.invite.s1": "Buka {screen}, kemudian \"{staff}\".",
  "gp.quick.invite.s2": "Masukkan nama dan e-mel mereka, dan pilih pengurus atau kaunter hadapan.",
  "gp.quick.invite.s3":
    "Biarkan kata laluan kosong: mereka dihantar jemputan melalui e-mel untuk memilih sendiri, dan akaun berfungsi setelah mereka berbuat demikian.",
  "gp.quick.invite.s4": "Sehingga mereka menerima, jemputan disenaraikan bersama yang belum diterima, dan anda boleh menariknya balik.",
  "gp.quick.approval.h": "Kendalikan permintaan kelulusan",
  "gp.quick.approval.s1": "Permohonan yang menunggu pusat disenaraikan di bahagian atas {screen}. Buka satu.",
  "gp.quick.approval.s2": "Baca apa yang dijawab pemohon, dan semakan yang diminta pusat: pengisytiharan, dokumen, taklimat video atau taklimat bersemuka.",
  "gp.quick.approval.managerS3":
    "Putuskan: minta lebih banyak, tolak, atau luluskan. Meluluskan penilaian keselamatan ialah tugas anda atau orang yang anda namakan untuk aktiviti itu; semakan pentadbiran juga tugas kaunter hadapan.",
  "gp.quick.approval.deskS3":
    "Anda boleh meminta lebih banyak, merekodkan semakan pentadbiran, atau menolak. Meluluskan penilaian keselamatan, dan merekodkan langkah bersemuka, adalah untuk pengurus atau orang yang dinamakan pengurus bagi aktiviti itu: jika bukan anda, serahkan kepada pengurus.",
  "gp.quick.approval.s4": "Keputusan disimpan bersama permohonan, dengan siapa yang membuatnya.",
  "gp.quick.approval.declared":
    "Permohonan kanak-kanak membawa pengisytiharan ibu bapa atau penjaga bahawa mereka bersetuju. Ia direkodkan sebagaimana diisytiharkan, tidak pernah disahkan, dan tiada dokumen pengenalan diminta.",
  // ---- topics: explanations written once (buildTopic)
  "gp.t.buffers.title": "Penampan tempahan",
  "gp.t.buffers.what":
    "Penampan mengekalkan masa kosong di sekitar tempahan, supaya gelanggang boleh dikemas, disediakan atau dibiarkan kosong antara pemain. Tiada sesiapa boleh menempah ke dalam penampan, termasuk pengurus; pelanggan hanya melihat masa itu sebagai telah diambil.",
  "gp.t.buffers.kinds":
    "Ada dua jenis. Jurang minimum ialah masa yang dikekalkan kosong antara tempahan yang dikongsi jiran: apabila dua bertemu, jurang yang lebih besar diperlukan. Persediaan dan pembersihan ialah kerja yang memerlukan gelanggang, dan ia bertambah: sepuluh minit pembersihan selepas satu tempahan dan sepuluh minit persediaan sebelum yang seterusnya menjadi dua puluh.",
  "gp.t.buffers.have": "{n} daripada {total} sumber anda mempunyai penampan ditetapkan.",
  "gp.t.buffers.none": "Tiada penampan ditetapkan, jadi tempahan boleh bersambung terus.",
  "gp.t.buffers.notCharged": "Penampan tidak dicaj. Tempahan mengekalkan penampan semasa ia dibuat apabila peraturan kemudian berubah.",
  "gp.t.buffers.change": "Untuk menukar penampan, buka peraturan tempahan untuk gelanggang itu.",
  "gp.t.buffers.deskNote": "Jadual kakitangan menunjukkan apa yang dikekalkan kosong oleh setiap tempahan, dan untuk apa. Pengurus menukar peraturan.",
  "gp.t.shared.title": "Kemudahan berkongsi dan berkait",
  "gp.t.shared.shared":
    "Kemudahan berkongsi (lantai gim, kolam renang, studio) menerima seramai tempatnya pada masa yang sama. Tempahan mengambil tempat yang dinyatakan diperlukan, dan pelanggan melihat tempat tinggal dan bukannya harga dalam setiap sel.",
  "gp.t.shared.linked":
    "Gelanggang yang berkongsi lantai dikaitkan: menempah gelanggang besar mengambil semua gelanggang kecil di bawahnya, dan menempah mana-mana gelanggang kecil mengambil yang besar. Pelanggan dan kakitangan melihat gelanggang lain sebagai telah ditempah.",
  "gp.t.shared.f.shared": "Sumber berkongsi",
  "gp.t.shared.v.shared": "{n} sumber anda menerima lebih daripada satu tempahan pada satu masa.",
  "gp.t.shared.f.linked": "Gelanggang berkait",
  "gp.t.shared.v.linked": "{n} sumber anda mengambil, atau diambil oleh, yang lain apabila ditempah.",
  "gp.t.shared.f.none": "Sumber anda",
  "gp.t.shared.v.none": "Setiap satu ditempah sendiri: tiada yang berkongsi atau berkait.",
  "gp.t.shared.out": "Sekatan, gelanggang kejohanan atau gelanggang tidak beroperasi menutup gelanggang yang berkongsi lantai dengannya juga.",
  "gp.t.shared.change": "Untuk menyatakan gelanggang mana yang diambil oleh yang lebih besar, buka tetapan pautan gelanggang.",
  "gp.t.shared.deskNote":
    "Pengurus menyatakan gelanggang mana yang berkongsi lantai. Jika gelanggang ditunjukkan telah ditempah dan anda tidak nampak sebabnya, tempahan pada gelanggang besar atau pada yang kecil ialah puncanya.",
  "gp.t.peak.title": "Kadar waktu puncak dan bukan puncak, dan harga dari tarikh tertentu",
  "gp.t.peak.what":
    "Setiap gelanggang mempunyai kadar bukan puncak dan puncak. Tetingkap puncak pusat anda menentukan yang mana dikenakan setiap minit: waktu hari bekerja, waktu hujung minggu, hari mana hujung minggu, dan cuti yang dihargakan seperti hujung minggu. Harga berjalan hingga ke minit.",
  "gp.t.peak.range": "Kadar yang berkuat kuasa hari ini ialah {low} hingga {high} sejam, dengan kadar waktu puncak dan bukan puncak.",
  "gp.t.peak.flat": "Kadar yang berkuat kuasa hari ini ialah {low} hingga {high} sejam, sama pada bila-bila masa.",
  "gp.t.peak.noRates": "Belum ada sumber yang mempunyai kadar ditetapkan, jadi tiada apa yang dihargakan.",
  "gp.t.peak.members": "Sesetengah sumber mempunyai kadar ahli, yang dibayar ahli sebaliknya.",
  "gp.t.peak.holidays": "{n} cuti yang masih akan datang dihargakan seperti hujung minggu.",
  "gp.t.peak.kept": "Tempahan mengekalkan harga ketika ia dibuat: tiada apa yang telah ditempah dikira semula apabila kadar berubah.",
  "gp.t.peak.dated":
    "Perubahan kadar boleh ditetapkan untuk bermula pada tarikh kemudian. Tarikh tempahan menentukan kadar mana yang menghargakannya; sehingga tarikh itu kadar hari ini kekal. Hanya kadar dan waktu operasi boleh ditetapkan dari tarikh tertentu: tetingkap puncak, cuti, konsesi dan harga keahlian berubah apabila disimpan.",
  "gp.t.peak.changeRates": "Tukar kadar gelanggang sekarang di bawah kadarnya.",
  "gp.t.peak.changePeak": "Tukar bila waktu puncak terpakai di bawah tetapan kadar puncak.",
  "gp.t.peak.changeDated": "Tetapkan kadar dari tarikh kemudian di bawah kadar dan waktu dari tarikh tertentu.",
  "gp.t.peak.deskNote": "Pengurus menetapkan kadar dan waktu puncak. Harga pada borang tempahan ialah yang dicaj.",
  "gp.t.discounts.title": "Konsesi, kod promo dan penggabungan",
  "gp.t.discounts.kinds":
    "Harga konsesi (pelajar, warga emas, kanak-kanak, OKU) dan kod promo ialah diskaun. Kadar ahli ialah harga, bukan diskaun. Kredit tersimpan, baucar hadiah, pas dan bayaran ialah cara membayar: ia datang selepas harga dan tidak mengubah harga.",
  "gp.t.discounts.f.concessions": "Konsesi ditawarkan",
  "gp.t.discounts.f.promos": "Kod ditawarkan",
  "gp.t.discounts.v.count": "{n} disediakan",
  "gp.t.discounts.stackNever":
    "Pusat anda memberikan satu diskaun pada satu masa: harga konsesi dan kod promo tidak boleh digabungkan, dan yang diminta kedua ditolak.",
  "gp.t.discounts.stackWhere":
    "Pusat anda membenarkan harga konsesi dan kod promo digabungkan jika kod membenarkannya: kedua-dua pusat dan kod mesti bersetuju.",
  "gp.t.discounts.together":
    "Peraturan yang sama terpakai pada borang tempahan, di kaunter dan melalui kunci API pusat, jadi permintaan yang sama sentiasa mendapat harga yang sama. Harga saat akhir tidak menerima konsesi dan kod.",
  "gp.t.discounts.paying": "Pendaftaran kelas tidak menerima konsesi mahupun kod promo.",
  "gp.t.discounts.changePromos": "Cipta, tukar dan batalkan kod promo, dan tetapkan sama ada konsesi dan kod digabungkan, di bawah bahagian kod promo.",
  "gp.t.discounts.changeConcessions": "Tetapkan harga konsesi di bawah bahagian harga konsesi.",
  "gp.t.discounts.deskNote":
    "Pengurus menetapkan konsesi, kod promo dan sama ada ia digabungkan. Di kaunter anda memasukkannya melalui borang tempahan, dan penolakan menyatakan peraturan mana yang terpakai.",
  "gp.t.memberships.title": "Keahlian: keistimewaan menempah dan mengambil bahagian",
  "gp.t.memberships.two":
    "Keahlian memberikan dua perkara yang berbeza, dan setiap satu diperiksa pada masanya sendiri pada setiap laluan: dalam talian, di kaunter, melalui API, untuk senarai menunggu, untuk kelas, semasa pemindahan, semasa daftar masuk dan di pintu.",
  "gp.t.memberships.h.kind": "Apa yang diberikan",
  "gp.t.memberships.h.whose": "Milik siapa",
  "gp.t.memberships.h.checked": "Bila ia diperiksa",
  "gp.t.memberships.r.booking.kind": "Keistimewaan menempah: menempah lebih awal, menempah gelanggang di pusat khas ahli",
  "gp.t.memberships.r.booking.whose": "Keahlian akaun itu sendiri",
  "gp.t.memberships.r.booking.checked":
    "Semasa tempahan dibuat, dan sekali lagi apabila ia dipindahkan. Tempahan yang dibuat dalam tetingkap ahli kekal jika keahlian kemudian tamat.",
  "gp.t.memberships.r.part.kind": "Mengambil bahagian: tempat pada sesi atau kelas khas ahli",
  "gp.t.memberships.r.part.whose": "Orang yang mengambil tempat: keahlian mereka sendiri, atau keahlian keluarga yang menamakan mereka",
  "gp.t.memberships.r.part.checked":
    "Untuk tarikh sesi, bukan jawapan hari ini: apabila ditempah, ditawarkan, dituntut atau dipindahkan, dan sekali lagi sebelum mereka mengambil bahagian.",
  "gp.t.memberships.ends":
    "Keahlian yang tamat sebelum sesi tidak meliputinya, walau betapa aktif ia hari ini. Borang tempahan menyatakannya sebelum menempah, orang demi orang, dengan tempat untuk memperbaharui.",
  "gp.t.memberships.checkIn":
    "Semasa daftar masuk meja bertanya semula untuk tarikh sesi. Keahlian yang dibatalkan, tamat atau digantung untuk hari itu sejak ia ditempah memberi kakitangan amaran yang menamakan setiap orang, dan kakitangan memutuskan sama ada hendak membenarkan mereka, dengan catatan. Mengimbas kod QR tidak pernah membenarkan mereka; mereka mendaftar masuk di meja.",
  "gp.t.memberships.f.plans": "Pelan keahlian",
  "gp.t.memberships.f.active": "Keahlian berkuat kuasa hari ini",
  "gp.t.memberships.v.count": "{n}",
  "gp.t.covers.title": "Apa yang diliputi keahlian",
  "gp.t.covers.scope": "Pas, konsesi dan harga pelan keahlian masing-masing menyatakan apa yang diliputi oleh satu penggunaan, dipilih semasa ia disediakan.",
  "gp.t.covers.h.covers": "Meliputi",
  "gp.t.covers.h.pays": "Apa yang dibayar atau ditolak oleh satu penggunaan",
  "gp.t.covers.r.booking.covers": "Keseluruhan tempahan",
  "gp.t.covers.r.booking.pays": "Tempahan itu, sesiapa pun yang ada padanya: pas gelanggang, promosi, ahli yang menempah gelanggang.",
  "gp.t.covers.r.place.covers": "Tempat seseorang",
  "gp.t.covers.r.place.pays": "Tempat orang itu sahaja: pas renang kanak-kanak, konsesi seorang kanak-kanak, keahlian kanak-kanak itu sendiri.",
  "gp.t.covers.plan":
    "Pelan keahlian mempunyai yuran dan beberapa bulan dari hari ia bermula. Apa yang ia benarkan ahli lakukan ialah kadar ahli, keistimewaan menempah dan tempat dalam sesi khas ahli yang diterangkan di bawah keahlian.",
  "gp.t.covers.family": "{n} pelan anda ialah pelan keluarga: ia menamakan orang yang diliputi, dan tempat setiap orang diperiksa.",
  "gp.t.covers.suspended": "Keahlian yang digantung atau tamat berhenti meliputi mulai hari itu. Tempahan yang telah dibuat dalam tetingkap ahli kekal.",
  "gp.t.covers.deskNote": "Anda menjual keahlian daripada pelan pusat sendiri. Untuk menukar apa yang diliputi pelan atau harganya, tanya pengurus.",
  "gp.t.covers.manage": "Pelan disediakan dalam pelan keahlian di bawah skrin kredit.",
  "gp.t.passes.title": "Pas",
  "gp.t.passes.kinds":
    "Pas dibeli awal dan dikira dengan satu daripada dua cara, dipilih semasa ia dijual. Kemasukan (pas sesi): setiap kemasukan meliputi sekian minit tempahan, sejam melainkan pusat menyatakan sebaliknya, atau satu tempahan tanpa mengira panjangnya. Masa gelanggang (pas masa): jam masa gelanggang, dijual dalam suku jam dan dibelanjakan hingga ke minit.",
  "gp.t.passes.spend":
    "Tempahan 90 minit pada kemasukan sejam menggunakan dua kemasukan. Borang tempahan menyatakan apa yang akan digunakan oleh tempahan sebelum ia dibuat, dan menolak tempahan yang lebih panjang daripada yang dibenarkan pas.",
  "gp.t.passes.each":
    "Pas boleh dihadkan kepada satu sukan, atau, jika pusat mempunyai jurulatih, kepada seorang jurulatih. Setiap penggunaan menyatakan apa yang diliputi: keseluruhan tempahan, sumber yang disewa sepenuhnya, tempat seseorang, atau setiap tempat.",
  "gp.t.passes.f.products": "Pas yang dijual di kaunter",
  "gp.t.passes.v.count": "{n} disediakan",
  "gp.t.passes.deskSell":
    "Anda menjual pas daripada senarai pusat sendiri, pada harganya. Apa-apa yang lain, harga lain, tarikh tamat lain atau pas percuma, ialah tugas pengurus.",
  "gp.t.passes.products": "Urus pas yang dijual kaunter di bawah bahagian pas pada skrin kredit.",
  "gp.t.passes.online":
    "Pengurus juga boleh menjual pas dalam senarai secara dalam talian: apabila ditanda sebagai dijual dalam talian, ia dipaparkan di halaman pusat, dan pelanggan membayarnya melalui akaun pembayaran pusat. Pas hanya dikeluarkan selepas bayaran diterima, pada nombor pelanggan, dan berada dalam senarai pas bertanda dibeli dalam talian bersama rujukan bayaran. Resit, cukai dan tempatnya dalam tutup kira sama seperti di kaunter, di bawah dalam talian.",
  "gp.t.passes.onlineRefund":
    "Mengembalikan bahagian yang tidak digunakan bagi pas yang dibeli dalam talian menjadikan jumlah itu perlu dikembalikan pada bayarannya, dibayar balik di bawah Bayaran balik terhutang.",
  "gp.t.guardians.title": "Penjaga dan kelulusan",
  "gp.t.guardians.who":
    "Peserta ialah orang yang mengambil bahagian, yang mungkin seseorang yang dijaga pemegang akaun, seperti kanak-kanak. Pemegang akaun, penempah, pembayar dan peserta tidak diandaikan sebagai orang yang sama.",
  "gp.t.guardians.declared":
    "Umur, persetujuan penjaga dan hubungan yang diisytiharkan direkodkan sebagaimana diisytiharkan, tidak pernah sebagai disahkan, dan tiada dokumen pengenalan diminta.",
  "gp.t.guardians.counter":
    "Di kaunter, nombor mencari peserta yang dikenali pusat dan penjaganya berada padanya; ia tidak pernah menentukan siapa sesiapa. Menaip nombor tidak pernah menjadikan sesiapa penjaga, dan orang dewasa lain menjadi penjaga hanya melalui permintaan pada peserta yang sama.",
  "gp.t.guardians.approvals":
    "Jika sesuatu aktiviti memerlukan kelulusan atau pensijilan, pelanggan boleh memohon dalam talian; ibu bapa atau penjaga boleh memohon untuk kanak-kanak daripada akaun sendiri. Pusat menyatakan apa yang ditanya dan bagaimana ia menyemak, dan siapa boleh meluluskan.",
  "gp.t.guardians.requirements": "{n} aktiviti anda meminta permohonan sebelum seseorang boleh menempah.",
  "gp.t.guardians.noRequirements": "Tiada aktiviti anda yang meminta permohonan dalam talian.",
  "gp.t.guardians.corrections":
    "Untuk menamatkan, menjeda atau mengekalkan hubungan penjaga, memutuskan permintaan untuk menjadi penjaga, atau memaut log masuk peserta sendiri, pengurus menggunakan bahagian peserta dalam butiran pusat, dengan sebab yang disimpan.",
  "gp.t.guardians.deskNote":
    "Anda boleh menjemput orang dewasa lain untuk menjadi penjaga, dan bertindak bagi penjaga yang direkodkan dengan nama dan nombor. Menamatkan, menjeda atau mengekalkan hubungan penjaga ialah tugas pengurus, dengan sebab.",
  "gp.t.refunds.title": "Pembatalan dan bayaran balik: siapa membayar balik apa",
  "gp.t.refunds.two": "Bagaimana wang dikembalikan bergantung pada cara ia dibayar dan siapa yang membatalkan.",
  "gp.t.refunds.h.who": "Dibayar dengan",
  "gp.t.refunds.h.what": "Apa yang berlaku apabila tempahan dibatalkan",
  "gp.t.refunds.r.counter.who": "Tunai, QR, pindahan atau terminal kad di kaunter",
  "gp.t.refunds.r.counter.what":
    "Kakitangan menyerahkannya semula daripada laci, mengikut cara ia dibayar, atau sebagai kredit tersimpan bagi tempahan daripada akaun. Apabila pusat membatalkan, ia terhutang kembali di kaunter sehingga orang yang dinamakan menyerahkannya. Kaunter hadapan menyerahkan semula yang hari ini; yang hari sebelumnya ialah tugas pengurus.",
  "gp.t.refunds.r.online.who": "Dalam talian, melalui akaun get laluan pusat",
  "gp.t.refunds.r.online.what":
    "Apabila pelanggan membatalkan, tetapan pusat menentukan: dimasukkan ke dalam barisan untuk pengurus bayar balik secara manual, dihantar balik melalui Stripe serta-merta, atau diberikan sebagai kredit tersimpan. Apabila pusat membatalkan, ia dikembalikan melalui get laluan jika get laluan boleh membayar balik (Stripe), dan jika tidak ia kekal terhutang untuk pengurus bayar balik secara manual (Billplz).",
  "gp.t.refunds.r.onlineOff.what":
    "Pusat anda belum mengambil apa-apa dalam talian. Jika ia kemudian menghidupkan bayaran dalam talian, wang yang dibayar dalam talian dikembalikan melalui get laluan atau kekal terhutang untuk pengurus.",
  "gp.t.refunds.r.credit.who": "Kredit tersimpan atau pas",
  "gp.t.refunds.r.credit.what": "Kredit dikembalikan kepada kredit pelanggan, dan satu kemasukan pas dikembalikan kepada pas.",
  "gp.t.refunds.r.venue.who": "Mana-mana daripadanya, apabila pusat membatalkan",
  "gp.t.refunds.r.venue.what":
    "Semua yang dibayar dikembalikan. Tetapan untuk pembatalan pelanggan sendiri tidak terpakai, kerana pelanggan tidak berbuat apa-apa.",
  "gp.t.refunds.deskNote":
    "Bayaran balik wang yang dibayar dalam talian ialah tugas pengurus. Jika pelanggan bertanya, beritahu mereka pusat akan membayar balik, dan tanya pengurus.",
  "gp.t.refunds.owed":
    "Bayaran balik terhutang disenaraikan di bawah bayaran dalam talian dalam butiran pusat, setiap satu dengan siapa untuk dibayar balik dan tarikh ia perlu dibayar.",
  "gp.t.cannot.title": "Mengapa pelanggan tidak boleh menempah",
  "gp.t.cannot.intro":
    "Semakan yang sama dibuat dalam talian, di kaunter dan melalui kunci API pusat. Penolakan menyatakan yang mana; ini ialah sebab yang diberikan aplikasi, dan apa yang boleh anda lakukan.",
  "gp.t.cannot.h.why": "Sebab",
  "gp.t.cannot.h.do": "Apa yang boleh dilakukan",
  "gp.t.cannot.r.open.why": "Pusat belum dibuka kepada pelanggan (masih draf), atau hari itu ditutup.",
  "gp.t.cannot.r.open.do": "Tiada apa untuk pelanggan. Kakitangan anda sendiri boleh mencuba pusat draf di kaunter.",
  "gp.t.cannot.r.who.why": "Pusat ini untuk ahli atau orang dalam senarainya, dan akaun ini bukan kedua-duanya.",
  "gp.t.cannot.r.who.do": "Jual keahlian, atau tambah orang itu ke dalam senarai; di kaunter anda menempah sesiapa sahaja atas kata mereka.",
  "gp.t.cannot.r.rules.why":
    "Permulaan atau panjangnya di luar peraturan tempahan gelanggang (bila tempahan bermula, terpendek dan terpanjang, notis), atau masa itu berada dalam penampan.",
  "gp.t.cannot.r.rules.do":
    "Pilih permulaan dan panjang yang dibenarkan peraturan. Pengurus boleh menempah di luar peraturan gelanggang, tetapi tidak pernah ke dalam penampan.",
  "gp.t.cannot.r.house.why": "Peraturan pusat: terlalu awal, terlalu banyak tempahan serentak, dalam seminggu atau dalam sehari.",
  "gp.t.cannot.r.house.do":
    "Pindahkan atau batalkan salah satu tempahan mereka. Jika pusat membenarkannya, pengurus boleh mengecualikan had tempahan serentak, seminggu atau sehari; bukan sejauh mana awal.",
  "gp.t.cannot.r.signoff.why": "Aktiviti memerlukan kelulusan atau pensijilan yang pelanggan tidak ada.",
  "gp.t.cannot.r.signoff.do":
    "Rekodkan kelulusan, atau pelanggan memohon dalam talian. Jika pintu dibuka tanpa kakitangan, pengurus boleh menempah tanpa kelulusan tetapi kod pintu menunggu kelulusan orang itu sendiri.",
  "gp.t.cannot.r.member.why":
    "Tempat ahli memerlukan keahlian orang itu sendiri untuk tarikh sesi: ia mungkin telah tamat, dibatalkan atau digantung, atau tidak pernah wujud.",
  "gp.t.cannot.r.member.do": "Jual atau perbaharui keahlian. Pembaharuan yang bermula sehari selepas yang lama tamat meliputi sesi.",
  "gp.t.cannot.r.blocked.why": "Nombor telefon disekat.",
  "gp.t.cannot.r.blocked.do":
    "Tiada apa di kaunter: nombor yang disekat tidak pernah dikecualikan. Pengurus boleh mengeluarkan nombor daripada senarai sekatan, dan ditanya sebabnya.",
  "gp.t.cannot.r.unpaid.why": "Nombor itu sudah mempunyai terlalu banyak tempahan belum bayar akan datang (3 di sini, 6 di mana-mana).",
  "gp.t.cannot.r.unpaid.do": "Ambil bayaran bagi salah satunya, atau batalkan satu. Ini tidak pernah dikecualikan.",
  "gp.t.cannot.r.strikes.why": "Nombor itu telah mencapai had tanda pusat (tidak hadir, dan pembatalan lewat yang tidak dibayar sesiapa).",
  "gp.t.cannot.r.strikes.do":
    "Dalam talian tempahan ditahan sehingga dibayar. Di kaunter, ambil bayaran semasa menempah; pengurus boleh mengecualikan jika pusat membenarkannya.",
  "gp.t.cannot.r.taken.why":
    "Gelanggang, atau yang berkongsi lantai dengannya, telah ditempah, disekat, tidak beroperasi atau ditahan untuk kelas. Pangkalan data menolak tempahan berganda sesiapa pun yang meminta.",
  "gp.t.cannot.r.taken.do": "Tawarkan gelanggang atau masa lain; jadual menunjukkan apa yang kosong.",
  "gp.t.cannot.same":
    "Penolakan di kaunter menyatakan apa yang boleh anda lakukan: ambil bayaran sekarang, ambil bayaran atau batalkan yang telah ditempah, semak nombor yang disekat, jual keahlian atau tambah orang itu ke dalam senarai, atau minta pengurus mengecualikan jika pusat membenarkannya.",
  "gp.t.cannot.deskNote": "Anda tidak pernah mengecualikan penolakan. Jika satu boleh dikecualikan, anda ditunjukkan \"tanya pengurus\".",
  "gp.t.cannot.managerNote":
    "Anda hanya boleh mengecualikan apa yang telah dihidupkan pusat untuk pengurusnya, satu tempahan pada satu masa, dengan sebab yang direkodkan.",
  "gp.t.cannot.never":
    "Tidak pernah dikecualikan, apa pun yang dibenarkan pusat: nombor yang disekat, had tempahan belum bayar, kelayakan untuk pusat khas ahli atau persendirian, pusat dibuka, waiver, kapasiti dan ketersediaan.",
  "gp.t.coach.title": "Menetapkan jurulatih lain",
  "gp.t.coach.who":
    "Pelanggan tidak pernah menukar jurulatih bagi pelajaran yang mereka tempah. Pengurus boleh memberikan pelajaran yang ditempah kepada jurulatih aktif lain di pusat yang melatih sukan itu, pada masa yang sama atau masa baharu.",
  "gp.t.coach.have": "Pusat anda mempunyai {n} jurulatih.",
  "gp.t.coach.none": "Pusat anda tidak mempunyai jurulatih yang disediakan, jadi tiada pelajaran untuk diberikan kepada yang lain.",
  "gp.t.coach.s1": "Cari pelajaran pada senarai hari itu dan pilih Ubah masa.",
  "gp.t.coach.s2": "Pilih jurulatih baharu di atas masa. Waktu, cuti dan pelajaran lain jurulatih baharu menentukan masa yang ditawarkan.",
  "gp.t.coach.s3": "Skrin menunjukkan yuran kedua-dua jurulatih dan perbezaannya sebelum apa-apa berubah.",
  "gp.t.coach.s4":
    "Jika pelajaran sudah dibayar, pilih untuk mengekalkannya sebagai dibayar (pusat menanggung perbezaan jurulatih yang lebih mahal) atau untuk melaraskannya (perbezaan jurulatih yang lebih mahal menjadi jumlah terhutang).",
  "gp.t.coach.fee":
    "Yuran jurulatih baharu bagi minit pelajaran menggantikan yang lama pada tempahan. Dua pelajaran tidak boleh ditempah dengan seorang jurulatih pada masa yang sama.",
  "gp.t.coach.deskNote": "Pelajaran berpindah hanya bersama jurulatihnya sendiri. Untuk memberikannya kepada jurulatih lain, tanya pengurus.",
  "gp.t.unattended.title": "Akses tanpa kakitangan",
  "gp.t.unattended.dials":
    "Ada dua tombol. Pusat menyatakan bila seseorang berada di kaunter (waktu berkakitangan). Setiap sumber menyatakan sama ada ia boleh digunakan di luar waktu itu. Lantai gim yang sama boleh berkakitangan pada 10 pagi dan tanpa kakitangan pada tengah malam.",
  "gp.t.unattended.hoursSet": "Pusat anda mempunyai waktu berkakitangan yang ditetapkan, jadi sesetengah waktu tiada kakitangan.",
  "gp.t.unattended.hoursNone": "Pusat anda tidak mempunyai waktu tanpa kakitangan yang ditetapkan.",
  "gp.t.unattended.door":
    "MySenam tidak membuka pintu. Ia menyampaikan kod yang telah diprogramkan kakitangan ke dalam kunci, dan kunci kekal sebagai sumber kebenaran. Pelanggan diberikan kod hanya apabila sumber mempunyainya, sebahagian tempahan mereka tanpa kakitangan, dan semua yang mengambil bahagian telah diberi induksi.",
  "gp.t.unattended.induction":
    "Induksi ditunjukkan secara bersemuka oleh kakitangan yang dinamakan, dan tidak boleh diisytiharkan sendiri. Ia milik orang yang ditunjukkan: milik pemegang nombor sendiri, atau milik peserta sendiri, tidak pernah dipinjam daripada ibu bapa.",
  "gp.t.unattended.refused":
    "Dua gabungan ditolak apa pun yang diminta pusat: aktiviti yang ditandakan diselia (renang dan segala-galanya di atas air) tidak boleh ditinggalkan tanpa kakitangan, begitu juga apa-apa yang disewa dengan deposit.",
  "gp.t.unattended.resources": "{n} sumber anda boleh digunakan apabila tiada sesiapa di kaunter.",
  "gp.t.unattended.emergencySet": "Pusat anda mempunyai butiran kecemasan yang ditetapkan untuk skrin pintu.",
  "gp.t.unattended.emergencyMissing": "Pusat anda belum mempunyai butiran kecemasan yang ditetapkan untuk skrin pintu.",
  "gp.t.unattended.induct":
    "Rekodkan induksi di bawah bahagian dibenarkan untuk waktu tanpa kakitangan pada skrin gelanggang, mengikut nombor orang itu, atau bagi peserta pada nombor penjaga.",
  "gp.t.test.title": "Tempahan ujian",
  "gp.t.test.what":
    "Tempahan yang dibuat semasa pusat masih draf ialah tempahan ujian. Senarai semak meminta satu: kakitangan mencuba kaunter, mengambil bayaran dan mencetak resit. Ia kekal sebagai tempahan, dan memegang gelanggangnya.",
  "gp.t.test.money":
    "Menandakan tempahan sebagai ujian tidak pernah mengeluarkan wang daripada rekod. Resit dan nota kreditnya disimpan, bayaran dan bayaran balik terhutangnya kekal di tempat kakitangan mencarinya, dan tutup kira menunjukkannya dalam blok tersendiri. Ia ditinggalkan hanya daripada angka prestasi dan e-invois bulan itu.",
  "gp.t.test.have": "{n} tempahan ujian masih kekal di pusat anda.",
  "gp.t.test.paid": "{n} daripadanya mempunyai bayaran padanya. Wang sebenar tidak pernah ujian: jika ia sebenar, kekalkan tempahan itu sebagai sebenar.",
  "gp.t.test.clear":
    "Kosongkan tempahan ujian daripada sepanduk beroperasi, atau dengan menandakan kotak untuk mengosongkannya apabila anda memohon untuk beroperasi. Setiap satu dibatalkan dengan apa yang dibayar dikembalikan mengikut cara ia dibayar, dan tiada sesiapa dimesej.",
  "gp.t.test.deskNote": "Semasa pusat masih draf, apa yang anda tempah ialah ujian. Pengurus mengosongkan ujian sebelum beroperasi.",
  // ---- the screen around the guide
  "gp.ui.toc": "Kandungan",
  "gp.ui.search": "Cari dalam panduan ini",
  "gp.ui.clear": "Kosongkan carian",
  "gp.ui.results": "{n} topik sepadan",
  "gp.ui.noResults": "Tiada apa dalam panduan ini yang sepadan.",
  "gp.ui.print": "Cetak panduan ini",
  "gp.ui.printedOn": "Dicetak pada {date} daripada tetapan semasa.",
  "gp.ui.expandAll": "Buka setiap bahagian",
  "gp.ui.collapseAll": "Tutup setiap bahagian",
  "gp.ui.viewAs": "Lihat sebagai",
  "gp.ui.previewing": "Anda sedang melihat panduan {role}, seperti yang dilihat oleh peranan itu. Gunakannya untuk melatih mereka, dan cetaknya.",
  "gp.ui.guideFor": "Panduan untuk: {role}",
  "gp.ui.label.note": "Nota",
  "gp.ui.label.warning": "Amaran",
  "gp.ui.label.policy": "Dasar pusat anda",
  "gp.ui.label.scheduled": "Akan datang",
  "gp.ui.sectionHint": "Tunjuk atau sembunyikan bahagian ini",
  "gp.ui.coachLink": "Cara menggunakan halaman ini, dan apa yang anda boleh lihat",
  "gp.ui.coachBack": "Kembali ke jadual anda",
  "gp.ui.coachTitle": "Panduan anda sebagai jurulatih",
  // bowl: lanes given on arrival (lib/lanes.ts)
  "gp.during.checkin.lanes":
    "Jika lorong diberi semasa tiba, pelanggan hanya dimaklumkan bahawa lorong diberi apabila mereka tiba. Daftar masuk bertanya lorong mana: kekalkan lorong yang ditahan untuk mereka (bertanda sementara) atau pilih lorong lain yang kosong untuk seluruh tempahan. Beritahu mereka lorong mereka ketika itu. Jika mereka mahu terus bermain, Tambah permainan menahan lorong lebih lama selagi ia kosong selepas mereka.",
  // nbk: entry with no set time (lib/entries.ts)
  "gp.during.entry.h": "Membenarkan orang masuk tanpa tempahan",
  "gp.during.entry.text":
    "Jika sesuatu sumber menerima kemasukan tanpa waktu ditetapkan, orang masuk apabila tiba selagi ada ruang. Sesi yang ditempah padanya kekal dengan tempatnya; kemasukan tidak pernah mengambilnya.",
  "gp.during.entry.s1":
    "Dalam {screen}, di bawah Kemasukan tanpa tempahan, taip nombor telefon orang itu dan cari mereka: anda melihat apa yang membenarkan mereka masuk (keahlian yang pelannya membenarkan, pas, pas harian, atau masuk terus pada harga kemasukan), untuk dirinya dan setiap kanak-kanak pada nombor itu.",
  "gp.during.entry.s2":
    "Benarkan mereka masuk dengan salah satu daripadanya. Masuk terus ialah jualan kaunter dengan resitnya; nyatakan cara ia dibayar. Kanak-kanak dibenarkan masuk sebagai dirinya sendiri, hanya pada nombor penjaga.",
  "gp.during.entry.s3":
    "Membenarkan masuk bertanya perkara yang ditanya tempahan: penepian liabiliti (tandakan jika mereka baru bersetuju di atas kertas), pengesahan seperti semakan belay, untuk siapa pusat ini, dan nombor yang ditolak.",
  "gp.during.entry.s4":
    "Apabila mereka keluar, tekan Daftar keluar pada nama mereka di bawah Di dalam sekarang. Sesiapa yang tidak didaftar keluar berhenti dikira dengan sendirinya selepas tempoh tinggal terlama.",
  "gp.during.entry.full":
    "Penuh bermakna kemasukan dan tempat yang ditempah sekarang bersama-sama mencapai bilangan tempat sumber itu: tiada orang lain dibenarkan masuk sehingga seseorang keluar atau sesi tamat.",
  // team leagues (lib/team-leagues.ts)
  "gp.spec.teamleagues.h": "Liga pasukan",
  "gp.spec.teamleagues.text":
    "Pasukan menyertai liga dengan senarai pemain yang dipilih daripada ahli mereka; anda menetapkan malam perlawanan dan membuat jadual perlawanan, yang menahan masa gelanggang setiap perlawanan. Pengurus menyediakan liga, membuat dan memindahkan perlawanan, mengeluarkan pasukan serta menetapkan pelepasan; kaunter hadapan memasukkan keputusan. Ketua dan kaunter boleh meminta pelepasan; pengurus mengesahkan atau menolaknya.",
  "gp.spec.teamleagues.s1": "Sediakan liga pasukan di bawah {screen}, dalam Liga pasukan: sukan, gelanggang, musim, siapa boleh menyertai.",
  "gp.spec.teamleagues.s2":
    "Selepas pasukan mendaftar, berikan malam perlawanan dan buat jadual perlawanan dari halaman liga. Ia boleh dibuat semula sehingga barisan pemain atau keputusan dimasukkan.",
  "gp.spec.teamleagues.s3":
    "Pindahkan perlawanan, keluarkan pasukan, tetapkan pelepasan atau putuskan permintaan pelepasan, atau hentikan liga dari situ. Itu tugas pengurus, bukan kaunter.",
  "gp.spec.teamleagues.s4":
    "Ketua memilih barisan pemain, melaporkan skor dan mengesahkan skor satu sama lain; anda memutuskan apa yang mereka pertikaikan, dan laporan yang tidak dijawab kekal selepas tiga hari.",
  "gp.spec.teamleagues.court":
    "Masa gelanggang perlawanan ditahan untuknya: sekatan kakitangan tidak menyentuhnya, dan tempahan tidak boleh mengambilnya. Memindahkan perlawanan menahan masa baharu dahulu atau tidak mengubah apa-apa.",
  "gp.spec.teamleaguesdesk.h": "Liga pasukan",
  "gp.spec.teamleaguesdesk.s1":
    "Dalam {screen}, di bawah Liga pasukan, masukkan keputusan perlawanan, minta pengurus menetapkan pelepasan, atau batalkan perlawanan.",
  "gp.spec.teamleaguesdesk.rest":
    "Menyediakan liga, membuat atau memindahkan perlawanan, mengeluarkan pasukan dan menetapkan pelepasan ialah tugas pengurus. Ketua melaporkan keputusan mereka sendiri.",
  // ratings and rankings (lib/ratings.ts)
  "gp.spec.ratings.h": "Penarafan dan kedudukan",
  "gp.spec.ratings.text":
    "Penarafan dikira daripada keputusan kejohanan, liga kotak dan liga pasukan yang anda tandakan sebagai bertarafan, mengikut satu peraturan yang diterbitkan; tiada apa yang dipelajari. Ia hanya dikira jika anda menandakan acara itu sebelum ia bermula.",
  "gp.spec.ratings.s1": "Di bawah {screen}, dalam Penarafan dan kedudukan, tandakan acara yang dikira. Selepas sesuatu acara bermula, pilihannya tetap.",
  "gp.spec.ratings.s2":
    "Keputusan masuk ke dalam penarafan apabila ia diputuskan, dan keputusan yang dibetulkan, dibatalkan atau dipulihkan membetulkannya dengan sendiri. Anda boleh meninggalkan satu keputusan, atau memulakan penarafan semula, masing-masing dengan sebab yang direkodkan dalam log aktiviti.",
  "gp.spec.ratings.s3":
    "Sebelum cabutan, anda boleh meminta pilihan awal yang dicadangkan daripada penarafan peserta; tiada apa-apa ditetapkan sehingga anda mengesahkan, dan pilihan awal yang sudah anda tetapkan tidak pernah diganti.",
  "gp.spec.ratings.private":
    "Kedudukan sesebuah pusat hanya awam apabila anda menghidupkannya dalam panel yang sama (mati sehingga anda berbuat demikian), dan hanya pemain yang memilih untuk disenaraikan akan muncul; penarafan ialah anggaran daripada keputusan yang dikira, dan anda memilih berapa banyak keputusan yang menyenaraikan seseorang pemain. Penarafan kanak-kanak hanya untuk penjaganya dan tidak pernah diberi kedudukan.",
};

export default ms;
