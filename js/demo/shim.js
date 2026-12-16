// Mod demo S-22 (F-01): semua panggilan /api/* dijawab dalam pelayar dengan data contoh.
// Tiada Google, tiada Sheet, tiada server. Data disimpan dalam sessionStorage tab ini sahaja.
// Aktif di /demo/ (halaman awam) dan /app/?demo (dashboard).
import { seedSlots, seedTetapan, resolveTetapan, publicTetapan, paymentInfo } from '../core/sheet-schema.js';
import { tamatPadaMs, isoMalaysia } from '../core/deposit.js';
import { AvailabilityIndex, slotAvailability, groupByKumpulan, checkCapacity, checkStatusChange, kapasitiSlot, slotIdList, bilikAktif, keadaanBilik } from '../core/availability.js';
import { computeBooking, pricePerSlot, isSpecialDate, toSen } from '../core/pricing.js';
import { validateBookingInput, validateReviewInput, validateTetapan, validateSlotList, validateAddonList, validateBannerList, validateDateList, validateBilikList, senaraiGambar, generateRef, normalizePhone, isValidPhone, STATUSES, parseSoalan, validateJawapan, validateCariQuery, isValidRef } from '../core/validate.js';
import { addDays, isValidDate } from '../core/dates.js';

const aktif = location.pathname.startsWith('/demo') || (location.pathname.startsWith('/app') && new URLSearchParams(location.search).has('demo'));

const pad = (n) => String(n).padStart(2, '0');
function nowMY() {
  const d = new Date(Date.now() + 8 * 3600000);
  return { today: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, iso: d.toISOString().slice(0, 19) + '+08:00' };
}
const fromSen = (s) => Math.round(s) / 100;
const byOrder = (a, b) => (a.susunan ?? 0) - (b.susunan ?? 0);

