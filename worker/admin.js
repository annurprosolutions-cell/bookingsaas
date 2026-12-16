// Dashboard admin studio (F-08, F-09, F-10). TRD 4, BSD 5.
// Semakan di server pada setiap permintaan: sesi sah, tenant milik emel ini, status aktif, sambungan Google ok.
// Operasi tulis juga memerlukan licence aktif (termasuk tempoh tangguh). Baca dan export sentiasa dibenarkan.

import { json, readJson, HttpError, SECURITY_HEADERS } from './lib/http.js';
import { requireTenant } from './lib/session.js';
import { withGoogle, getLicence, putTenant } from './registry.js';
import { valuesBatchGet, valuesGet, valuesUpdate, valuesClear, spreadsheetBatchUpdate, a1, colLetter, GoogleError } from './lib/google.js';
import { appendLog } from './sheet-log.js';
import { isoMY, todayMY } from './lib/time.js';
import { licenceStatus, DEFAULT_GRACE_DAYS } from '../js/core/licence.js';
import {
  parseTable, objectToRow, tetapanFromRows, toCsv, HEADERS, TETAPAN_KEYS, TETAPAN_SPEC, STATUS_REVIEW, sanitizeCell
} from '../js/core/sheet-schema.js';
import {
  validateTetapan, validateSlotList, validateAddonList, validateBannerList, validateDateList, validateBilikList, STATUSES, normalizeImageUrl
} from '../js/core/validate.js';
import { isValidDate } from '../js/core/dates.js';
import { slotIdList } from '../js/core/availability.js';
import { muatNaikGambar, bacaGambar } from './drive-files.js';
import { hantarEmel, emelPelangganDeposit } from './emel.js';

const graceOf = (env) => (Number.isInteger(Number(env.GRACE_DAYS)) && env.GRACE_DAYS !== '' && env.GRACE_DAYS !== undefined ? Number(env.GRACE_DAYS) : DEFAULT_GRACE_DAYS);

async function ctx(request, env, d, { write = false } = {}) {
  const { sesi, tenant } = await requireTenant(request, env, d);
  if (tenant.conn !== 'ok') throw new HttpError(409, 'google-putus', 'Sambungan Google terputus. Tekan "Sambung semula Google" di tab Akaun.');
  if (write) {
    const lic = await getLicence(env, sesi.email);
    if (!licenceStatus(lic, todayMY(d.now()), { graceDays: graceOf(env) }).allowed) {
      throw new HttpError(403, 'licence-tamat', 'Langganan tamat. Tempahan dan tetapan kini baca sahaja. Langgan untuk mengemas kini.');
    }
  }
  return { sesi, tenant };
}

