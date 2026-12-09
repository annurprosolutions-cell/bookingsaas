// Webhook BCL /bcl/<BCL_WEBHOOK_KEY> (F-11, IPD 5.3, BSD 3).
// Webhook BCL TIDAK bertandatangan dan TIDAK dihantar semula secara automatik, jadi:
//  - kunci rahsia dalam laluan, balas 200 dengan cepat, proses dalam waitUntil
//  - badan webhook hanya digunakan untuk nombor order; data wang SENTIASA diambil semula dari API BCL
//  - idempotensi: bcl:<order> ditulis SEBELUM licence dilanjutkan; penghantaran serentak dikunci per order
//  - log webhook ringkas (order, ok, sebab, emel perniagaan) dengan TTL 90 hari

import { json } from './lib/http.js';
import { safeEqual, randomId } from './lib/crypto.js';
import { isoMY, todayMY } from './lib/time.js';
import { getLicence, putLicence, withLease } from './registry.js';
import { extendLicence, planFromItems, YEARLY_MIN_AMOUNT } from '../js/core/licence.js';
import { isEmail } from '../js/core/validate.js';

const WEBLOG_TTL = 90 * 24 * 3600;
const ORDER_RE = /^[A-Za-z0-9_-]{3,64}$/;

function parseBody(text, type) {
  if (!text) return {};
  try {
    if (/json/i.test(type) || /^\s*[{[]/.test(text)) return JSON.parse(text) || {};
  } catch {
    /* cuba format borang */
  }
  try {
    return Object.fromEntries(new URLSearchParams(text));
  } catch {
    return {};
  }
}

// Cari nombor order dalam badan webhook (format BCL mungkin rata atau bersarang)
export function pickOrder(b) {
  const cands = [b.order_number, b.order_no, b.orderNumber, b.record_id, b.data && b.data.order_number, b.data && b.data.main_data && b.data.main_data.order_number, b.transaction && b.transaction.order_number];
  const o = cands.find((x) => typeof x === 'string' || typeof x === 'number');
  const s = o === undefined ? '' : String(o).trim();
  return ORDER_RE.test(s) ? s : '';
}

function pickAmount(b) {
  const cands = [b.amount, b.data && b.data.amount, b.data && b.data.main_data && b.data.main_data.amount];
  const a = cands.find((x) => x !== undefined && x !== null && x !== '');
  const n = Number(a);
  return isFinite(n) ? n : null;
}

// Emel Google untuk sistem: custom field yang mengandungi emel (utamakan label "google"/"e-mel"), jika tiada emel pembayar
export function emailFromTransaction(data) {
  const cf = (data && data.custom_fields_data) || {};
  const entries = Object.entries(cf).filter(([, v]) => typeof v === 'string' && isEmail(v.trim()));
  entries.sort(([a], [b]) => Number(/google|e_?mel|email/i.test(b)) - Number(/google|e_?mel|email/i.test(a)));
  const e = entries.length ? entries[0][1] : data && data.main_data && data.main_data.payer_email;
  const v = typeof e === 'string' ? e.trim().toLowerCase() : '';
  return isEmail(v) ? v : '';
}

function shopFromTransaction(data) {
  const cf = (data && data.custom_fields_data) || {};
  const k = Object.keys(cf).find((x) => /studio|nama/i.test(x) && typeof cf[x] === 'string' && !isEmail(cf[x].trim()));
  return k ? String(cf[k]).trim().slice(0, 60) : '';
}

function itemsOf(m) {
  return (Array.isArray(m.items) ? m.items : []).map((it) => ({
    name: String(it.name ?? it.title ?? it.product_name ?? it.item_name ?? ''),
    quantity: Number(it.quantity ?? it.qty ?? 1) || 1
  }));
}

export const isPaid = (m) => m && (Number(m.status) === 3 || m.is_paid === true || m.is_paid === 1 || m.is_paid === '1' || /success/i.test(String(m.status_description || '')));

async function weblog(env, d, entry) {
  const key = `weblog:${isoMY(d.now())}:${randomId(6)}`;
  await env.REGISTRY.put(key, JSON.stringify({ ...entry, at: isoMY(d.now()) }), { expirationTtl: WEBLOG_TTL });
}

// Proses satu order. Pulangkan { ok, reason, ... } (juga dilog).
export async function processBclOrder(env, d, order, bodyAmount = null) {
  if (!order) {
    await weblog(env, d, { order: '', ok: false, reason: 'tiada-order' });
    return { ok: false, reason: 'tiada-order' };
  }
  const r = await withLease(env, 'bcl', order, 60000, async () => {
    if (await env.REGISTRY.get('bcl:' + order)) return { ok: true, reason: 'duplikat' };
    if (!env.BCL_API_TOKEN) return { ok: false, reason: 'tiada-token-api' };
    const base = env.BCL_API_URL || 'https://api.bcl.my';
    let res;
    try {
      res = await d.fetch(`${base}/v1/transactions/${encodeURIComponent(order)}`, {
        headers: { authorization: 'Bearer ' + env.BCL_API_TOKEN, accept: 'application/json', 'user-agent': 'AnnurBooking/1.0' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined
      });
    } catch {
      return { ok: false, reason: 'api-gagal' };
    }
    if (!res.ok) return { ok: false, reason: 'api-' + res.status };
    const j = await res.json().catch(() => null);
    const data = j && j.data;
    const m = data && data.main_data;
    if (!m) return { ok: false, reason: 'api-format' };
    if (String(m.order_number) !== order) return { ok: false, reason: 'order-tidak-sepadan' };
    if (env.BCL_FORM_ID && String(data.formable_id) !== String(env.BCL_FORM_ID)) return { ok: false, reason: 'form-lain' };
    if (!isPaid(m)) return { ok: false, reason: 'belum-bayar' };
    if (m.transaction_type && m.transaction_type !== 'live' && env.BCL_ACCEPT_TEST !== '1') return { ok: false, reason: 'transaksi-ujian' };
    if (bodyAmount !== null && Math.abs(Number(m.amount) - bodyAmount) > 0.005) return { ok: false, reason: 'jumlah-tidak-sepadan' };
    const email = emailFromTransaction(data);
    if (!email) return { ok: false, reason: 'tiada-emel' };
    const minYear = Number(env.YEARLY_MIN_AMOUNT) || YEARLY_MIN_AMOUNT;
    const { plan, months } = planFromItems(itemsOf(m), Number(m.subtotal_amount ?? m.amount), minYear);
    const now = d.now();
    // Idempotensi: rekod bayaran ditulis DAHULU (amount disimpan untuk laporan hasil)
    await env.REGISTRY.put('bcl:' + order, JSON.stringify({ email, plan, months, amount: Number(m.amount) || 0, at: isoMY(now) }));
    const lama = await getLicence(env, email);
    const ext = extendLicence(lama, months, todayMY(now));
    await putLicence(env, email, { shop: (lama && lama.shop) || shopFromTransaction(data), plan, expires: ext.expires, day: ext.day, updatedAt: isoMY(now) });
    return { ok: true, reason: 'lanjut', email, plan, months, expires: ext.expires };
  });
  const out = r.busy ? { ok: true, reason: 'sedang-diproses' } : r.value;
  await weblog(env, d, { order, ok: out.ok, reason: out.reason, email: out.email || '', months: out.months || 0 });
  return out;
}

// POST /bcl/<KEY>
export async function bclWebhook(request, env, d, key) {
  if (!env.BCL_WEBHOOK_KEY || !(await safeEqual(key, String(env.BCL_WEBHOOK_KEY)))) return json({ ok: false }, 404);
  if (request.method !== 'POST') return json({ ok: false }, 405);
  const text = (await request.text()).slice(0, 64 * 1024);
  const body = parseBody(text, request.headers.get('content-type') || '');
  const order = pickOrder(body);
  const task = processBclOrder(env, d, order, pickAmount(body)).catch(() => weblog(env, d, { order, ok: false, reason: 'ralat' }).catch(() => {}));
  d.waitUntil(task);
  return json({ ok: true });
}