function seed() {
  const { today, iso } = nowMY();
  const tetapan = seedTetapan({
    nama_studio: 'Studio Contoh',
    whatsapp: '60123456789',
    alamat: 'No. 1, Jalan Contoh\n43000 Kajang, Selangor',
    maps_url: 'https://maps.google.com/?q=Kajang',
    waktu_pagi: '09:00 - 12:00',
    waktu_petang: '14:20 - 18:00',
    waktu_malam: '21:00 - 23:00',
    warna_utama: '#2563EB',
    harga_normal: 80,
    harga_special: 100,
    deposit: 50,
    arahan_deposit: 'Ini mod demo. Tulis Ref ID dalam rujukan bayaran.',
    deposit_wajib: true,
    tempoh_bayar_minit: 60,
    bank_nama: 'Maybank (contoh)',
    bank_akaun: '1122 3344 5566',
    bank_pemegang: 'Studio Contoh Enterprise',
    soalan_tambahan: JSON.stringify([{ id: 'Q1', label: 'Alamat penghantaran frame', jenis: 'panjang', wajib: true, addon_ids: ['A01'] }]),
    ticker: 'Mod demo: semua data adalah contoh. Cuba buat tempahan!'
  });
  const slots = seedSlots('raya');
  const addons = [
    { addon_id: 'A01', nama: 'Frame A4', harga: 30, aktif: true, susunan: 1 },
    { addon_id: 'A02', nama: 'Cetakan tambahan 4R', harga: 10, aktif: true, susunan: 2 }
  ];
  // Contoh bilik/tema (ciri pilihan Fasa 10). Gambar kosong = latar gradien warna studio.
  const bilik = [
    { bilik_id: 'R01', nama: 'Bilik Tradisional', tema: 'Tradisional', keterangan: 'Latar songket dan pelamin kecil, muat 12 orang', gambar_url: '/img/demo/tradisional-1.svg\n/img/demo/tradisional-2.svg\n/img/demo/tradisional-3.svg', aktif: true, susunan: 1 },
    { bilik_id: 'R02', nama: 'Bilik Moden', tema: 'Moden', keterangan: 'Latar putih minimalis, lampu studio penuh', gambar_url: '/img/demo/moden-1.svg\n/img/demo/moden-2.svg\n/img/demo/moden-3.svg', aktif: true, susunan: 2 },
    { bilik_id: 'R03', nama: 'Taman Raya', tema: 'Taman', keterangan: 'Latar bunga dan pelita, sesuai untuk keluarga besar', gambar_url: '/img/demo/taman-1.svg\n/img/demo/taman-2.svg\n/img/demo/taman-3.svg', aktif: true, susunan: 3 }
  ];
  const mk = (n, tarikh, ids, nama, status, dewasa, kanak, bid = 'R01') => {
    const h = computeBooking({ tarikh, slotIds: ids, addonIds: [], settings: resolveTetapan(tetapan), slots, addons, hariSpecial: [] });
    const b = bilik.find((x) => x.bilik_id === bid);
    return { ref: 'AB-DEMO' + n, dicipta_pada: iso, nama, telefon: '60120000' + String(n).padStart(3, '0'), emel: '', tarikh, slot_ids: h.slot_ids.join(', '), slot_label: h.slot_label, bil_slot: h.bil_slot, dewasa, kanak, addon: '', harga_slot: h.harga_slot, harga_addon: 0, jumlah: h.jumlah, status, catatan: '', persetujuan_pdpa: 'TRUE ' + iso, dikemas_kini_pada: iso, dikemas_kini_oleh: 'admin', maklumat_tambahan: '', resit_url: '', resit_pada: '', resit_bil: 0, bilik_id: b.bilik_id, bilik_nama: b.nama };
  };
  return {
    tetapan,
    slots,
    addons,
    bilik,
    banners: [],
    hari_special: [{ tarikh: addDays(today, 3), label: 'Hari Raya (contoh)' }],
    tarikh_tutup: [{ tarikh: addDays(today, 5), sebab: 'Cuti studio (contoh)' }],
    reviews: [
      { id: 'RV-DEMO01', dicipta_pada: iso, tarikh: addDays(today, -2), nama: 'Pelanggan Contoh A', bintang: 5, komen: 'Contoh review. Gambar cantik dan proses tempahan mudah.', status: 'LULUS' },
      { id: 'RV-DEMO02', dicipta_pada: iso, tarikh: addDays(today, -1), nama: 'Pelanggan Contoh B', bintang: 4, komen: 'Contoh review yang menunggu kelulusan.', status: 'MENUNGGU' }
    ],
    tempahan: [
      mk(1, today, ['S02'], 'Contoh Aminah', 'DEPOSIT', 4, 2),
      mk(2, today, ['S05', 'S06'], 'Contoh Hafiz', 'PENDING', 8, 3, 'R02'),
      mk(3, today, ['S12'], 'Contoh Siti', 'SELESAI', 3, 0, 'R03'),
      mk(4, addDays(today, 1), ['S10'], 'Contoh Daniel', 'PENDING', 2, 1, 'R01'),
      mk(5, today, ['S02'], 'Contoh Farah', 'DEPOSIT', 5, 1, 'R02')
    ]
  };
}

const KEY = 'annur_demo_state_v4';
let D;
function load() {
  try {
    D = JSON.parse(sessionStorage.getItem(KEY) || 'null');
  } catch {
    D = null;
  }
  if (!D || !D.tetapan) D = seed();
  if (!Array.isArray(D.bilik)) D.bilik = [];
}
const save = () => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(D));
  } catch {
    /* abaikan */
  }
};

const settings = () => resolveTetapan(D.tetapan);

// Lepaskan tempahan deposit wajib yang tiada resit selepas tempoh bayar (sama seperti server)
function expireDemo() {
  const s = settings();
  const { iso } = nowMY();
  let ubah = false;
  for (const t of D.tempahan) {
    const m = tamatPadaMs(t, s);
    if (m !== null && Date.now() >= m) {
      t.status = 'CANCEL';
      t.dikemas_kini_oleh = 'sistem';
      t.dikemas_kini_pada = iso;
      ubah = true;
    }
  }
  if (ubah) save();
}

