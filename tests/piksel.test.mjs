// Piksel iklan setiap studio: pengesahan ID, CSP halaman studio dibuka hanya untuk piksel aktif,
// nilai Sheet yang disunting terus disaring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupStudio, call, NOW } from './helpers.mjs';
import { CSP, cspStudio } from '../worker/public.js';
import { pikselAktif, normalizePiksel, cspPiksel } from '../js/core/piksel.js';
import { validateTetapan } from '../js/core/validate.js';

const admin = (s, path, opts = {}) => call(s.env, s.g, path, { token: s.sesi, ...opts });

test('pengesahan ID piksel', () => {
  const ok = validateTetapan({ piksel_fb: ' 1234 5678 9012 345 ', piksel_tiktok: 'c4abcdefgh1234567890', piksel_ga4: 'g-abc123xyz9' }, { partial: true });
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.deepEqual(ok.value, { piksel_fb: '123456789012345', piksel_tiktok: 'C4ABCDEFGH1234567890', piksel_ga4: 'G-ABC123XYZ9' });
  const bad = validateTetapan({ piksel_fb: '<script>alert(1)</script>', piksel_tiktok: 'abc', piksel_ga4: 'UA-12345-1' }, { partial: true });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['piksel_fb', 'piksel_ga4', 'piksel_tiktok']);
  assert.match(bad.errors.piksel_ga4, /Contoh: G-/);
  assert.deepEqual(validateTetapan({ piksel_fb: '' }, { partial: true }).value, { piksel_fb: '' }, 'kosong = matikan');
  assert.equal(normalizePiksel('piksel_fb', 123456789012), '123456789012');
});

test('CSP: tiada piksel = CSP asas; setiap piksel buka domainnya sahaja', () => {
  assert.equal(cspStudio({}), CSP);
  const fb = cspStudio({ piksel_fb: '123456789012345' });
  assert.match(fb, /script-src 'self' https:\/\/connect\.facebook\.net /);
  assert.match(fb, /connect-src 'self' https:\/\/www\.facebook\.com https:\/\/connect\.facebook\.net /);
  assert.ok(!fb.includes('tiktok') && !fb.includes('googletagmanager'));
  const semua = cspStudio({ piksel_fb: '123456789012345', piksel_tiktok: 'C4ABCDEFGH1234567890', piksel_ga4: 'G-ABC123XYZ9' });
  for (const d of ['connect.facebook.net', 'analytics.tiktok.com', '*.googletagmanager.com', '*.google-analytics.com']) assert.ok(semua.includes(d), d);
  assert.ok(!/unsafe-inline/.test(semua), 'tiada unsafe-inline');
  assert.deepEqual(cspPiksel({ piksel_fb: "1'; script-src *" }), { script: [], connect: [] }, 'nilai jahat diabaikan');
});

test('tetapan piksel disimpan, didedahkan dalam config, dan CSP halaman studio dikemas kini', async () => {
  const s = await setupStudio();
  const r = await admin(s, '/api/admin/settings', { method: 'PUT', body: { bahagian: 'tetapan', data: { piksel_fb: '123456789012345', piksel_ga4: 'G-ABC123XYZ9' } } });
  assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal(s.sheet('Tetapan').find((x) => x[0] === 'piksel_fb')[1], '123456789012345');
  const c = await call(s.env, s.g, '/api/public/wakanda/config');
  assert.equal(c.j.studio.piksel_fb, '123456789012345');
  assert.equal(c.j.studio.piksel_ga4, 'G-ABC123XYZ9');
  assert.equal(c.j.studio.piksel_tiktok, '');

  const { handle } = await import('../worker/index.mjs');
  const res = await handle(new Request('https://booking.annurpro.com/wakanda'), s.env, { fetch: s.g.fetch, now: () => NOW });
  const h = res.headers.get('content-security-policy');
  assert.ok(h.includes('connect.facebook.net') && h.includes('googletagmanager'));
  assert.ok(!h.includes('tiktok'));
});

test('ID piksel yang disunting terus dalam Sheet disaring sebelum sampai ke pelayar', async () => {
  const s = await setupStudio();
  s.sheet('Tetapan').push(['piksel_tiktok', '"><script>alert(1)</script>', '']);
  s.sheet('Tetapan').push(['piksel_fb', ' 123456789012345 ', '']);
  const c = await call(s.env, s.g, '/api/public/wakanda/config');
  assert.equal(c.j.studio.piksel_tiktok, '');
  assert.equal(c.j.studio.piksel_fb, '123456789012345');
  assert.deepEqual(pikselAktif(c.j.studio), { piksel_fb: '123456789012345' });
});
