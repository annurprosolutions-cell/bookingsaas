// Fasa 4: dashboard admin (F-08, F-09, F-10)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupStudio, call, NOW, turnstileToken } from './helpers.mjs';
import { HEADERS, LOG_MAX_ROWS } from '../js/core/sheet-schema.js';
import { appendLog } from '../worker/sheet-log.js';
import { clearPublicCache } from '../worker/public.js';

const T = HEADERS.Tempahan;
const col = (n) => T.indexOf(n);
const MIN = 60000;
const baik = { nama: 'Aisyah', telefon: '012-345 6789', emel: 'aisyah@contoh.my', tarikh: '2026-12-05', slot_ids: ['S01'], addon_ids: [], dewasa: 2, kanak: 0, pdpa: true };

const book = (s, patch = {}, ip = '1.1.1.1') =>
  call(s.env, s.g, '/api/public/wakanda/book', { method: 'POST', body: { ...baik, turnstile: turnstileToken(), ...patch }, headers: { 'cf-connecting-ip': ip } });
const admin = (s, path, opts = {}) => call(s.env, s.g, path, { token: s.sesi, ...opts });
const patch = (s, ref, body, now) => admin(s, '/api/admin/bookings/' + ref, { method: 'PATCH', body, now });
const rows = (s) => s.sheet('Tempahan').slice(1).filter((r) => r[0]);
const logs = (s) => s.sheet('Log').slice(1);

async function studioDenganTempahan() {
  const s = await setupStudio();
  const a = await book(s, { nama: 'Aisyah', slot_ids: ['S01', 'S02'] }, 'a');
  const b = await book(s, { nama: 'Badrul', slot_ids: ['S05'], tarikh: '2026-12-06', telefon: '0198887777' }, 'b');
  return { s, a: a.j.ref, b: b.j.ref };
}

test('senarai tempahan: perlu sesi; tapis tarikh, status, carian; ringkasan', async () => {
  const { s, a } = await studioDenganTempahan();
  assert.equal((await call(s.env, s.g, '/api/admin/bookings')).status, 401);
  const semua = await admin(s, '/api/admin/bookings');
  assert.equal(semua.status, 200, JSON.stringify(semua.j));
  assert.equal(semua.j.tempahan.length, 2);
  assert.equal(semua.j.slots.length, 26);
  const hari = await admin(s, '/api/admin/bookings?date=2026-12-05');
  assert.deepEqual(hari.j.tempahan.map((x) => x.ref), [a]);
  assert.equal(hari.j.tempahan[0].nama, 'Aisyah');
  assert.equal(hari.j.ringkasan.jumlah, 160);
  assert.equal((await admin(s, '/api/admin/bookings?q=badrul')).j.tempahan.length, 1);
  assert.equal((await admin(s, '/api/admin/bookings?q=8887777')).j.tempahan.length, 1);
  assert.equal((await admin(s, '/api/admin/bookings?status=DEPOSIT')).j.tempahan.length, 0);
  assert.equal((await admin(s, '/api/admin/bookings?date=bukan')).status, 400);
});

