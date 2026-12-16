// Fasa 10: bilik/tema studio (pilihan). Logik kekosongan per bilik.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AvailabilityIndex, checkCapacity, slotAvailability, checkStatusChange, bilikAktif } from '../js/core/availability.js';
import { seedSlots, HEADERS, TABS } from '../js/core/sheet-schema.js';

const D = '2027-03-05';
const slots = seedSlots('raya');
const BILIK = [
  { bilik_id: 'R01', nama: 'Tradisional', aktif: true, susunan: 1 },
  { bilik_id: 'R02', nama: 'Moden', aktif: true, susunan: 2 },
  { bilik_id: 'R03', nama: 'Lama', aktif: false, susunan: 3 }
];
const mk = (ref, slot, bilik_id = '', status = 'PENDING') => ({ ref, tarikh: D, slot_ids: slot, status, bilik_id });
const cuba = (idx, b, bilik = BILIK) => {
  const r = checkCapacity(idx, { tarikh: b.tarikh, slotIds: b.slot_ids, bilikId: b.bilik_id }, slots, { bilik, wajibBilik: true });
  if (r.ok) idx.add(b);
  return r;
};

test('skema: tab Bilik dan lajur bilik_id/bilik_nama di hujung Tempahan', () => {
  assert.ok(TABS.includes('Bilik'));
  assert.deepEqual(HEADERS.Tempahan.slice(-2), ['bilik_id', 'bilik_nama']);
  assert.deepEqual(HEADERS.Bilik, ['bilik_id', 'nama', 'tema', 'keterangan', 'gambar_url', 'aktif', 'susunan']);
});

test('bilikAktif: tapis tidak aktif, ikut susunan', () => {
  assert.deepEqual(bilikAktif(BILIK).map((b) => b.bilik_id), ['R01', 'R02']);
  assert.deepEqual(bilikAktif(undefined), []);
});

test('mod bilik: bilik sama + slot sama ditolak, bilik lain diterima', () => {
  const idx = new AvailabilityIndex();
  assert.equal(cuba(idx, mk('A', ['S01'], 'R01')).ok, true);
  const r = cuba(idx, mk('B', ['S01'], 'R01'));
  assert.equal(r.ok, false);
  assert.deepEqual(r.conflicts, [{ slot_id: 'S01', kod: 'penuh' }]);
  assert.equal(cuba(idx, mk('C', ['S01'], 'R02')).ok, true);
  // Kedua-dua bilik penuh pada S01
  assert.equal(cuba(idx, mk('D', ['S01'], 'R02')).ok, false);
  // Slot lain masih kosong
  assert.equal(cuba(idx, mk('E', ['S02'], 'R01')).ok, true);
});

test('mod bilik: kapasiti slot diabaikan (satu tempahan setiap bilik setiap slot)', () => {
  const s3 = slots.map((s) => ({ ...s, kapasiti: 5 }));
  const idx = new AvailabilityIndex([mk('A', ['S01'], 'R01')]);
  const r = checkCapacity(idx, { tarikh: D, slotIds: ['S01'], bilikId: 'R01' }, s3, { bilik: BILIK });
  assert.equal(r.ok, false);
});

test('mod bilik: bilik wajib dipilih, bilik tidak aktif / tiada ditolak', () => {
  const idx = new AvailabilityIndex();
  assert.equal(checkCapacity(idx, { tarikh: D, slotIds: ['S01'] }, slots, { bilik: BILIK, wajibBilik: true }).kod_bilik, 'wajib');
  assert.equal(checkCapacity(idx, { tarikh: D, slotIds: ['S01'], bilikId: 'R03' }, slots, { bilik: BILIK }).kod_bilik, 'tidak-aktif');
  assert.equal(checkCapacity(idx, { tarikh: D, slotIds: ['S01'], bilikId: 'R99' }, slots, { bilik: BILIK }).kod_bilik, 'tiada');
  // Admin memulihkan tempahan lama: bilik tidak aktif dibenarkan
  assert.equal(checkCapacity(idx, { tarikh: D, slotIds: ['S01'], bilikId: 'R03' }, slots, { bilik: BILIK, allowInactive: true }).ok, true);
});