function statusView(t) {
  const s = settings();
  const tamat = tamatPadaMs(t, s);
  return {
    tempahan: {
      ref: t.ref, tarikh: t.tarikh, slot_label: t.slot_label, ...(t.bilik_nama ? { bilik_nama: t.bilik_nama } : {}), bil_slot: t.bil_slot, dewasa: t.dewasa, kanak: t.kanak, jumlah: t.jumlah, status: t.status,
      resit: !!t.resit_pada, resit_bil: t.resit_bil || 0, tamat_pada: tamat ? isoMalaysia(tamat) : null,
      tamat_tempoh: t.status === 'CANCEL' && t.dikemas_kini_oleh === 'sistem'
    },
    bayaran: t.status === 'PENDING' ? { ...paymentInfo(s), ada_qr: false, maks_resit: 3 } : null
  };
}
const idx = (exclude) => new AvailabilityIndex(D.tempahan.filter((t) => t !== exclude));
const res = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const err = (status, kod, mesej, extra = {}) => res({ ok: false, kod, mesej, ...extra }, status);

function publicConfig() {
  const { today } = nowMY();
  const s = settings();
  const lulus = D.reviews.filter((r) => r.status === 'LULUS');
  const base = { ok: true, slug: 'demo', hari_ini: today, tertutup: null, demo: true };
  if (!s.tempahan_aktif) return { ...base, tertutup: 'ditutup', studio: { nama_studio: s.nama_studio, logo_url: s.logo_url, warna_utama: s.warna_utama, whatsapp: s.whatsapp, alamat: s.alamat, maps_url: s.maps_url } };
  return {
    ...base,
    studio: publicTetapan(s),
    soalan: parseSoalan(s.soalan_tambahan),
    ada_qr: false,
    banners: D.banners.filter((b) => b.aktif !== false).sort(byOrder).map((b) => b.url),
    addons: D.addons.filter((a) => a.aktif).sort(byOrder).map((a) => ({ addon_id: a.addon_id, nama: a.nama, harga: a.harga ?? 0 })),
    hari_special: D.hari_special.filter((h) => h.tarikh >= today),
    tarikh_tutup: D.tarikh_tutup.filter((h) => h.tarikh >= today),
    ada_slot: D.slots.some((x) => x.aktif),
    bilik: bilikAktif(D.bilik).map((b) => ({ bilik_id: b.bilik_id, nama: b.nama, tema: b.tema || '', keterangan: b.keterangan || '', gambar: senaraiGambar(b.gambar_url) })),
    reviews: {
      jumlah: lulus.length,
      purata: lulus.length ? Math.round((lulus.reduce((t, r) => t + r.bintang, 0) / lulus.length) * 10) / 10 : null,
      senarai: lulus.map((r) => ({ tarikh: r.tarikh, nama: r.nama, bintang: r.bintang, komen: r.komen }))
    }
  };
}