async function doCall(env, tid, op, body) {
  const stub = env.TENANT_LOCK.get(env.TENANT_LOCK.idFromName('tenant:' + tid));
  const res = await stub.fetch('https://do.internal/' + op, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}
const invalidate = (env, tid, what) => doCall(env, tid, 'invalidate', what);

function respond(r) {
  const { status = 200, ...rest } = r;
  return json(rest, status);
}

const bySusunan = (a, b) => (a.susunan ?? 0) - (b.susunan ?? 0);
const strip = ({ _baris, ...r }) => r; // eslint-disable-line no-unused-vars

// ---------------------------------------------------------------------------------------------
// Tempahan (S-05, S-06, S-07)
// ---------------------------------------------------------------------------------------------
export async function listBookings(request, env, d) {
  const { tenant } = await ctx(request, env, d);
  // Lepaskan dahulu tempahan yang tamat tempoh deposit supaya senarai dan Sheet tepat
  await doCall(env, tenant.tid, 'public/expire', { tenant }).catch(() => null);
  const q = new URL(request.url).searchParams;
  const tarikh = q.get('date') || '';
  const status = q.get('status') || '';
  const cari = (q.get('q') || '').trim().toLowerCase();
  if (tarikh && !isValidDate(tarikh)) throw new HttpError(400, 'tarikh', 'Tarikh tidak sah.');
  if (status && !STATUSES.includes(status)) throw new HttpError(400, 'status', 'Status tidak sah.');
  const r = await withGoogle(env, d, tenant, (a) => valuesBatchGet(d.fetch, a, tenant.sheetId, [a1('Tempahan', 'A:AZ'), a1('Slot', 'A:AZ')]));
  const [vt, vs] = (r.valueRanges || []).map((x) => x.values || []);
  const slots = parseTable('Slot', vs).rows.filter((s) => s.slot_id).sort(bySusunan);
  const order = new Map(slots.map((s, i) => [s.slot_id, i]));
  let rows = parseTable('Tempahan', vt).rows.filter((x) => x.ref);
  if (tarikh) rows = rows.filter((x) => x.tarikh === tarikh);
  if (status) rows = rows.filter((x) => x.status === status);
  if (cari) {
    const digit = cari.replace(/[^0-9]/g, '');
    rows = rows.filter((x) =>
      String(x.ref).toLowerCase().includes(cari) || String(x.nama).toLowerCase().includes(cari) ||
      String(x.emel).toLowerCase().includes(cari) || (digit.length >= 3 && String(x.telefon).includes(digit)));
  }
  const first = (x) => Math.min(...slotIdList(x.slot_ids).map((id) => order.get(id) ?? 999), 999);
  rows.sort((a, b) => String(a.tarikh).localeCompare(String(b.tarikh)) || first(a) - first(b) || String(a.dicipta_pada).localeCompare(String(b.dicipta_pada)));
  const aktif = rows.filter((x) => x.status !== 'CANCEL');
  return json({
    ok: true,
    tempahan: rows.map(strip),
    slots: slots.map((s) => ({ slot_id: s.slot_id, label: s.label, kumpulan: s.kumpulan, aktif: s.aktif })),
    ringkasan: { bil: aktif.length, pax: aktif.reduce((t, x) => t + (x.dewasa || 0) + (x.kanak || 0), 0), jumlah: Math.round(aktif.reduce((t, x) => t + (x.jumlah || 0), 0) * 100) / 100 }
  });
}

export async function updateBooking(request, env, d, ref) {
  const { tenant } = await ctx(request, env, d, { write: true });
  const body = await readJson(request, 4096);
  const changes = {};
  for (const k of ['nama', 'telefon', 'emel', 'tarikh', 'slot_ids', 'status', 'catatan', 'bilik_id']) if (k in body) changes[k] = body[k];
  if (!Object.keys(changes).length) throw new HttpError(400, 'tiada-perubahan', 'Tiada perubahan dihantar.');
  const now = d.now();
  const r = await doCall(env, tenant.tid, 'public/admin-update', { tenant, ref, changes, today: todayMY(now), nowIso: isoMY(now) });
  // Deposit disahkan -> emel pelanggan (jika emel automatik dihidupkan)
  if (r.ok && r._notif && r._notif.jenis === 'deposit' && tenant.gmail === 'ok') {
    const { rec, studio } = r._notif;
    const origin = new URL(request.url).origin;
    const m = emelPelangganDeposit({ rec, studio, statusUrl: `${origin}/${tenant.slug}#/status?ref=${encodeURIComponent(rec.ref)}` });
    d.waitUntil(hantarEmel(env, d, tenant, studio.nama_studio, [{ to: rec.emel, toName: rec.nama, ...m }]).catch(() => 0));
    r.emel = true;
  }
  return respond(r);
}

export async function adminSlots(request, env, d) {
  const { tenant } = await ctx(request, env, d);
  const q = new URL(request.url).searchParams;
  const tarikh = q.get('date') || '';
  if (!isValidDate(tarikh)) throw new HttpError(400, 'tarikh', 'Tarikh tidak sah.');
  return respond(await doCall(env, tenant.tid, 'public/admin-slots', { tenant, tarikh, ref: q.get('ref') || '' }));
}

// Export CSV (F-09): dibenarkan walaupun licence tamat. Formula diescape, BOM untuk Excel.
export async function exportCsv(request, env, d) {
  const { tenant } = await ctx(request, env, d);
  const r = await withGoogle(env, d, tenant, (a) => valuesGet(d.fetch, a, tenant.sheetId, a1('Tempahan', 'A:AZ')));
  const rows = parseTable('Tempahan', r.values || []).rows.filter((x) => x.ref);
  const csv = toCsv(HEADERS.Tempahan, rows);
  const nama = `tempahan-${tenant.slug}-${todayMY(d.now())}.csv`;
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${nama}"`, 'cache-control': 'no-store', ...SECURITY_HEADERS }
  });
}