test('tukar status PENDING -> DEPOSIT: baris dikemas kini, Log tanpa PII', async () => {
  const { s, a } = await studioDenganTempahan();
  const r = await patch(s, a, { status: 'DEPOSIT' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const row = rows(s).find((x) => x[0] === a);
  assert.equal(row[col('status')], 'DEPOSIT');
  assert.equal(row[col('dikemas_kini_oleh')], 'admin');
  assert.equal(row[col('tarikh')], '2026-12-05');
  const log = logs(s).at(-1);
  assert.deepEqual(log.slice(1), ['admin', 'status', a, 'status PENDING -> DEPOSIT']);
  assert.ok(!logs(s).flat().join(' ').match(/Aisyah|60123456789/));
});

test('CANCEL melepaskan slot SERTA-MERTA; tarikh/slot asal kekal; pulih semula ditolak jika slot diambil', async () => {
  const { s, a } = await studioDenganTempahan();
  assert.equal((await book(s, { slot_ids: ['S01'] }, 'x')).status, 409);
  assert.equal((await patch(s, a, { status: 'CANCEL' })).status, 200);
  const row = rows(s).find((x) => x[0] === a);
  assert.deepEqual([row[col('tarikh')], row[col('slot_ids')], row[col('status')]], ['2026-12-05', 'S01, S02', 'CANCEL']);
  assert.equal((await book(s, { slot_ids: ['S01'] }, 'y')).status, 200, 'slot terus bebas tanpa tunggu 5 minit');
  const balik = await patch(s, a, { status: 'PENDING' });
  assert.equal(balik.status, 409);
  assert.equal(balik.j.kod, 'slot-diambil');
});

test('edit tarikh/slot: semak kapasiti (tidak bertembung dengan diri sendiri), harga dikira semula', async () => {
  const { s, a, b } = await studioDenganTempahan();
  // S02,S03: S02 milik tempahan ini sendiri -> dibenarkan
  const r = await patch(s, a, { slot_ids: ['S03', 'S02'] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.tempahan.slot_ids, 'S02, S03');
  assert.equal(r.j.tempahan.slot_label, '09:20 AM, 09:40 AM');
  // pindah ke slot milik tempahan lain pada 06/12 -> penuh
  const x = await patch(s, a, { tarikh: '2026-12-06', slot_ids: ['S05'] });
  assert.equal(x.status, 409);
  assert.match(x.j.mesej, /10:20 AM sudah penuh/);
  // hari special: harga dikira semula
  s.sheet('HariSpecial').push(['2026-12-07', 'Raya']);
  s.sheet('Tetapan').find((t) => t[0] === 'harga_special')[1] = 120;
  const sp = await patch(s, b, { tarikh: '2026-12-07' }, NOW + 2 * MIN);
  assert.equal(sp.status, 200, JSON.stringify(sp.j));
  assert.deepEqual([sp.j.tempahan.harga_slot, sp.j.tempahan.jumlah], [120, 120]);
  assert.match(logs(s).at(-1)[4], /ubah: tarikh/);
});

test('edit: medan tidak sah 400, Ref tiada 404, tarikh lampau ditolak, tiada perubahan', async () => {
  const { s, a } = await studioDenganTempahan();
  const e = await patch(s, a, { nama: '', telefon: '12', emel: 'x', status: 'LAIN' });
  assert.equal(e.status, 400);
  assert.deepEqual(Object.keys(e.j.errors).sort(), ['emel', 'nama', 'status', 'telefon']);
  assert.equal((await patch(s, 'AB-ZZZZZZ', { status: 'DEPOSIT' })).status, 404);
  assert.ok((await patch(s, a, { tarikh: '2026-11-01' })).j.errors.tarikh);
  assert.equal((await patch(s, a, { status: 'PENDING' })).j.tiadaPerubahan, true);
  assert.equal((await admin(s, '/api/admin/bookings/' + a, { method: 'PATCH', body: {} })).status, 400);
});

test('/api/admin/slots: kekosongan tidak mengira tempahan yang sedang diedit', async () => {
  const { s, a } = await studioDenganTempahan();
  const r = await admin(s, `/api/admin/slots?date=2026-12-05&ref=${a}`);
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.slots.find((x) => x.slot_id === 'S01').penuh, false);
  const lain = await admin(s, '/api/admin/slots?date=2026-12-05');
  assert.equal(lain.j.slots.find((x) => x.slot_id === 'S01').penuh, true);
});

test('export CSV: BOM, semua lajur, formula diescape; dibenarkan walaupun licence tamat', async () => {
  const { s } = await studioDenganTempahan();
  await book(s, { nama: '=HYPERLINK("x")', slot_ids: ['S09'] }, 'z');
  await s.env.REGISTRY.put('email:ujian@gmail.com', JSON.stringify({ plan: 'percubaan', expires: '2026-11-01' }));
  const r = await admin(s, '/api/admin/export.csv');
  assert.equal(r.status, 200);
  const csv = r.j._text;
  assert.ok(csv.startsWith('ref,dicipta_pada,nama')); // Response.text() membuang BOM; bait mentah disemak di bawah
  const { handle } = await import('../worker/index.mjs');
  const raw = new Uint8Array(await (await handle(new Request('https://booking.annurpro.com/api/admin/export.csv', { headers: { authorization: 'Bearer ' + s.sesi } }), s.env, { fetch: s.g.fetch, now: () => NOW })).arrayBuffer());
  assert.deepEqual([...raw.slice(0, 3)], [0xef, 0xbb, 0xbf], 'BOM UTF-8 untuk Excel');
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.equal(csv.trim().split('\r\n').length, 4);
});

test('licence tamat: tulis ditolak (baca sahaja), baca masih dibenarkan', async () => {
  const { s, a } = await studioDenganTempahan();
  await s.env.REGISTRY.put('email:ujian@gmail.com', JSON.stringify({ plan: 'bulanan', expires: '2026-11-01' }));
  const r = await patch(s, a, { status: 'DEPOSIT' });
  assert.equal(r.status, 403);
  assert.equal(r.j.kod, 'licence-tamat');
  assert.equal((await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'tetapan', data: { ticker: 'x' } } })).status, 403);
  assert.equal((await admin(s, '/api/admin/bookings')).status, 200);
  const st = await admin(s, '/api/admin/settings');
  assert.equal(st.j.bolehUbah, false);
  // tempoh tangguh 7 hari: tulis masih dibenarkan
  await s.env.REGISTRY.put('email:ujian@gmail.com', JSON.stringify({ plan: 'bulanan', expires: '2026-11-28' }));
  assert.equal((await patch(s, a, { status: 'DEPOSIT' })).status, 200);
});