async function publicApi(op, method, q, body) {
  const { today, iso } = nowMY();
  const s = settings();
  expireDemo();
  if (op === 'config') return res(publicConfig());
  if (op === 'reviews' && method === 'GET') return res({ ok: true, reviews: publicConfig().reviews });
  if (op === 'slots') {
    const date = q.get('date') || '';
    if (!isValidDate(date)) return err(400, 'tarikh', 'Tarikh tidak sah.');
    const tutup = D.tarikh_tutup.find((t) => t.tarikh === date);
    return res({
      ok: true,
      tarikh: date,
      lampau: date < today,
      tutup: tutup ? { sebab: tutup.sebab || '' } : null,
      jenis_hari: isSpecialDate(date, D.hari_special) ? 'special' : 'normal',
      harga_seslot: pricePerSlot(date, s, D.hari_special),
      sesi: groupByKumpulan(slotAvailability(date, D.slots, idx(), D.bilik)).map((g) => ({ kumpulan: g.kumpulan, slots: g.slots.map((x) => ({ slot_id: x.slot_id, label: x.label, tinggal: x.tinggal, penuh: x.penuh, ...(x.bilik ? { bilik: x.bilik } : {}) })) }))
    });
  }
  if (op === 'book') {
    if (!s.tempahan_aktif) return err(403, 'tertutup', 'Tempahan ditutup buat masa ini.', { tertutup: 'ditutup' });
    const { turnstile, ...input } = body; // eslint-disable-line no-unused-vars
    const v = validateBookingInput(input, { today, maksDewasa: s.maks_dewasa, closed: Object.fromEntries(D.tarikh_tutup.map((t) => [t.tarikh, t.sebab || ''])) });
    if (!v.ok) return err(400, 'tidak-sah', 'Sila semak maklumat yang ditanda.', { errors: v.errors });
    const val = v.value;
    const jw = validateJawapan(parseSoalan(s.soalan_tambahan), val.jawapan, val.addon_ids);
    if (!jw.ok) return err(400, 'tidak-sah', 'Sila semak maklumat yang ditanda.', { errors: jw.errors });
    const h = computeBooking({ tarikh: val.tarikh, slotIds: val.slot_ids, addonIds: val.addon_ids, settings: s, slots: D.slots, addons: D.addons, hariSpecial: D.hari_special });
    if (!h.ok) return err(409, 'slot-diambil', 'Slot tidak lagi tersedia. Sila pilih slot lain.');
    const aktifBilik = bilikAktif(D.bilik);
    const bilik = aktifBilik.length ? D.bilik.find((b) => b.bilik_id === val.bilik_id) : null;
    const cap = checkCapacity(idx(), { tarikh: val.tarikh, slotIds: h.slot_ids, bilikId: aktifBilik.length ? val.bilik_id : '' }, D.slots, { bilik: D.bilik, wajibBilik: true });
    if (cap.kod_bilik === 'wajib') return err(400, 'tidak-sah', 'Sila pilih bilik studio.', { errors: { bilik_id: 'Sila pilih bilik studio.' } });
    if (cap.kod_bilik) return err(409, 'bilik-tiada', 'Bilik yang dipilih tidak lagi tersedia. Sila pilih bilik lain.');
    if (!cap.ok && bilik) return err(409, 'bilik-diambil', `${bilik.nama} baru diambil orang lain. Sila pilih bilik atau slot lain.`, { bilik_id: bilik.bilik_id });
    if (!cap.ok) return err(409, 'slot-diambil', 'Slot baru diambil orang lain. Sila pilih slot lain.', { slot_ids: cap.conflicts.map((x) => x.slot_id) });
    const rec = { ref: generateRef(new Set(D.tempahan.map((t) => t.ref))), dicipta_pada: iso, nama: val.nama, telefon: val.telefon, emel: val.emel, tarikh: val.tarikh, slot_ids: h.slot_ids.join(', '), slot_label: h.slot_label, bil_slot: h.bil_slot, dewasa: val.dewasa, kanak: val.kanak, addon: h.addon, harga_slot: h.harga_slot, harga_addon: h.harga_addon, jumlah: h.jumlah, status: 'PENDING', catatan: val.catatan, persetujuan_pdpa: 'TRUE ' + iso, dikemas_kini_pada: iso, dikemas_kini_oleh: 'pelanggan', maklumat_tambahan: jw.teks, resit_url: '', resit_pada: '', resit_bil: 0, bilik_id: bilik ? bilik.bilik_id : '', bilik_nama: bilik ? bilik.nama : '' };
    D.tempahan.push(rec);
    save();
    return res({
      ok: true,
      ref: rec.ref,
      tempahan: { tarikh: rec.tarikh, slot_label: rec.slot_label, bil_slot: rec.bil_slot, dewasa: rec.dewasa, kanak: rec.kanak, addon: rec.addon, harga_slot: rec.harga_slot, harga_addon: rec.harga_addon, jumlah: rec.jumlah, jenis_hari: h.jenis_hari, status: rec.status, maklumat_tambahan: rec.maklumat_tambahan, bilik_nama: rec.bilik_nama },
      bayaran: { ...paymentInfo(s), ada_qr: false, tamat_pada: tamatPadaMs(rec, s) ? isoMalaysia(tamatPadaMs(rec, s)) : null }
    });
  }
  if (op === 'status') {
    const ref = String(body.ref || '').trim().toUpperCase();
    const tel = normalizePhone(body.telefon);
    const t = D.tempahan.find((x) => x.ref === ref && x.telefon === tel);
    if (!t) return err(404, 'tiada', 'Tiada tempahan sepadan. Semak Ref ID dan nombor telefon.');
    return res({ ok: true, ...statusView(t) });
  }
  if (op === 'cari') {
    const v = validateCariQuery(body);
    if (!v.ok) return err(400, 'tidak-sah', 'Masukkan nombor telefon dan tarikh yang betul.');
    const jumpa = D.tempahan.filter((x) => x.telefon === v.telefon && x.tarikh === v.tarikh).slice(0, 10);
    if (!jumpa.length) return err(404, 'tiada', 'Tiada tempahan sepadan. Semak nombor telefon dan tarikh tempahan.');
    return res({ ok: true, tempahan: jumpa.map((x) => ({ ref: x.ref, tarikh: x.tarikh, slot_label: x.slot_label, ...(x.bilik_nama ? { bilik_nama: x.bilik_nama } : {}), status: x.status })) });
  }
  if (op === 'resit') {
    const ref = String(body.ref || '').trim().toUpperCase();
    const t = isValidRef(ref) ? D.tempahan.find((x) => x.ref === ref && x.telefon === normalizePhone(body.telefon)) : null;
    if (!t) return err(404, 'tiada', 'Tiada tempahan sepadan. Semak Ref ID dan nombor telefon.');
    if (t.status === 'CANCEL') return err(409, 'batal', t.dikemas_kini_oleh === 'sistem' ? 'Tempoh bayaran deposit sudah tamat dan slot telah dilepaskan. Sila buat tempahan baharu.' : 'Tempahan ini telah dibatalkan.');
    if (t.status !== 'PENDING') return err(409, 'sudah-sah', 'Deposit tempahan ini sudah disahkan. Tiada resit diperlukan.');
    if ((t.resit_bil || 0) >= 3) return err(429, 'had-resit', 'Had 3 kali muat naik dicapai. Sila hubungi studio melalui WhatsApp.');
    if (typeof body.gambar !== 'string' || !/^data:image\/(jpeg|png);base64,/.test(body.gambar)) return err(400, 'gambar', 'Gambar resit tidak sah.');
    t.resit_pada = iso;
    t.resit_bil = (t.resit_bil || 0) + 1;
    t.dikemas_kini_pada = iso;
    t.dikemas_kini_oleh = 'pelanggan';
    save();
    return res({ ok: true, mesej: 'Resit diterima (mod demo: gambar tidak disimpan). Studio akan menyemak dan mengesahkan deposit anda.', ...statusView(t) });
  }
  if (op === 'reviews') {
    const v = validateReviewInput(body);
    if (!v.ok) return err(400, 'tidak-sah', 'Sila semak maklumat yang ditanda.', { errors: v.errors });
    D.reviews.unshift({ id: 'RV-' + generateRef(new Set()).slice(3), dicipta_pada: iso, tarikh: today, ...v.value, status: 'MENUNGGU' });
    save();
    return res({ ok: true, mesej: 'Terima kasih. Review anda akan dipaparkan selepas disemak oleh studio. (Mod demo: luluskan di dashboard demo.)' });
  }
  return err(404, 'tiada', 'Tidak dijumpai');
}

