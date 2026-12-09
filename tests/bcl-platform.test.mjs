// Fasa 5: webhook BCL, licence dan konsol platform
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../worker/index.mjs';
import { fakeGoogle, makeEnv, call, login, NOW, ORIGIN, XHR, ADMIN_TOKEN, setupStudio } from './helpers.mjs';
import { pickOrder, emailFromTransaction } from '../worker/bcl.js';

const KEY = 'b'.repeat(48);
const BCL = 'https://bcl.test';

function txn(over = {}) {
  const main = { order_number: 'ORD123', transaction_type: 'live', amount: 100, subtotal_amount: 100, status: 3, status_description: 'Successful', is_paid: true, items: [], payer_email: 'pembayar@gmail.com', ...(over.main || {}) };
  return { data: { formable_id: over.form ?? 123, main_data: main, custom_fields_data: over.cf ?? { e_mel_akaun_google_untuk_log_masuk: 'Studio@Gmail.com', nama_studio: 'Studio Ceria' } } };
}

// fetch gabungan: API BCL palsu + Google palsu
function withBcl(g, txns, seen = []) {
  return async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith(BCL)) {
      seen.push({ url, auth: init.headers && init.headers.authorization });
      const order = decodeURIComponent(url.split('/').pop());
      const t = txns[order];
      if (!t) return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
      return new Response(JSON.stringify(t), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return g.fetch(input, init);
  };
}

function bclEnv(g, extra = {}) {
  return makeEnv(g, { BCL_API_TOKEN: 'bcl_palsu', BCL_API_URL: BCL, ...extra });
}

async function hook(env, fetchFn, body, { key = KEY, now = NOW, type = 'application/json' } = {}) {
  env.__now = now;
  const tasks = [];
  const r = await handle(
    new Request(ORIGIN + '/bcl/' + key, { method: 'POST', headers: { 'content-type': type }, body: typeof body === 'string' ? body : JSON.stringify(body) }),
    env,
    { fetch: fetchFn, now: () => now, waitUntil: (p) => tasks.push(p) }
  );
  await Promise.all(tasks);
  return { status: r.status, j: await r.json() };
}

const lic = (env, email) => JSON.parse(env.REGISTRY._map.get('email:' + email) || 'null');
const logs = (env) => [...env.REGISTRY._map.entries()].filter(([k]) => k.startsWith('weblog:')).map(([, v]) => JSON.parse(v));

test('pickOrder dan emailFromTransaction', () => {
  assert.equal(pickOrder({ order_number: 'ABC-1' }), 'ABC-1');
  assert.equal(pickOrder({ data: { main_data: { order_number: 'X99' } } }), 'X99');
  assert.equal(pickOrder({ order_number: '../etc' }), '');
  assert.equal(emailFromTransaction(txn().data), 'studio@gmail.com');
  assert.equal(emailFromTransaction(txn({ cf: {} }).data), 'pembayar@gmail.com');
  assert.equal(emailFromTransaction(txn({ cf: { e_mel: 'bukan emel' } }).data), 'pembayar@gmail.com');
});

test('webhook: kunci salah = 404, tiada kerja dibuat', async () => {
  const g = fakeGoogle();
  const env = bclEnv(g);
  const seen = [];
  const r = await hook(env, withBcl(g, { ORD123: txn() }, seen), { order_number: 'ORD123' }, { key: 'salah' });
  assert.equal(r.status, 404);
  assert.equal(seen.length, 0);
  assert.equal(lic(env, 'studio@gmail.com'), null);
});

