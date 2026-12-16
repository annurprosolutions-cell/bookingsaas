// Kekosongan slot (BSD 4 "Peraturan bisnes").
// - Slot dikira TERISI untuk semua status kecuali CANCEL.
// - Bilangan terisi satu slot pada satu tarikh tidak boleh melebihi kapasiti.
// - CANCEL hanya melepaskan slot; tarikh dan slot dalam rekod kekal.
// - CANCEL -> status lain hanya jika slot masih kosong.
//
// Indeks ini ialah struktur dalam memori yang dipegang Durable Object (Fasa 3). Ia tidak
// menyimpan nama/telefon/emel, hanya (tarikh, slot, bilik, bilangan).
//
// Bilik/tema (Fasa 10, PILIHAN): bila studio ada sekurang-kurangnya satu bilik aktif,
// - setiap bilik menerima SATU tempahan bagi setiap slot (kapasiti slot diabaikan);
// - tempahan lama tanpa bilik_id dikira menduduki "satu bilik yang belum ditentukan" pada slot itu;
// - bilik R boleh diambil jika R belum diambil DAN bilangan bilik kosong > bilangan tempahan tanpa bilik.
//   (Supaya tempahan lama sentiasa ada bilik untuk diletakkan, tiada double booking tersembunyi.)

export const isOccupying = (status) => status !== 'CANCEL';

