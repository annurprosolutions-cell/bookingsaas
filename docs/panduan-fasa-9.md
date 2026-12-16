# Panduan Fasa 9: emel automatik, deposit + resit, QR, soalan tambahan, header, lupa Ref ID

Versi 0.9.0 · 16/12/2026

## Apa yang baharu

| Ciri | Siapa guna | Nota |
|---|---|---|
| Gambar header | Pemilik studio (Tetapan > Profil dan tema) | Pautan gambar landskap, lapisan gelap supaya tajuk terbaca |
| Emel pelanggan wajib | Pelanggan | Untuk salinan tempahan dan Ref ID |
| Soalan tambahan | Pemilik (Tetapan > Soalan tambahan) | Maks 5 soalan. Boleh tanya hanya bila add-on tertentu dipilih. Jawapan masuk lajur `maklumat_tambahan` |
| Bayaran: bank + QR | Pemilik (Tetapan > Bayaran dan deposit) | QR disimpan dalam Drive pemilik studio, dipapar selepas tempah sahaja |
| Deposit wajib + resit | Pelanggan muat naik, pemilik sahkan | Gambar dimampatkan di telefon (JPG/PNG, maks 3 kali). Resit masuk folder Drive pemilik studio, pautan masuk Sheet |
| Batal automatik | Sistem | Tiada resit dalam tempoh bayar (lalai 60 minit, 15 hingga 1440) -> CANCEL oleh "sistem", slot dibuka semula. Tidak berlaku jika resit sudah dihantar atau pemilik sudah mengubah tempahan |
| Lupa Ref ID | Pelanggan (tab Status) | Cari dengan nombor telefon + tarikh sesi |
| Emel automatik | Pemilik hidupkan di tab Akaun | Dihantar dari Gmail studio sendiri (skop `gmail.send`, hantar sahaja) |

Sheet studio sedia ada dinaik taraf sendiri: 4 lajur baharu (`maklumat_tambahan`, `resit_url`, `resit_pada`, `resit_bil`) ditambah di hujung tab Tempahan pada tempahan pertama selepas deploy. Tiada data lama diubah.

## Langkah yang ANDA perlu buat di Google Cloud Console

Emel automatik perlukan kebenaran Gmail "hantar sahaja". Tanpa langkah ini, butang "Hidupkan emel automatik" akan gagal atau pemilik studio nampak amaran "Google hasn't verified this app". Ciri lain (resit, QR, soalan, header) TIDAK perlukan langkah ini.

### A. Hidupkan Gmail API

1. Buka https://console.cloud.google.com dan pastikan projek Annur Booking dipilih (menu di bahagian atas, sebelah logo Google Cloud).
2. Menu kiri (tiga garis) > **APIs & Services** > **Library**.
3. Dalam kotak carian, taip `Gmail API`, tekan Enter.
4. Klik **Gmail API** > tekan **Enable**. Tunggu sehingga halaman API terbuka.

### B. Tambah skop gmail.send

1. Menu kiri > **Google Auth Platform** > **Data Access**.
2. Tekan **Add or remove scopes**.
3. Dalam kotak penapis, taip `gmail.send`.
4. Tanda kotak `.../auth/gmail.send` ("Send email on your behalf"). Ia akan disenaraikan di bawah **Your sensitive scopes**.
5. Tekan **Update** di bawah panel, kemudian **Save** di bawah halaman Data Access.

Nota: skop `drive.file`, `openid` dan `email` tidak disenaraikan di situ sebelum ini kerana ia skop biasa. Itu normal.

### C. Hantar untuk verifikasi (skop sensitif)

1. Menu kiri > **Google Auth Platform** > **Verification Center** (atau butang "Prepare for verification" yang muncul selepas Save).
2. Isi justifikasi skop. Cadangan teks (boleh salin):

   > Annur Booking is a booking system for photo studios. Studio owners can optionally turn on "automatic email" in their dashboard. We use gmail.send only to send booking confirmation and deposit confirmation emails from the studio owner's own Gmail address to the studio's customers, and new-booking notifications to the owner. We never read, search, modify or delete any email. The scope is requested incrementally, only when the owner clicks "Turn on automatic email".