test('mod bilik: tempahan lama tanpa bilik menduduki satu bilik (tiada double booking tersembunyi)', () => {
  // Studio dahulu 1 bilik, kemudian tambah 2 bilik. Satu tempahan lama pada S01 tanpa bilik_id.
  const idx = new AvailabilityIndex([mk('LAMA', ['S01'])]);
  const av = slotAvailability(D, slots, idx, BILIK).find((s) => s.slot_id === 'S01');
  assert.equal(av.tinggal, 1);
  assert.equal(av.penuh, false);
  assert.deepEqual(av.bilik, ['R01', 'R02']); // mana-mana satu boleh diambil
  assert.equal(cuba(idx, mk('A', ['S01'], 'R02')).ok, true);
  // Kini: R01 kosong tetapi tempahan lama perlukan satu bilik -> penuh
  assert.equal(cuba(idx, mk('B', ['S01'], 'R01')).ok, false);
  const av2 = slotAvailability(D, slots, idx, BILIK).find((s) => s.slot_id === 'S01');
  assert.equal(av2.penuh, true);
  assert.deepEqual(av2.bilik, []);
});

test('mod bilik: berbilang slot mesti kosong pada SEMUA slot untuk bilik itu', () => {
  const idx = new AvailabilityIndex([mk('A', ['S02'], 'R01')]);
  const r = cuba(idx, mk('B', ['S01', 'S02'], 'R01'));
  assert.equal(r.ok, false);
  assert.deepEqual(r.conflicts.map((c) => c.slot_id), ['S02']);
  assert.equal(cuba(idx, mk('C', ['S01', 'S02'], 'R02')).ok, true);
});

test('mod bilik: CANCEL melepaskan bilik; edit tidak bertembung dengan diri sendiri', () => {
  const a = mk('A', ['S01'], 'R01');
  const idx = new AvailabilityIndex([a]);
  // Edit tempahan A (bilik sama, slot sama): dikecualikan
  assert.equal(checkCapacity(idx, { tarikh: D, slotIds: ['S01'], bilikId: 'R01' }, slots, { bilik: BILIK, exclude: a }).ok, true);
  idx.replace(a, { ...a, status: 'CANCEL' });
  assert.equal(cuba(idx, mk('B', ['S01'], 'R01')).ok, true);
  // Pulihkan A dari CANCEL: bilik sudah diambil B
  const st = checkStatusChange(idx, { ...a, status: 'CANCEL' }, 'PENDING', slots, BILIK);
  assert.equal(st.ok, false);
});

test('tanpa bilik aktif: cara lama (kapasiti slot) kekal', () => {
  const idx = new AvailabilityIndex([mk('A', ['S01'])]);
  const tiadaAktif = BILIK.map((b) => ({ ...b, aktif: false }));
  const r = checkCapacity(idx, { tarikh: D, slotIds: ['S01'] }, slots, { bilik: tiadaAktif, wajibBilik: true });
  assert.equal(r.ok, false);
  assert.equal(r.kod_bilik, undefined);
  const av = slotAvailability(D, slots, idx, []).find((s) => s.slot_id === 'S01');
  assert.equal(av.bilik, undefined);
  assert.equal(av.penuh, true);
});

// ---------------------------------------------------------------------------------------------
// Integrasi: Worker + DO + Google palsu
// ---------------------------------------------------------------------------------------------
import { setupStudio, call, NOW, turnstileToken } from './helpers.mjs';

const baik = { nama: 'Aisyah', telefon: '012-345 6789', emel: 'aisyah@contoh.my', tarikh: '2026-12-05', slot_ids: ['S01'], addon_ids: [], dewasa: 2, kanak: 0, pdpa: true };
let ipN = 0;
const pub = (s, op, body) => call(s.env, s.g, '/api/public/wakanda/' + op, body ? { method: 'POST', body, headers: { 'cf-connecting-ip': '10.1.0.' + (++ipN % 250) } } : {});
const book = (s, patch = {}) => pub(s, 'book', { ...baik, turnstile: turnstileToken(), ...patch });
const admin = (s, path, opts = {}) => call(s.env, s.g, path, { token: s.sesi, ...opts });
const simpanBilik = (s, data) => admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'bilik', data } });
const DUA = [
  { nama: 'Bilik Tradisional', tema: 'Tradisional', keterangan: 'Latar songket, muat 10 orang', gambar_url: 'https://contoh.my/a.jpg' },
  { nama: 'Bilik Moden', tema: 'Moden', keterangan: '', gambar_url: '' }
];