// "S01, S02" atau ['S01','S02'] -> ['S01','S02']
export function slotIdList(v) {
  if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

export class AvailabilityIndex {
  constructor(bookings = []) {
    this.counts = new Map();
    this.bilik = new Map(); // tarikh|slot -> Map(bilik_id atau '' -> bilangan)
    for (const b of bookings) this.add(b);
  }

  // Bilangan tempahan bagi setiap bilik pada satu slot ('' = tempahan tanpa bilik)
  perBilik(date, slotId) {
    return this.bilik.get(AvailabilityIndex.key(date, slotId)) || new Map();
  }

  static key(date, slotId) {
    return date + '|' + slotId;
  }

  count(date, slotId) {
    return this.counts.get(AvailabilityIndex.key(date, slotId)) || 0;
  }

  _bump(b, delta) {
    if (!b || !b.tarikh || !isOccupying(b.status)) return;
    for (const id of slotIdList(b.slot_ids)) {
      const k = AvailabilityIndex.key(b.tarikh, id);
      const n = (this.counts.get(k) || 0) + delta;
      if (n > 0) this.counts.set(k, n);
      else this.counts.delete(k);
      const bid = String(b.bilik_id || '').trim();
      const m = this.bilik.get(k) || new Map();
      const nb = (m.get(bid) || 0) + delta;
      if (nb > 0) m.set(bid, nb);
      else m.delete(bid);
      if (m.size) this.bilik.set(k, m);
      else this.bilik.delete(k);
    }
  }

  add(b) {
    this._bump(b, +1);
  }

  remove(b) {
    this._bump(b, -1);
  }

  // Tukar rekod lama kepada baharu (edit tarikh/slot/status) dalam satu langkah.
  replace(oldB, newB) {
    this.remove(oldB);
    this.add(newB);
  }
}

// Kapasiti sah = integer >= 1. Nilai rosak/hilang jatuh ke 1 (BSD: lalai 1), TIDAK PERNAH "tanpa had".
export function kapasitiSlot(slot) {
  return Number.isInteger(slot && slot.kapasiti) && slot.kapasiti >= 1 ? slot.kapasiti : 1;
}

// Bilik aktif, ikut susunan. Senarai kosong = studio tanpa bilik (cara lama, ikut kapasiti slot).
export function bilikAktif(bilik) {
  return (Array.isArray(bilik) ? bilik : [])
    .filter((b) => b && b.bilik_id && b.aktif)
    .slice()
    .sort((a, b) => (a.susunan ?? 0) - (b.susunan ?? 0) || String(a.bilik_id).localeCompare(String(b.bilik_id)));
}

// Keadaan satu slot dalam mod bilik. pool = bilik yang dikira; own = tempahan yang sedang diedit (dikecualikan).
// Pulangkan { bebas: [bilik_id boleh diambil], tinggal }.
export function keadaanBilik(index, date, slotId, pool, own) {
  const per = index.perBilik(date, slotId);
  const ownBilik = own && own.tarikh === date && isOccupying(own.status) && slotIdList(own.slot_ids).includes(slotId) ? String(own.bilik_id || '').trim() : null;
  const n = (id) => (per.get(id) || 0) - (ownBilik === id ? 1 : 0);
  const tanpaBilik = Math.max(0, n(''));
  const kosong = pool.filter((b) => n(b.bilik_id) <= 0).map((b) => b.bilik_id);
  const tinggal = Math.max(0, kosong.length - tanpaBilik);
  return { bebas: tinggal > 0 ? kosong : [], tinggal };
}

// Tarikh: tidak lampau, bukan tarikh tutup. closed = Map atau objek { tarikh: sebab }.
export { checkBookingDate as checkDate } from './validate.js';

// Semak sama ada slot-slot itu boleh diambil pada tarikh itu.
// opts.exclude   : rekod tempahan sedia ada yang sedang diedit (kedudukannya tidak dikira sebagai terisi)
// opts.allowInactive : benarkan slot/bilik tidak aktif (untuk memulihkan tempahan lama dari CANCEL)
// opts.bilik     : senarai bilik studio (semua, termasuk tidak aktif). Ada bilik aktif = mod bilik.
// bilikId        : bilik yang dipilih (mod bilik). Kosong = tempahan tanpa bilik (hanya untuk rekod lama/admin).
// Pulangkan { ok, conflicts: [{ slot_id, kod }], kod_bilik? } dengan kod: tiada | tidak-aktif | penuh
//   kod_bilik: tiada | tidak-aktif | wajib (bilik dipilih tidak wujud / tidak aktif / mod bilik tetapi tiada pilihan)
export function checkCapacity(index, { tarikh, slotIds, bilikId = '' }, slots, opts = {}) {
  const bySlot = new Map(slots.map((s) => [s.slot_id, s]));
  const semua = Array.isArray(opts.bilik) ? opts.bilik.filter((b) => b && b.bilik_id) : [];
  let pool = bilikAktif(semua);
  const bid = String(bilikId || '').trim();
  if (bid) {
    const b = semua.find((x) => x.bilik_id === bid);
    if (!b && !opts.allowInactive) return { ok: false, conflicts: [], kod_bilik: 'tiada' };
    if (b && !b.aktif) {
      if (!opts.allowInactive) return { ok: false, conflicts: [], kod_bilik: 'tidak-aktif' };
      pool = pool.concat(b);
    }
  } else if (pool.length && opts.wajibBilik) {
    return { ok: false, conflicts: [], kod_bilik: 'wajib' };
  }
  const modBilik = pool.length > 0;
  const own = new Set(opts.exclude && opts.exclude.tarikh === tarikh && isOccupying(opts.exclude.status) ? slotIdList(opts.exclude.slot_ids) : []);
  const conflicts = [];
  for (const id of slotIdList(slotIds)) {
    const s = bySlot.get(id);
    if (!s) {
      conflicts.push({ slot_id: id, kod: 'tiada' });
      continue;
    }
    if (!s.aktif && !opts.allowInactive) {
      conflicts.push({ slot_id: id, kod: 'tidak-aktif' });
      continue;
    }
    if (modBilik) {
      const k = keadaanBilik(index, tarikh, id, pool, opts.exclude);
      const dikenali = bid && pool.some((b) => b.bilik_id === bid);
      const boleh = dikenali ? k.bebas.includes(bid) : k.tinggal > 0;
      if (!boleh) conflicts.push({ slot_id: id, kod: 'penuh' });
      continue;
    }
    const terisi = index.count(tarikh, id) - (own.has(id) ? 1 : 0);
    if (terisi >= kapasitiSlot(s)) conflicts.push({ slot_id: id, kod: 'penuh' });
  }
  return { ok: conflicts.length === 0, conflicts };
}

// Senarai slot aktif untuk satu tarikh, ikut susunan, dengan bilangan terisi (tiada PII).
// Mod bilik (bilik aktif diberi): kapasiti = bilangan bilik, dan setiap slot membawa senarai bilik yang masih boleh diambil.
export function slotAvailability(date, slots, index, bilik = []) {
  const pool = bilikAktif(bilik);
  return slots
    .filter((s) => s.aktif)
    .slice()
    .sort((a, b) => a.susunan - b.susunan || String(a.slot_id).localeCompare(String(b.slot_id)))
    .map((s) => {
      if (pool.length) {
        const k = keadaanBilik(index, date, s.slot_id, pool);
        return {
          slot_id: s.slot_id, label: s.label, kumpulan: s.kumpulan, kapasiti: pool.length,
          terisi: pool.length - k.tinggal, tinggal: k.tinggal, penuh: k.tinggal === 0, bilik: k.bebas
        };
      }
      const terisi = index.count(date, s.slot_id);
      const kapasiti = kapasitiSlot(s);
      return {
        slot_id: s.slot_id,
        label: s.label,
        kumpulan: s.kumpulan,
        kapasiti,
        terisi,
        tinggal: Math.max(0, kapasiti - terisi),
        penuh: terisi >= kapasiti
      };
    });
}

// Kumpulkan ikut sesi (Pagi/Petang/Malam) mengikut susunan kemunculan pertama.
export function groupByKumpulan(avail) {
  const order = [];
  const map = new Map();
  for (const a of avail) {
    if (!map.has(a.kumpulan)) {
      map.set(a.kumpulan, []);
      order.push(a.kumpulan);
    }
    map.get(a.kumpulan).push(a);
  }
  return order.map((k) => ({ kumpulan: k, slots: map.get(k) }));
}

// Tukar status satu tempahan. Pulangkan { ok:true } atau { ok:false, kod, conflicts }.
// Indeks TIDAK diubah di sini; pemanggil memanggil index.replace(lama, baru) selepas tulisan Sheet berjaya.
export function checkStatusChange(index, booking, newStatus, slots, bilik = []) {
  if (!['PENDING', 'DEPOSIT', 'SELESAI', 'CANCEL'].includes(newStatus)) return { ok: false, kod: 'status-tidak-sah' };
  if (newStatus === booking.status) return { ok: true };
  if (booking.status === 'CANCEL' && newStatus !== 'CANCEL') {
    const r = checkCapacity(index, { tarikh: booking.tarikh, slotIds: booking.slot_ids, bilikId: booking.bilik_id }, slots, { allowInactive: true, bilik });
    if (!r.ok) return { ok: false, kod: 'slot-sudah-diambil', conflicts: r.conflicts };
  }
  return { ok: true };
}
