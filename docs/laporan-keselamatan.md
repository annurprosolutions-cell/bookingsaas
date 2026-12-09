# Laporan keselamatan dan PDPA (Fasa 7)

Tarikh: 09/12/2026 · Versi: 0.7.0

## Keputusan
**Boleh lancar dari sudut kod.** Tiada isu kritikal terbuka. Dua penemuan diperbaiki dalam fasa ini. Semakan pada domain sebenar (`booking.annurpro.com`) masih perlu dijalankan selepas domain disambung, kerana persekitaran pembangunan tidak dapat mencapai domain itu.

## Cara semakan dibuat
1. Semakan kod terhadap 7 Teknik Sekuriti (checklist dalaman) dan PDPA 2010 + pindaan 2024.
2. 217 ujian unit/integrasi (`npm test`), termasuk serentak, IDOR, XSS, formula, had kadar.
3. 7 senario e2e dalam Chromium (`npm run e2e`): daftar, tempah, double booking, semak status, dashboard (XSS + Cancel), demo, tiada ralat JS.
4. Pentest pasif `node tools/semak-keselamatan.mjs <URL> <slug>`: 35/35 lulus pada pelayan dev (header, fail sensitif, API tanpa sesi/token palsu, CSRF, webhook, Turnstile, kebocoran config, had kadar).

## 7 Teknik Sekuriti
| # | Teknik | Status | Bukti |
|---|--------|--------|-------|
| 1 | Tiada "Publish to Web" | LULUS | Sheet hanya dibaca/ditulis oleh Worker dengan token OAuth pemilik (skop `drive.file`). Sheet ID tidak didedahkan dalam config awam. |
| 2 | Kata laluan di-hash | T/B | Tiada kata laluan. Log masuk melalui Google. Token Google disulitkan AES-256-GCM. |
| 3 | Token sesi, divalidasi setiap permintaan | LULUS (diperbaiki) | Token HMAC 14 hari, disemak setiap permintaan. **Diperbaiki:** log keluar kini membatalkan token di server (versi sesi `sv`). |
| 4 | Semakan peranan di server | LULUS | Tenant ditentukan daripada sesi, bukan parameter. Token tenant A tidak boleh capai tenant B (tiada laluan yang menerima `tid`). Konsol platform semak `OWNER_EMAILS` setiap permintaan. |
| 5 | Had kadar | LULUS | `/book` 10/10 minit/IP, `/status` 10/min/IP + 6/Ref, review 3/10 minit. Login melalui kod Google (tidak boleh diteka). |
| 6 | Escape output, sanitasi Sheet | LULUS | Tiada `innerHTML` dengan data pengguna (semua `textContent`). Nilai bermula `= + - @ tab CR` diberi awalan `'`. CSV juga dineutralkan. CSP ketat tanpa `unsafe-inline`. |
| 7 | PDPA | LULUS (diperbaiki) | Notis + checkbox persetujuan pada borang, `/privasi` dan `/terma`, tiada PII pelanggan dalam KV/log. **Diperbaiki:** `/privasi` kini menyebut pemindahan rentas sempadan (Google, Cloudflare). |

## Risiko baki (diterima, dengan sebab)
| Tahap | Risiko | Mitigasi |
|-------|--------|----------|
| Sederhana | Token sesi studio disimpan dalam `localStorage`; jika ada XSS, token boleh dicuri. | CSP ketat (tiada skrip inline), tiada `innerHTML` data pengguna, log keluar membatalkan semua token. |
| Rendah | Webhook BCL tidak bertandatangan. | Kunci rahsia dalam URL + setiap order disemak semula terus dengan API BCL; idempotensi `bcl:<order>`. |
| Rendah | `ADMIN_TOKEN` tiada had kadar. | Rawak 256-bit, perbandingan masa tetap. Simpan dalam password manager sahaja. |
| Rendah | Sesi konsol platform (12 jam) tidak boleh dibatalkan satu per satu. | Buang emel dari `OWNER_EMAILS` membatalkan serta-merta; disimpan dalam `sessionStorage` (hilang bila tab ditutup). |
| Rendah | Bergantung pada skrip pihak ketiga (Google GIS, Turnstile). | Hanya domain tersebut dibenarkan dalam CSP. |

## PDPA ringkas
- **Peranan:** studio = pengguna data; platform = pemproses (data pelanggan terus ke Sheet studio).
- **Data dalam KV:** emel pemilik, nama studio, slug, ID Sheet, token Google disulitkan, licence, rekod bayaran (order, emel, jumlah). Tiada nama/telefon pelanggan.
- **Retention:** log webhook 90 hari; Log Sheet maks 5,000 baris; tempahan ikut studio (cadangan arkib 12 bulan).
- **Pelanggaran data (pindaan 2024):** jika berlaku kebocoran, maklumkan Pesuruhjaya PDP dalam 72 jam dan studio terjejas tanpa kelewatan. Langkah dalam manual pemilik.
- **DPO:** pada skala sekarang (data pelanggan tidak disimpan oleh platform) kemungkinan besar tidak mencapai ambang wajib DPO. Saya tidak pasti ambang tepat terkini; semak garis panduan JPDP sebelum skala besar.

## Perlu dibuat selepas domain disambung
```bash
node tools/semak-keselamatan.mjs https://booking.annurpro.com wakanda
```
Semua mesti LULUS. Semak juga di https://securityheaders.com (sasaran gred A).
