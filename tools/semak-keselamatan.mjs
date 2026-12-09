// Semakan keselamatan pasif (IPD 7.3). Tidak mengubah data. Guna:
//   node tools/semak-keselamatan.mjs https://booking.annurpro.com [slug-studio]
// Tiada token atau rahsia diperlukan.
const BASE = (process.argv[2] || 'http://127.0.0.1:8788').replace(/\/$/, '');
const SLUG = process.argv[3] || '';
const out = [];
const rekod = (tahap, nama, ok, nota = '') => out.push({ tahap, nama, ok, nota });

async function get(path, init = {}) {
  try {
    return await fetch(BASE + path, { redirect: 'manual', ...init });
  } catch (e) {
    return { status: 0, headers: new Headers(), text: async () => String(e) };
  }
}

// 1. Header keselamatan dan CSP
const home = await get('/');
const H = (k) => home.headers.get(k) || '';
rekod('Tinggi', 'CSP ada, tiada unsafe-inline/unsafe-eval untuk skrip', /script-src/.test(H('content-security-policy')) && !/unsafe-(inline|eval)/.test(H('content-security-policy').split('script-src')[1]?.split(';')[0] || ''), H('content-security-policy').slice(0, 80));
rekod('Sederhana', 'frame-ancestors none / X-Frame-Options (anti-clickjacking)', /frame-ancestors 'none'/.test(H('content-security-policy')) || /DENY/i.test(H('x-frame-options')));
rekod('Sederhana', 'X-Content-Type-Options nosniff', /nosniff/i.test(H('x-content-type-options')));
rekod('Rendah', 'Referrer-Policy', !!H('referrer-policy'));
if (BASE.startsWith('https')) rekod('Sederhana', 'HSTS', /max-age=\d{6,}/.test(H('strict-transport-security')));

// 2. Fail sensitif tidak didedahkan
for (const p of ['/wrangler.jsonc', '/package.json', '/worker/index.mjs', '/worker/auth.js', '/tests/helpers.mjs', '/.dev.vars', '/.git/config', '/tools/dev-server.mjs', '/docs/panduan-fasa-5.md', '/README.md', '/manual-pemilik/']) {
  const r = await get(p);
  const t = r.status === 200 ? await r.text() : '';
  // /<nama> boleh jatuh ke halaman studio 404 (HTML biasa) - yang penting kandungan sebenar fail tidak keluar
  const bocor = r.status === 200 && /(GOOGLE_CLIENT_SECRET|export async function|"scripts"|\[core\]|compatibility_date|ADMIN_TOKEN=)/.test(t);
  rekod('Kritikal', `Fail ${p} tidak didedahkan`, !bocor, String(r.status));
}

// 3. API admin tanpa sesi / token palsu
for (const [m, p] of [['GET', '/api/me'], ['GET', '/api/admin/bookings'], ['GET', '/api/admin/settings'], ['GET', '/api/admin/export.csv'], ['GET', '/api/platform/overview'], ['GET', '/api/platform/registry.csv'], ['GET', '/api/platform/setup-check']]) {
  const r = await get(p, { method: m });
  rekod('Kritikal', `${m} ${p} tanpa sesi ditolak`, r.status === 401 || r.status === 503, String(r.status));
  const r2 = await get(p, { method: m, headers: { authorization: 'Bearer eyJ0aWQiOiJ4In0.palsu' } });
  rekod('Kritikal', `${m} ${p} dengan token palsu ditolak`, r2.status === 401 || r2.status === 503, String(r2.status));
}

// 4. Tulis dari origin lain (CSRF)
const csrf = await get('/api/admin/settings', { method: 'PUT', headers: { origin: 'https://jahat.example', 'content-type': 'application/json' }, body: '{}' });
rekod('Tinggi', 'PUT dari origin asing ditolak', csrf.status === 403, String(csrf.status));

// 5. Webhook dengan kunci salah
const wh = await get('/bcl/kunci-salah-' + Date.now(), { method: 'POST', body: '{"order_number":"X123"}' });
rekod('Kritikal', 'Webhook BCL kunci salah = 404', wh.status === 404, String(wh.status));

// 6. Laluan awam
if (SLUG) {
  const bk = await get(`/api/public/${SLUG}/book`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nama: 'x', telefon: '0123456789', tarikh: '2099-01-01', slot_ids: ['S01'], dewasa: 1, pdpa: true }) });
  rekod('Tinggi', '/book tanpa Turnstile ditolak', bk.status === 400 || bk.status === 403, String(bk.status));
  const cfg = await (await get(`/api/public/${SLUG}/config`)).text();
  rekod('Tinggi', 'Config awam tiada arahan_deposit / emel pemilik / sheetId', !/arahan_deposit|ownerEmail|sheetId|"rt"/.test(cfg));
  let kod429 = false;
  for (let i = 0; i < 25 && !kod429; i++) {
    const s = await get(`/api/public/${SLUG}/status`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref: 'AB-AAAAAA', telefon: '01' + String(10000000 + i) }) });
    kod429 = s.status === 429;
  }
  rekod('Sederhana', 'Had kadar semak status (enumerasi telefon)', kod429);
}

// 7. Kaedah salah
const m405 = await get('/api/health', { method: 'DELETE' });
rekod('Rendah', 'Kaedah luar jangkaan tidak menyebabkan ralat 500', m405.status !== 500, String(m405.status));

const gagal = out.filter((x) => !x.ok);
for (const x of out) console.log(`${x.ok ? 'LULUS' : 'GAGAL'}  [${x.tahap}] ${x.nama}${x.nota ? '  (' + x.nota + ')' : ''}`);
console.log(`\n${out.length - gagal.length}/${out.length} lulus untuk ${BASE}`);
process.exit(gagal.length ? 1 : 0);