// ---------------------------------------------------------------------------------------------
// Tetapan (S-08)
// ---------------------------------------------------------------------------------------------
const LIST_TABS = ['Banner', 'Slot', 'Addon', 'HariSpecial', 'TarikhTutup', 'Bilik'];

// Sheet lama (sebelum skema 3) tiada tab Bilik: batchGet gagal 400. Baca semula tanpa tab itu.
async function batchGetToleran(d, a, sheetId, tabs) {
  try {
    return { tabs, r: await valuesBatchGet(d.fetch, a, sheetId, tabs.map((t) => a1(t, 'A:AZ'))) };
  } catch (e) {
    if (!(e instanceof GoogleError) || e.status !== 400 || !tabs.includes('Bilik')) throw e;
    const t2 = tabs.filter((t) => t !== 'Bilik');
    return { tabs: t2, r: t2.length ? await valuesBatchGet(d.fetch, a, sheetId, t2.map((t) => a1(t, 'A:AZ'))) : { valueRanges: [] }, tiada: true };
  }
}

// Cipta tab Bilik (dengan header) jika belum wujud. Tidak menyentuh tab lain.
async function ciptaTabBilik(d, a, sheetId) {
  await spreadsheetBatchUpdate(d.fetch, a, sheetId, [{ addSheet: { properties: { title: 'Bilik', gridProperties: { frozenRowCount: 1 } } } }]);
  await valuesUpdate(d.fetch, a, sheetId, a1('Bilik', 'A1'), [HEADERS.Bilik]);
}

export async function getSettings(request, env, d) {
  const { tenant, sesi } = await ctx(request, env, d);
  const { tabs, r } = await withGoogle(env, d, tenant, (a) => batchGetToleran(d, a, tenant.sheetId, ['Tetapan', ...LIST_TABS]));
  const v = {};
  (r.valueRanges || []).forEach((x, i) => (v[tabs[i]] = x.values || []));
  const rows = (t) => parseTable(t, v[t]).rows.map(strip);
  const lic = await getLicence(env, sesi.email);
  return json({
    ok: true,
    bolehUbah: licenceStatus(lic, todayMY(d.now()), { graceDays: graceOf(env) }).allowed,
    tetapan: tetapanFromRows((v.Tetapan || []).slice(1)),
    gmail: tenant.gmail || '',
    banners: rows('Banner').filter((x) => x.url).sort(bySusunan),
    slots: rows('Slot').filter((x) => x.slot_id).sort(bySusunan),
    addons: rows('Addon').filter((x) => x.addon_id).sort(bySusunan),
    hari_special: rows('HariSpecial').filter((x) => x.tarikh).sort((a, b) => a.tarikh.localeCompare(b.tarikh)),
    tarikh_tutup: rows('TarikhTutup').filter((x) => x.tarikh).sort((a, b) => a.tarikh.localeCompare(b.tarikh)),
    bilik: rows('Bilik').filter((x) => x.bilik_id).sort(bySusunan)
  });
}