function me() {
  const { today } = nowMY();
  const s = settings();
  return {
    ok: true,
    demo: true,
    email: 'demo@contoh.com',
    studio: { slug: 'demo', nama: s.nama_studio, url: location.origin + '/demo/', sheetUrl: '', conn: 'ok', sheet: 'ok', status: 'aktif', perluSetup: false, gmail: '' },
    licence: { plan: 'percubaan', expires: addDays(today, 13), state: 'aktif', allowed: true, daysLeft: 13, reason: null, notice: { level: 'info', kod: 'percubaan' } },
    buyUrl: '/daftar/',
    harga: { bulan: 150, tahun: 1000 }
  };
}

function bookingsList(q) {
  const tarikh = q.get('date') || '';
  const status = q.get('status') || '';
  const cari = (q.get('q') || '').trim().toLowerCase();
  let rows = D.tempahan.slice();
  if (tarikh) rows = rows.filter((x) => x.tarikh === tarikh);
  if (status) rows = rows.filter((x) => x.status === status);
  if (cari) rows = rows.filter((x) => (x.ref + ' ' + x.nama + ' ' + x.telefon).toLowerCase().includes(cari));
  const order = new Map(D.slots.slice().sort(byOrder).map((x, i) => [x.slot_id, i]));
  const first = (x) => Math.min(...slotIdList(x.slot_ids).map((id) => order.get(id) ?? 999), 999);
  rows.sort((a, b) => a.tarikh.localeCompare(b.tarikh) || first(a) - first(b));
  const hidup = rows.filter((x) => x.status !== 'CANCEL');
  return res({
    ok: true,
    tempahan: rows,
    slots: D.slots.slice().sort(byOrder).map((x) => ({ slot_id: x.slot_id, label: x.label, kumpulan: x.kumpulan, aktif: x.aktif })),
    ringkasan: { bil: hidup.length, pax: hidup.reduce((t, x) => t + (x.dewasa || 0) + (x.kanak || 0), 0), jumlah: fromSen(hidup.reduce((t, x) => t + toSen(x.jumlah || 0), 0)) }
  });
}