test('webhook bulanan: sahkan melalui API BCL, lanjut 1 bulan, idempotent', async () => {
  const g = fakeGoogle();
  const env = bclEnv(g);
  const seen = [];
  const f = withBcl(g, { ORD123: txn() }, seen);
  const r = await hook(env, f, { order_number: 'ORD123', amount: '100.00' });
  assert.equal(r.status, 200);
  assert.equal(seen[0].auth, 'Bearer bcl_palsu');
  const l = lic(env, 'studio@gmail.com');
  assert.equal(l.plan, 'bulanan');
  assert.equal(l.expires, '2027-01-01');
  assert.equal(l.shop, 'Studio Ceria');
  const rek = JSON.parse(env.REGISTRY._map.get('bcl:ORD123'));
  assert.equal(rek.amount, 100);
  // Hantar semula: tiada lanjutan berganda
  await hook(env, f, { order_number: 'ORD123' });
  assert.equal(lic(env, 'studio@gmail.com').expires, '2027-01-01');
  assert.deepEqual(logs(env).map((x) => x.reason).sort(), ['duplikat', 'lanjut']);
  // Log webhook ada TTL 90 hari
  const wk = [...env.REGISTRY._ttl.entries()].find(([k]) => k.startsWith('weblog:'));
  assert.equal(wk[1], 90 * 24 * 3600);
});

test('webhook tahunan (ikut jumlah) dilanjutkan dari tarikh tamat sedia ada', async () => {
  const g = fakeGoogle();
  const env = bclEnv(g);
  await env.REGISTRY.put('email:studio@gmail.com', JSON.stringify({ plan: 'bulanan', expires: '2026-12-20', day: 20 }));
  await hook(env, withBcl(g, { Y1XX: txn({ main: { order_number: 'Y1XX', amount: 1000, subtotal_amount: 1000 } }) }), { order_number: 'Y1XX' });
  const l = lic(env, 'studio@gmail.com');
  assert.equal(l.plan, 'tahunan');
  assert.equal(l.expires, '2027-12-20');
});

test('webhook: nama item mengatasi jumlah', async () => {
  const g = fakeGoogle();
  const env = bclEnv(g);
  await hook(env, withBcl(g, { I1XX: txn({ main: { order_number: 'I1XX', items: [{ name: 'Langganan Bulanan', quantity: 3 }], amount: 300 } }) }), { order_number: 'I1XX' });
  assert.equal(lic(env, 'studio@gmail.com').expires, '2027-03-01');
});

test('webhook ditolak: form lain, belum bayar, ujian, jumlah tidak sepadan, tiada token API', async () => {
  const g = fakeGoogle();
  const env = bclEnv(g);
  const t = {
    F1XX: txn({ form: 999, main: { order_number: 'F1XX' } }),
    P1XX: txn({ main: { order_number: 'P1XX', status: 1, is_paid: false, status_description: 'Pending' } }),
    T1XX: txn({ main: { order_number: 'T1XX', transaction_type: 'test' } }),
    A1XX: txn({ main: { order_number: 'A1XX' } })
  };
  const f = withBcl(g, t);
  await hook(env, f, { order_number: 'F1XX' });
  await hook(env, f, { order_number: 'P1XX' });
  await hook(env, f, { order_number: 'T1XX' });
  await hook(env, f, { order_number: 'A1XX', amount: '1.00' });
  await hook(env, f, { order_number: 'TIADA' });
  await hook(env, f, { tiada: 1 });
  assert.equal(lic(env, 'studio@gmail.com'), null);
  assert.deepEqual(logs(env).map((x) => x.reason).sort(), ['api-404', 'belum-bayar', 'form-lain', 'jumlah-tidak-sepadan', 'tiada-order', 'transaksi-ujian']);
  // BCL_ACCEPT_TEST=1 benarkan transaksi ujian
  const env2 = bclEnv(g, { BCL_ACCEPT_TEST: '1' });
  await hook(env2, f, { order_number: 'T1XX' }, { type: 'application/x-www-form-urlencoded' });
  assert.equal(lic(env2, 'studio@gmail.com').plan, 'bulanan');
  // Tiada token API: tidak dilanjutkan
  const env3 = makeEnv(g, { BCL_API_URL: BCL });
  await hook(env3, f, { order_number: 'A1XX' });
  assert.equal(lic(env3, 'studio@gmail.com'), null);
  assert.equal(logs(env3)[0].reason, 'tiada-token-api');
});