3. Video demo (YouTube, Unlisted, 2 hingga 3 minit). Rakam skrin dalam bahasa Inggeris atau dengan sari kata Inggeris:
   1. Buka booking.annurpro.com, log masuk sebagai pemilik studio.
   2. Tab Akaun > tekan "Hidupkan emel automatik". Tunjukkan skrin kebenaran Google dengan nama aplikasi dan skop "Send email on your behalf" (bar alamat mesti nampak client ID).
   3. Tunjukkan emel ujian yang sampai ke inbox pemilik.
   4. Buka halaman studio, buat satu tempahan dengan emel pelanggan, tunjukkan emel pengesahan yang sampai.
   5. Tunjukkan butang "Matikan emel automatik".
4. Pastikan pautan dasar privasi `https://booking.annurpro.com/privasi` (sudah dikemas kini dengan perenggan gmail.send dan Limited Use).
5. Tekan **Submit**. Google biasanya membalas melalui emel dalam 3 hingga 5 hari bekerja; mungkin minta pembetulan.

Semasa menunggu: pemilik studio masih boleh hidupkan emel automatik, tetapi Google akan tunjuk amaran "Google hasn't verified this app" (tekan Advanced > Go to ...). Had 100 pengguna untuk skop sensitif sebelum lulus. Jika anda tidak mahu pelanggan pertama nampak amaran itu, jangan promosikan emel automatik sehingga lulus.

## Ujian selepas deploy (klik demi klik)

1. Log masuk dashboard studio ujian anda.
2. **Tetapan > Bayaran dan deposit**: isi deposit (cth RM50), tanda "Deposit wajib dengan resit", tempoh 60, isi bank. Tekan "Muat naik gambar QR" dan pilih gambar QR DuitNow anda. Tekan Simpan.
3. **Tetapan > Soalan tambahan**: tambah "Alamat penghantaran", jenis jawapan panjang, wajib, tanda add-on Frame. Simpan.
4. **Tetapan > Profil dan tema**: tampal pautan gambar header. Simpan.
5. Buka halaman studio dalam telefon (tab inkognito). Semak header. Tempah satu slot dengan add-on Frame: soalan alamat mesti muncul. Emel kini wajib.
6. Halaman "Tempahan diterima": semak kad bayaran (bank, butang Salin, QR, masa tamat). Tekan "Muat naik resit", pilih gambar skrin.
7. Dalam Google Drive anda, folder "Annur Booking - <nama studio> (fail resit dan QR)" mesti ada fail `resit-AB-xxxxxx-1.jpg`.
8. Dashboard > Tempahan: cip "Perlu semak (1)". Tekan "Lihat resit", kemudian "Sahkan deposit".
9. Buat satu lagi tempahan TANPA resit. Selepas 60 minit, semak status: mesti "Dibatalkan" dan slot kosong semula.
10. Tab Status > "Lupa Ref ID?": isi telefon + tarikh sesi, Ref ID mesti muncul.
11. (Selepas langkah A dan B di atas) Tab Akaun > "Hidupkan emel automatik" > tanda kotak Gmail. Semak emel ujian dalam inbox. Buat tempahan dengan emel lain anda: emel pengesahan mesti sampai.

## Amaran untuk pemilik studio

- **Resit boleh dipalsukan.** Sentiasa semak duit betul-betul masuk akaun bank sebelum tekan "Sahkan deposit".
- Resit pelanggan mengandungi maklumat bank mereka. Fail ini dalam Drive anda; jangan kongsi folder itu.
- Jika anda padam folder resit dalam Drive, sistem cipta folder baharu secara automatik pada muat naik seterusnya.