function updateBooking(ref, ch) {
  const { today, iso } = nowMY();
  const old = D.tempahan.find((x) => x.ref === ref);
  if (!old) return err(404, 'tiada', 'Tempahan tidak dijumpai.');
  const next = { ...old };
  if ('status' in ch) {
    if (!STATUSES.includes(ch.status)) return err(400, 'tidak-sah', 'Status tidak sah.');
    next.status = ch.status;
  }
  for (const k of ['nama', 'emel', 'catatan']) if (k in ch) next[k] = String(ch[k] || '').trim().slice(0, 200);
  if ('telefon' in ch) {
    const t = normalizePhone(ch.telefon);
    if (!isValidPhone(t)) return err(400, 'tidak-sah', 'Sila semak maklumat yang ditanda.', { errors: { telefon: 'Nombor telefon tidak sah.' } });
    next.telefon = t;
  }
  if ('tarikh' in ch) {
    if (!isValidDate(ch.tarikh) || (ch.tarikh !== old.tarikh && ch.tarikh < today)) return err(400, 'tidak-sah', 'Sila semak maklumat yang ditanda.', { errors: { tarikh: 'Tarikh tidak sah.' } });
    next.tarikh = ch.tarikh;
  }
  if ('bilik_id' in ch) {
    const b = D.bilik.find((x) => x.bilik_id === ch.bilik_id);
    if (ch.bilik_id && !b) return err(400, 'tidak-sah', 'Bilik tidak wujud.', { errors: { bilik_id: 'Bilik tidak wujud.' } });
    next.bilik_id = b ? b.bilik_id : '';
    next.bilik_nama = b ? b.nama : '';
  }
  let ids = slotIdList(old.slot_ids);
  if (Array.isArray(ch.slot_ids) && ch.slot_ids.length) ids = ch.slot_ids.map(String);
  const ubah = next.tarikh !== old.tarikh || ids.join(',') !== slotIdList(old.slot_ids).join(',');
  const ubahBilik = String(next.bilik_id || '') !== String(old.bilik_id || '');
  if ((ubah || ubahBilik) && next.status !== 'CANCEL') {
    const cap = checkCapacity(idx(old), { tarikh: next.tarikh, slotIds: ids, bilikId: next.bilik_id }, D.slots, { allowInactive: true, bilik: D.bilik });
    if (!cap.ok) return err(409, 'slot-diambil', 'Slot atau bilik sudah penuh pada tarikh itu.');
  }
  if (ubah) {
    const per = pricePerSlot(next.tarikh, settings(), D.hari_special) ?? 0;
    next.slot_ids = ids.join(', ');
    next.slot_label = ids.map((id) => (D.slots.find((x) => x.slot_id === id) || {}).label || id).join(', ');
    next.bil_slot = ids.length;
    next.harga_slot = fromSen(toSen(per) * ids.length);
    next.jumlah = fromSen(toSen(next.harga_slot) + toSen(next.harga_addon || 0));
  } else if (!ubahBilik && old.status === 'CANCEL' && next.status !== 'CANCEL') {
    if (!checkStatusChange(idx(old), old, next.status, D.slots, D.bilik).ok) return err(409, 'slot-diambil', 'Slot asal tempahan ini sudah diambil orang lain.');
  }
  next.dikemas_kini_pada = iso;
  next.dikemas_kini_oleh = 'admin';
  D.tempahan[D.tempahan.indexOf(old)] = next;
  save();
  return res({ ok: true, tempahan: next });
}

