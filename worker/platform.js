// Konsol platform S-19 (F-12, BSD 6). Hanya untuk pemilik platform:
//  - Google login dengan emel dalam OWNER_EMAILS (skop openid email sahaja), ATAU
//  - ADMIN_TOKEN (sandaran kecemasan)
// Sesi platform berasingan daripada sesi studio (tiada tid, ada plat:1) dan sah 12 jam.

import { json, readJson, HttpError, bearer } from './lib/http.js';
import { safeEqual, signSession, verifySession, decryptText } from './lib/crypto.js';
import { exchangeCode, readIdToken, revokeToken, GoogleError } from './lib/google.js';
import { isoMY, todayMY } from './lib/time.js';
import { getTenant, putTenant, getLicence, putLicence, registry, getJson } from './registry.js';
import { licenceStatus, extendLicence, PLANS, isPaidPlan, DEFAULT_GRACE_DAYS } from '../js/core/licence.js';
import { isValidDate, addDays } from '../js/core/dates.js';
import { isEmail } from '../js/core/validate.js';
import { toCsv } from '../js/core/sheet-schema.js';
import { processBclOrder } from './bcl.js';

const PLAT_HOURS = 12;

export const ownerEmails = (env) =>
  String(env.OWNER_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

const intEnv = (v, d) => {
  const n = Number(v);
  return v === undefined || v === null || v === '' || !isFinite(n) ? d : n;
};

// Pulangkan { cara: 'token'|'google', email } atau null
export async function platformAuth(request, env, nowMs) {
  const t = bearer(request);
  if (!t) return null;
  if (env.ADMIN_TOKEN && (await safeEqual(t, String(env.ADMIN_TOKEN)))) return { cara: 'token', email: '' };
  if (!env.SESSION_SECRET) return null;
  const p = await verifySession(t, env.SESSION_SECRET, nowMs);
  if (!p || p.plat !== 1 || typeof p.email !== 'string') return null;
  if (!ownerEmails(env).includes(p.email)) return null; // disemak semula setiap kali
  return { cara: 'google', email: p.email };
}

async function requirePlatform(request, env, d) {
  const a = await platformAuth(request, env, d.now());
  if (!a) throw new HttpError(401, 'tidak-dibenarkan', 'Sila log masuk sebagai pemilik platform.');
  return a;
}

// POST /api/platform/login { code }  (skop: openid email)
export async function platformLogin(request, env, d) {
  if (request.headers.get('x-requested-with') !== 'XMLHttpRequest') throw new HttpError(400, 'csrf', 'Permintaan tidak sah');
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.SESSION_SECRET) throw new HttpError(503, 'belum-setup', 'Platform belum lengkap dipasang.');
  const b = await readJson(request, 4096);
  const code = typeof b.code === 'string' && b.code.length <= 2048 ? b.code : '';
  if (!code) throw new HttpError(400, 'tiada-kod', 'Kod Google tiada');
  let tok;
  try {
    tok = await exchangeCode(d.fetch, env, code);
  } catch (e) {
    if (e instanceof GoogleError && e.status >= 400 && e.status < 500) throw new HttpError(400, 'kod-tidak-sah', 'Log masuk Google tidak berjaya. Cuba lagi.');
    throw e;
  }
  const { email } = readIdToken(tok.id_token, env.GOOGLE_CLIENT_ID, d.now());
  // Konsol tidak perlukan akses Google: tarik balik token serta-merta
  await revokeToken(d.fetch, tok.refresh_token || tok.access_token);
  if (!ownerEmails(env).includes(email)) throw new HttpError(403, 'bukan-pemilik', 'Emel ini bukan pemilik platform.');
  const sesi = await signSession({ plat: 1, email, exp: Math.floor(d.now() / 1000) + PLAT_HOURS * 3600 }, env.SESSION_SECRET);
  return json({ ok: true, sesi, email });
}

async function listAll(env, prefix) {
  const out = [];
  let cursor;
  for (let i = 0; i < 50; i++) {
    const r = await env.REGISTRY.list({ prefix, cursor, limit: 1000 });
    out.push(...r.keys.map((k) => k.name));
    if (r.list_complete || !r.cursor) break;
    cursor = r.cursor;
  }
  return out;
}

async function getMany(env, keys) {
  const out = [];
  for (let i = 0; i < keys.length; i += 50) {
    const part = keys.slice(i, i + 50);
    const vals = await Promise.all(part.map((k) => getJson(env, k)));
    part.forEach((k, j) => vals[j] && out.push([k, vals[j]]));
  }
  return out;
}

