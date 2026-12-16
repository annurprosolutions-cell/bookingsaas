// Keadaan satu studio dalam Durable Object (TRD 4 dan 7, IPD 3.3).
//
// - Config (Tetapan, Banner, Slot, Addon, HariSpecial, TarikhTutup) dibaca dari Sheet, segar 60 saat.
// - Indeks kekosongan dibina dari tab Tempahan, segar 5 minit, dan dikemas kini serta-merta selepas setiap tempahan.
// - Semua tempahan dijalankan dalam MUTEX: semak kapasiti -> tulis Sheet -> kemas kini indeks, satu demi satu.
//   (DO sahaja tidak cukup: permintaan lain boleh menyelit masuk semasa menunggu Sheets API. Dibuktikan Fasa 0.)
// - Had kadar disimpan sebagai pembilang berhash dalam memori.
//
// Tiada data dalam storan kekal DO. Untuk semakan status (Ref + telefon) tanpa membaca Sheet setiap kali, memori
// memegang HMAC telefon (bukan nombor mentah) bersama medan terhad (tarikh, slot, status, jumlah).

import { createMutex } from './lib/mutex.js';
import { valuesBatchGet, valuesAppend, valuesGet, valuesUpdate, valuesBatchUpdate, a1, colLetter, driveFileUrl, GoogleError } from './lib/google.js';
import { muatNaikGambar, bacaGambar } from './drive-files.js';
import { appendLog } from './sheet-log.js';
import { withGoogle } from './registry.js';
import { parseTable, tetapanFromRows, objectToRow, publicTetapan, paymentInfo, HEADERS } from '../js/core/sheet-schema.js';
import { tamatPadaMs, isExpired, isoMalaysia } from '../js/core/deposit.js';
import { PIKSEL_KEYS, pikselAktif } from '../js/core/piksel.js';
import { AvailabilityIndex, checkCapacity, slotAvailability, groupByKumpulan, checkStatusChange, slotIdList, kapasitiSlot, bilikAktif, keadaanBilik } from '../js/core/availability.js';
import { computeBooking, pricePerSlot, isSpecialDate, toSen, fromSen } from '../js/core/pricing.js';
import { senaraiGambar, validateBookingInput, generateRef, isHttpsUrl, normalizePhone, isHexColour, isValidPhone, isEmail, cleanText, STATUSES, validateReviewInput, parseSoalan, validateJawapan } from '../js/core/validate.js';
import { isValidDate } from '../js/core/dates.js';

export const CONFIG_TTL_MS = 60 * 1000;
export const INDEX_TTL_MS = 5 * 60 * 1000;
const CONFIG_TABS = ['Tetapan', 'Banner', 'Slot', 'Addon', 'HariSpecial', 'TarikhTutup', 'Review', 'Bilik'];
// Tab pilihan: Sheet lama (sebelum skema 3) tiada tab ini. Dicipta bila pemilik menyimpan bilik pertama.
const TAB_PILIHAN = ['Bilik'];
const WAJIB_TEMPAHAN = ['ref', 'tarikh', 'slot_ids', 'status', 'telefon'];

// Had kadar (per hash IP harian, per studio)
export const LIMITS = {
  book: { max: 10, ms: 10 * 60 * 1000 },
  status: { max: 10, ms: 60 * 1000 },
  statusRef: { max: 6, ms: 10 * 60 * 1000 },
  review: { max: 3, ms: 10 * 60 * 1000 },
  cari: { max: 5, ms: 10 * 60 * 1000 },
  resit: { max: 10, ms: 10 * 60 * 1000 }
};
export const MAX_RESIT = 3;

// Medan studio yang diperlukan oleh emel (Worker yang menghantar, bukan DO)
const studioRingkas = (s) => ({ nama_studio: s.nama_studio, whatsapp: s.whatsapp, alamat: s.alamat, maps_url: s.maps_url, tempoh_sesi_minit: s.tempoh_sesi_minit });

const enc = new TextEncoder();

function byOrder(a, b) {
  return (a.susunan ?? 0) - (b.susunan ?? 0);
}

// Studio boleh menyunting Sheet terus, jadi nilai TIDAK dipercayai walaupun wizard sudah mengesahkannya.
// Pautan bukan https (cth "javascript:") dibuang sebelum sampai ke pelayar pelanggan.
export function sanitizeStudio(s) {
  const out = { ...s };
  for (const k of ['logo_url', 'maps_url', 'link_bayaran', 'gambar_header']) out[k] = isHttpsUrl(out[k]) ? out[k] : '';
  out.qr_fail = /^[A-Za-z0-9_-]{10,200}$/.test(out.qr_fail || '') ? out.qr_fail : '';
  Object.assign(out, Object.fromEntries(PIKSEL_KEYS.map((k) => [k, ''])), pikselAktif(out)); // ID piksel disunting terus dalam Sheet
  const wa = normalizePhone(out.whatsapp);
  out.whatsapp = /^[0-9]{9,15}$/.test(wa) ? wa : '';
  out.warna_utama = isHexColour(out.warna_utama) ? out.warna_utama.toUpperCase() : '#2563EB';
  return out;
}

export class StudioState {
  constructor({ env, fetch, now }) {
    this.env = env;
    this.fetch = fetch;
    this.now = now;
    this.lock = createMutex();
    this.cfg = null;
    this.cfgAt = 0;
    this.idx = null;
    this.idxAt = 0;
    this.idxStale = false;
    this.headers = null;
    this.refs = new Set();
    this.byRef = new Map();
    this.limits = new Map();
    this.hmacKey = null;
    this.tiadaTab = new Set();
  }

