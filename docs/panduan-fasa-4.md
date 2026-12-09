# Panduan ujian Fasa 4: Dashboard studio

Perlu studio ujian (Fasa 2) dan sekurang-kurangnya satu tempahan (Fasa 3). Buka `https://booking.annurpro.com/app/`. Mesti tunjuk versi `0.4.0` di `/api/health`.

## Ujian 1: Tempahan harian (S-05)
1. Tab **Tempahan** > **Harian**. Pilih tarikh tempahan ujian.
2. Kad tempahan: masa slot, nama, telefon (tekan untuk telefon), pautan WhatsApp, pax, jumlah.
3. Tukar status dari **Pending** ke **Deposit** guna dropdown. Mesej "Status ...: Deposit" keluar. Semak Sheet: lajur status berubah, `dikemas_kini_oleh` = admin, satu baris baharu dalam tab **Log** (tanpa nama pelanggan).

## Ujian 2: Cancel melepaskan slot serta-merta
1. Tukar status kepada **Cancel** (sahkan).
2. Buka halaman awam, pilih tarikh dan slot sama: slot kini boleh dipilih (tanpa tunggu 5 minit).
3. Cuba tukar semula ke Pending selepas orang lain ambil slot itu: mesej "slot asal sudah diambil".

## Ujian 3: Edit tempahan (S-07)
1. Tekan **Edit** pada satu tempahan. Tukar slot ke masa lain dan tekan **Simpan**.
2. Slot yang penuh tidak boleh dipilih. Harga slot dikira semula.

## Ujian 4: Senarai penuh dan CSV (S-06)
1. **Senarai penuh** > cari nama atau nombor telefon.
2. Tekan **Muat turun CSV** dan buka dalam Excel. Huruf dan nombor dipaparkan betul.

## Ujian 5: Tetapan (S-08)
1. Tab **Tetapan** > **Harga dan add-on** > tukar harga > **Simpan**.
2. Buka (atau muat semula) halaman awam: harga baharu terus dipaparkan.
3. **Slot** > tambah satu slot, nyahaktif satu slot > **Simpan**. Cuba buang slot yang ada tempahan: mesti ditolak.
4. **Hari special** dan **Tarikh tutup**: tambah satu tarikh setiap satu, semak kalendar awam (kuning dan kelabu).
5. Matikan **Terima tempahan baharu**: halaman awam tunjuk "Tempahan ditutup". Hidupkan semula.

## Ujian 6: Review (S-09, S-18)
1. Di halaman awam > **Review** > tulis review.
2. Review TIDAK dipaparkan sehingga diluluskan.
3. Dashboard > **Review** > **Lulus**. Halaman awam kini tunjuk review dan purata bintang.

## Hantar kepada Claude
Ujian 1 hingga 6: lulus atau gagal, dengan tangkapan skrin jika gagal.
