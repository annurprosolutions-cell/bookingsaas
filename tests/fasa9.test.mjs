// Fasa 9: emel wajib, soalan tambahan, deposit wajib + resit ke Drive pemilik, tamat tempoh automatik,
// lupa Ref ID, QR pembayaran, emel automatik melalui Gmail studio, migrasi lajur Sheet lama.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupStudio, call, NOW, turnstileToken } from './helpers.mjs';
import { HEADERS } from '../js/core/sheet-schema.js';

const T = HEADERS.Tempahan;
const col = (n) => T.indexOf(n);
const MIN = 60 * 1000;
const GMAIL = 'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send';
const baik = { nama: 'Aisyah', telefon: '012-345 6789', emel: 'aisyah@contoh.my', tarikh: '2026-12-05', slot_ids: ['S01'], addon_ids: [], dewasa: 2, kanak: 0, pdpa: true };

let ipN = 0;
const ip = () => '10.0.0.' + (++ipN % 250);
const pub = (s, op, body, now = NOW) =>
  call(s.env, s.g, '/api/public/wakanda/' + op, body ? { method: 'POST', body, headers: { 'cf-connecting-ip': ip() }, now } : { now });
const book = (s, patch = {}, now = NOW) => pub(s, 'book', { ...baik, turnstile: turnstileToken(), ...patch }, now);
const admin = (s, path, opts = {}) => call(s.env, s.g, path, { token: s.sesi, ...opts });
const tetapan = (s, data, now = NOW) => admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'tetapan', data }, now });
const rows = (s) => s.sheet('Tempahan').slice(1).filter((r) => r[0]);
const row = (s, ref) => rows(s).find((r) => r[0] === ref);
const tenant = (s) => JSON.parse(s.env.REGISTRY._map.get('tenant:' + s.tid));

// JPEG kecil yang sah (magic bytes FF D8 FF)
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const jpegUrl = 'data:image/jpeg;base64,' + Buffer.from(JPEG).toString('base64');

// Nyahkod bahagian text/plain emel MIME
function teksEmel(mime) {
  const m = /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/.exec(mime);
  return m ? Buffer.from(m[1].replace(/\r\n/g, ''), 'base64').toString('utf8') : '';
}
const kepada = (e) => (/^To: (.*)$/m.exec(e.mime) || [])[1] || '';

async function studioDeposit(opts) {
  const s = await setupStudio(opts);
  const r = await tetapan(s, { deposit_wajib: true, tempoh_bayar_minit: 60, bank_nama: 'Maybank', bank_akaun: '1122 3344', bank_pemegang: 'Wakanda Ent' });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  return s;
}

// ---------------------------------------------------------------------------------------------
test('emel pelanggan kini wajib', async () => {
  const s = await setupStudio();
  const r = await book(s, { emel: '' });
  assert.equal(r.status, 400);
  assert.equal(r.j.errors.emel, 'Sila isi emel.');
  assert.equal((await book(s, { emel: 'bukan-emel' })).j.errors.emel, 'Format emel tidak sah.');
});

