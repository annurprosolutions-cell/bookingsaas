# Panduan ujian Fasa 6: PWA, demo, landing, privasi dan terma

Selepas deploy, `/api/health` mesti tunjuk versi `0.6.0`. Tiada setup baharu di Google, Cloudflare atau BCL.

## Perlu anda isi (pilihan tetapi disyorkan)
Dalam `config.js` (repo GitHub, boleh edit terus di laman GitHub > fail > ikon pensel):
- `supportWhatsapp`: nombor WhatsApp sokongan, contoh `60123456789`
- `supportEmail`: emel sokongan perniagaan (bukan emel peribadi jika tidak mahu ia awam)

Kedua-duanya dipaparkan di footer landing, `/privasi` dan `/terma`. Jika kosong, tiada pautan dipaparkan. Google biasanya mahu ada cara hubungi dalam dasar privasi semasa semakan branding.

## Ujian 1: Landing (S-01)
1. Buka `/` di telefon. Ada hero, masalah, ciri dengan tangkapan skrin, harga RM100 / RM1,000, soalan lazim, butang melekat di bawah.
2. Tiada skrol mendatar. Butang "Cuba demo dulu" dan "Mula percubaan" berfungsi.

## Ujian 2: Mod demo (S-22)
1. Buka `/?demo` (terus ke `/demo/`). Pita kuning "Mod demo, data contoh" di atas.
2. Buat tempahan penuh. Langkah anti-spam dilangkau. Dapat Ref ID.
3. Tekan "Lihat dashboard studio" pada pita. Tempahan tadi ada dalam senarai. Tukar status, ubah tetapan harga, luluskan review.
4. Kembali ke halaman pelanggan: perubahan nampak. "Set semula" kembalikan data contoh.
5. Tiada login Google diminta. Data hanya dalam tab pelayar itu.

## Ujian 3: Pasang ke telefon (PWA)
1. Android Chrome: buka `/namastudio`, tunggu sebentar. Butang "Pasang ke skrin utama" muncul di bawah kad Lokasi (atau guna menu Chrome > Install app).
2. iPhone Safari: arahan Kongsi > Add to Home Screen dipaparkan.
3. Ikon dan nama studio betul di skrin utama. Logo studio digunakan jika ada, jika tidak ikon kalendar biru.
4. Buka sekali, kemudian matikan internet dan buka semula: halaman terakhir masih dipaparkan (tempahan baharu tetap perlukan internet).
5. Dashboard `/app/` juga boleh dipasang sebagai "Annur Booking Studio".

## Ujian 4: Privasi dan terma (S-20)
1. Buka `/privasi` dan `/terma`. Kandungan dalam BM, ada penyataan Google API Limited Use.
2. Borang tempahan pelanggan: pautan "Notis privasi" membuka `/privasi`.

## Perlu keputusan anda
- **Polisi bayaran balik** dalam `/terma` seksyen 3 ialah DRAF saya: tiada bayaran balik selepas licence aktif, kecuali caj berganda atau ralat sistem, tuntutan dalam 7 hari. Sahkan atau beritahu saya versi anda.
- **Padam akaun**: `/privasi` menyatakan rekod licence dan penanda percubaan dikekalkan selepas padam akaun (supaya baki licence tidak hilang dan percubaan tidak diulang). BSD asal kata registry dipadam sepenuhnya. Sahkan pendekatan ini.

## Hantar kepada Claude
Ujian 1 hingga 4 lulus atau gagal (tangkapan skrin jika gagal), dan keputusan untuk dua perkara di atas.