function adminSlots(q) {
  const tarikh = q.get('date') || '';
  const own = D.tempahan.find((x) => x.ref === q.get('ref'));
  const ownSet = new Set(own && own.tarikh === tarikh && own.status !== 'CANCEL' ? slotIdList(own.slot_ids) : []);
  const ix = idx();
  const pool = bilikAktif(D.bilik);
  return res({
    ok: true,
    tarikh,
    bilik: D.bilik.slice().sort(byOrder).map((b) => ({ bilik_id: b.bilik_id, nama: b.nama, aktif: b.aktif })),
    slots: D.slots.slice().sort(byOrder).map((x) => {
      if (pool.length) {
        const k = keadaanBilik(ix, tarikh, x.slot_id, pool, own && own.tarikh === tarikh ? own : null);
        return { slot_id: x.slot_id, label: x.label, kumpulan: x.kumpulan, aktif: x.aktif, kapasiti: pool.length, terisi: pool.length - k.tinggal, penuh: k.tinggal === 0, bilik: k.bebas };
      }
      const terisi = ix.count(tarikh, x.slot_id) - (ownSet.has(x.slot_id) ? 1 : 0);
      const kap = kapasitiSlot(x);
      return { slot_id: x.slot_id, label: x.label, kumpulan: x.kumpulan, aktif: x.aktif, kapasiti: kap, terisi, penuh: terisi >= kap };
    })
  });
}

