# Panduan Fasa 5: Licence, webhook BCL dan konsol platform

Selepas deploy, `/api/health` mesti tunjuk versi `0.5.0`.

Ringkasan apa yang baharu:
- Webhook BCL `/bcl/<BCL_WEBHOOK_KEY>`: bila pelanggan bayar di form BCL, licence emel Google mereka dilanjutkan secara automatik (bulanan +1 bulan, tahunan +12 bulan).
- Sistem TIDAK percaya isi webhook. Ia sentiasa semak semula transaksi terus dengan API BCL (perlu `BCL_API_TOKEN`), pastikan form betul (`BCL_FORM_ID`), status berjaya dan transaksi `live`.
- Order yang sama tidak boleh melanjutkan licence dua kali.
- Konsol platform `/platform/`: ringkasan (studio, percubaan, berbayar, MRR, hasil 30 hari), senarai tindakan, studio (gantung/padam), licence (+1/+3/+12 bulan, set tarikh, padam), bayaran, log webhook (90 hari), CSV registry, semak setup.
- Log masuk konsol: Google (emel dalam `OWNER_EMAILS`) atau `ADMIN_TOKEN`.

## Langkah 1: Dapatkan token API BCL (jangan tampal dalam chat)
Saya tidak pasti nama menu tepat dalam portal BCL sekarang, jadi cari salah satu ini:
1. Log masuk portal BCL (akaun yang memiliki form `annur-booking`).
2. Cari menu **Settings** / **Tetapan** > **API** / **Developer** / **API Token**.
3. Tekan **Generate** / **Create token**. Salin token (biasanya bermula `bcl_`).
4. Simpan dalam password manager anda.

## Langkah 2: Pasang `BCL_API_TOKEN` di Cloudflare
1. Cloudflare dashboard > **Workers & Pages** > **annur-booking** > **Settings** > **Variables and Secrets**.
2. Tekan **+ Add**. Type: **Secret**. Name: `BCL_API_TOKEN`. Value: tampal token dari Langkah 1.
3. Tekan **Deploy**.
4. Buka `/platform/` > tab **Setup** > **Semak setup sekarang**. `BCL_API_TOKEN` mesti hijau.

## Langkah 3: Tetapkan URL webhook dalam form BCL
URL webhook = alamat platform + `/bcl/` + nilai `BCL_WEBHOOK_KEY` yang anda simpan dalam password manager (Fasa 0).

Contoh bentuk (BUKAN nilai sebenar): `https://booking.annurpro.com/bcl/AbC123...xyz`

Jika domain `booking.annurpro.com` belum disambung, guna alamat workers.dev anda dahulu, dan tukar bila domain siap.

1. Portal BCL > **Forms** > buka form **Annur Booking** (ID 23030).
2. Cari bahagian **Webhook** (biasanya dalam tetapan form / Integrations).
3. Tampal URL webhook penuh. Hidupkan webhook. Simpan.
4. Jangan kongsi URL ini dengan sesiapa. Kunci dalam URL ialah satu-satunya perlindungan.

Sementara itu, dalam form BCL tukar label custom field emel kepada **"E-mel Google untuk sistem"** dan tambah field pilihan **"Nama studio"**. Sistem mengutamakan custom field emel; jika kosong, ia guna emel pembayar.

## Langkah 4: Log masuk konsol dengan Google
1. Pastikan emel anda ada dalam `OWNER_EMAILS` (pemboleh ubah di Cloudflare, sudah dipasang dalam Fasa 0).
2. Buka `/platform/` > **Log masuk dengan Google**. Pilih akaun pemilik.
3. Google hanya minta emel (tiada akses Drive). Token Google terus ditarik balik selepas log masuk. Sesi konsol tamat selepas 12 jam atau bila tab ditutup.

## Ujian
1. **Konsol**: tab Ringkasan, Studio dan Licence tunjuk studio ujian anda (percubaan 14 hari).
2. **Licence manual**: tab Licence > Urus > **+1 bulan**. Tarikh tamat bertambah sebulan. Kemudian **Simpan pelan dan tarikh** untuk pulangkan ke tarikh asal.
3. **Gantung**: tab Studio > Urus > **Gantung studio**. Halaman awam studio tunjuk "tidak tersedia" (tunggu hingga 30 saat) dan dashboard studio tunjuk "digantung". Tekan **Aktifkan semula**.
4. **Bayaran sebenar (RM1)**: untuk ujian, ubah harga sementara form BCL kepada RM1 (atau buat form ujian berasingan, tetapi ingat `BCL_FORM_ID` mesti sepadan). Bayar dengan emel Google akaun studio ujian. Dalam 1 minit:
   - tab **Log webhook** tunjuk satu baris hijau `lanjut`
   - tab **Bayaran** tunjuk order itu
   - tab **Licence**: pelan `bulanan`, tarikh tamat dilanjutkan
   - Pulangkan harga form kepada RM100 / RM1,000 selepas ujian.
5. **Webhook gagal**: jika log tunjuk merah (contoh `tiada-token-api` atau `api-401`), betulkan token, kemudian tab **Log webhook** > masukkan nombor order > **Semak dan proses**. Licence dilanjutkan sekali sahaja walaupun ditekan berulang kali.
6. **CSV**: Ringkasan > **Muat turun registry (CSV)**, buka dalam Excel.

Nota tentang jumlah RM1: sistem tentukan pelan ikut nama item (mengandungi "bulanan" atau "tahunan"). Jika item tiada nama, ia guna jumlah: RM150 ke atas = tahunan, kurang = bulanan. Jadi RM1 = 1 bulan.

## Hantar kepada Claude
Langkah 1 hingga 4 siap atau tersekat di mana, dan ujian 1 hingga 6 lulus atau gagal (tangkapan skrin konsol, JANGAN tangkap URL webhook atau token).