test('webhook serentak untuk order sama hanya melanjutkan sekali', async () => {
  const g = fakeGoogle();
  const env = bclEnv(g);
  const f = withBcl(g, { ORD123: txn() });
  await Promise.all([hook(env, f, { order_number: 'ORD123' }), hook(env, f, { order_number: 'ORD123' }), hook(env, f, { order_number: 'ORD123' })]);
  assert.equal(lic(env, 'studio@gmail.com').expires, '2027-01-01');
});

test('bayaran membuka semula studio yang licence tamat', async () => {
  const s = await setupStudio({ extra: { BCL_API_TOKEN: 'bcl_palsu', BCL_API_URL: BCL } });
  const lewat = NOW + 40 * 86400000;
  const sesi = (await login(s.env, s.g, { now: lewat })).j.sesi;
  const me1 = await call(s.env, s.g, '/api/me', { token: sesi, now: lewat });
  assert.equal(me1.j.licence.allowed, false);
  await hook(s.env, withBcl(s.g, { R1XX: txn({ cf: { e_mel: 'ujian@gmail.com' }, main: { order_number: 'R1XX' } }) }), { order_number: 'R1XX' }, { now: lewat });
  const me2 = await call(s.env, s.g, '/api/me', { token: sesi, now: lewat });
  assert.equal(me2.j.licence.allowed, true);
  assert.equal(me2.j.licence.plan, 'bulanan');
});

// ---------- Konsol platform ----------

const tok = { headers: { authorization: 'Bearer ' + ADMIN_TOKEN } };

test('konsol: tanpa auth ditolak; ADMIN_TOKEN diterima', async () => {
  const g = fakeGoogle();
  const env = makeEnv(g);
  assert.equal((await call(env, g, '/api/platform/overview')).status, 401);
  assert.equal((await call(env, g, '/api/platform/overview', { token: 'salah' })).status, 401);
  const r = await call(env, g, '/api/platform/overview', tok);
  assert.equal(r.status, 200);
  assert.equal(r.j.cara, 'token');
});

test('konsol: login Google hanya untuk OWNER_EMAILS, token Google ditarik balik', async () => {
  const g = fakeGoogle({ email: 'pemilik@gmail.com', scope: 'openid https://www.googleapis.com/auth/userinfo.email' });
  const env = makeEnv(g);
  const r = await call(env, g, '/api/platform/login', { method: 'POST', body: { code: '4/x' } });
  assert.equal(r.status, 200);
  assert.ok(g.state.revoked.length >= 1);
  const o = await call(env, g, '/api/platform/overview', { token: r.j.sesi });
  assert.equal(o.status, 200);
  assert.equal(o.j.email, 'pemilik@gmail.com');
  // Sesi platform tidak boleh guna API studio
  assert.equal((await call(env, g, '/api/admin/bookings', { token: r.j.sesi })).status, 401);
  // Emel dibuang dari OWNER_EMAILS: sesi terus tidak sah
  env.OWNER_EMAILS = 'lain@gmail.com';
  assert.equal((await call(env, g, '/api/platform/overview', { token: r.j.sesi })).status, 401);

  const g2 = fakeGoogle({ email: 'orang@gmail.com' });
  const env2 = makeEnv(g2);
  const r2 = await call(env2, g2, '/api/platform/login', { method: 'POST', body: { code: '4/x' } });
  assert.equal(r2.status, 403);
  // Sesi studio biasa tidak boleh masuk konsol
  const { j } = await login(env2, g2);
  assert.equal((await call(env2, g2, '/api/platform/overview', { token: j.sesi })).status, 401);
});

