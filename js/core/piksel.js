// Piksel iklan setiap studio (Meta, TikTok, Google Analytics 4). Modul tulen: dikongsi Worker dan pelayar.
//
// Studio hanya mengisi ID, bukan kod skrip: kod piksel rasmi dimuat oleh js/lib/piksel.js kita sendiri,
// dan CSP halaman studio hanya dibuka untuk domain piksel yang studio itu isi. ID disahkan dengan regex ketat
// kerana ia dimasukkan ke dalam URL skrip dan Sheet boleh disunting terus oleh studio.

export const PIKSEL = {
  piksel_fb: {
    nama: 'Meta Pixel (Facebook / Instagram)',
    re: /^[0-9]{10,20}$/,
    contoh: '123456789012345',
    script: ['https://connect.facebook.net'],
    connect: ['https://www.facebook.com', 'https://connect.facebook.net']
  },
  piksel_tiktok: {
    nama: 'TikTok Pixel',
    re: /^[A-Z0-9]{15,30}$/,
    contoh: 'C4ABCDEFGH1234567890',
    script: ['https://analytics.tiktok.com', 'https://analytics-sg.tiktok.com'],
    connect: ['https://analytics.tiktok.com', 'https://analytics-sg.tiktok.com']
  },
  piksel_ga4: {
    nama: 'Google Analytics 4',
    re: /^G-[A-Z0-9]{4,20}$/,
    contoh: 'G-ABC123XYZ9',
    // Senarai rasmi Google untuk CSP GA4
    script: ['https://*.googletagmanager.com'],
    connect: ['https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://*.googletagmanager.com']
  }
};
export const PIKSEL_KEYS = Object.keys(PIKSEL);

// Buang ruang dan seragamkan huruf (ID TikTok/GA4 huruf besar). Pulangkan '' untuk nilai kosong.
export function normalizePiksel(key, v) {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, '') : '';
  return key === 'piksel_fb' ? s : s.toUpperCase();
}

export const pikselSah = (key, v) => !!PIKSEL[key] && PIKSEL[key].re.test(String(v ?? ''));

// { piksel_fb: '...', ... } hanya yang sah
export function pikselAktif(studio) {
  const out = {};
  for (const k of PIKSEL_KEYS) {
    const v = normalizePiksel(k, studio && studio[k]);
    if (pikselSah(k, v)) out[k] = v;
  }
  return out;
}

// Sumber tambahan CSP untuk piksel aktif: { script: [...], connect: [...] }
export function cspPiksel(studio) {
  const aktif = pikselAktif(studio);
  const script = new Set();
  const connect = new Set();
  for (const k of Object.keys(aktif)) {
    PIKSEL[k].script.forEach((x) => script.add(x));
    PIKSEL[k].connect.forEach((x) => connect.add(x));
  }
  return { script: [...script], connect: [...connect] };
}
