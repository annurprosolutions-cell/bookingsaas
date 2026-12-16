// Ujian e2e bermock (IPD 7.2): pelayan dev (Google/KV/DO palsu) + Chromium.
// GIS dan Turnstile dimock, service worker disekat. Guna: npm run e2e
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright tiada. Pasang dengan: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const PORT = 8790 + Math.floor(Math.random() * 9);
const BASE = `http://127.0.0.1:${PORT}`;
const GIS = `window.google={accounts:{oauth2:{initCodeClient:function(c){return{requestCode:function(){setTimeout(function(){c.callback({code:'4/e2e',state:c.state})},50)}}}}}};`;
const TS = `window.turnstile={render:function(b,o){setTimeout(function(){o.callback('tok-'+Math.random())},50);return 1},reset:function(){}};`;

const srv = spawn(process.execPath, ['tools/dev-server.mjs', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => srv.stdout.once('data', ok));

const hasil = [];
async function kes(nama, fn) {
  try {
    await fn();
    hasil.push(['LULUS', nama]);
  } catch (e) {
    hasil.push(['GAGAL', nama, e.message.split('\n')[0]]);
    if (process.env.E2E_SHOT) await page.screenshot({ path: `${process.env.E2E_SHOT}/gagal-${hasil.length}.png` }).catch(() => {});
  }
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ body: GIS, contentType: 'text/javascript' }));
await ctx.route('https://challenges.cloudflare.com/turnstile/**', (r) => r.fulfill({ body: TS, contentType: 'text/javascript' }));
const ralatKonsol = [];
ctx.on('page', (p) => p.on('pageerror', (e) => ralatKonsol.push(e.message)));
const page = await ctx.newPage();

const isi = async (id, v) => page.fill('#' + id, String(v));
const seterusnya = () => page.getByRole('button', { name: /Seterusnya|Terbitkan/ }).click();

await kes('Daftar: login Google (mock) + wizard 5 langkah + terbit', async () => {
  await page.goto(BASE + '/daftar/');
  await page.getByRole('button', { name: 'Teruskan dengan Google' }).click();
  await page.waitForSelector('#f-nama_studio');
  await isi('f-nama_studio', 'Studio E2E');
  await isi('f-slug', 'studioe2e');
  await page.waitForTimeout(600); // semakan slug langsung
  await seterusnya();
  await isi('f-whatsapp', '012-345 6789');
  await isi('f-waktu_pagi', '09:00 - 12:00');
  await seterusnya();
  await seterusnya();
  await isi('f-harga_normal', '80');
  await isi('f-deposit', '50');
  await seterusnya();
  await seterusnya();
  await page.getByRole('link', { name: /Teruskan ke dashboard/ }).waitFor({ timeout: 10000 });
});


// Pilih tarikh esok dalam kalendar ikut aria-label "Hari, DD/MM/YYYY" (tukar bulan jika perlu)
async function pilihEsok() {
  const lbl = await page.evaluate(() => {
    const d = new Date(Date.now() + 8 * 3600e3 + 86400e3);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  });
  await page.locator(".cal-grid button").first().waitFor();
  const b = page.locator(`.cal-grid button[aria-label*="${lbl}"]`);
  if (!(await b.count())) await page.getByRole('button', { name: 'Bulan seterusnya' }).click();
  await b.first().click();
}

let ref = '';
async function tempah(nama, telefon) {
  await page.goto(BASE + '/studioe2e#/memo');
  await page.getByRole('link', { name: /Saya Faham/ }).click();
  await pilihEsok();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await page.getByRole('button', { name: /^09:00 AM/ }).click();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await isi('p-nama', nama);
  await isi('p-telefon', telefon);
  await isi('p-emel', 'pelanggan@contoh.my');
  await page.check('#p-pdpa');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Sahkan Tempahan' }).click();
}

await kes('Pelanggan: tempah slot 09:00 AM esok, dapat Ref ID', async () => {
  await tempah('<img src=x onerror=alert(1)>', '0123456789');
  await page.locator('.ref').waitFor({ timeout: 10000 });
  ref = (await page.locator('.ref').textContent()).trim();
  assert.match(ref, /^AB-[A-Z0-9]{6}$/);
});