// Tulis kunci Tetapan (nilai sudah disahkan). Susunan baris ikut TETAPAN_KEYS.
async function tulisTetapan(env, d, tenant, values, nowIso) {
  await withGoogle(env, d, tenant, async (a) => {
    const cur = (await valuesGet(d.fetch, a, tenant.sheetId, a1('Tetapan', 'A:C'))).values || [];
    const rows = cur.slice(1).filter((r) => r && String(r[0] ?? '').trim());
    const idx = new Map(rows.map((r, i) => [String(r[0]).trim(), i]));
    for (const [k, val] of Object.entries(values)) {
      const spec = TETAPAN_SPEC[k];
      const cell = spec.type === 'bool' ? (val ? 'TRUE' : 'FALSE') : typeof val === 'string' ? sanitizeCell(val) : val;
      if (idx.has(k)) rows[idx.get(k)] = [k, cell, nowIso];
      else rows.push([k, cell, nowIso]);
    }
    rows.sort((x, y) => {
      const ix = TETAPAN_KEYS.indexOf(String(x[0]));
      const iy = TETAPAN_KEYS.indexOf(String(y[0]));
      return (ix < 0 ? 999 : ix) - (iy < 0 ? 999 : iy);
    });
    await valuesUpdate(d.fetch, a, tenant.sheetId, a1('Tetapan', 'A2'), rows.map((r) => [r[0], r[1] ?? '', r[2] ?? '']));
    if (cur.length - 1 > rows.length) await valuesClear(d.fetch, a, tenant.sheetId, a1('Tetapan', `A${rows.length + 2}:C${cur.length}`));
    await appendLog(d.fetch, a, tenant.sheetId, [[nowIso, 'admin', 'tetapan', 'Tetapan', 'ubah: ' + Object.keys(values).join(', ')]]);
  });
}

// POST /api/admin/qr  { gambar: dataURL }  atau  { padam: true }
// Gambar QR disimpan dalam folder Drive studio; Tetapan.qr_fail memegang ID fail.
export async function uploadQr(request, env, d) {
  const { tenant } = await ctx(request, env, d, { write: true });
  const b = await readJson(request, 2200 * 1024);
  const nowIso = isoMY(d.now());
  if (b.padam === true) {
    await tulisTetapan(env, d, tenant, { qr_fail: '' }, nowIso);
    await invalidate(env, tenant.tid, { config: true, index: false });
    return json({ ok: true, ada_qr: false });
  }
  const img = bacaGambar(b.gambar);
  if (!img) throw new HttpError(400, 'gambar', 'Gambar QR tidak sah. Guna gambar JPG atau PNG (maksimum 1.5 MB).');
  const f = await muatNaikGambar(env, d, tenant, { nama: `qr-${tenant.slug || 'studio'}-${Date.now()}.${img.mime === 'image/png' ? 'png' : 'jpg'}`, bytes: img.bytes, mime: img.mime });
  await tulisTetapan(env, d, tenant, { qr_fail: f.id }, nowIso);
  await invalidate(env, tenant.tid, { config: true, index: false });
  return json({ ok: true, ada_qr: true });
}

// Tulis senarai ke tab (dari baris 2), kosongkan baris lebihan lama. Header sebenar Sheet diikut.
async function writeList(d, access, sheetId, tab, values, objs) {
  const headers = (values[0] || []).length ? values[0].map((h) => String(h ?? '').trim()) : HEADERS[tab];
  const lama = Math.max(0, values.length - 1);
  const lastCol = colLetter(Math.max(headers.length, HEADERS[tab].length) - 1);
  if (objs.length) await valuesUpdate(d.fetch, access, sheetId, a1(tab, 'A2'), objs.map((o) => objectToRow(tab, o, headers)));
  if (lama > objs.length) await valuesClear(d.fetch, access, sheetId, a1(tab, `A${objs.length + 2}:${lastCol}${lama + 1}`));
}