test('tetapan: GET penuh (termasuk arahan_deposit); PUT tetapan -> halaman awam berubah serta-merta', async () => {
  const s = await setupStudio();
  const g0 = await admin(s, '/api/admin/settings');
  assert.equal(g0.status, 200);
  assert.equal(g0.j.tetapan.nama_studio, 'Wakanda Studio');
  assert.ok('arahan_deposit' in g0.j.tetapan);
  assert.equal(g0.j.slots.length, 26);
  assert.equal((await call(s.env, s.g, '/api/public/wakanda/config')).j.studio.harga_normal, 80);
  const p = await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'tetapan', data: { harga_normal: 95, nama_studio: 'Wakanda Raya', arahan_deposit: 'DuitNow 012', tempahan_aktif: true, harga_special: '' } } });
  assert.equal(p.status, 200, JSON.stringify(p.j));
  const pub = await call(s.env, s.g, '/api/public/wakanda/config', { now: NOW + 5000 });
  assert.equal(pub.j.studio.harga_normal, 95);
  assert.equal(pub.j.studio.harga_special, 95, 'harga_special kosong ikut harga_normal');
  assert.equal(pub.j.studio.nama_studio, 'Wakanda Raya');
  assert.equal(JSON.parse(s.env.REGISTRY._map.get('tenant:' + s.tid)).shopName, 'Wakanda Raya');
  assert.equal(s.sheet('Tetapan').filter((r) => r[0] === 'harga_normal').length, 1, 'tiada baris berganda');
  const bad = await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'tetapan', data: { nama_studio: '', whatsapp: '12', bukan: 1 } } });
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(bad.j.errors).sort(), ['bukan', 'nama_studio', 'whatsapp']);
});

test('tetapan slot: tambah (ID auto), nyahaktif, kapasiti; slot yang ada tempahan tidak boleh dibuang', async () => {
  const s = await setupStudio();
  const cur = (await admin(s, '/api/admin/settings')).j.slots;
  const baru = [...cur.map((x) => (x.slot_id === 'S26' ? { ...x, aktif: false } : x.slot_id === 'S01' ? { ...x, kapasiti: 3 } : x)), { label: '11:00 PM', kumpulan: 'Malam', kapasiti: 1, aktif: true }];
  const r = await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'slots', data: baru } });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const sl = s.sheet('Slot');
  assert.deepEqual(sl.at(-1), ['S27', '11:00 PM', 'Malam', 27, 'TRUE', 1]);
  assert.equal(sl.find((x) => x[0] === 'S26')[4], 'FALSE');
  assert.equal(sl.find((x) => x[0] === 'S01')[5], 3);
  await book(s, { slot_ids: ['S05'] });
  const buang = await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'slots', data: baru.filter((x) => x.slot_id !== 'S05') } });
  assert.equal(buang.status, 409);
  assert.equal(buang.j.kod, 'slot-dipakai');
  const kurang = await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'slots', data: baru.filter((x) => x.slot_id !== 'S10') } });
  assert.equal(kurang.status, 200, 'slot tanpa tempahan boleh dibuang');
  assert.equal(s.sheet('Slot').filter((r) => r[0]).length, 27, 'header + 26 baki (baris lebihan dikosongkan)');
  const bad = await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'slots', data: [{ slot_id: 'S01', label: '', kumpulan: 'Pagi', kapasiti: 99 }] } });
  assert.equal(bad.status, 400);
});