test('API bilik: Sheet lama tanpa tab Bilik berfungsi seperti biasa, tab dicipta bila bilik disimpan', async () => {
  const s = await setupStudio();
  delete s.g.state.sheets.get(s.sheetId).tabs.Bilik; // Sheet sebelum skema 3
  const c0 = await pub(s, 'config');
  assert.equal(c0.status, 200, JSON.stringify(c0.j));
  assert.deepEqual(c0.j.bilik, []);
  const a = await book(s);
  assert.equal(a.status, 200, JSON.stringify(a.j));
  const g0 = await admin(s, '/api/admin/settings');
  assert.equal(g0.status, 200);
  assert.deepEqual(g0.j.bilik, []);

  const r = await simpanBilik(s, DUA);
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.deepEqual(s.sheet('Bilik')[0], ['bilik_id', 'nama', 'tema', 'keterangan', 'gambar_url', 'aktif', 'susunan']);
  assert.deepEqual(s.sheet('Bilik').slice(1).map((x) => [x[0], x[1], x[5]]), [['R01', 'Bilik Tradisional', 'TRUE'], ['R02', 'Bilik Moden', 'TRUE']]);
  const c1 = await pub(s, 'config');
  assert.deepEqual(c1.j.bilik.map((b) => [b.bilik_id, b.nama, b.tema]), [['R01', 'Bilik Tradisional', 'Tradisional'], ['R02', 'Bilik Moden', 'Moden']]);
});

test('API bilik: slot bawa senarai bilik kosong, bilik wajib, satu tempahan setiap bilik setiap slot', async () => {
  const s = await setupStudio();
  assert.equal((await simpanBilik(s, DUA)).status, 200);
  const sl = await pub(s, 'slots?date=2026-12-05');
  const s01 = sl.j.sesi[0].slots.find((x) => x.slot_id === 'S01');
  assert.deepEqual(s01.bilik, ['R01', 'R02']);
  assert.equal(s01.tinggal, 2);

  const tanpa = await book(s);
  assert.equal(tanpa.status, 400);
  assert.equal(tanpa.j.errors.bilik_id, 'Sila pilih bilik studio.');

  const a = await book(s, { bilik_id: 'R01' });
  assert.equal(a.status, 200, JSON.stringify(a.j));
  assert.equal(a.j.tempahan.bilik_nama, 'Bilik Tradisional');
  const T = s.sheet('Tempahan');
  const baris = T.slice(1).find((x) => x[0] === a.j.ref);
  assert.equal(baris[T[0].indexOf('bilik_id')], 'R01');
  assert.equal(baris[T[0].indexOf('bilik_nama')], 'Bilik Tradisional');

  const b = await book(s, { bilik_id: 'R01' });
  assert.equal(b.status, 409);
  assert.equal(b.j.kod, 'bilik-diambil');
  const c = await book(s, { bilik_id: 'R02' });
  assert.equal(c.status, 200, JSON.stringify(c.j));
  const sl2 = await pub(s, 'slots?date=2026-12-05');
  const s01b = sl2.j.sesi[0].slots.find((x) => x.slot_id === 'S01');
  assert.equal(s01b.penuh, true);
  assert.deepEqual(s01b.bilik, []);

  // Status menunjukkan bilik
  const st = await pub(s, 'status', { ref: a.j.ref, telefon: baik.telefon });
  assert.equal(st.j.tempahan.bilik_nama, 'Bilik Tradisional');

  // Bilik dipakai tidak boleh dibuang, hanya dinyahaktif
  const buang = await simpanBilik(s, [DUA[1]].map((x) => ({ ...x, bilik_id: 'R02' })));
  assert.equal(buang.status, 409);
  assert.equal(buang.j.kod, 'bilik-dipakai');
  const nyah = await simpanBilik(s, [{ ...DUA[0], bilik_id: 'R01', aktif: false }, { ...DUA[1], bilik_id: 'R02' }]);
  assert.equal(nyah.status, 200, JSON.stringify(nyah.j));
  const c2 = await pub(s, 'config');
  assert.deepEqual(c2.j.bilik.map((x) => x.bilik_id), ['R02']);
  assert.equal((await book(s, { slot_ids: ['S03'], bilik_id: 'R01' })).j.kod, 'bilik-tiada');
});