export async function putSettings(request, env, d) {
  const { tenant } = await ctx(request, env, d, { write: true });
  const body = await readJson(request, 64 * 1024);
  const bahagian = body.bahagian;
  const nowIso = isoMY(d.now());
  let hasil = { ok: true };
  let tab;
  let objs;
  let semakSlot = false;

  if (bahagian === 'tetapan') {
    const v = validateTetapan(
      Object.fromEntries(Object.entries(body.data || {}).map(([k, x]) => [k, k === 'logo_url' || k === 'gambar_header' ? normalizeImageUrl(x) : x])),
      { partial: true }
    );
    if (!v.ok) return json({ ok: false, kod: 'tidak-sah', mesej: 'Sila semak tetapan yang ditanda.', errors: v.errors }, 400);
    hasil.warnings = v.warnings;
    await tulisTetapan(env, d, tenant, v.value, nowIso);
    if (typeof v.value.nama_studio === 'string' && v.value.nama_studio && v.value.nama_studio !== tenant.shopName) {
      await putTenant(env, { ...tenant, shopName: v.value.nama_studio });
    }
    await invalidate(env, tenant.tid, { config: true, index: false });
    return json(hasil);
  }

  if (bahagian === 'banners') {
    const v = validateBannerList(body.data);
    if (!v.ok) return json({ ok: false, kod: 'tidak-sah', mesej: v.errors.join(' '), errors: { banners: v.errors.join(' ') } }, 400);
    tab = 'Banner';
    objs = v.value;
  } else if (bahagian === 'slots') {
    // Pengesahan awal (ID sebenar ditetapkan selepas membaca ID sedia ada dalam Sheet, lihat di bawah)
    const v = validateSlotList(body.data);
    if (!v.ok) return json({ ok: false, kod: 'tidak-sah', mesej: v.errors.join(' '), errors: { slots: v.errors.join(' ') } }, 400);
    tab = 'Slot';
    semakSlot = true;
  } else if (bahagian === 'addons') {
    const v = validateAddonList(body.data);
    if (!v.ok) return json({ ok: false, kod: 'tidak-sah', mesej: v.errors.join(' '), errors: { addons: v.errors.join(' ') } }, 400);
    tab = 'Addon';
  } else if (bahagian === 'bilik') {
    const v = validateBilikList(body.data);
    if (!v.ok) return json({ ok: false, kod: 'tidak-sah', mesej: v.errors.join(' '), errors: { bilik: v.errors.join(' ') } }, 400);
    tab = 'Bilik';
    semakSlot = true; // bilik_id yang sudah dipakai tempahan tidak boleh dibuang (sama seperti slot)
  } else if (bahagian === 'hari_special') {
    const v = validateDateList(body.data, 'label', 40);
    if (!v.ok) return json({ ok: false, kod: 'tidak-sah', mesej: v.errors.join(' '), errors: { hari_special: v.errors.join(' ') } }, 400);
    tab = 'HariSpecial';
    objs = v.value;
  } else if (bahagian === 'tarikh_tutup') {
    const v = validateDateList(body.data, 'sebab', 100);
    if (!v.ok) return json({ ok: false, kod: 'tidak-sah', mesej: v.errors.join(' '), errors: { tarikh_tutup: v.errors.join(' ') } }, 400);
    tab = 'TarikhTutup';
    objs = v.value;
  } else {
    throw new HttpError(400, 'bahagian', 'Bahagian tetapan tidak dikenali.');
  }

  const out = await withGoogle(env, d, tenant, async (a) => {
    const ranges = [tab, ...(semakSlot ? ['Tempahan'] : [])];
    let { r: rr, tiada } = await batchGetToleran(d, a, tenant.sheetId, ranges);
    if (tiada) {
      await ciptaTabBilik(d, a, tenant.sheetId);
      rr = { valueRanges: [{ values: [HEADERS.Bilik] }, ...(rr.valueRanges || [])] };
    }
    const [vals, vtemp] = (rr.valueRanges || []).map((x) => x.values || []);
    const VALIDATOR = { Slot: [validateSlotList, 'slot_id'], Addon: [validateAddonList, 'addon_id'], Bilik: [validateBilikList, 'bilik_id'] };
    if (VALIDATOR[tab]) {
      const [fn, key] = VALIDATOR[tab];
      const ada = parseTable(tab, vals).rows.map((x) => x[key]).filter(Boolean);
      objs = fn(body.data, ada).value;
    }
    if (semakSlot) {
      // BSD 4: slot_id (dan bilik_id) tidak boleh dibuang selepas ada tempahan menggunakannya. Nyahaktif sahaja.
      const key = tab === 'Bilik' ? 'bilik_id' : 'slot_id';
      const baru = new Set(objs.map((o) => o[key]));
      const tempahan = parseTable('Tempahan', vtemp).rows;
      const dipakai = new Set(tab === 'Bilik' ? tempahan.map((x) => x.bilik_id).filter(Boolean) : tempahan.flatMap((x) => slotIdList(x.slot_ids)));
      const hilang = parseTable(tab, vals).rows.map((x) => x[key]).filter((id) => id && !baru.has(id) && dipakai.has(id));
      if (hilang.length) return { konflik: hilang };
    }
    await writeList(d, a, tenant.sheetId, tab, vals, objs);
    await appendLog(d.fetch, a, tenant.sheetId, [[nowIso, 'admin', 'tetapan', tab, `${objs.length} baris`]]);
    return {};
  });
  if (out.konflik) {
    const apa = tab === 'Bilik' ? 'Bilik' : 'Slot';
    return json({ ok: false, kod: tab === 'Bilik' ? 'bilik-dipakai' : 'slot-dipakai', mesej: `${apa} ${out.konflik.join(', ')} sudah ada tempahan dan tidak boleh dibuang. Nyahaktifkan ${apa.toLowerCase()} itu sahaja.` }, 409);
  }
  await invalidate(env, tenant.tid, { config: true, index: semakSlot });
  return json(hasil);
}