test('tetapan senarai lain: add-on, hari special, tarikh tutup, banner (baris lama dikosongkan)', async () => {
  const s = await setupStudio();
  const put = (bahagian, data) => admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian, data } });
  assert.equal((await put('addons', [{ nama: 'Frame', harga: 35 }, { nama: 'Cetak A4', harga: '15.5', aktif: false }])).status, 200);
  assert.deepEqual(s.sheet('Addon').slice(1).filter((r) => r[0]), [['A02', 'Frame', 35, 'TRUE', 1], ['A03', 'Cetak A4', 15.5, 'FALSE', 2]], 'ID baharu selepas A01 sedia ada');
  assert.equal((await put('hari_special', [{ tarikh: '2026-12-08', label: 'Raya 2' }, { tarikh: '2026-12-07', label: 'Raya' }])).status, 200);
  assert.deepEqual(s.sheet('HariSpecial').slice(1), [['2026-12-07', 'Raya'], ['2026-12-08', 'Raya 2']]);
  assert.equal((await put('tarikh_tutup', [{ tarikh: '2026-12-10', sebab: 'Cuti' }])).status, 200);
  assert.equal((await put('banners', ['https://i.postimg.cc/a.jpg', { url: 'https://drive.google.com/file/d/1AbCdEfGhIjKl/view', aktif: false }])).status, 200);
  assert.deepEqual(s.sheet('Banner').slice(1).map((r) => r[1]), ['https://i.postimg.cc/a.jpg', 'https://drive.google.com/thumbnail?id=1AbCdEfGhIjKl&sz=w1600']);
  assert.equal((await put('hari_special', [])).status, 200);
  assert.ok(s.sheet('HariSpecial').slice(1).every((r) => r.every((c) => c === '')), 'senarai kosong mengosongkan baris lama');
  assert.equal((await put('hari_special', [{ tarikh: '2026-02-30', label: 'x' }])).status, 400);
  assert.equal((await put('addons', [{ nama: 'A, B', harga: 1 }])).status, 400);
  assert.equal((await put('banners', ['http://x.com/a.jpg'])).status, 400);
  assert.equal((await put('lain', [])).status, 400);
  const pub = await call(s.env, s.g, '/api/public/wakanda/config', { now: NOW + 1000 });
  assert.deepEqual(pub.j.addons, [{ addon_id: 'A02', nama: 'Frame', harga: 35 }]);
  assert.deepEqual(pub.j.tarikh_tutup, [{ tarikh: '2026-12-10', sebab: 'Cuti' }]);
});