test('API bilik: admin tukar bilik tempahan, semak pertembungan', async () => {
  const s = await setupStudio();
  await simpanBilik(s, DUA);
  const a = await book(s, { bilik_id: 'R01' });
  const b = await book(s, { bilik_id: 'R02' });
  // Tukar A ke R02: bertembung dengan B
  const x = await admin(s, '/api/admin/bookings/' + a.j.ref, { method: 'PATCH', body: { bilik_id: 'R02' } });
  assert.equal(x.status, 409, JSON.stringify(x.j));
  // Batalkan B, kemudian tukar A ke R02
  assert.equal((await admin(s, '/api/admin/bookings/' + b.j.ref, { method: 'PATCH', body: { status: 'CANCEL' } })).status, 200);
  const y = await admin(s, '/api/admin/bookings/' + a.j.ref, { method: 'PATCH', body: { bilik_id: 'R02' } });
  assert.equal(y.status, 200, JSON.stringify(y.j));
  assert.equal(y.j.tempahan.bilik_nama, 'Bilik Moden');
  const sl = await admin(s, '/api/admin/slots?date=2026-12-05&ref=' + a.j.ref);
  assert.deepEqual(sl.j.slots.find((z) => z.slot_id === 'S01').bilik, ['R01', 'R02']); // tempahan sendiri dikecualikan
  assert.deepEqual(sl.j.bilik.map((z) => z.bilik_id), ['R01', 'R02']);
  const list = await admin(s, '/api/admin/bookings?date=2026-12-05');
  assert.equal(list.j.tempahan.find((z) => z.ref === a.j.ref).bilik_nama, 'Bilik Moden');
});

import { senaraiGambar, validateBilikList, MAX_GAMBAR_BILIK } from '../js/core/validate.js';

test('gambar bilik: beberapa pautan dalam satu sel (satu baris satu gambar)', () => {
  assert.deepEqual(senaraiGambar('https://a.my/1.jpg\nhttps://a.my/2.jpg\n\n  https://a.my/3.jpg '), ['https://a.my/1.jpg', 'https://a.my/2.jpg', 'https://a.my/3.jpg']);
  assert.deepEqual(senaraiGambar('https://drive.google.com/file/d/ABCDEFGHIJ12345/view'), ['https://drive.google.com/thumbnail?id=ABCDEFGHIJ12345&sz=w1600']);
  assert.deepEqual(senaraiGambar(''), []);
  const ok = validateBilikList([{ nama: 'A', gambar_url: 'https://a.my/1.jpg\nhttps://a.my/2.jpg' }]);
  assert.equal(ok.ok, true);
  assert.equal(ok.value[0].gambar_url, 'https://a.my/1.jpg\nhttps://a.my/2.jpg');
  const banyak = Array.from({ length: MAX_GAMBAR_BILIK + 1 }, (_, i) => `https://a.my/${i}.jpg`).join('\n');
  assert.equal(validateBilikList([{ nama: 'A', gambar_url: banyak }]).ok, false);
  assert.equal(validateBilikList([{ nama: 'A', gambar_url: 'https://a.my/1.jpg\nhttp://a.my/2.jpg' }]).ok, false);
});

test('API bilik: config awam pulangkan senarai gambar bilik', async () => {
  const s = await setupStudio();
  const r = await simpanBilik(s, [{ ...DUA[0], gambar_url: 'https://contoh.my/a.jpg\nhttps://contoh.my/b.jpg' }, DUA[1]]);
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const c = await pub(s, 'config');
  assert.deepEqual(c.j.bilik.map((b) => b.gambar), [['https://contoh.my/a.jpg', 'https://contoh.my/b.jpg'], []]);
  assert.equal('gambar_url' in c.j.bilik[0], false);
  const g = await admin(s, '/api/admin/settings');
  assert.equal(g.j.bilik[0].gambar_url, 'https://contoh.my/a.jpg\nhttps://contoh.my/b.jpg');
});