// ---------------------------------------------------------------------------------------------
// Review (S-09)
// ---------------------------------------------------------------------------------------------
export async function listReviews(request, env, d) {
  const { tenant } = await ctx(request, env, d);
  const r = await withGoogle(env, d, tenant, (a) => valuesGet(d.fetch, a, tenant.sheetId, a1('Review', 'A:AZ')));
  const rows = parseTable('Review', r.values || []).rows.filter((x) => x.id).map(strip);
  rows.sort((a, b) => String(b.dicipta_pada).localeCompare(String(a.dicipta_pada)));
  return json({ ok: true, reviews: rows });
}

export async function updateReview(request, env, d) {
  const { tenant } = await ctx(request, env, d, { write: true });
  const b = await readJson(request, 1024);
  const id = typeof b.id === 'string' ? b.id : '';
  const padam = b.padam === true;
  if (!id) throw new HttpError(400, 'id', 'Review tidak sah.');
  if (!padam && !STATUS_REVIEW.includes(b.status)) throw new HttpError(400, 'status', 'Status tidak sah.');
  const nowIso = isoMY(d.now());
  const found = await withGoogle(env, d, tenant, async (a) => {
    const r = await valuesGet(d.fetch, a, tenant.sheetId, a1('Review', 'A:AZ'));
    const { headers, rows } = parseTable('Review', r.values || []);
    const row = rows.find((x) => x.id === id);
    if (!row) return false;
    const lastCol = colLetter(headers.length - 1);
    if (padam) await valuesClear(d.fetch, a, tenant.sheetId, a1('Review', `A${row._baris}:${lastCol}${row._baris}`));
    else await valuesUpdate(d.fetch, a, tenant.sheetId, a1('Review', `A${row._baris}:${lastCol}${row._baris}`), [objectToRow('Review', { ...row, status: b.status }, headers)]);
    await appendLog(d.fetch, a, tenant.sheetId, [[nowIso, 'admin', padam ? 'padam-review' : 'review', id, padam ? 'dipadam' : `status ${row.status} -> ${b.status}`]]);
    return true;
  });
  if (!found) throw new HttpError(404, 'tiada', 'Review tidak dijumpai.');
  await invalidate(env, tenant.tid, { config: true, index: false });
  return json({ ok: true });
}