await kes('Pelanggan: muat naik resit deposit (dimampatkan di pelayar, masuk Drive studio)', async () => {
  const png = await page.screenshot({ type: 'png' }); // gambar sebenar untuk diuji
  await page.locator('input[type=file]').setInputFiles({ name: 'resit.png', mimeType: 'image/png', buffer: png });
  await page.getByText(/Resit diterima \(1\/3\)/).waitFor({ timeout: 10000 });
});

await kes('Lupa Ref ID: cari dengan telefon + tarikh', async () => {
  await page.goto(BASE + '/studioe2e#/status');
  await page.getByText('Lupa Ref ID?').click();
  const esok = new Date(Date.now() + 8 * 3600e3 + 86400e3).toISOString().slice(0, 10);
  await page.fill('#c-tel', '0123456789');
  await page.fill('#c-tarikh', esok);
  await page.getByRole('button', { name: 'Cari tempahan' }).click();
  await page.locator('.cari-senarai', { hasText: ref }).waitFor({ timeout: 5000 });
});

await kes('Slot yang sama kini penuh (tiada double booking)', async () => {
  await page.goto(BASE + '/studioe2e#/memo');
  await page.getByRole('link', { name: /Saya Faham/ }).click();
  await pilihEsok();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await page.getByRole('button', { name: '09:00 AM, penuh' }).waitFor({ timeout: 5000 });
  assert.equal(await page.getByRole('button', { name: '09:00 AM, penuh' }).isDisabled(), true);
});

await kes('Semak status dengan Ref + telefon', async () => {
  await page.goto(BASE + '/studioe2e#/status');
  await isi('s-ref', ref).catch(() => page.locator('input').first().fill(ref));
  const inputs = page.locator('main input');
  await inputs.nth(0).fill(ref);
  await inputs.nth(1).fill('0123456789');
  await page.getByRole('button', { name: /Semak/ }).click();
  await page.getByText(/Menunggu deposit/).waitFor({ timeout: 5000 });
});

await kes('Dashboard: tempahan dipapar sebagai teks (tiada XSS), Cancel melepaskan slot', async () => {
  await page.goto(BASE + '/app/#/tempahan');
  await page.getByRole('button', { name: 'Hari seterusnya' }).click().catch(() => {});
  await page.getByText(ref).waitFor({ timeout: 8000 });
  assert.equal(await page.locator('img[src="x"]').count(), 0);
  const kad = page.locator('.bk', { hasText: ref });
  page.once('dialog', (d) => d.accept());
  await kad.locator('select').selectOption('CANCEL');
  await page.waitForTimeout(800);
  await page.goto(BASE + '/studioe2e#/memo');
  await page.getByRole('link', { name: /Saya Faham/ }).click();
  await pilihEsok();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await page.getByRole('button', { name: '09:00 AM', exact: true }).waitFor({ timeout: 5000 });
});

await kes('Piksel iklan: ID diisi di dashboard, halaman studio hantar acara (tanpa skrip sebaris)', async () => {
  await page.goto(BASE + '/app/#/tetapan');
  await page.locator('summary', { hasText: 'Piksel iklan' }).click();
  await page.getByLabel(/Meta Pixel/).fill('123456789012345');
  await page.getByLabel(/Google Analytics 4/).fill('g-abc123xyz9');
  const sek = page.locator('details', { has: page.locator('summary', { hasText: 'Piksel iklan' }) });
  await sek.getByRole('button', { name: 'Simpan' }).click();
  await page.getByText('Piksel iklan: disimpan').waitFor({ timeout: 5000 });
  const res = await page.goto(BASE + '/studioe2e#/memo');
  const csp = res.headers()['content-security-policy'];
  assert.ok(csp.includes('connect.facebook.net') && csp.includes('googletagmanager') && !csp.includes('tiktok'), csp);
  await page.getByRole('link', { name: /Saya Faham/ }).click();
  await page.locator('.cal-grid button').first().waitFor();
  const q = await page.evaluate(() => ({
    fb: (window.fbq && window.fbq.queue || []).map((a) => [...a].slice(0, 2).join(':')),
    ga: (window.dataLayer || []).map((a) => [...a].slice(0, 2).join(':'))
  }));
  assert.ok(q.fb.includes('init:123456789012345') && q.fb.includes('track:PageView') && q.fb.includes('track:ViewContent'), JSON.stringify(q));
  assert.ok(q.ga.includes('config:G-ABC123XYZ9') && q.ga.includes('event:view_item'), JSON.stringify(q));
  await page.goto(BASE + '/studioe2e#/');
  await page.getByText(/menggunakan piksel iklan/).waitFor({ timeout: 5000 });
});