test('soalan tambahan: ikut add-on, wajib disemak, jawapan disimpan dalam maklumat_tambahan', async () => {
  const s = await setupStudio();
  const addonId = s.sheet('Addon')[1][0];
  const r = await tetapan(s, { soalan_tambahan: [{ label: 'Alamat pos', jenis: 'panjang', wajib: true, addon_ids: [addonId] }, { label: 'Tema baju', jenis: 'pendek', wajib: false, addon_ids: [] }] });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  const c = await pub(s, 'config');
  assert.deepEqual(c.j.soalan.map((q) => [q.id, q.label, q.wajib, q.addon_ids]), [['Q1', 'Alamat pos', true, [addonId]], ['Q2', 'Tema baju', false, []]]);
  assert.ok(!('soalan_tambahan' in c.j.studio), 'soalan mentah tidak didedahkan dalam studio');

  // Tanpa add-on: Q1 tidak ditanya
  const a = await book(s, { jawapan: { Q2: 'Hijau' } });
  assert.equal(a.status, 200, JSON.stringify(a.j));
  assert.equal(row(s, a.j.ref)[col('maklumat_tambahan')], 'Tema baju: Hijau');

  // Dengan add-on: Q1 wajib
  const b = await book(s, { slot_ids: ['S02'], addon_ids: [addonId] });
  assert.equal(b.status, 400);
  assert.equal(b.j.errors.jawapan_Q1, 'Sila isi maklumat ini.');
  const ok = await book(s, { slot_ids: ['S02'], addon_ids: [addonId], jawapan: { Q1: 'No 1, Jalan A\nKajang', Q9: 'abai' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.j));
  assert.equal(row(s, ok.j.ref)[col('maklumat_tambahan')], 'Alamat pos: No 1, Jalan A\nKajang');
  assert.equal(ok.j.tempahan.maklumat_tambahan, 'Alamat pos: No 1, Jalan A\nKajang');
});

test('tetapan: qr_fail dalaman tidak boleh ditulis melalui PUT; maklumat bank tidak dalam config awam', async () => {
  const s = await studioDeposit();
  const r = await tetapan(s, { qr_fail: 'file-xyz' });
  assert.equal(r.status, 400);
  const c = await pub(s, 'config');
  for (const k of ['bank_akaun', 'bank_nama', 'bank_pemegang', 'qr_fail', 'arahan_deposit']) assert.ok(!(k in c.j.studio), k);
  assert.equal(c.j.ada_qr, false);
  const b = await book(s);
  assert.equal(b.j.bayaran.bank_akaun, '1122 3344');
  assert.equal(b.j.bayaran.deposit_wajib, true);
  assert.equal(b.j.bayaran.tamat_pada, '2026-12-01T11:00:00+08:00', 'NOW (10:00 MYT) + 60 minit');
});

test('resit: fail masuk folder dalam Drive pemilik, pautan dan bilangan ke Sheet, had 3, gambar rosak ditolak', async () => {
  const s = await studioDeposit();
  const b = await book(s);
  const ref = b.j.ref;
  const tel = baik.telefon;

  assert.equal((await pub(s, 'resit', { ref, telefon: tel, gambar: 'data:image/jpeg;base64,QUJDRA==' })).status, 400, 'bukan JPEG sebenar');
  assert.equal((await pub(s, 'resit', { ref, telefon: '0199999999', gambar: jpegUrl })).status, 404, 'telefon salah');

  const r = await pub(s, 'resit', { ref, telefon: tel, gambar: jpegUrl });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(r.j.tempahan.resit, true);
  assert.equal(r.j.tempahan.resit_bil, 1);
  assert.equal(r.j.tempahan.tamat_pada, null, 'resit diterima: tiada tamat tempoh');

  const files = [...s.g.state.files.entries()];
  const folder = files.find(([, f]) => f.mimeType === 'application/vnd.google-apps.folder');
  const fail = files.find(([, f]) => f.name === `resit-${ref}-1.jpg`);
  assert.ok(folder && /Annur Booking - Wakanda Studio/.test(folder[1].name));
  assert.ok(fail, 'fail resit dicipta');
  assert.deepEqual(fail[1].parents, [folder[0]]);
  assert.deepEqual([...fail[1].bytes], [...JPEG]);
  assert.equal(tenant(s).folderId, folder[0], 'folder disimpan untuk diguna semula');

  const rw = row(s, ref);
  assert.match(rw[col('resit_url')], new RegExp(`^https://drive\\.google\\.com/file/d/${fail[0]}/`));
  assert.ok(rw[col('resit_pada')]);
  assert.equal(rw[col('resit_bil')], 1);
  assert.equal(rw[col('status')], 'PENDING');
  assert.ok(s.sheet('Log').some((l) => l[2] === 'resit' && l[3] === ref));

  assert.equal((await pub(s, 'resit', { ref, telefon: tel, gambar: jpegUrl })).status, 200);
  assert.equal((await pub(s, 'resit', { ref, telefon: tel, gambar: jpegUrl })).status, 200);
  const lebih = await pub(s, 'resit', { ref, telefon: tel, gambar: jpegUrl });
  assert.equal(lebih.status, 429);
  assert.equal(lebih.j.kod, 'had-resit');
  assert.equal([...s.g.state.files.values()].filter((f) => f.name.startsWith('resit-')).length, 3);
  assert.equal(files.filter(([, f]) => f.mimeType.includes('folder')).length, 1, 'satu folder sahaja');

  const st = await pub(s, 'status', { ref, telefon: tel });
  assert.equal(st.j.tempahan.resit_bil, 3);
  assert.equal(st.j.bayaran.maks_resit, 3);
});

test('tamat tempoh: tanpa resit selepas 60 minit -> CANCEL oleh sistem, slot dibuka semula, resit ditolak', async () => {
  const s = await studioDeposit();
  const b = await book(s);
  const ref = b.j.ref;
  const awal = await pub(s, 'status', { ref, telefon: baik.telefon }, NOW + 59 * MIN);
  assert.equal(awal.j.tempahan.status, 'PENDING');
  assert.equal((await book(s, { nama: 'Lain', telefon: '0111111111' }, NOW + 59 * MIN)).status, 409, 'slot masih dipegang');

  const lepas = NOW + 61 * MIN;
  const st = await pub(s, 'status', { ref, telefon: baik.telefon }, lepas);
  assert.equal(st.j.tempahan.status, 'CANCEL');
  assert.equal(st.j.tempahan.tamat_tempoh, true);
  assert.equal(st.j.bayaran, null);
  const rw = row(s, ref);
  assert.equal(rw[col('status')], 'CANCEL');
  assert.equal(rw[col('dikemas_kini_oleh')], 'sistem');

  const r = await pub(s, 'resit', { ref, telefon: baik.telefon, gambar: jpegUrl }, lepas);
  assert.equal(r.status, 409);
  assert.match(r.j.mesej, /Tempoh bayaran deposit sudah tamat/);
  const baru = await book(s, { nama: 'Lain', telefon: '0111111111' }, lepas);
  assert.equal(baru.status, 200, 'slot boleh ditempah semula');
});

test('tamat tempoh tidak berlaku: resit sudah dihantar, pemilik sudah menyentuh, atau deposit tidak wajib', async () => {
  const s = await studioDeposit();
  const a = await book(s);
  await pub(s, 'resit', { ref: a.j.ref, telefon: baik.telefon, gambar: jpegUrl });
  const b = await book(s, { slot_ids: ['S02'] });
  const p = await admin(s, '/api/admin/bookings/' + b.j.ref, { method: 'PATCH', body: { catatan: 'Bayar tunai' } });
  assert.equal(p.status, 200, JSON.stringify(p.j));
  const kemudian = NOW + 3 * 60 * MIN;
  assert.equal((await pub(s, 'status', { ref: a.j.ref, telefon: baik.telefon }, kemudian)).j.tempahan.status, 'PENDING');
  assert.equal((await pub(s, 'status', { ref: b.j.ref, telefon: baik.telefon }, kemudian)).j.tempahan.status, 'PENDING');

  const s2 = await setupStudio();
  const c = await book(s2);
  assert.equal(c.j.bayaran.tamat_pada, null);
  assert.equal((await pub(s2, 'status', { ref: c.j.ref, telefon: baik.telefon }, kemudian)).j.tempahan.status, 'PENDING');
});

test('senarai admin melepaskan tempahan tamat tempoh dahulu', async () => {
  const s = await studioDeposit();
  const b = await book(s);
  const r = await admin(s, '/api/admin/bookings?date=2026-12-05', { now: NOW + 90 * MIN });
  assert.equal(r.status, 200);
  assert.equal(r.j.tempahan.find((x) => x.ref === b.j.ref).status, 'CANCEL');
});

test('lupa Ref ID: telefon + tarikh tempahan sepadan sahaja', async () => {
  const s = await setupStudio();
  const a = await book(s);
  const b = await book(s, { slot_ids: ['S03'] });
  await book(s, { slot_ids: ['S04'], telefon: '0111111111' });
  const r = await pub(s, 'cari', { telefon: '0123456789', tarikh: '2026-12-05' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.j.tempahan.map((x) => x.ref).sort(), [a.j.ref, b.j.ref].sort());
  assert.deepEqual(Object.keys(r.j.tempahan[0]).sort(), ['ref', 'slot_label', 'status', 'tarikh']);
  assert.equal((await pub(s, 'cari', { telefon: '0123456789', tarikh: '2026-12-06' })).status, 404);
  assert.equal((await pub(s, 'cari', { telefon: '12', tarikh: 'x' })).status, 404);
});

test('QR: pemilik muat naik, pelanggan boleh lihat; hanya fail qr-* imej dihidangkan', async () => {
  const s = await setupStudio();
  const up = await admin(s, '/api/admin/qr', { method: 'POST', body: { gambar: jpegUrl } });
  assert.equal(up.status, 200, JSON.stringify(up.j));
  assert.equal((await pub(s, 'config')).j.ada_qr, true);
  const q = await call(s.env, s.g, '/api/public/wakanda/qr');
  assert.equal(q.status, 200);
  const id = s.sheet('Tetapan').find((r) => r[0] === 'qr_fail')[1];
  assert.match(s.g.state.files.get(id).name, /^qr-wakanda-/);

  // Sheet disunting untuk menunjuk ke fail resit: ditolak
  const b = await book(s, {}, NOW);
  void b;
  s.g.state.files.set('file-resit', { name: 'resit-AB-XXXXXX-1.jpg', mimeType: 'image/jpeg', parents: [], trashed: false, bytes: JPEG });
  s.sheet('Tetapan').find((r) => r[0] === 'qr_fail')[1] = 'file-resit';
  const later = NOW + 5 * MIN;
  assert.equal((await call(s.env, s.g, '/api/public/wakanda/qr', { now: later })).status, 404);

  const del = await admin(s, '/api/admin/qr', { method: 'POST', body: { padam: true }, now: later });
  assert.equal(del.status, 200);
  assert.equal((await pub(s, 'config', null, later)).j.ada_qr, false);
});

test('emel automatik: hanya selepas dihidupkan; pelanggan + pemilik + emel deposit dihantar dari Gmail studio', async () => {
  const s = await studioDeposit({ google: { scope: GMAIL } });
  await book(s);
  assert.equal(s.g.state.emails.length, 0, 'belum dihidupkan: tiada emel');

  const on = await admin(s, '/api/admin/gmail', { method: 'POST', body: { code: '4/gmail' } });
  assert.equal(on.status, 200, JSON.stringify(on.j));
  assert.equal(on.j.gmail, 'ok');
  assert.equal(on.j.ujian, true);
  assert.equal(tenant(s).gmail, 'ok');
  assert.match(kepada(s.g.state.emails[0]), /ujian@gmail\.com/);
  assert.equal((await admin(s, '/api/me')).j.studio.gmail, 'ok');

  const b = await book(s, { slot_ids: ['S02'] });
  assert.equal(b.status, 200);
  const [pel, pem] = s.g.state.emails.slice(1);
  assert.match(kepada(pel), /aisyah@contoh\.my/);
  assert.match(pel.mime, /^From: .*<ujian@gmail\.com>/m);
  const t1 = teksEmel(pel.mime);
  assert.ok(t1.includes(b.j.ref), 'Ref ID dalam emel pelanggan');
  assert.ok(t1.includes('1122 3344'), 'akaun bank dalam emel pelanggan');
  assert.match(t1, /Masa: \d\d:\d\d [AP]M/, 'masa dalam emel pelanggan');
  assert.match(t1, /Tempoh: 1 sesi x 30 minit/, 'tempoh sesi dalam emel pelanggan');
  assert.ok(t1.includes('Lokasi studio') && t1.includes('Lot 1, Jalan Raya'), 'alamat dalam emel pelanggan');
  assert.ok(t1.includes('Buka di Google Maps: https://maps.app.goo.gl/abc123'), 'pautan Maps dalam emel pelanggan');
  assert.match(kepada(pem), /ujian@gmail\.com/);
  assert.ok(teksEmel(pem.mime).includes(b.j.ref));

  await pub(s, 'resit', { ref: b.j.ref, telefon: baik.telefon, gambar: jpegUrl });
  const resitEmel = s.g.state.emails[3];
  assert.match(kepada(resitEmel), /ujian@gmail\.com/);
  assert.ok(teksEmel(resitEmel.mime).includes('drive.google.com'));

  const p = await admin(s, '/api/admin/bookings/' + b.j.ref, { method: 'PATCH', body: { status: 'DEPOSIT' } });
  assert.equal(p.status, 200);
  assert.equal(p.j.emel, true);
  const dep = s.g.state.emails[4];
  assert.match(kepada(dep), /aisyah@contoh\.my/);
  assert.ok(teksEmel(dep.mime).includes(b.j.ref));

  const off = await admin(s, '/api/admin/gmail', { method: 'POST', body: { matikan: true } });
  assert.equal(off.j.gmail, '');
  await book(s, { slot_ids: ['S03'] });
  assert.equal(s.g.state.emails.length, 5, 'dimatikan: tiada emel baharu');
});

test('emel automatik: kotak Gmail tidak ditanda -> ditolak tanpa memutuskan sambungan Sheet', async () => {
  const s = await setupStudio();
  const r = await admin(s, '/api/admin/gmail', { method: 'POST', body: { code: '4/gmail' } });
  assert.equal(r.j.ok, false);
  assert.equal(r.j.kod, 'tiada-skop-gmail');
  assert.equal(tenant(s).gmail || '', '');
  assert.equal(s.g.state.revoked.length, 0, 'token tidak ditarik balik');
  assert.equal((await book(s)).status, 200, 'Sheet masih berfungsi');
});

test('emel automatik: Gmail menolak (kebenaran ditarik) -> status putus, tempahan tetap berjaya', async () => {
  const s = await setupStudio({ google: { scope: GMAIL } });
  await admin(s, '/api/admin/gmail', { method: 'POST', body: { code: '4/gmail' } });
  const asal = s.g.fetch;
  s.g.fetch = async (u, init) => (String(u).includes('gmail.googleapis.com') ? new Response(JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED' } }), { status: 403 }) : asal(u, init));
  const b = await call(s.env, s.g, '/api/public/wakanda/book', { method: 'POST', body: { ...baik, turnstile: turnstileToken() }, headers: { 'cf-connecting-ip': ip() } });
  s.g.fetch = asal;
  assert.equal(b.status, 200);
  assert.equal(tenant(s).gmail, 'putus');
});

test('migrasi: Sheet lama tanpa lajur Fasa 9 -> lajur ditambah di hujung, tempahan dan resit berfungsi', async () => {
  const s = await studioDeposit();
  const head = s.sheet('Tempahan')[0];
  const lama = head.slice(0, head.indexOf('maklumat_tambahan'));
  s.sheet('Tempahan')[0] = lama;
  const b = await book(s, {}, NOW + 2 * MIN);
  assert.equal(b.status, 200, JSON.stringify(b.j));
  const baru = s.sheet('Tempahan')[0];
  assert.deepEqual(baru.slice(-6), ['maklumat_tambahan', 'resit_url', 'resit_pada', 'resit_bil', 'bilik_id', 'bilik_nama']);
  const r = await pub(s, 'resit', { ref: b.j.ref, telefon: baik.telefon, gambar: jpegUrl }, NOW + 3 * MIN);
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.match(row(s, b.j.ref)[baru.indexOf('resit_url')], /^https:\/\/drive\.google\.com/);
});
