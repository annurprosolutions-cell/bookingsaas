// Fasa 6: service worker, manifest, halaman statik baharu
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { setupStudio, call } from './helpers.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('sw.js: tidak cache API/webhook/platform, hanya respons 200 bukan redirect, versi sama dengan config', () => {
  const sw = read('sw.js');
  for (const p of ["'/api/'", "'/bcl/'", "'/platform'"]) assert.ok(sw.includes(p), p);
  assert.match(sw, /r\.ok && r\.status === 200 && !r\.redirected/);
  assert.ok(!/PRECACHE[\s\S]*'\/index\.html'/.test(sw), 'index.html tidak dalam precache');
  const v = /VERSI = '([^']+)'/.exec(sw)[1];
  assert.equal(v, /version: '([^']+)'/.exec(read('config.js'))[1]);
  assert.equal(v, /VERSION = '([^']+)'/.exec(read('worker/version.js'))[1]);
});

test('fail statik Fasa 6 wujud', () => {
  for (const f of ['index.html', 'demo/index.html', 'privasi/index.html', 'terma/index.html', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png', 'favicon.ico', 'app/manifest.webmanifest', 'js/demo/shim.js']) assert.ok(existsSync(new URL('../' + f, import.meta.url)), f);
  assert.match(read('privasi/index.html'), /Limited Use/);
  assert.match(read('demo/index.html'), /js\/demo\/shim\.js[\s\S]*js\/studio\.js/);
});

test('manifest studio ada ikon PNG dan maskable', async () => {
  const s = await setupStudio();
  const r = await call(s.env, s.g, '/wakanda/manifest.webmanifest');
  assert.equal(r.status, 200);
  assert.ok(r.j.icons.some((i) => i.purpose === 'maskable'));
  assert.equal(r.j.start_url, '/wakanda');
});