await kes('Bilik studio: pemilik tambah 2 bilik, pelanggan pilih bilik selepas slot', async () => {
  await page.goto(BASE + '/app/#/tetapan');
  await page.locator('summary', { hasText: 'Bilik / tema studio' }).click();
  const sek = page.locator('details', { has: page.locator('summary', { hasText: 'Bilik / tema studio' }) });
  for (const [nama, tema] of [['Bilik Klasik', 'Klasik'], ['Bilik Moden', 'Moden']]) {
    await sek.getByRole('button', { name: 'Tambah bilik' }).click();
    await sek.getByLabel(/^Nama bilik/).last().fill(nama);
    await sek.getByLabel(/^Tema bilik/).last().fill(tema);
  }
  await sek.getByLabel(/^Gambar bilik/).first().fill('https://contoh.invalid/a.jpg\nhttps://contoh.invalid/b.jpg');
  await sek.getByRole('button', { name: 'Simpan' }).click();
  await page.getByText('Bilik / tema studio: disimpan').waitFor({ timeout: 5000 });
  await page.goto(BASE + '/studioe2e#/');
  await page.getByRole('heading', { name: 'Bilik & Tema' }).waitFor({ timeout: 8000 });
  await page.getByRole('heading', { name: 'Kata Pelanggan Kami' }).waitFor();
  // galeri: tekan kad bilik, galeri skrin penuh dibuka dengan 2 gambar, Esc menutup
  await page.locator('.bilik-slaid', { hasText: 'Bilik Klasik' }).click();
  await page.getByRole('dialog', { name: 'Galeri Bilik Klasik' }).waitFor({ timeout: 3000 });
  await page.locator('.galeri-kira', { hasText: '1 / 2' }).waitFor({ timeout: 2000 });
  await page.keyboard.press('Escape');
  await page.locator('.galeri').waitFor({ state: 'detached', timeout: 2000 });
  await page.goto(BASE + '/studioe2e#/memo');
  await page.getByRole('link', { name: /Saya Faham/ }).click();
  await pilihEsok();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await page.getByRole('button', { name: /^09:20 AM/ }).click();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await page.getByRole('heading', { name: 'Pilih bilik' }).waitFor({ timeout: 5000 });
  await page.getByText('Langkah 3 dari 4').waitFor();
  await page.locator('.bilik-kad', { hasText: 'Bilik Moden' }).getByRole('button', { name: 'Pilih bilik ini' }).click();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await isi('p-nama', 'Pelanggan Bilik');
  await isi('p-telefon', '0129998888');
  await isi('p-emel', 'bilik@contoh.my');
  await page.check('#p-pdpa');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Sahkan Tempahan' }).click();
  await page.locator('.ref').waitFor({ timeout: 10000 });
  await page.locator('.ringkas', { hasText: 'Bilik Moden' }).waitFor();
  // Bilik Moden pada 09:20 kini penuh, Bilik Klasik masih boleh
  await page.goto(BASE + '/studioe2e#/memo');
  await page.getByRole('link', { name: /Saya Faham/ }).click();
  await pilihEsok();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await page.getByRole('button', { name: /^09:20 AM/ }).click();
  await page.getByRole('link', { name: 'Seterusnya' }).click();
  await page.locator('.bilik-kad', { hasText: 'Bilik Moden' }).getByRole('button', { name: 'Penuh untuk slot ini' }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('.bilik-kad', { hasText: 'Bilik Klasik' }).getByRole('button', { name: 'Pilih bilik ini' }).isEnabled(), true);
});

await kes('Mod demo dibuka tanpa Google', async () => {
  await page.goto(BASE + '/?demo');
  await page.waitForURL(/\/demo\/$/);
  await page.getByText('Mod demo, data contoh.').waitFor();
});

await kes('Tiada ralat JavaScript', async () => {
  assert.deepEqual(ralatKonsol, []);
});

await browser.close();
srv.kill();
for (const r of hasil) console.log(r.join('  '));
process.exit(hasil.some((r) => r[0] === 'GAGAL') ? 1 : 0);
