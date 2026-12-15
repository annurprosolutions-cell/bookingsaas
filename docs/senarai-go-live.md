# Senarai semak go-live (Fasa 8)

Tandakan satu per satu. Langkah yang perlukan anda di portal ditulis klik demi klik dalam `panduan-fasa-0.md` hingga `panduan-fasa-6.md`.

## A. Infrastruktur
- [ ] `/platform/` > Setup: semua hijau, termasuk `BCL_API_TOKEN` (Fasa 5)
- [ ] Domain `booking.annurpro.com` disambung: Cloudflare > annur-booking > Settings > Domains & Routes > Add > Custom domain
- [ ] `ALLOWED_ORIGINS` dalam `wrangler.jsonc` = `https://booking.annurpro.com` (sudah)
- [ ] Google Cloud > OAuth consent screen: Authorized JavaScript origins mengandungi `https://booking.annurpro.com`
- [ ] Turnstile widget: hostname `booking.annurpro.com` ditambah
- [ ] `/api/health` tunjuk versi terkini
- [ ] `node tools/semak-keselamatan.mjs https://booking.annurpro.com wakanda` semua LULUS (minta Claude jalankan jika perlu)
- [ ] Workers Paid (USD5/bulan) dipertimbang sebelum musim Raya

## B. Google OAuth (IPD 8.4)
- [ ] OAuth consent screen status **In production** (bukan Testing, jika tidak token tamat 7 hari)
- [ ] Pautan dasar privasi: `https://booking.annurpro.com/privasi/`, terma: `https://booking.annurpro.com/terma/`, laman utama: `https://booking.annurpro.com/`
- [ ] Domain `annurpro.com` disahkan dalam Google Search Console (diperlukan untuk branding)
- [ ] Hantar **branding verification**: nama aplikasi dahulu, logo kemudian (logo memerlukan semakan lebih lama)
- [ ] Skop `drive.file` ialah skop tidak sensitif: tiada audit keselamatan diperlukan

## C. BCL dan bayaran (IPD 8.3)
- [ ] Webhook form 23030 = `https://booking.annurpro.com/bcl/<BCL_WEBHOOK_KEY>` dan dihidupkan
- [ ] Custom field label "E-mel Google untuk sistem" + field "Nama studio"
- [ ] Ujian RM1 sebenar: ubah harga sementara ke RM1 (atau tambah item ujian), bayar, licence aktif dalam seminit (Konsol > Log webhook hijau `lanjut`)
- [ ] Buang item/harga RM1, pulangkan RM100 / RM1,000
- [ ] `BCL_ACCEPT_TEST` TIDAK dipasang (atau dibuang) di Cloudflare

## D. Studio pertama: Wakanda (IPD 8.2)
- [ ] Daftar `/wakanda` dengan emel Google sebenar Wakanda, mula kosong
- [ ] Isi tetapan sebenar: harga, slot, add-on, banner, alamat, Maps, hari special Raya, tarikh tutup
- [ ] Tempahan ujian dari telefon Android dan iPhone, kemudian Cancel
- [ ] Pasang ke skrin utama, ikon dan nama betul
- [ ] Beri pilot licence jika dipersetujui: Konsol > Licence > pelan `pilot`

## E. Kandungan
- [ ] `config.js`: isi `supportWhatsapp` / `supportEmail`
- [x] Sahkan polisi bayaran balik di `/terma` seksyen 3 (disahkan 15/12/2026)
- [x] Sahkan polisi simpan licence selepas padam akaun (`/privasi` seksyen 6) (disahkan 15/12/2026)
- [ ] Rakam 3 video (skrip dalam `docs/skrip-video.md`)

## F. Serahan (IPD 8.5)
- [ ] Semua rahsia dalam password manager (bukan dalam chat, emel atau nota telefon)
- [ ] Manual pemilik (PDF peribadi) disimpan di Drive peribadi, bukan GitHub
- [ ] Kalendar: semakan webhook mingguan, eksport CSV registry bulanan, tarikh luput token BCL, pembaharuan domain
- [ ] Akaun yang terlibat: GitHub, Cloudflare, Google Cloud, BCL, pendaftar domain. Hidupkan 2FA pada semua
