// Pemuat piksel iklan studio (Meta, TikTok, GA4) tanpa skrip sebaris (CSP tidak membenarkan 'unsafe-inline').
// Setiap blok meniru kod rasmi penyedia: baris gilir (queue) dicipta dahulu, skrip rasmi dimuat async.
// Tiada nama, telefon atau emel pelanggan dihantar ke mana-mana piksel.
import { pikselAktif } from '../core/piksel.js';

let aktif = {};
const sudah = new Set();

function skrip(src) {
  const s = document.createElement('script');
  s.async = true;
  s.src = src;
  s.referrerPolicy = 'strict-origin-when-cross-origin';
  document.head.append(s);
}

function mulaMeta(id) {
  if (window.fbq) return;
  const n = function () {
    if (n.callMethod) n.callMethod.apply(n, arguments);
    else n.queue.push(arguments);
  };
  window.fbq = n;
  if (!window._fbq) window._fbq = n;
  n.push = n;
  n.loaded = true;
  n.version = '2.0';
  n.queue = [];
  skrip('https://connect.facebook.net/en_US/fbevents.js');
  window.fbq('init', id);
  window.fbq('track', 'PageView');
}

function mulaTiktok(id) {
  if (window.ttq) return;
  window.TiktokAnalyticsObject = 'ttq';
  const ttq = (window.ttq = []);
  ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent'];
  ttq.setAndDefer = (t, e) => {
    t[e] = function () {
      t.push([e].concat(Array.prototype.slice.call(arguments, 0)));
    };
  };
  ttq.methods.forEach((m) => ttq.setAndDefer(ttq, m));
  ttq.instance = (t) => {
    const e = ttq._i[t] || [];
    ttq.methods.forEach((m) => ttq.setAndDefer(e, m));
    return e;
  };
  ttq.load = (e, n) => {
    const r = 'https://analytics.tiktok.com/i18n/pixel/events.js';
    ttq._i = ttq._i || {};
    ttq._i[e] = [];
    ttq._i[e]._u = r;
    ttq._t = ttq._t || {};
    ttq._t[e] = +new Date();
    ttq._o = ttq._o || {};
    ttq._o[e] = n || {};
    skrip(`${r}?sdkid=${encodeURIComponent(e)}&lib=ttq`);
  };
  ttq.load(id);
  ttq.page();
}

function mulaGa4(id) {
  if (window.gtag) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () {
    window.dataLayer.push(arguments); // gtag memerlukan objek arguments, bukan tatasusunan
  };
  window.gtag('js', new Date());
  window.gtag('config', id);
  skrip('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id));
}

export function mulaPiksel(studio) {
  if (window.ANNUR_DEMO) return;
  aktif = pikselAktif(studio);
  try {
    if (aktif.piksel_fb) mulaMeta(aktif.piksel_fb);
    if (aktif.piksel_tiktok) mulaTiktok(aktif.piksel_tiktok);
    if (aktif.piksel_ga4) mulaGa4(aktif.piksel_ga4);
  } catch {
    /* piksel tidak boleh merosakkan tempahan */
  }
}

export const adaPiksel = () => Object.keys(aktif).length > 0;

// Peta acara kita -> acara standard setiap platform
const PETA = {
  lihat_slot: { fb: 'ViewContent', tt: 'ViewContent', ga: 'view_item' },
  mula_tempah: { fb: 'InitiateCheckout', tt: 'InitiateCheckout', ga: 'begin_checkout' },
  tempah: { fb: 'Lead', tt: 'PlaceAnOrder', ga: 'generate_lead' },
  resit: { fb: 'AddPaymentInfo', tt: 'AddPaymentInfo', ga: 'add_payment_info' },
  hubungi: { fb: 'Contact', tt: 'Contact', ga: 'contact' }
};

// jejak('tempah', { nilai: 110 }, 'AB-XXXXXX'): kunci = sekali sahaja bagi setiap halaman dibuka
export function jejak(acara, { nilai } = {}, kunci) {
  if (!adaPiksel() || !PETA[acara]) return;
  if (kunci) {
    if (sudah.has(acara + ':' + kunci)) return;
    sudah.add(acara + ':' + kunci);
  }
  const p = PETA[acara];
  const data = typeof nilai === 'number' && isFinite(nilai) ? { value: nilai, currency: 'MYR' } : {};
  try {
    if (aktif.piksel_fb && window.fbq) window.fbq('track', p.fb, data);
    if (aktif.piksel_tiktok && window.ttq) window.ttq.track(p.tt, data.value !== undefined ? { ...data, content_type: 'product' } : {});
    if (aktif.piksel_ga4 && window.gtag) window.gtag('event', p.ga, data);
  } catch {
    /* abaikan */
  }
}
