// Deposit wajib (Fasa 9). Fungsi tulen dikongsi oleh Worker, Durable Object dan demo.
//
// Bila studio menghidupkan deposit_wajib, tempahan PENDING yang BELUM menghantar resit dalam tempoh
// tempoh_bayar_minit selepas dicipta dianggap tamat: slotnya dilepaskan (status ditukar kepada CANCEL oleh sistem).
// Tempahan yang sudah menghantar resit tidak pernah tamat secara automatik; pemilik studio yang memutuskan.

export const TEMPOH_LALAI_MINIT = 60;

export function tempohMinit(settings) {
  const n = Number(settings && settings.tempoh_bayar_minit);
  return Number.isInteger(n) && n >= 15 && n <= 1440 ? n : TEMPOH_LALAI_MINIT;
}

// Masa tamat (ms) bagi satu tempahan, atau null jika tidak berkenaan
// Tamat tempoh hanya untuk tempahan yang belum disentuh pemilik studio: sebaik pemilik mengubah tempahan
// (dikemas_kini_oleh = admin), pemilik yang memutuskan nasibnya.
export function tamatPadaMs(booking, settings) {
  if (!settings || !settings.deposit_wajib || !(Number(settings.deposit) > 0)) return null;
  if (!booking || booking.status !== 'PENDING' || booking.resit_pada || booking.dikemas_kini_oleh === 'admin') return null;
  const t = Date.parse(booking.dicipta_pada || '');
  if (!isFinite(t)) return null;
  return t + tempohMinit(settings) * 60 * 1000;
}

export function isExpired(booking, settings, nowMs) {
  const t = tamatPadaMs(booking, settings);
  return t !== null && nowMs >= t;
}

// Masa dalam ISO waktu Malaysia (+08:00), cth untuk dipaparkan kepada pelanggan
export function isoMalaysia(ms) {
  const d = new Date(ms + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 19) + '+08:00';
}

// "17:45" waktu Malaysia
export function jamMalaysia(ms) {
  const d = new Date(ms + 8 * 3600 * 1000);
  return d.toISOString().slice(11, 16);
}