// Kumpul semua data registry (skala kecil: ratusan studio)
async function snapshot(env, d) {
  const [tk, ek, bk, wk] = await Promise.all(['tenant:', 'email:', 'bcl:', 'weblog:'].map((p) => listAll(env, p)));
  const [tenants, licences, bayaran, weblog] = await Promise.all([getMany(env, tk), getMany(env, ek), getMany(env, bk), getMany(env, wk.slice(-300))]);
  const today = todayMY(d.now());
  const graceDays = intEnv(env.GRACE_DAYS, DEFAULT_GRACE_DAYS);
  const byEmail = new Map(tenants.map(([, t]) => [t.ownerEmail, t]));
  const lic = licences.map(([k, r]) => {
    const email = k.slice('email:'.length);
    const s = licenceStatus(r, today, { graceDays });
    const t = byEmail.get(email);
    return { email, plan: r.plan || '', expires: r.expires || '', shop: r.shop || (t && t.shopName) || '', state: s.state, daysLeft: s.daysLeft, tid: t ? t.tid : '', slug: t ? t.slug : '' };
  });
  const licBy = new Map(lic.map((l) => [l.email, l]));
  const studio = tenants
    .map(([, t]) => {
      const l = licBy.get(t.ownerEmail);
      return { tid: t.tid, slug: t.slug || '', shopName: t.shopName || '', ownerEmail: t.ownerEmail, status: t.status, conn: t.conn, createdAt: t.createdAt || '', sheet: !!t.sheetId, plan: l ? l.plan : '', expires: l ? l.expires : '', state: l ? l.state : 'tiada' };
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const pay = bayaran.map(([k, r]) => ({ order: k.slice(4), email: r.email || '', plan: r.plan || '', months: r.months || 0, amount: Number(r.amount) || 0, at: r.at || '', manual: !!r.manual })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const logs = weblog.map(([k, r]) => ({ key: k, ...r })).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 200);
  return { today, studio, lic, pay, logs };
}

function stats(env, s) {
  const pm = intEnv(env.PRICE_MONTH, 100);
  const py = intEnv(env.PRICE_YEAR, 1000);
  const hidup = s.lic.filter((l) => l.state === 'aktif' || l.state === 'grace');
  const berbayar = hidup.filter((l) => isPaidPlan(l.plan) && l.plan !== 'pilot');
  const mrrSen = berbayar.reduce((a, l) => a + (l.plan === 'tahunan' ? Math.round((py * 100) / 12) : pm * 100), 0);
  const dari = addDays(s.today, -29);
  const hasil30 = s.pay.filter((p) => p.at.slice(0, 10) >= dari && !p.manual).reduce((a, p) => a + Math.round(p.amount * 100), 0);
  const tujuh = addDays(s.today, -6);
  return {
    studio: s.studio.filter((t) => t.slug).length,
    draf: s.studio.filter((t) => !t.slug).length,
    percubaan: hidup.filter((l) => l.plan === 'percubaan').length,
    berbayar: berbayar.length,
    pilot: hidup.filter((l) => l.plan === 'pilot').length,
    grace: s.lic.filter((l) => l.state === 'grace').length,
    tamat: s.lic.filter((l) => l.state === 'tamat').length,
    mrr: mrrSen / 100,
    hasil30: hasil30 / 100,
    webhookGagal7: s.logs.filter((w) => !w.ok && String(w.at).slice(0, 10) >= tujuh).length
  };
}

function perluTindakan(s) {
  const out = [];
  for (const l of s.lic) {
    if (l.state === 'grace') out.push({ jenis: 'grace', email: l.email, nota: `Tempoh tangguh, tamat ${l.expires}` });
    else if (l.state === 'aktif' && isPaidPlan(l.plan) && l.daysLeft <= 7) out.push({ jenis: 'hampir-tamat', email: l.email, nota: `Tamat ${l.expires} (${l.daysLeft} hari lagi)` });
  }
  for (const t of s.studio) {
    if (t.conn === 'putus') out.push({ jenis: 'google-putus', email: t.ownerEmail, nota: `Studio ${t.slug || t.tid}: sambungan Google terputus` });
  }
  const sudahOk = new Set(s.logs.filter((w) => w.ok).map((w) => w.order));
  const dilihat = new Set();
  for (const w of s.logs) {
    if (w.ok || !w.order || sudahOk.has(w.order) || dilihat.has(w.order)) continue;
    if (w.reason === 'transaksi-ujian' || w.reason === 'form-lain' || w.reason === 'belum-bayar') continue;
    dilihat.add(w.order);
    out.push({ jenis: 'webhook-gagal', order: w.order, nota: `Order ${w.order}: ${w.reason}` });
  }
  return out;
}

// GET /api/platform/overview
export async function platformOverview(request, env, d) {
  const a = await requirePlatform(request, env, d);
  const s = await snapshot(env, d);
  return json({
    ok: true,
    cara: a.cara,
    email: a.email,
    hariIni: s.today,
    stats: stats(env, s),
    tindakan: perluTindakan(s),
    studio: s.studio,
    licence: s.lic.sort((x, y) => String(x.expires).localeCompare(String(y.expires))),
    bayaran: s.pay.slice(0, 300),
    weblog: s.logs
  });
}

// POST /api/platform/licence { email, op: tambah|set|padam, months?, expires?, plan?, shop? }
export async function platformLicence(request, env, d) {
  await requirePlatform(request, env, d);
  const b = await readJson(request, 2048);
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!isEmail(email)) throw new HttpError(400, 'emel', 'Emel tidak sah.');
  const now = d.now();
  const today = todayMY(now);
  const lama = await getLicence(env, email);
  if (b.op === 'padam') {
    if (!lama) throw new HttpError(404, 'tiada', 'Licence tiada.');
    await env.REGISTRY.delete('email:' + email);
    return json({ ok: true });
  }
  const shop = typeof b.shop === 'string' ? b.shop.trim().slice(0, 60) : (lama && lama.shop) || '';
  let rec;
  if (b.op === 'tambah') {
    const months = Number(b.months);
    if (!Number.isInteger(months) || months < 1 || months > 36) throw new HttpError(400, 'bulan', 'Bulan mesti 1 hingga 36.');
    const plan = PLANS.includes(b.plan) && b.plan !== 'percubaan' ? b.plan : lama && isPaidPlan(lama.plan) ? lama.plan : months >= 12 ? 'tahunan' : 'bulanan';
    const ext = extendLicence(lama, months, today);
    rec = { shop, plan, expires: ext.expires, day: ext.day };
  } else if (b.op === 'set') {
    if (!isValidDate(b.expires)) throw new HttpError(400, 'tarikh', 'Tarikh tamat tidak sah.');
    if (!PLANS.includes(b.plan)) throw new HttpError(400, 'pelan', 'Pelan tidak sah.');
    rec = { shop, plan: b.plan, expires: b.expires, day: Number(b.expires.slice(8, 10)) };
  } else {
    throw new HttpError(400, 'op', 'Operasi tidak sah.');
  }
  rec.updatedAt = isoMY(now);
  rec.manual = true;
  await putLicence(env, email, rec);
  return json({ ok: true, licence: rec });
}

// POST /api/platform/tenant { tid, op: gantung|aktifkan|padam, sahkan? }
export async function platformTenant(request, env, d) {
  await requirePlatform(request, env, d);
  const b = await readJson(request, 1024);
  const tid = typeof b.tid === 'string' ? b.tid : '';
  const t = tid ? await getTenant(env, tid) : null;
  if (!t) throw new HttpError(404, 'tiada', 'Studio tidak dijumpai.');
  if (b.op === 'gantung' || b.op === 'aktifkan') {
    await putTenant(env, { ...t, status: b.op === 'gantung' ? 'digantung' : 'aktif' });
    return json({ ok: true, status: b.op === 'gantung' ? 'digantung' : 'aktif' });
  }
  if (b.op === 'padam') {
    const perlu = t.slug || t.tid;
    if (typeof b.sahkan !== 'string' || b.sahkan.trim().toLowerCase() !== perlu.toLowerCase()) throw new HttpError(400, 'sahkan', `Taip "${perlu}" untuk mengesahkan.`);
    if (t.rt) {
      try {
        await revokeToken(d.fetch, await decryptText(t.rt, env.TOKEN_ENC_KEY));
      } catch {
        /* teruskan */
      }
    }
    await registry(env, { op: 'release', tid: t.tid, slug: t.slug, email: t.ownerEmail });
    return json({ ok: true });
  }
  throw new HttpError(400, 'op', 'Operasi tidak sah.');
}

// POST /api/platform/bcl { order }  Proses semula satu order (webhook BCL tidak dihantar semula secara automatik)
export async function platformBcl(request, env, d) {
  await requirePlatform(request, env, d);
  const b = await readJson(request, 512);
  const order = typeof b.order === 'string' ? b.order.trim() : '';
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(order)) throw new HttpError(400, 'order', 'Nombor order tidak sah.');
  const r = await processBclOrder(env, d, order);
  return json({ ok: r.ok, hasil: r, mesej: r.ok ? '' : 'Tidak diproses: ' + r.reason });
}

// GET /api/platform/registry.csv
export async function platformCsv(request, env, d) {
  await requirePlatform(request, env, d);
  const s = await snapshot(env, d);
  const rows = s.studio.map((t) => ({ slug: t.slug, nama_studio: t.shopName, emel: t.ownerEmail, status: t.status, google: t.conn, pelan: t.plan, tamat: t.expires, keadaan: t.state, dicipta: t.createdAt }));
  const ada = new Set(s.studio.map((t) => t.ownerEmail));
  for (const l of s.lic) if (!ada.has(l.email)) rows.push({ nama_studio: l.shop, emel: l.email, pelan: l.plan, tamat: l.expires, keadaan: l.state });
  const csv = toCsv(['slug', 'nama_studio', 'emel', 'status', 'google', 'pelan', 'tamat', 'keadaan', 'dicipta'], rows);
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="annur-booking-registry-${s.today}.csv"`,
      'cache-control': 'no-store'
    }
  });
}