test('review: awam hantar (MENUNGGU, tidak dipaparkan), pemilik lulus -> dipaparkan tanpa id; tolak/padam', async () => {
  const s = await setupStudio();
  const hantar = (body, ip = '5.5.5.5') => call(s.env, s.g, '/api/public/wakanda/reviews', { method: 'POST', body: { ...body, turnstile: turnstileToken() }, headers: { 'cf-connecting-ip': ip } });
  const r1 = await hantar({ nama: 'Siti', bintang: 5, komen: '<b>Terbaik</b> <script>x</script>' });
  assert.equal(r1.status, 200, JSON.stringify(r1.j));
  await hantar({ nama: 'Ali', bintang: 2, komen: 'Lambat' }, '6.6.6.6');
  assert.equal((await call(s.env, s.g, '/api/public/wakanda/reviews')).j.reviews.jumlah, 0, 'MENUNGGU tidak dipaparkan');
  const list = await admin(s, '/api/admin/reviews');
  assert.equal(list.j.reviews.length, 2);
  const siti = list.j.reviews.find((x) => x.nama === 'Siti');
  const ali = list.j.reviews.find((x) => x.nama === 'Ali');
  assert.equal(siti.status, 'MENUNGGU');
  assert.equal((await admin(s, '/api/admin/reviews', { method: 'PATCH', body: { id: siti.id, status: 'LULUS' } })).status, 200);
  assert.equal((await admin(s, '/api/admin/reviews', { method: 'PATCH', body: { id: ali.id, status: 'TOLAK' } })).status, 200);
  const pub = await call(s.env, s.g, '/api/public/wakanda/reviews', { now: NOW + 1000 });
  assert.equal(pub.j.reviews.jumlah, 1);
  assert.equal(pub.j.reviews.purata, 5);
  assert.deepEqual(Object.keys(pub.j.reviews.senarai[0]).sort(), ['bintang', 'komen', 'nama', 'tarikh']);
  assert.equal(pub.j.reviews.senarai[0].komen, '<b>Terbaik</b> <script>x</script>', 'teks asal; dipaparkan dengan textContent');
  assert.equal((await admin(s, '/api/admin/reviews', { method: 'PATCH', body: { id: ali.id, padam: true } })).status, 200);
  assert.equal((await admin(s, '/api/admin/reviews')).j.reviews.length, 1);
  assert.equal((await admin(s, '/api/admin/reviews', { method: 'PATCH', body: { id: 'RV-TIADA1', status: 'LULUS' } })).status, 404);
});

test('review: Turnstile wajib, pengesahan input, had 3 setiap 10 minit', async () => {
  const s = await setupStudio();
  const r = await call(s.env, s.g, '/api/public/wakanda/reviews', { method: 'POST', body: { nama: 'A', bintang: 5, komen: 'ok' } });
  assert.equal(r.j.kod, 'turnstile');
  const p = (body) => call(s.env, s.g, '/api/public/wakanda/reviews', { method: 'POST', body: { ...body, turnstile: turnstileToken() }, headers: { 'cf-connecting-ip': '8.8.8.8' } });
  assert.ok((await p({ nama: 'A', bintang: 9, komen: 'x' })).j.errors.bintang);
  await p({ nama: 'A', bintang: 5, komen: 'x' });
  await p({ nama: 'A', bintang: 5, komen: 'x' });
  assert.equal((await p({ nama: 'A', bintang: 5, komen: 'x' })).status, 429);
});

test('Log dihadkan 5,000 baris: baris lama dipotong bila melebihi', async () => {
  const s = await setupStudio();
  const log = s.g.state.sheets.get(s.sheetId).tabs.Log.rows;
  for (let i = 0; i < LOG_MAX_ROWS + 150; i++) log.push(['2026-01-01T00:00:00+08:00', 'sistem', 'ujian', 'x', String(i)]);
  await appendLog(s.g.fetch, 'at-ujian', s.sheetId, [['2026-12-01T10:00:00+08:00', 'admin', 'akhir', 'x', 'baru']]);
  assert.equal(log.length - 1, LOG_MAX_ROWS);
  assert.deepEqual(log[0], HEADERS.Log, 'header kekal');
  assert.equal(log.at(-1)[2], 'akhir');
});

test('Google terputus: admin mendapat 409 google-putus, bukan ralat umum', async () => {
  const s = await setupStudio();
  const t = JSON.parse(s.env.REGISTRY._map.get('tenant:' + s.tid));
  await s.env.REGISTRY.put('tenant:' + s.tid, JSON.stringify({ ...t, conn: 'putus' }));
  clearPublicCache();
  const r = await admin(s, '/api/admin/bookings');
  assert.equal(r.status, 409);
  assert.equal(r.j.kod, 'google-putus');
});

test('ID slot yang dibuang TIDAK diberi kepada slot baharu (tempahan lama tidak tersalah rujuk)', async () => {
  const s = await setupStudio();
  const cur = (await admin(s, '/api/admin/settings')).j.slots;
  const data = [...cur.filter((x) => x.slot_id !== 'S26'), { label: '11:30 PM', kumpulan: 'Malam', kapasiti: 1 }];
  assert.equal((await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'slots', data } })).status, 200);
  const ids = s.sheet('Slot').slice(1).map((r) => r[0]).filter(Boolean);
  assert.ok(!ids.includes('S26'));
  assert.ok(ids.includes('S27'), 'slot baharu dapat S27, bukan S26 yang dibuang');
});