test('konsol: overview, statistik, licence manual, gantung dan padam studio, CSV', async () => {
  const s = await setupStudio({ extra: { BCL_API_TOKEN: 'bcl_palsu', BCL_API_URL: BCL } });
  await hook(s.env, withBcl(s.g, { P9XX: txn({ cf: { e_mel: 'lain@gmail.com' }, main: { order_number: 'P9XX', amount: 1000, subtotal_amount: 1000 } }) }), { order_number: 'P9XX' });
  const o = await call(s.env, s.g, '/api/platform/overview', tok);
  assert.equal(o.j.stats.studio, 1);
  assert.equal(o.j.stats.percubaan, 1);
  assert.equal(o.j.stats.berbayar, 1);
  assert.equal(o.j.stats.mrr, 83.33);
  assert.equal(o.j.stats.hasil30, 1000);
  assert.equal(o.j.bayaran[0].order, 'P9XX');
  assert.equal(o.j.studio[0].slug, 'wakanda');

  // +3 bulan secara manual
  const w = { method: 'POST', ...tok };
  const t1 = await call(s.env, s.g, '/api/platform/licence', { ...w, body: { email: 'ujian@gmail.com', op: 'tambah', months: 3 } });
  assert.equal(t1.status, 200);
  assert.equal(t1.j.licence.plan, 'bulanan');
  const t2 = await call(s.env, s.g, '/api/platform/licence', { ...w, body: { email: 'ujian@gmail.com', op: 'set', plan: 'pilot', expires: '2027-06-30' } });
  assert.equal(t2.j.licence.expires, '2027-06-30');
  assert.equal((await call(s.env, s.g, '/api/platform/licence', { ...w, body: { email: 'x', op: 'tambah', months: 1 } })).status, 400);
  assert.equal((await call(s.env, s.g, '/api/platform/licence', { ...w, body: { email: 'ujian@gmail.com', op: 'set', plan: 'emas', expires: '2027-06-30' } })).status, 400);

  // Gantung: halaman awam tidak tersedia
  assert.equal((await call(s.env, s.g, '/api/platform/tenant', { ...w, body: { tid: s.tid, op: 'gantung' } })).status, 200);
  assert.equal((await call(s.env, s.g, '/api/admin/bookings', { token: s.sesi })).status, 403);
  await call(s.env, s.g, '/api/platform/tenant', { ...w, body: { tid: s.tid, op: 'aktifkan' } });
  assert.equal((await call(s.env, s.g, '/api/admin/bookings', { token: s.sesi })).status, 200);

  // CSV
  s.env.__now = NOW;
  const csv = await handle(new Request(ORIGIN + '/api/platform/registry.csv', { headers: { authorization: 'Bearer ' + ADMIN_TOKEN } }), s.env, { fetch: s.g.fetch, now: () => NOW });
  const txt = await csv.text();
  assert.match(txt, /wakanda/);
  assert.match(txt, /lain@gmail.com/);

  // Padam perlu pengesahan slug
  assert.equal((await call(s.env, s.g, '/api/platform/tenant', { ...w, body: { tid: s.tid, op: 'padam', sahkan: 'salah' } })).status, 400);
  assert.equal((await call(s.env, s.g, '/api/platform/tenant', { ...w, body: { tid: s.tid, op: 'padam', sahkan: 'wakanda' } })).status, 200);
  assert.equal(s.env.REGISTRY._map.has('slug:wakanda'), false);
  assert.equal(s.env.REGISTRY._map.has('tenant:' + s.tid), false);
  // Licence kekal
  assert.ok(s.env.REGISTRY._map.has('email:ujian@gmail.com'));
});

test('konsol: proses semula order BCL secara manual', async () => {
  const g = fakeGoogle();
  const env = bclEnv(g);
  const f = withBcl(g, { M1XX: txn({ main: { order_number: 'M1XX' } }) });
  const r = await handle(
    new Request(ORIGIN + '/api/platform/bcl', { method: 'POST', headers: { ...XHR, 'content-type': 'application/json', authorization: 'Bearer ' + ADMIN_TOKEN }, body: JSON.stringify({ order: 'M1XX' }) }),
    env,
    { fetch: f, now: () => NOW }
  );
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(lic(env, 'studio@gmail.com').plan, 'bulanan');
});

test('setup-check terima sesi platform Google', async () => {
  const g = fakeGoogle({ email: 'pemilik@gmail.com' });
  const env = makeEnv(g);
  const r = await call(env, g, '/api/platform/login', { method: 'POST', body: { code: '4/x' } });
  const c = await call(env, g, '/api/platform/setup-check', { token: r.j.sesi });
  assert.equal(c.status, 200);
});