  deps() {
    return { fetch: this.fetch, now: this.now };
  }

  invalidate({ config = true, index = true } = {}) {
    if (config) {
      this.cfg = null;
      this.tiadaTab.clear();
    }
    if (index) this.idxStale = true;
  }

  // ---- had kadar ----
  rate(action, key, limit = LIMITS[action]) {
    const now = this.now();
    if (this.limits.size > 5000) {
      for (const [k, v] of this.limits) if (v.reset <= now) this.limits.delete(k);
    }
    const k = action + '|' + key;
    const e = this.limits.get(k);
    if (!e || e.reset <= now) {
      this.limits.set(k, { n: 1, reset: now + limit.ms });
      return true;
    }
    e.n++;
    return e.n <= limit.max;
  }

  async phoneHash(telefon) {
    if (!this.hmacKey) {
      this.hmacKey = await crypto.subtle.importKey('raw', enc.encode('telefon|' + (this.env.SESSION_SECRET || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    }
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', this.hmacKey, enc.encode(String(telefon || ''))));
    let s = '';
    for (let i = 0; i < 16; i++) s += sig[i].toString(16).padStart(2, '0');
    return s;
  }

  async entry(r) {
    return {
      h: await this.phoneHash(r.telefon),
      tarikh: r.tarikh,
      slot_ids: r.slot_ids,
      slot_label: r.slot_label,
      bilik_id: r.bilik_id || '',
      bilik_nama: r.bilik_nama || '',
      bil_slot: r.bil_slot,
      dewasa: r.dewasa,
      kanak: r.kanak,
      jumlah: r.jumlah,
      status: r.status,
      dicipta_pada: r.dicipta_pada,
      dikemas_kini_oleh: r.dikemas_kini_oleh,
      resit_pada: r.resit_pada || '',
      resit_bil: r.resit_bil || 0
    };
  }

  // Skema 2: tambah lajur baharu di hujung header Tempahan Sheet lama (sekali sahaja, tidak menyentuh data)
  async migrateTempahan(tenant) {
    if (!this.headersFromSheet) return;
    const hilang = HEADERS.Tempahan.filter((h) => !this.headers.includes(h));
    if (!hilang.length) return;
    try {
      await withGoogle(this.env, this.deps(), tenant, (a) => valuesUpdate(this.fetch, a, tenant.sheetId, a1('Tempahan', colLetter(this.headers.length) + '1'), [hilang]));
      this.headers = this.headers.concat(hilang);
    } catch {
      /* Sheet dilindungi dsb: lajur baharu tidak ditulis, tempahan tetap berjalan */
    }
  }

  // Deposit wajib: lepaskan slot tempahan PENDING yang tiada resit selepas tempoh tamat (tulis CANCEL ke Sheet)
  async expireDue(tenant) {
    const s = this.cfg && this.cfg.settings;
    if (!s || !s.deposit_wajib || !this.idx) return 0;
    const now = this.now();
    const due = new Set([...this.byRef.entries()].filter(([, e]) => isExpired(e, s, now)).map(([ref]) => ref));
    if (!due.size) return 0;
    const r = await withGoogle(this.env, this.deps(), tenant, (a) => valuesGet(this.fetch, a, tenant.sheetId, a1('Tempahan', 'A:AZ')));
    const rows = await this.applyTempahan(r.values || []);
    const tamat = rows.filter((x) => due.has(x.ref) && isExpired(x, s, now));
    if (!tamat.length) return 0;
    const nowIso = isoMalaysia(now);
    const col = (h) => this.headers.indexOf(h);
    const data = [];
    for (const x of tamat) {
      const set = (h, v) => col(h) >= 0 && data.push({ range: a1('Tempahan', `${colLetter(col(h))}${x._baris}`), values: [[v]] });
      set('status', 'CANCEL');
      set('dikemas_kini_pada', nowIso);
      set('dikemas_kini_oleh', 'sistem');
    }
    await withGoogle(this.env, this.deps(), tenant, async (a) => {
      await valuesBatchUpdate(this.fetch, a, tenant.sheetId, data);
      await appendLog(this.fetch, a, tenant.sheetId, tamat.map((x) => [nowIso, 'sistem', 'tamat-tempoh', x.ref, 'status PENDING -> CANCEL (tiada resit deposit dalam tempoh)']));
    });
    for (const x of tamat) {
      const next = { ...x, status: 'CANCEL', dikemas_kini_pada: nowIso, dikemas_kini_oleh: 'sistem' };
      this.idx.replace(x, next);
      this.byRef.set(x.ref, await this.entry(next));
    }
    return tamat.length;
  }

  // ---- muat dari Sheet (satu panggilan batchGet untuk apa sahaja yang basi) ----
  async ensure(tenant, { config = true, index = false } = {}) {
    const now = this.now();
    const needCfg = config && (!this.cfg || now - this.cfgAt > CONFIG_TTL_MS);
    const needIdx = index && (!this.idx || this.idxStale || now - this.idxAt > INDEX_TTL_MS);
    if (!needCfg && !needIdx) return;
    let tabs = [...(needCfg ? CONFIG_TABS.filter((t) => !this.tiadaTab.has(t)) : []), ...(needIdx ? ['Tempahan'] : [])];
    const baca = () => withGoogle(this.env, this.deps(), tenant, (access) =>
      valuesBatchGet(this.fetch, access, tenant.sheetId, tabs.map((t) => a1(t, 'A:AZ')))
    );
    let r;
    try {
      r = await baca();
    } catch (e) {
      // 400 "Unable to parse range": tab pilihan belum wujud dalam Sheet lama. Cuba sekali lagi tanpanya.
      const pilihan = tabs.filter((t) => TAB_PILIHAN.includes(t));
      if (!(e instanceof GoogleError) || e.status !== 400 || !pilihan.length) throw e;
      pilihan.forEach((t) => this.tiadaTab.add(t));
      tabs = tabs.filter((t) => !pilihan.includes(t));
      r = await baca();
    }
    const vals = {};
    (r.valueRanges || []).forEach((vr, i) => (vals[tabs[i]] = vr.values || []));

    if (needCfg) {
      const t = (name) => parseTable(name, vals[name]).rows;
      this.cfg = {
        settings: sanitizeStudio(tetapanFromRows((vals.Tetapan || []).slice(1))),
        banners: t('Banner').filter((b) => b.aktif && isHttpsUrl(b.url)).sort(byOrder).slice(0, 8),
        slots: t('Slot').filter((s) => s.slot_id),
        addons: t('Addon').filter((a) => a.addon_id && a.nama),
        hariSpecial: t('HariSpecial').filter((h) => isValidDate(h.tarikh)),
        tarikhTutup: t('TarikhTutup').filter((h) => isValidDate(h.tarikh)),
        // Bilik: gambar disemak semula (Sheet boleh disunting terus)
        bilik: t('Bilik').filter((b) => b.bilik_id && b.nama).map((b) => ({ ...b, gambar: senaraiGambar(b.gambar_url).filter(isHttpsUrl).slice(0, 8) })),
        // Review awam: LULUS sahaja, tanpa id dalaman (BSD 5)
        reviews: t('Review')
          .filter((r) => r.status === 'LULUS' && r.bintang >= 1 && r.bintang <= 5)
          .sort((a, b) => String(b.dicipta_pada).localeCompare(String(a.dicipta_pada)))
          .map((r) => ({ tarikh: r.tarikh, nama: r.nama, bintang: r.bintang, komen: r.komen }))
      };
      this.cfgAt = now;
    }
    if (needIdx) {
      await this.applyTempahan(vals.Tempahan, now);
      await this.migrateTempahan(tenant);
    }
  }

  // Bina semula indeks dari nilai mentah tab Tempahan. Pulangkan baris (dengan _baris) untuk kegunaan admin.
  async applyTempahan(values, now = this.now()) {
    const { headers, rows } = parseTable('Tempahan', values);
    this.headers = headers.length ? headers : HEADERS.Tempahan;
    this.headersFromSheet = headers.length > 0;
    const idx = new AvailabilityIndex();
    const refs = new Set();
    const byRef = new Map();
    for (const row of rows) {
      if (!row.ref) continue;
      refs.add(row.ref);
      if (isValidDate(row.tarikh)) idx.add(row);
      byRef.set(row.ref, await this.entry(row));
    }
    this.idx = idx;
    this.refs = refs;
    this.byRef = byRef;
    this.idxAt = now;
    this.idxStale = false;
    return rows;
  }

  closedMap() {
    return Object.fromEntries(this.cfg.tarikhTutup.map((t) => [t.tarikh, t.sebab || '']));
  }

  // ---- config awam (tanpa arahan_deposit, tanpa data peribadi) ----
  async config(tenant, today) {
    return this.lock(async () => {
      await this.ensure(tenant, { config: true });
      const c = this.cfg;
      return {
        studio: publicTetapan(c.settings),
        banners: c.banners.map((b) => b.url),
        addons: c.addons.filter((a) => a.aktif).sort(byOrder).map((a) => ({ addon_id: a.addon_id, nama: a.nama, harga: a.harga ?? 0 })),
        hari_special: c.hariSpecial.filter((h) => h.tarikh >= today).map((h) => ({ tarikh: h.tarikh, label: h.label || '' })),
        tarikh_tutup: c.tarikhTutup.filter((h) => h.tarikh >= today).map((h) => ({ tarikh: h.tarikh, sebab: h.sebab || '' })),
        ada_slot: c.slots.some((s) => s.aktif),
        bilik: bilikAktif(c.bilik).map((b) => ({ bilik_id: b.bilik_id, nama: b.nama, tema: b.tema || '', keterangan: b.keterangan || '', gambar: b.gambar })),
        soalan: parseSoalan(c.settings.soalan_tambahan).map((q) => ({ id: q.id, label: q.label, jenis: q.jenis, wajib: q.wajib, addon_ids: q.addon_ids })),
        ada_qr: !!c.settings.qr_fail,
        reviews: {
          jumlah: c.reviews.length,
          purata: c.reviews.length ? Math.round((c.reviews.reduce((t, r) => t + r.bintang, 0) / c.reviews.length) * 10) / 10 : null,
          senarai: c.reviews.slice(0, 30)
        }
      };
    });
  }

  // ---- kekosongan satu tarikh (tiada PII) ----
  async slots(tenant, date, today) {
    return this.lock(async () => {
      await this.ensure(tenant, { config: true, index: true });
      await this.expireDue(tenant);
      const c = this.cfg;
      const tutup = c.tarikhTutup.find((t) => t.tarikh === date);
      const harga = pricePerSlot(date, c.settings, c.hariSpecial);
      const avail = slotAvailability(date, c.slots, this.idx, c.bilik);
      return {
        tarikh: date,
        lampau: date < today,
        tutup: tutup ? { sebab: tutup.sebab || '' } : null,
        jenis_hari: isSpecialDate(date, c.hariSpecial) ? 'special' : 'normal',
        harga_seslot: harga,
        sesi: groupByKumpulan(avail).map((g) => ({
          kumpulan: g.kumpulan,
          slots: g.slots.map((s) => ({ slot_id: s.slot_id, label: s.label, tinggal: s.tinggal, penuh: s.penuh, ...(s.bilik ? { bilik: s.bilik } : {}) }))
        }))
      };
    });
  }

  // ---- tempah (IPD 3.5) ----
  async book(tenant, { input, ipKey, today, nowIso }) {
    return this.lock(async () => {
      if (!this.rate('book', ipKey)) {
        return { status: 429, ok: false, kod: 'had-kadar', mesej: 'Terlalu banyak cubaan. Sila cuba lagi dalam beberapa minit.' };
      }
      await this.ensure(tenant, { config: true, index: true });
      await this.expireDue(tenant);
      const c = this.cfg;
      const s = c.settings;
      if (!s.tempahan_aktif) return { status: 403, ok: false, kod: 'tertutup', tertutup: 'ditutup', mesej: 'Tempahan ditutup buat masa ini.' };
      if (!WAJIB_TEMPAHAN.every((h) => this.headers.includes(h))) {
        return { status: 503, ok: false, kod: 'sheet-rosak', mesej: 'Tempahan tidak dapat diterima buat masa ini. Sila hubungi studio.' };
      }

      const v = validateBookingInput(input, { today, maksDewasa: s.maks_dewasa, closed: this.closedMap() });
      if (!v.ok) return { status: 400, ok: false, kod: 'tidak-sah', mesej: 'Sila semak maklumat yang ditanda.', errors: v.errors };
      const val = v.value;
      const jw = validateJawapan(parseSoalan(s.soalan_tambahan), val.jawapan, val.addon_ids);
      if (!jw.ok) return { status: 400, ok: false, kod: 'tidak-sah', mesej: 'Sila semak maklumat yang ditanda.', errors: jw.errors };

      const harga = computeBooking({ tarikh: val.tarikh, slotIds: val.slot_ids, addonIds: val.addon_ids, settings: s, slots: c.slots, addons: c.addons, hariSpecial: c.hariSpecial });
      if (!harga.ok) {
        const label = (id) => (c.slots.find((x) => x.slot_id === id) || {}).label || id;
        if (harga.kod === 'slot-tidak-sah' || harga.kod === 'slot-tidak-aktif') {
          return { status: 409, ok: false, kod: 'slot-diambil', slot_ids: [harga.slot_id], mesej: `Slot ${label(harga.slot_id)} tidak lagi tersedia. Sila pilih slot lain.` };
        }
        if (harga.kod === 'addon-tidak-sah' || harga.kod === 'addon-tidak-aktif') {
          return { status: 409, ok: false, kod: 'addon-tiada', mesej: 'Satu add-on yang dipilih tidak lagi tersedia. Sila semak semula.' };
        }
        return { status: 503, ok: false, kod: harga.kod, mesej: 'Tempahan tidak dapat diterima buat masa ini. Sila hubungi studio.' };
      }

      // Bilik: wajib bila studio ada bilik aktif; diabaikan bila tiada
      const aktifBilik = bilikAktif(c.bilik);
      const bilik = aktifBilik.length ? c.bilik.find((b) => b.bilik_id === val.bilik_id) : null;
      if (aktifBilik.length && !this.headers.includes('bilik_id')) {
        return { status: 503, ok: false, kod: 'sheet-rosak', mesej: 'Tempahan tidak dapat diterima buat masa ini. Sila hubungi studio.' };
      }
      const cap = checkCapacity(this.idx, { tarikh: val.tarikh, slotIds: harga.slot_ids, bilikId: aktifBilik.length ? val.bilik_id : '' }, c.slots, { bilik: c.bilik, wajibBilik: true });
      if (cap.kod_bilik) {
        return cap.kod_bilik === 'wajib'
          ? { status: 400, ok: false, kod: 'tidak-sah', mesej: 'Sila pilih bilik studio.', errors: { bilik_id: 'Sila pilih bilik studio.' } }
          : { status: 409, ok: false, kod: 'bilik-tiada', mesej: 'Bilik yang dipilih tidak lagi tersedia. Sila pilih bilik lain.' };
      }
      if (!cap.ok && bilik) {
        const ids = cap.conflicts.map((x) => x.slot_id);
        const labels = ids.map((id) => (c.slots.find((x) => x.slot_id === id) || {}).label || id);
        return { status: 409, ok: false, kod: 'bilik-diambil', bilik_id: bilik.bilik_id, slot_ids: ids, mesej: `${bilik.nama} baru diambil orang lain untuk slot ${labels.join(', ')}. Sila pilih bilik atau slot lain.` };
      }
      if (!cap.ok) {
        const ids = cap.conflicts.map((x) => x.slot_id);
        const labels = ids.map((id) => (c.slots.find((x) => x.slot_id === id) || {}).label || id);
        return { status: 409, ok: false, kod: 'slot-diambil', slot_ids: ids, mesej: `Slot ${labels.join(', ')} baru diambil orang lain. Sila pilih slot lain.` };
      }

      const rec = {
        ref: generateRef(this.refs),
        dicipta_pada: nowIso,
        nama: val.nama,
        telefon: val.telefon,
        emel: val.emel,
        tarikh: val.tarikh,
        slot_ids: harga.slot_ids.join(', '),
        slot_label: harga.slot_label,
        bil_slot: harga.bil_slot,
        dewasa: val.dewasa,
        kanak: val.kanak,
        addon: harga.addon,
        harga_slot: harga.harga_slot,
        harga_addon: harga.harga_addon,
        jumlah: harga.jumlah,
        status: 'PENDING',
        catatan: val.catatan,
        persetujuan_pdpa: 'TRUE ' + nowIso,
        dikemas_kini_pada: nowIso,
        dikemas_kini_oleh: 'pelanggan',
        maklumat_tambahan: jw.teks,
        resit_url: '',
        resit_pada: '',
        resit_bil: 0,
        bilik_id: bilik ? bilik.bilik_id : '',
        bilik_nama: bilik ? bilik.nama : ''
      };
      const row = objectToRow('Tempahan', rec, this.headers);
      try {
        await withGoogle(this.env, this.deps(), tenant, (access) => valuesAppend(this.fetch, access, tenant.sheetId, a1('Tempahan', 'A1'), [row]));
      } catch (e) {
        // Tulisan mungkin separuh berjaya (cth tamat masa): paksa indeks dibina semula sebelum tempahan seterusnya.
        this.idxStale = true;
        throw e;
      }
      this.idx.add(rec);
      this.refs.add(rec.ref);
      this.byRef.set(rec.ref, await this.entry(rec));

      const bayaran = paymentInfo(s);
      const tamat = tamatPadaMs(rec, s);
      return {
        status: 200,
        ok: true,
        ref: rec.ref,
        tempahan: {
          tarikh: rec.tarikh, slot_label: rec.slot_label, bil_slot: rec.bil_slot, dewasa: rec.dewasa, kanak: rec.kanak,
          addon: rec.addon, harga_slot: rec.harga_slot, harga_addon: rec.harga_addon, jumlah: rec.jumlah,
          jenis_hari: harga.jenis_hari, status: rec.status, maklumat_tambahan: rec.maklumat_tambahan, bilik_nama: rec.bilik_nama
        },
        // Butiran bayaran hanya didedahkan SELEPAS tempahan dibuat (BSD 5)
        bayaran: { ...bayaran, tamat_pada: tamat ? isoMalaysia(tamat) : null },
        // Untuk emel (dibuang oleh Worker sebelum respons dihantar kepada pelanggan)
        _notif: { rec, studio: studioRingkas(s), bayaran, tamat }
      };
    });
  }

  // ---- semak status (IPD 3.6): Ref DAN telefon mesti sepadan, medan terhad ----
  async status(tenant, { ref, telefon, ipKey }) {
    return this.lock(async () => {
      if (!this.rate('status', ipKey) || !this.rate('statusRef', ref)) {
        return { status: 429, ok: false, kod: 'had-kadar', mesej: 'Terlalu banyak cubaan. Sila cuba lagi sebentar.' };
      }
      await this.ensure(tenant, { config: true, index: true });
      await this.expireDue(tenant);
      const e = this.byRef.get(ref);
      const h = await this.phoneHash(telefon);
      if (!e || e.h !== h) return { status: 404, ok: false, kod: 'tiada', mesej: 'Tiada tempahan sepadan. Semak Ref ID dan nombor telefon.' };
      return { status: 200, ok: true, ...this.statusView(ref, e) };
    });
  }

  statusView(ref, e) {
    const s = this.cfg.settings;
    const tamat = tamatPadaMs(e, s);
    return {
      tempahan: {
        ref, tarikh: e.tarikh, slot_label: e.slot_label, ...(e.bilik_nama ? { bilik_nama: e.bilik_nama } : {}), bil_slot: e.bil_slot, dewasa: e.dewasa, kanak: e.kanak, jumlah: e.jumlah, status: e.status,
        resit: !!e.resit_pada, resit_bil: e.resit_bil || 0, tamat_pada: tamat ? isoMalaysia(tamat) : null,
        tamat_tempoh: e.status === 'CANCEL' && e.dikemas_kini_oleh === 'sistem'
      },
      // Butiran bayaran hanya untuk tempahan yang masih menunggu deposit
      bayaran: e.status === 'PENDING' ? { ...paymentInfo(s), maks_resit: MAX_RESIT } : null
    };
  }

  // ---- lupa Ref ID: telefon + tarikh tempahan mesti sepadan ----
  async cari(tenant, { telefon, tarikh, ipKey }) {
    return this.lock(async () => {
      if (!this.rate('cari', ipKey)) return { status: 429, ok: false, kod: 'had-kadar', mesej: 'Terlalu banyak cubaan. Sila cuba lagi dalam beberapa minit.' };
      await this.ensure(tenant, { config: true, index: true });
      await this.expireDue(tenant);
      const h = await this.phoneHash(telefon);
      const jumpa = [...this.byRef.entries()].filter(([, e]) => e.h === h && e.tarikh === tarikh).slice(0, 10);
      if (!jumpa.length) return { status: 404, ok: false, kod: 'tiada', mesej: 'Tiada tempahan sepadan. Semak nombor telefon dan tarikh tempahan.' };
      return { status: 200, ok: true, tempahan: jumpa.map(([ref, e]) => ({ ref, tarikh: e.tarikh, slot_label: e.slot_label, ...(e.bilik_nama ? { bilik_nama: e.bilik_nama } : {}), status: e.status })) };
    });
  }

  // ---- muat naik resit deposit (Ref + telefon) -> Drive pemilik studio, pautan ke Sheet ----
  async resit(tenant, { ref, telefon, gambar, ipKey, nowIso }) {
    return this.lock(async () => {
      if (!this.rate('resit', ipKey)) return { status: 429, ok: false, kod: 'had-kadar', mesej: 'Terlalu banyak cubaan. Sila cuba lagi dalam beberapa minit.' };
      await this.ensure(tenant, { config: true, index: true });
      await this.expireDue(tenant);
      const e = this.byRef.get(ref);
      if (!e || e.h !== (await this.phoneHash(telefon))) return { status: 404, ok: false, kod: 'tiada', mesej: 'Tiada tempahan sepadan. Semak Ref ID dan nombor telefon.' };
      if (e.status === 'CANCEL') {
        return { status: 409, ok: false, kod: 'batal', mesej: e.dikemas_kini_oleh === 'sistem' ? 'Tempoh bayaran deposit sudah tamat dan slot telah dilepaskan. Sila buat tempahan baharu.' : 'Tempahan ini telah dibatalkan.' };
      }
      if (e.status !== 'PENDING') return { status: 409, ok: false, kod: 'sudah-sah', mesej: 'Deposit tempahan ini sudah disahkan. Tiada resit diperlukan.' };
      if ((e.resit_bil || 0) >= MAX_RESIT) return { status: 429, ok: false, kod: 'had-resit', mesej: `Had ${MAX_RESIT} kali muat naik dicapai. Sila hubungi studio melalui WhatsApp.` };
      const img = bacaGambar(gambar);
      if (!img) return { status: 400, ok: false, kod: 'gambar', mesej: 'Gambar resit tidak sah. Guna gambar JPG atau PNG (maksimum 1.5 MB).' };
      if (!this.headers.includes('resit_url')) return { status: 503, ok: false, kod: 'sheet-rosak', mesej: 'Resit tidak dapat diterima buat masa ini. Sila hantar melalui WhatsApp studio.' };

      const n = (e.resit_bil || 0) + 1;
      const fail = await muatNaikGambar(this.env, this.deps(), tenant, { nama: `resit-${ref}-${n}.${img.mime === 'image/png' ? 'png' : 'jpg'}`, bytes: img.bytes, mime: img.mime });
      const url = fail.webViewLink || driveFileUrl(fail.id);

      // Baca segar untuk nombor baris yang tepat (studio mungkin menyusun semula Sheet)
      const r = await withGoogle(this.env, this.deps(), tenant, (a) => valuesGet(this.fetch, a, tenant.sheetId, a1('Tempahan', 'A:AZ')));
      const rows = await this.applyTempahan(r.values || []);
      await this.migrateTempahan(tenant);
      const old = rows.find((x) => x.ref === ref);
      if (!old) return { status: 404, ok: false, kod: 'tiada', mesej: 'Tiada tempahan sepadan. Semak Ref ID dan nombor telefon.' };
      const next = { ...old, resit_url: url, resit_pada: nowIso, resit_bil: (old.resit_bil || 0) + 1, dikemas_kini_pada: nowIso, dikemas_kini_oleh: 'pelanggan' };
      const lastCol = colLetter(this.headers.length - 1);
      await withGoogle(this.env, this.deps(), tenant, async (a) => {
        await valuesUpdate(this.fetch, a, tenant.sheetId, a1('Tempahan', `A${old._baris}:${lastCol}${old._baris}`), [objectToRow('Tempahan', next, this.headers)]);
        await appendLog(this.fetch, a, tenant.sheetId, [[nowIso, 'pelanggan', 'resit', ref, `resit ke-${next.resit_bil} dimuat naik`]]);
      });
      this.idx.replace(old, next);
      const en = await this.entry(next);
      this.byRef.set(ref, en);
      return {
        status: 200,
        ok: true,
        mesej: 'Resit diterima. Studio akan menyemak dan mengesahkan deposit anda.',
        ...this.statusView(ref, en),
        _notif: { rec: next, studio: studioRingkas(this.cfg.settings), resitUrl: url }
      };
    });
  }

  // Dipanggil sebelum dashboard membaca Sheet, dan selepas tetapan berubah
  async expire(tenant) {
    return this.lock(async () => {
      await this.ensure(tenant, { config: true, index: true });
      return { status: 200, ok: true, dilepaskan: await this.expireDue(tenant) };
    });
  }

  async qrFail(tenant) {
    return this.lock(async () => {
      await this.ensure(tenant, { config: true });
      return { status: 200, ok: true, id: this.cfg.settings.qr_fail || '' };
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Admin (Fasa 4) dan review awam. Semua melalui mutex yang sama dengan tempahan awam.
// ---------------------------------------------------------------------------------------------
const EDIT_FIELDS = ['nama', 'telefon', 'emel', 'tarikh', 'slot_ids', 'status', 'catatan', 'bilik_id'];

StudioState.prototype.adminSlots = function (tenant, { tarikh, ref }) {
  return this.lock(async () => {
    await this.ensure(tenant, { config: true, index: true });
    const e = ref ? this.byRef.get(ref) : null;
    const ownSlots = new Set(e && e.tarikh === tarikh && e.status !== 'CANCEL' ? slotIdList(e.slot_ids) : []);
    const pool = bilikAktif(this.cfg.bilik);
    const own = e && e.tarikh === tarikh ? { ...e, tarikh } : null;
    const slots = this.cfg.slots.slice().sort(byOrder).map((x) => {
      if (pool.length) {
        // Mod bilik: senarai bilik yang masih boleh diambil (tempahan sendiri dikecualikan)
        const k = keadaanBilik(this.idx, tarikh, x.slot_id, pool, own);
        return { slot_id: x.slot_id, label: x.label, kumpulan: x.kumpulan, aktif: x.aktif, kapasiti: pool.length, terisi: pool.length - k.tinggal, penuh: k.tinggal === 0, bilik: k.bebas };
      }
      const terisi = this.idx.count(tarikh, x.slot_id) - (ownSlots.has(x.slot_id) ? 1 : 0);
      const kap = kapasitiSlot(x);
      return { slot_id: x.slot_id, label: x.label, kumpulan: x.kumpulan, aktif: x.aktif, kapasiti: kap, terisi, penuh: terisi >= kap };
    });
    const bilik = (this.cfg.bilik || []).slice().sort(byOrder).map((b) => ({ bilik_id: b.bilik_id, nama: b.nama, aktif: b.aktif }));
    return { status: 200, ok: true, tarikh, slots, bilik };
  });
};

// Kemaskini satu tempahan oleh pemilik (S-07, tukar status). Baca Sheet segar supaya baris dan indeks tepat.
StudioState.prototype.adminUpdate = function (tenant, { ref, changes, today, nowIso }) {
  return this.lock(async () => {
    await this.ensure(tenant, { config: true });
    const r = await withGoogle(this.env, this.deps(), tenant, (a) => valuesGet(this.fetch, a, tenant.sheetId, a1('Tempahan', 'A:AZ')));
    const rows = await this.applyTempahan(r.values || []);
    const old = rows.find((x) => x.ref === ref);
    if (!old) return { status: 404, ok: false, kod: 'tiada', mesej: 'Tempahan tidak dijumpai dalam Sheet.' };
    const c = this.cfg;
    const errors = {};
    const next = { ...old };
    const ch = changes || {};
    if ('nama' in ch) {
      const v = cleanText(ch.nama);
      if (!v || v.length > 80) errors.nama = 'Nama wajib (maksimum 80 aksara).';
      else next.nama = v;
    }
    if ('telefon' in ch) {
      const v = normalizePhone(ch.telefon);
      if (!isValidPhone(v)) errors.telefon = 'Nombor telefon tidak sah.';
      else next.telefon = v;
    }
    if ('emel' in ch) {
      const v = typeof ch.emel === 'string' ? ch.emel.trim() : '';
      if (v && !isEmail(v)) errors.emel = 'Format emel tidak sah.';
      else next.emel = v;
    }
    if ('catatan' in ch) {
      const v = cleanText(ch.catatan);
      if (v.length > 200) errors.catatan = 'Maksimum 200 aksara.';
      else next.catatan = v;
    }
    if ('status' in ch) {
      if (!STATUSES.includes(ch.status)) errors.status = 'Status tidak sah.';
      else next.status = ch.status;
    }
    if ('tarikh' in ch) {
      if (!isValidDate(ch.tarikh)) errors.tarikh = 'Tarikh tidak sah.';
      else if (ch.tarikh !== old.tarikh && ch.tarikh < today) errors.tarikh = 'Tarikh baharu sudah lepas.';
      else next.tarikh = ch.tarikh;
    }
    let slotIds = slotIdList(old.slot_ids);
    if ('slot_ids' in ch) {
      const ids = Array.isArray(ch.slot_ids) ? ch.slot_ids.map(String) : [];
      if (!ids.length || new Set(ids).size !== ids.length) errors.slot_ids = 'Pilih sekurang-kurangnya satu slot.';
      else if (!ids.every((id) => c.slots.some((x) => x.slot_id === id))) errors.slot_ids = 'Slot tidak wujud.';
      else slotIds = ids;
    }
    if ('bilik_id' in ch) {
      const v = typeof ch.bilik_id === 'string' ? ch.bilik_id.trim() : '';
      const b = v ? (c.bilik || []).find((x) => x.bilik_id === v) : null;
      if (v && !b) errors.bilik_id = 'Bilik tidak wujud.';
      else if (v && !this.headers.includes('bilik_id')) errors.bilik_id = 'Sheet belum ada lajur bilik_id.';
      else {
        next.bilik_id = v;
        next.bilik_nama = b ? b.nama : '';
      }
    }
    if (Object.keys(errors).length) return { status: 400, ok: false, kod: 'tidak-sah', mesej: 'Sila semak maklumat yang ditanda.', errors };

    const order = (id) => (c.slots.find((x) => x.slot_id === id) || {}).susunan ?? 999;
    slotIds.sort((a, b) => order(a) - order(b));
    const ubahSlot = next.tarikh !== old.tarikh || slotIds.join(',') !== slotIdList(old.slot_ids).join(',');
    const ubahBilik = String(next.bilik_id || '') !== String(old.bilik_id || '');
    if ((ubahSlot || ubahBilik) && next.status !== 'CANCEL') {
      const cap = checkCapacity(this.idx, { tarikh: next.tarikh, slotIds, bilikId: next.bilik_id }, c.slots, { exclude: old, allowInactive: true, bilik: c.bilik });
      if (!cap.ok) {
        const labels = cap.conflicts.map((x) => (c.slots.find((s) => s.slot_id === x.slot_id) || {}).label || x.slot_id);
        const bn = next.bilik_nama ? `${next.bilik_nama}: slot` : 'Slot';
        return { status: 409, ok: false, kod: 'slot-diambil', mesej: `${bn} ${labels.join(', ')} sudah penuh pada tarikh itu.` };
      }
    }
    if (ubahSlot) {
      next.slot_ids = slotIds.join(', ');
      // BSD 4: harga dikira ulang bila slot atau tarikh berubah. Add-on dikekalkan seperti semasa tempahan.
      const per = pricePerSlot(next.tarikh, c.settings, c.hariSpecial) ?? 0;
      next.slot_label = slotIds.map((id) => (c.slots.find((x) => x.slot_id === id) || {}).label || id).join(', ');
      next.bil_slot = slotIds.length;
      next.harga_slot = fromSen(toSen(per) * slotIds.length);
      next.jumlah = fromSen(toSen(next.harga_slot) + toSen(next.harga_addon || 0));
    } else if (!ubahBilik && old.status === 'CANCEL' && next.status !== 'CANCEL') {
      const st = checkStatusChange(this.idx, old, next.status, c.slots, c.bilik);
      if (!st.ok) return { status: 409, ok: false, kod: 'slot-diambil', mesej: 'Slot asal tempahan ini sudah diambil orang lain. Tukar tarikh atau slot dahulu.' };
    }
    const diubah = EDIT_FIELDS.filter((k) => String(next[k] ?? '') !== String(old[k] ?? ''));
    if (!diubah.length) return { status: 200, ok: true, tempahan: old, tiadaPerubahan: true };
    next.dikemas_kini_pada = nowIso;
    next.dikemas_kini_oleh = 'admin';

    const lastCol = colLetter(this.headers.length - 1);
    const row = objectToRow('Tempahan', next, this.headers);
    await withGoogle(this.env, this.deps(), tenant, async (a) => {
      await valuesUpdate(this.fetch, a, tenant.sheetId, a1('Tempahan', `A${old._baris}:${lastCol}${old._baris}`), [row]);
      // Log tanpa PII: hanya nama medan dan status
      const butiran = diubah.length === 1 && diubah[0] === 'status' ? `status ${old.status} -> ${next.status}` : 'ubah: ' + diubah.join(', ') + (diubah.includes('status') ? ` (status ${old.status} -> ${next.status})` : '');
      await appendLog(this.fetch, a, tenant.sheetId, [[nowIso, 'admin', diubah.length === 1 && diubah[0] === 'status' ? 'status' : 'kemaskini', ref, butiran]]);
    });
    this.idx.replace(old, next);
    this.byRef.set(ref, await this.entry(next));
    const depositSah = old.status === 'PENDING' && next.status === 'DEPOSIT';
    return { status: 200, ok: true, tempahan: next, ...(depositSah ? { _notif: { jenis: 'deposit', rec: next, studio: studioRingkas(c.settings) } } : {}) };
  });
};

// Review awam (S-18): masuk sebagai MENUNGGU, hanya dipaparkan selepas diluluskan pemilik.
StudioState.prototype.review = function (tenant, { input, ipKey, today, nowIso }) {
  return this.lock(async () => {
    if (!this.rate('review', ipKey)) return { status: 429, ok: false, kod: 'had-kadar', mesej: 'Terlalu banyak cubaan. Cuba lagi kemudian.' };
    const v = validateReviewInput(input);
    if (!v.ok) return { status: 400, ok: false, kod: 'tidak-sah', mesej: 'Sila semak maklumat yang ditanda.', errors: v.errors };
    const id = 'RV-' + generateRef(new Set()).slice(3);
    const row = objectToRow('Review', { id, dicipta_pada: nowIso, tarikh: today, nama: v.value.nama, bintang: v.value.bintang, komen: v.value.komen, status: 'MENUNGGU' });
    await withGoogle(this.env, this.deps(), tenant, (a) => valuesAppend(this.fetch, a, tenant.sheetId, a1('Review', 'A1'), [row]));
    return { status: 200, ok: true, mesej: 'Terima kasih. Review anda akan dipaparkan selepas disemak oleh studio.' };
  });
};

// Ralat Google -> respons mesra (dipanggil oleh DO)
export function googleFailure(e) {
  if (e instanceof GoogleError) {
    if (e.revoked) return { status: 503, ok: false, kod: 'tertutup', tertutup: 'tidak-tersedia', mesej: 'Tempahan tidak tersedia buat masa ini.' };
    if (e.status === 429) return { status: 503, ok: false, kod: 'sibuk', mesej: 'Sistem sibuk. Sila cuba lagi dalam seminit.' };
    if (e.status === 404 || e.status === 403) return { status: 503, ok: false, kod: 'tertutup', tertutup: 'tidak-tersedia', mesej: 'Tempahan tidak tersedia buat masa ini.' };
    return { status: 502, ok: false, kod: 'google', mesej: 'Gagal, cuba lagi.' };
  }
  return { status: 500, ok: false, kod: 'ralat', mesej: 'Gagal, cuba lagi.' };
}