function putSettings({ bahagian, data }) {
  const bad = (k, e) => err(400, 'tidak-sah', [].concat(e).join(' '), { errors: { [k]: [].concat(e).join(' ') } });
  if (bahagian === 'tetapan') {
    const v = validateTetapan(data || {}, { partial: true });
    if (!v.ok) return err(400, 'tidak-sah', 'Sila semak tetapan yang ditanda.', { errors: v.errors });
    Object.assign(D.tetapan, v.value);
    save();
    return res({ ok: true, warnings: v.warnings });
  }
  const map = {
    banners: () => validateBannerList(data),
    slots: () => validateSlotList(data, D.slots.map((x) => x.slot_id)),
    addons: () => validateAddonList(data, D.addons.map((x) => x.addon_id)),
    hari_special: () => validateDateList(data, 'label', 40),
    tarikh_tutup: () => validateDateList(data, 'sebab', 100),
    // gambar contoh demo (/img/demo/...) bukan https; benarkan dalam mod demo sahaja
    bilik: () => {
      const DEMO = 'https://demo.invalid';
      const masuk = (Array.isArray(data) ? data : []).map((b) => ({ ...b, gambar_url: String((b && b.gambar_url) || '').replace(/(^|\s)\/img\/demo\//g, `$1${DEMO}/img/demo/`) }));
      const v = validateBilikList(masuk, D.bilik.map((x) => x.bilik_id));
      v.value.forEach((b) => { b.gambar_url = b.gambar_url.split(DEMO).join(''); });
      return v;
    }
  };
  if (!map[bahagian]) return err(400, 'bahagian', 'Bahagian tetapan tidak dikenali.');
  const v = map[bahagian]();
  if (!v.ok) return bad(bahagian, v.errors);
  if (bahagian === 'slots') {
    const baru = new Set(v.value.map((x) => x.slot_id));
    const dipakai = new Set(D.tempahan.flatMap((x) => slotIdList(x.slot_ids)));
    const hilang = D.slots.map((x) => x.slot_id).filter((id) => !baru.has(id) && dipakai.has(id));
    if (hilang.length) return err(409, 'slot-dipakai', `Slot ${hilang.join(', ')} sudah ada tempahan dan tidak boleh dibuang. Nyahaktifkan slot itu sahaja.`);
  }
  if (bahagian === 'bilik') {
    const baru = new Set(v.value.map((x) => x.bilik_id));
    const dipakai = new Set(D.tempahan.map((x) => x.bilik_id).filter(Boolean));
    const hilang = D.bilik.map((x) => x.bilik_id).filter((id) => !baru.has(id) && dipakai.has(id));
    if (hilang.length) return err(409, 'bilik-dipakai', `Bilik ${hilang.join(', ')} sudah ada tempahan dan tidak boleh dibuang. Nyahaktifkan bilik itu sahaja.`);
  }
  D[bahagian] = v.value;
  save();
  return res({ ok: true });
}

async function adminApi(path, method, q, body) {
  if (path === '/api/me') return res(me());
  if (path === '/api/admin/bookings' && method === 'GET') {
    expireDemo();
    return bookingsList(q);
  }
  const bk = /^\/api\/admin\/bookings\/(AB-[A-Z0-9]+)$/.exec(path);
  if (bk && method === 'PATCH') return updateBooking(bk[1], body);
  if (path === '/api/admin/slots') return adminSlots(q);
  if (path === '/api/admin/settings' && method === 'GET') {
    const sorted = (l) => l.slice().sort(byOrder);
    return res({ ok: true, bolehUbah: true, gmail: '', tetapan: settings(), banners: sorted(D.banners), slots: sorted(D.slots), addons: sorted(D.addons), hari_special: D.hari_special.slice().sort((a, b) => a.tarikh.localeCompare(b.tarikh)), tarikh_tutup: D.tarikh_tutup.slice().sort((a, b) => a.tarikh.localeCompare(b.tarikh)), bilik: sorted(D.bilik) });
  }
  if (path === '/api/admin/settings' && method === 'PUT') return putSettings(body);
  if (path === '/api/admin/reviews' && method === 'GET') return res({ ok: true, reviews: D.reviews });
  if (path === '/api/admin/reviews' && method === 'PATCH') {
    const r = D.reviews.find((x) => x.id === body.id);
    if (!r) return err(404, 'tiada', 'Review tidak dijumpai.');
    if (body.padam) D.reviews.splice(D.reviews.indexOf(r), 1);
    else if (['LULUS', 'MENUNGGU', 'TOLAK'].includes(body.status)) r.status = body.status;
    save();
    return res({ ok: true });
  }
  if (path === '/api/admin/export.csv') return err(403, 'demo', 'Muat turun CSV tidak tersedia dalam mod demo.');
  return err(403, 'demo', 'Tindakan ini tidak tersedia dalam mod demo. Daftar untuk percubaan 14 hari.');
}

function pita() {
  const bar = document.createElement('div');
  bar.className = 'demo-pita';
  bar.setAttribute('role', 'note');
  const t = document.createElement('span');
  t.textContent = 'Mod demo, data contoh. ';
  const lain = document.createElement('a');
  const diAdmin = location.pathname.startsWith('/app');
  lain.href = diAdmin ? '/demo/' : '/app/?demo#/tempahan';
  lain.textContent = diAdmin ? 'Lihat halaman pelanggan' : 'Lihat dashboard studio';
  const daftar = document.createElement('a');
  daftar.href = '/daftar/';
  daftar.textContent = 'Daftar percuma';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = 'Set semula';
  reset.addEventListener('click', () => {
    sessionStorage.removeItem(KEY);
    location.reload();
  });
  bar.append(t, lain, ' · ', daftar, ' · ', reset);
  document.body.prepend(bar);
  document.body.classList.add('ada-demo');
}

if (aktif) {
  window.ANNUR_DEMO = true;
  load();
  const asal = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return asal(input, init);
    const method = (init.method || 'GET').toUpperCase();
    let body = {};
    try {
      body = init.body ? JSON.parse(init.body) : {};
    } catch {
      body = {};
    }
    await new Promise((r) => setTimeout(r, 150)); // rasa rangkaian sebenar
    const pub = /^\/api\/public\/[^/]+\/(config|slots|book|status|reviews|cari|resit)$/.exec(url.pathname);
    if (pub) return publicApi(pub[1], method, url.searchParams, body);
    return adminApi(url.pathname, method, url.searchParams, body);
  };
  if (document.body) pita();
  else document.addEventListener('DOMContentLoaded', pita);
}
