// Halaman awam studio: S-11 Utama, S-12 Memo, S-13 Tarikh, S-14 Slot, S-15 Butiran, S-16 Berjaya,
// S-17 Semak status, S-21 Tertutup. AFD A3 "Pelanggan menempah", DBD bahagian B.
// Semua teks dari Sheet dimasukkan dengan textContent (XSS). Harga di sini hanyalah ANGGARAN; server mengira semula.
import { h, clear, icon, setBusy, toast, copyText, $ } from './lib/dom.js';
import * as store from './lib/store.js';
import { applyBrand } from './lib/theme.js';
import { formatRM, toSen } from './core/pricing.js';
import { normalizePhone, isValidPhone, isEmail, isValidRef } from './core/validate.js';
import { daysInMonth, formatDate, parseDate } from './core/dates.js';
import { daftarSW, bolehPasang, onBolehPasang, pasang, iPhone } from './lib/pwa.js';
import { mampatGambar } from './lib/gambar.js';
import { mulaPiksel, jejak, adaPiksel } from './lib/piksel.js';

const CFG = window.ANNUR_CONFIG || {};
const app = $('#app');
const nav = $('#nav');
const slug = (location.pathname.split('/')[1] || '').toLowerCase();
const KEY_PILIH = 'annur_pilih_' + slug;
const KEY_LOGO = 'annur_logo_' + slug;
const KEY_WA = 'annur_wa_pos';
const KEY_REF = 'annur_ref_' + slug;

let C = null;
let S = { tarikh: '', slotIds: [], bilikId: '', addonIds: [], dewasa: 1, kanak: 0 };
const P = { nama: '', telefon: '', emel: '', catatan: '', pdpa: false, jawapan: {} }; // data peribadi: memori sahaja, tidak disimpan
let hasil = null;
let bulan = null;
const slotCache = new Map();
let tsToken = '';
let tsWidget = null;

const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
const HARI_PENDEK = ['Ahd', 'Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab'];
const BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
const STATUS_LABEL = { PENDING: 'Menunggu deposit', DEPOSIT: 'Deposit diterima', SELESAI: 'Selesai', CANCEL: 'Dibatalkan' };

const dow = (d) => {
  const p = parseDate(d);
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
};
const fmtTarikh = (d) => (parseDate(d) ? `${HARI[dow(d)]}, ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '-');
const rm = (n) => formatRM(n || 0);
const save = () => store.set(KEY_PILIH, S);
// Bilik/tema (pilihan studio). Langkah "Pilih bilik" hanya bila ada lebih dari satu bilik aktif.
const senaraiBilik = () => (Array.isArray(C.bilik) ? C.bilik : []);
const modBilik = () => senaraiBilik().length > 0;
const langkahBilik = () => senaraiBilik().length > 1;
const bilikOf = (id) => senaraiBilik().find((b) => b.bilik_id === id) || null;
// Bilik yang kosong untuk SEMUA slot dipilih (dari respons /slots)
function bilikKosong(data) {
  const pilih = data && data.sesi ? data.sesi.flatMap((g) => g.slots).filter((x) => S.slotIds.includes(x.slot_id)) : [];
  if (!pilih.length) return [];
  return senaraiBilik().map((b) => b.bilik_id).filter((id) => pilih.every((x) => (x.bilik || []).includes(id)));
}
// Penunjuk langkah "Langkah N dari M" (Tarikh, Slot, [Bilik], Butiran)
function langkah(nama) {
  const senarai = ['tarikh', 'slot', ...(langkahBilik() ? ['bilik'] : []), 'butiran'];
  const n = senarai.indexOf(nama) + 1;
  const label = { tarikh: 'Pilih tarikh', slot: 'Pilih slot masa', bilik: 'Pilih bilik', butiran: 'Isi maklumat' };
  return h('div', { class: 'langkah', role: 'group', 'aria-label': `Langkah ${n} dari ${senarai.length}` },
    h('div', { class: 'langkah-teks' }, h('span', { class: 'langkah-n' }, `Langkah ${n} dari ${senarai.length}`), h('span', {}, label[nama])),
    h('div', { class: 'langkah-bar', 'aria-hidden': 'true' }, senarai.map((_, i) => h('i', { class: i < n ? 'on' : '' }))));
}
// Kad ringkas pilihan semasa (tarikh, masa, bilik) di atas langkah
function pilihanRingkas(data) {
  const slotLabel = data && data.sesi ? data.sesi.flatMap((g) => g.slots).filter((x) => S.slotIds.includes(x.slot_id)).map((x) => x.label) : [];
  const b = bilikOf(S.bilikId);
  return h('div', { class: 'pilihan-kad' },
    h('div', {}, h('span', { class: 'caption' }, 'Tarikh'), h('b', {}, fmtTarikh(S.tarikh))),
    slotLabel.length ? h('div', {}, h('span', { class: 'caption' }, 'Masa'), h('b', {}, slotLabel.length > 2 ? `${slotLabel[0]} - ${slotLabel[slotLabel.length - 1]} (${slotLabel.length} slot)` : slotLabel.join(', '))) : null,
    b && modBilik() ? h('div', {}, h('span', { class: 'caption' }, 'Bilik'), h('b', {}, b.nama)) : null);
}
const go = (r) => {
  location.hash = '#/' + r;
};

function notice(level, text, ...extra) {
  const ic = level === 'ok' ? 'check-circle' : level === 'info' ? 'info' : 'warning-circle';
  return h('div', { class: 'notice ' + level, role: level === 'urgent' ? 'alert' : 'status' }, icon(ic), h('div', {}, h('p', {}, text), ...extra));
}

function backLink(to, label = 'Kembali') {
  return h('a', { class: 'back', href: '#/' + to }, icon('arrow-left'), label);
}

function waUrl(text) {
  const no = (C.studio && C.studio.whatsapp) || '';
  return no ? `https://wa.me/${no}?text=${encodeURIComponent(text)}` : '';
}

// ---------------------------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------------------------
async function boot() {
  const logo = store.get(KEY_LOGO, '');
  if (logo) $('.boot-ring').style.setProperty('background-image', `url(${JSON.stringify(logo)})`);
  const el = document.getElementById('annur-data');
  if (el) {
    try {
      C = JSON.parse(el.textContent);
    } catch {
      C = null;
    }
  }
  if (!C) {
    try {
      const r = await fetch(`/api/public/${encodeURIComponent(slug)}/config`, { cache: 'no-store' });
      if (r.ok) C = await r.json();
    } catch {
      /* rangkaian */
    }
  }
  if (!C || !C.ok) {
    clear(app, h('div', { class: 'page' }, notice('urgent', 'Halaman tidak dapat dimuatkan. Semak sambungan internet dan cuba lagi.'), h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Cuba lagi')));
    hideBoot();
    return;
  }
  applyBrand(C.studio.warna_utama);
  if (!C.tertutup) mulaPiksel(C.studio);
  if (C.studio.logo_url) store.set(KEY_LOGO, C.studio.logo_url);
  const lama = store.get(KEY_PILIH, null);
  if (lama && typeof lama === 'object') S = { ...S, ...lama, slotIds: Array.isArray(lama.slotIds) ? lama.slotIds : [], addonIds: Array.isArray(lama.addonIds) ? lama.addonIds : [], bilikId: typeof lama.bilikId === 'string' ? lama.bilikId : '' };
  if (S.tarikh && S.tarikh < C.hari_ini) S = { ...S, tarikh: '', slotIds: [], bilikId: '' };
  if (S.bilikId && !bilikOf(S.bilikId)) S.bilikId = '';
  window.addEventListener('hashchange', route);
  route();
  hideBoot();
}

function hideBoot() {
  const b = $('#boot');
  if (!b) return;
  b.classList.add('hilang');
  setTimeout(() => b.remove(), 400);
}

// Config disegar di latar jika halaman terbuka lebih 60 saat (selaras dengan cache server)
let cfgAt = Date.now();
async function segarConfig() {
  if (Date.now() - cfgAt < 60000) return;
  cfgAt = Date.now();
  try {
    const r = await fetch(`/api/public/${encodeURIComponent(slug)}/config`, { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (j && j.ok) {
      C = j;
      applyBrand(C.studio.warna_utama);
      if (['', 'memo', 'review'].includes(location.hash.replace(/^#\/?/, ''))) route();
    }
  } catch {
    /* kekal guna config sedia ada */
  }
}

function route() {
  segarConfig();
  const [r] = location.hash.replace(/^#\/?/, '').split('?');
  document.body.classList.remove('ada-actionbar');
  document.body.classList.toggle('tanpa-wa', r === 'berjaya');
  if (C.tertutup) {
    renderNav(null);
    return renderTertutup();
  }
  const views = { '': home, memo, tarikh: viewTarikh, slot: viewSlot, bilik: viewBilik, butiran: viewButiran, berjaya: viewBerjaya, status: viewStatus, review: viewReview };
  const fn = views[r] || home;
  renderNav(r);
  fn();
  window.scrollTo(0, 0);
  const hd = $('h1, h2', app);
  if (hd) {
    hd.setAttribute('tabindex', '-1');
    hd.focus({ preventScroll: true });
  }
}

// ---------------------------------------------------------------------------------------------
// Navigasi bawah + WhatsApp terapung
// ---------------------------------------------------------------------------------------------
function renderNav(r) {
  if (r === null) {
    nav.hidden = true;
    return;
  }
  const item = (to, ic, label, aktif) => h('a', { href: '#/' + to, 'aria-current': aktif ? 'page' : null }, icon(ic), label);
  const tempah = ['memo', 'tarikh', 'slot', 'bilik', 'butiran', 'berjaya'].includes(r);
  clear(nav, item('', 'house', 'Utama', r === ''), item('memo', 'calendar-blank', 'Tempah', tempah), item('status', 'ticket', 'Status', r === 'status'), item('review', 'star', 'Review', r === 'review'));
  nav.hidden = false;
  renderWa();
}

let waEl = null;
function renderWa(text) {
  const url = waUrl(text || C.studio.mesej_wa || 'Salam');
  if (!url) return;
  if (!waEl) {
    waEl = h('a', { class: 'wa-float', href: url, target: '_blank', rel: 'noopener', 'aria-label': 'WhatsApp studio', onclick: () => jejak('hubungi', {}, 'wa') }, icon('whatsapp-logo'));
    document.body.append(waEl);
    draggable(waEl);
  } else waEl.href = url;
}

// Butang boleh diseret (DBD B6). Kedudukan disimpan dalam pelayar sahaja.
function draggable(el) {
  const pos = store.get(KEY_WA, null);
  const place = (x, y) => {
    const maxX = window.innerWidth - el.offsetWidth - 8;
    const maxY = window.innerHeight - el.offsetHeight - 72;
    el.style.setProperty('left', Math.max(8, Math.min(maxX, x)) + 'px');
    el.style.setProperty('top', Math.max(8, Math.min(maxY, y)) + 'px');
    el.style.setProperty('right', 'auto');
    el.style.setProperty('bottom', 'auto');
  };
  if (pos && typeof pos.x === 'number') requestAnimationFrame(() => place(pos.x, pos.y));
  let start = null;
  let moved = false;
  el.addEventListener('pointerdown', (e) => {
    const r = el.getBoundingClientRect();
    start = { x: e.clientX, y: e.clientY, ox: r.left, oy: r.top };
    moved = false;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    moved = true;
    place(start.ox + dx, start.oy + dy);
  });
  el.addEventListener('pointerup', () => {
    if (moved) {
      const r = el.getBoundingClientRect();
      store.set(KEY_WA, { x: r.left, y: r.top });
    }
    start = null;
  });
  el.addEventListener('click', (e) => {
    if (moved) {
      e.preventDefault();
      moved = false;
    }
  });
}

function actionbar(info, btn) {
  document.body.classList.add('ada-actionbar');
  return h('div', { class: 'actionbar' }, h('div', { class: 'info' }, info), btn);
}

// ---------------------------------------------------------------------------------------------
// S-11 Utama
// ---------------------------------------------------------------------------------------------
function heroLogo() {
  const s = C.studio;
  const ph = h('div', { class: 's-logo-ph', 'aria-hidden': 'true' }, (s.nama_studio || 'S').trim().charAt(0).toUpperCase());
  if (!s.logo_url) return ph;
  const img = h('img', { class: 's-logo', src: s.logo_url, alt: '', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(ph));
  return img;
}

// Header: gradien warna studio, gambar header (pilihan) dengan lapisan gelap supaya teks putih kekal terbaca
function hero(...isi) {
  const s = C.studio;
  const el = h('header', { class: s.gambar_header ? 's-hero has-img' : 's-hero' });
  if (s.gambar_header) {
    const bg = h('img', { class: 's-hero-bg', src: s.gambar_header, alt: '', referrerpolicy: 'no-referrer', fetchpriority: 'high' });
    bg.addEventListener('error', () => {
      bg.remove();
      el.classList.remove('has-img');
    });
    el.append(bg);
  }
  const atas = h('div', { class: 's-hero-atas' }, heroLogo(),
    h('a', { class: 's-kunci', href: '/daftar/', 'aria-label': 'Log masuk pemilik studio' }, icon('key')));
  clear(el, ...el.childNodes, atas, h('div', { class: 's-hero-isi' }, ...isi));
  return el;
}

// Kad kaca "Slot kosong hari ini" dalam hero (dimuat di latar, tiada PII)
function kadHariIni() {
  const nilai = h('b', { class: 'kaca-nilai' }, h('span', { class: 'spin-kecil', 'aria-hidden': 'true' }));
  const sub = h('span', { class: 'kaca-sub' }, fmtTarikh(C.hari_ini));
  const kad = h('div', { class: 'kaca' },
    h('div', {}, h('span', { class: 'kaca-label' }, 'Slot kosong hari ini'), nilai, sub),
    h('a', { class: 'kaca-btn', href: '#/memo' }, 'Tempah Sekarang', icon('arrow-right')));
  if (!C.ada_slot) {
    clear(nilai, '-');
    return kad;
  }
  fetchSlots(C.hari_ini).then((d) => {
    if (!d || !d.sesi) return clear(nilai, '-');
    if (d.tutup) return clear(nilai, 'Tutup');
    const semua = d.sesi.flatMap((g) => g.slots);
    const kosong = semua.filter((x) => !x.penuh).length;
    clear(nilai, String(kosong), h('small', {}, ` / ${semua.length} slot`));
    if (modBilik()) sub.textContent = `${fmtTarikh(C.hari_ini)} · ${senaraiBilik().length} bilik`;
  });
  return kad;
}

// Karusel bilik/tema di halaman utama (leret)
// Tajuk seksyen bergaya: kata pertama biasa, kata kedua gradien warna studio (cth "Bilik & Tema")
function tajukSeksyen(a, b, kecil) {
  return h('div', { class: 'tajuk-seksyen' },
    kecil ? h('span', { class: 'tajuk-kecil' }, kecil) : null,
    h('h2', {}, a, ' ', h('span', { class: 'tajuk-gradien' }, b)));
}

// Karusel bilik/tema di halaman utama. Tekan kad = buka galeri gambar bilik itu.
function karuselBilik() {
  const list = senaraiBilik();
  if (list.length < 2) return null;
  return h('section', { class: 'seksyen' },
    h('div', { class: 'seksyen-head' }, tajukSeksyen('Bilik', '& Tema', 'Pilih suasana anda'), h('span', { class: 'chip-leret' }, 'Leret', icon('arrow-right'))),
    h('div', { class: 'bilik-karusel', tabindex: '0', 'aria-label': 'Senarai bilik studio' }, list.map((b) => {
      const n = gambarSenarai(b).length;
      return h('button', { class: 'bilik-slaid', type: 'button', 'aria-label': `${b.nama}${n ? `, lihat ${n} gambar` : ''}`, onclick: () => (n ? bukaGaleri(b, 0, { tempah: true }) : go('memo')) },
        gambarBilik(b),
        n > 1 ? h('span', { class: 'bil-gambar' }, icon('image'), String(n)) : null,
        h('span', { class: 'bilik-slaid-isi' },
          b.tema ? h('span', { class: 'lencana' }, b.tema) : null,
          h('span', { class: 'bilik-slaid-nama' }, b.nama),
          b.keterangan ? h('span', { class: 'bilik-slaid-ket' }, b.keterangan) : null));
    })));
}

const gambarSenarai = (b) => (Array.isArray(b.gambar) ? b.gambar : []);

function gambarBilik(b, cls = 'bilik-gambar') {
  const ph = h('span', { class: cls + ' ph', 'aria-hidden': 'true' }, icon('camera'));
  const g = gambarSenarai(b)[0];
  if (!g) return ph;
  const img = h('img', { class: cls, src: g, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(ph));
  return img;
}

// Galeri skrin penuh (lightbox): leret kiri/kanan, butang anak panah, kekunci Esc/kiri/kanan.
// opts.tempah: butang "Tempah bilik ini" (halaman utama). opts.pilih: fungsi pilih bilik (langkah Pilih bilik).
function bukaGaleri(b, mula = 0, opts = {}) {
  const urls = gambarSenarai(b);
  if (!urls.length) return;
  const asal = document.activeElement;
  const kira = h('span', { class: 'galeri-kira', 'aria-live': 'polite' });
  const track = h('div', { class: 'galeri-track' }, urls.map((u, i) => {
    const img = h('img', { src: u, alt: `${b.nama}, gambar ${i + 1} daripada ${urls.length}`, loading: i === mula ? 'eager' : 'lazy', referrerpolicy: 'no-referrer', draggable: 'false' });
    return h('figure', { class: 'galeri-slaid' }, img);
  }));
  const thumbs = urls.length > 1 ? h('div', { class: 'galeri-thumbs' }, urls.map((u, i) => h('button', { type: 'button', 'aria-label': `Gambar ${i + 1}`, onclick: () => goto(i) }, h('img', { src: u, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })))) : null;
  const now = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  const goto = (i, smooth = true) => track.scrollTo({ left: ((i + urls.length) % urls.length) * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  const mark = () => {
    const i = now();
    kira.textContent = `${i + 1} / ${urls.length}`;
    if (thumbs) [...thumbs.children].forEach((t, j) => t.setAttribute('aria-current', String(i === j)));
  };
  track.addEventListener('scroll', () => requestAnimationFrame(mark), { passive: true });
  const tutup = () => {
    document.removeEventListener('keydown', kunci);
    window.removeEventListener('hashchange', tutup);
    document.body.classList.remove('ada-galeri');
    el.remove();
    if (asal && asal.focus) asal.focus({ preventScroll: true });
  };
  const kunci = (e) => {
    if (e.key === 'Escape') tutup();
    else if (e.key === 'ArrowRight') goto(now() + 1);
    else if (e.key === 'ArrowLeft') goto(now() - 1);
  };
  const butangTutup = h('button', { class: 'galeri-tutup', type: 'button', 'aria-label': 'Tutup galeri', onclick: tutup }, icon('x'));
  let tindakan = null;
  if (opts.pilih) tindakan = h('button', { class: 'btn', type: 'button', disabled: !opts.boleh, onclick: () => { tutup(); opts.pilih(); } }, opts.boleh ? 'Pilih bilik ini' : 'Penuh untuk slot ini');
  else if (opts.tempah) tindakan = h('button', { class: 'btn', type: 'button', onclick: () => { tutup(); go('memo'); } }, icon('calendar-blank'), 'Tempah sekarang');
  const el = h('div', { class: 'galeri', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Galeri ${b.nama}` },
    h('div', { class: 'galeri-atas' }, kira, butangTutup),
    h('div', { class: 'galeri-pentas' }, track,
      urls.length > 1 ? h('button', { class: 'galeri-anak kiri', type: 'button', 'aria-label': 'Gambar sebelum', onclick: () => goto(now() - 1) }, icon('caret-left')) : null,
      urls.length > 1 ? h('button', { class: 'galeri-anak kanan', type: 'button', 'aria-label': 'Gambar seterusnya', onclick: () => goto(now() + 1) }, icon('caret-right')) : null),
    h('div', { class: 'galeri-bawah' },
      thumbs,
      h('div', { class: 'galeri-info' },
        h('div', {}, b.tema ? h('span', { class: 'lencana' }, b.tema) : null, h('b', { class: 'galeri-nama' }, b.nama), b.keterangan ? h('p', {}, b.keterangan) : null),
        tindakan)));
  el.addEventListener('click', (e) => { if (e.target === el || e.target.classList.contains('galeri-slaid')) tutup(); });
  document.addEventListener('keydown', kunci);
  window.addEventListener('hashchange', tutup);
  document.body.classList.add('ada-galeri');
  document.body.append(el);
  requestAnimationFrame(() => {
    goto(mula, false);
    mark();
    butangTutup.focus({ preventScroll: true });
  });
}

function carousel(urls) {
  if (!urls || !urls.length) return null;
  const track = h('div', { class: 'track', tabindex: '0', 'aria-label': 'Gambar studio' });
  urls.forEach((u, i) => {
    const img = h('img', { src: u, alt: `Gambar ${i + 1}`, loading: i === 0 ? 'eager' : 'lazy', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => img.remove());
    track.append(img);
  });
  if (urls.length === 1) return h('div', { class: 'carousel' }, track);
  const dots = h('div', { class: 'dots' }, urls.map((_, i) => h('button', { type: 'button', 'aria-label': `Gambar ${i + 1}`, onclick: () => goto(i) })));
  const goto = (i) => track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' });
  const now = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  const mark = () => [...dots.children].forEach((d, i) => d.setAttribute('aria-current', String(i === now())));
  track.addEventListener('scroll', () => requestAnimationFrame(mark), { passive: true });
  requestAnimationFrame(mark);
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timer = null;
  const tick = () => {
    if (!document.body.contains(track)) return clearInterval(timer);
    goto((now() + 1) % urls.length);
  };
  if (!reduce) timer = setInterval(tick, 4000);
  ['pointerdown', 'focusin'].forEach((ev) => track.addEventListener(ev, () => clearInterval(timer), { once: true }));
  return h('div', { class: 'carousel' }, track, dots,
    h('button', { class: 'arrow kiri', type: 'button', 'aria-label': 'Sebelum', onclick: () => goto((now() - 1 + urls.length) % urls.length) }, icon('caret-left')),
    h('button', { class: 'arrow kanan', type: 'button', 'aria-label': 'Seterusnya', onclick: () => goto((now() + 1) % urls.length) }, icon('caret-right')));
}

function footer() {
  return h('p', { class: 'footer-studio' },
    adaPiksel() ? h('span', { class: 'piksel-nota' }, 'Halaman ini menggunakan piksel iklan untuk mengukur prestasi iklan studio. ', h('a', { href: '/privasi#piksel', target: '_blank', rel: 'noopener' }, 'Privasi'), h('br', {})) : null,
    'Dikuasakan oleh ', h('a', { href: '/' }, 'Annur Booking'), ' · ',
    h('a', { href: '/daftar/', 'aria-label': 'Log masuk pemilik studio' }, icon('lock')));
}

function home() {
  const s = C.studio;
  const waktu = [['Pagi', s.waktu_pagi], ['Petang', s.waktu_petang], ['Malam', s.waktu_malam]].filter(([, v]) => v);
  clear(app,
    hero(
      h('span', { class: 's-pil' }, icon('sparkle'), 'Tempahan online'),
      h('h1', {}, s.tajuk_hero || s.nama_studio),
      s.subtajuk_hero ? h('p', {}, s.subtajuk_hero) : null,
      kadHariIni()),
    h('div', { class: 's-cards' },
      h('a', { href: '#/memo' }, h('span', { class: 'jubin' }, icon('calendar-blank')), h('b', {}, 'Tempah Slot'), h('small', {}, modBilik() ? 'Tarikh, masa dan bilik' : 'Pilih tarikh dan masa')),
      h('a', { href: '#/status' }, h('span', { class: 'jubin hijau' }, icon('ticket')), h('b', {}, 'Semak Status'), h('small', {}, 'Guna Ref ID'))),
    s.ticker ? h('div', { class: 'ticker', role: 'marquee' }, h('span', { class: 'ticker-label' }, icon('megaphone'), 'Makluman'), h('div', { class: 'ticker-jalan' }, h('span', {}, s.ticker))) : null,
    karuselBilik(),
    kataPelanggan(),
    momenLensa(),
    h('div', { class: 'page' },
      C.ada_slot ? null : notice('info', 'Studio belum membuka slot tempahan. Sila hubungi studio melalui WhatsApp.'),
      kadWaktuLokasi(waktu),
      kadPasang(),
      footer()));
}

// Pasang ke skrin utama (F-13): butang bila pelayar menyokong, arahan ringkas untuk iPhone
const pasangBox = h('div', {});
function lukisPasang() {
  if (bolehPasang()) {
    clear(pasangBox, h('button', { class: 'btn secondary', type: 'button', onclick: () => pasang() }, icon('download-simple'), 'Pasang ke skrin utama'));
  } else if (iPhone()) {
    clear(pasangBox, h('p', { class: 'caption center' }, 'Simpan ke skrin utama: tekan butang Kongsi di Safari, kemudian "Add to Home Screen".'));
  } else clear(pasangBox);
}
onBolehPasang(lukisPasang);
function kadPasang() {
  lukisPasang();
  return pasangBox;
}

const bintang = (n) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);

function reviewItem(r) {
  return h('div', { class: 'rv-pub' },
    h('div', { class: 'head-row mb0' }, h('b', {}, r.nama), h('span', { class: 'stars', 'aria-label': `${r.bintang} bintang` }, bintang(r.bintang))),
    h('div', { class: 'komen' }, r.komen),
    h('div', { class: 'caption' }, fmtTarikh(r.tarikh)));
}

// "Momen Lensa": banner / gambar studio (Tetapan > Banner)
function momenLensa() {
  const c = carousel(C.banners);
  if (!c) return null;
  return h('section', { class: 'seksyen' },
    h('div', { class: 'seksyen-head' }, tajukSeksyen('Momen', 'Lensa', 'Galeri studio')), c);
}

// "Kata Pelanggan Kami": review LULUS sahaja dalam kad petikan yang boleh dileret
function kataPelanggan() {
  const rv = C.reviews || { jumlah: 0, senarai: [] };
  const kepala = h('div', { class: 'seksyen-head' }, tajukSeksyen('Kata Pelanggan', 'Kami', 'Review'),
    rv.jumlah ? h('span', { class: 'chip-purata' }, h('span', { class: 'stars' }, '★'), h('b', {}, String(rv.purata)), h('span', {}, `(${rv.jumlah})`)) : null);
  if (!rv.jumlah) {
    return h('section', { class: 'seksyen' }, kepala,
      h('a', { class: 'momen-kosong', href: '#/review' }, icon('chat-circle'), h('span', {}, h('b', {}, 'Jadilah yang pertama'), h('small', {}, 'Kongsi pengalaman bergambar anda di sini')), icon('arrow-right')));
  }
  return h('section', { class: 'seksyen' }, kepala,
    h('div', { class: 'momen-karusel', tabindex: '0', 'aria-label': 'Testimoni pelanggan' },
      rv.senarai.slice(0, 8).map((r) => h('figure', { class: 'momen-kad' },
        h('span', { class: 'momen-petik', 'aria-hidden': 'true' }, '“'),
        h('blockquote', {}, r.komen),
        h('figcaption', {},
          h('span', { class: 'momen-avatar', 'aria-hidden': 'true' }, (r.nama || '?').trim().charAt(0).toUpperCase()),
          h('span', {}, h('b', {}, r.nama), h('span', { class: 'caption' }, fmtTarikh(r.tarikh))),
          h('span', { class: 'stars', 'aria-label': `${r.bintang} bintang` }, bintang(r.bintang))))),
      h('a', { class: 'momen-kad momen-lagi', href: '#/review' }, icon('arrow-right'), h('b', {}, 'Lihat semua'), h('small', {}, 'dan tulis review anda'))));
}

// Waktu operasi dan lokasi sebelah-menyebelah dalam satu kad (dua lajur; butang Maps di bawah)
function kadWaktuLokasi(waktu) {
  const s = C.studio;
  const adaLokasi = s.alamat || s.maps_url;
  if (!waktu.length && !adaLokasi) return null;
  const lajur = [
    waktu.length ? h('div', { class: 'wl-lajur' },
      h('span', { class: 'jubin' }, icon('clock')),
      h('h3', {}, 'Waktu operasi'),
      h('dl', { class: 'wl-waktu' }, waktu.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))) : null,
    s.alamat ? h('div', { class: 'wl-lajur' },
      h('span', { class: 'jubin hijau' }, icon('map-pin')),
      h('h3', {}, 'Lokasi'),
      h('div', { class: 'pre wl-alamat' }, s.alamat)) : null
  ].filter(Boolean);
  return h('div', { class: 'card waktu-lokasi' },
    h('div', { class: 'wl-grid' + (lajur.length === 2 ? ' dua' : '') }, lajur),
    s.maps_url ? h('a', { class: 'btn secondary', href: s.maps_url, target: '_blank', rel: 'noopener' }, icon('map-pin'), 'Buka Google Maps') : null);
}

// ---------------------------------------------------------------------------------------------
// S-18 Review awam: hanya LULUS dipaparkan; review baharu menunggu kelulusan studio
// ---------------------------------------------------------------------------------------------
function viewReview() {
  const rv = C.reviews || { jumlah: 0, purata: null, senarai: [] };
  const f = { bintang: 0, nama: '', komen: '' };
  const pilih = h('div', { class: 'bintang-pilih', role: 'group', 'aria-label': 'Bilangan bintang' });
  const renderBintang = () => clear(pilih, [1, 2, 3, 4, 5].map((n) => h('button', {
    type: 'button', 'aria-pressed': String(n <= f.bintang), 'aria-label': `${n} bintang`,
    onclick: () => { f.bintang = n; renderBintang(); }
  }, '★')));
  renderBintang();
  const nama = h('input', { id: 'r-nama', type: 'text', maxlength: 40, autocomplete: 'given-name' });
  const komen = h('textarea', { id: 'r-komen', maxlength: 500, rows: 4 });
  nama.addEventListener('input', () => { f.nama = nama.value; });
  komen.addEventListener('input', () => { f.komen = komen.value; });
  const tsBox = h('div', { class: 'ts-wrap' });
  const msg = h('div', {});
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Hantar review');
  const form = h('form', { class: 'card stack', novalidate: true },
    h('h2', {}, 'Tulis review'),
    pilih,
    h('div', { class: 'field mb0' }, h('label', { for: 'r-nama' }, 'Nama'), nama),
    h('div', { class: 'field mb0' }, h('label', { for: 'r-komen' }, 'Komen'), komen),
    tsBox, msg, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!f.bintang || !f.nama.trim() || !f.komen.trim()) {
      clear(msg, notice('warning', 'Sila pilih bintang dan isi nama serta komen.'));
      return;
    }
    if (!tsToken) {
      clear(msg, notice('warning', 'Sila tunggu pengesahan anti-spam selesai.'));
      return;
    }
    setBusy(btn, true, 'Menghantar...');
    let j;
    try {
      const r = await fetch(`/api/public/${encodeURIComponent(slug)}/reviews`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...f, turnstile: tsToken }) });
      j = await r.json();
    } catch {
      j = { ok: false, mesej: 'Gagal, cuba lagi.' };
    }
    setBusy(btn, false);
    resetTurnstile();
    if (!j.ok) {
      clear(msg, notice('warning', j.mesej || 'Gagal, cuba lagi.'));
      return;
    }
    clear(form, h('div', { class: 'success-mark' }, icon('check', 'ic ic-xl')), h('p', { class: 'center' }, j.mesej));
  });
  clear(app, h('div', { class: 'page' },
    h('h1', {}, 'Review'),
    rv.jumlah
      ? h('div', { class: 'card' }, h('div', { class: 'purata' }, h('span', { class: 'num' }, String(rv.purata)), h('span', { class: 'stars' }, bintang(Math.round(rv.purata))), h('span', { class: 'caption' }, `${rv.jumlah} review`)), rv.senarai.map(reviewItem))
      : h('div', { class: 'card flat center muted' }, 'Belum ada review. Jadilah yang pertama.'),
    form,
    footer()));
  loadTurnstile(tsBox);
}

// ---------------------------------------------------------------------------------------------
// S-12 Memo "Baca dahulu"
// ---------------------------------------------------------------------------------------------
function memo() {
  const s = C.studio;
  const lain = s.harga_special !== undefined && s.harga_special !== null && Number(s.harga_special) !== Number(s.harga_normal);
  const lines = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const terma = lines(s.terma);
  const faedah = lines(s.faedah);
  clear(app, h('div', { class: 'page' },
    backLink(''),
    h('h1', {}, 'Baca dahulu sebelum tempah'),
    h('div', { class: 'card stack' },
      h('h2', {}, 'Harga'),
      h('div', { class: 'harga-box' },
        h('div', {}, h('span', { class: 'small muted' }, 'Satu slot, hari biasa'), h('span', { class: 'num' }, rm(s.harga_normal))),
        lain ? h('div', { class: 'special' }, h('span', { class: 'small' }, 'Satu slot, hari special'), h('span', { class: 'num' }, rm(s.harga_special))) : null),
      s.tempoh_sesi_minit ? h('p', { class: 'small muted mb0' }, `Setiap sesi ${s.tempoh_sesi_minit} minit. Maksimum ${s.maks_dewasa} dewasa setiap tempahan.`) : null,
      Number(s.deposit) > 0 ? h('p', { class: 'small mb0' }, h('b', {}, `Deposit ${rm(s.deposit)}`), ' diperlukan untuk mengesahkan tempahan. Cara bayaran dipaparkan selepas tempahan dibuat.') : null),
    faedah.length ? h('div', { class: 'card' }, h('h2', {}, 'Apa anda dapat'), h('ul', { class: 'terma' }, faedah.map((t) => h('li', {}, t)))) : null,
    terma.length ? h('div', { class: 'card' }, h('h2', {}, 'Terma'), h('ul', { class: 'terma' }, terma.map((t) => h('li', {}, t)))) : null,
    C.ada_slot ? null : notice('info', 'Studio belum membuka slot tempahan.'),
    h('a', { class: 'btn', href: C.ada_slot ? '#/tarikh' : '#/', 'aria-disabled': C.ada_slot ? null : 'true' }, 'Saya Faham dan Teruskan', icon('arrow-right'))));
}

// ---------------------------------------------------------------------------------------------
// S-13 Pilih tarikh
// ---------------------------------------------------------------------------------------------
function viewTarikh() {
  jejak('lihat_slot', {}, 'sesi');
  const today = C.hari_ini;
  const tp = parseDate(today);
  if (!bulan) {
    const sp = parseDate(S.tarikh || today);
    bulan = { y: sp.y, m: sp.m };
  }
  const special = new Map((C.hari_special || []).map((x) => [x.tarikh, x.label]));
  const tutup = new Map((C.tarikh_tutup || []).map((x) => [x.tarikh, x.sebab]));
  const maxIdx = tp.y * 12 + tp.m + 12;
  const idx = bulan.y * 12 + bulan.m;

  const grid = h('div', { class: 'cal-grid', role: 'grid', 'aria-label': 'Kalendar' }, HARI_PENDEK.map((d) => h('div', { class: 'dow', 'aria-hidden': 'true' }, d)));
  const first = dow(formatDate(bulan.y, bulan.m, 1));
  for (let i = 0; i < first; i++) grid.append(h('div', {}));
  for (let d = 1; d <= daysInMonth(bulan.y, bulan.m); d++) {
    const t = formatDate(bulan.y, bulan.m, d);
    const lampau = t < today;
    const isTutup = tutup.has(t);
    const isSp = special.has(t);
    const cls = [t === today ? 'today' : '', isSp ? 'special' : '', isTutup ? 'closed' : ''].join(' ').trim();
    const label = `${fmtTarikh(t)}${isSp ? ', hari special' : ''}${isTutup ? ', ditutup' : ''}`;
    const b = h('button', { type: 'button', class: cls, disabled: lampau, 'aria-pressed': String(S.tarikh === t), 'aria-label': label }, String(d));
    b.addEventListener('click', () => {
      if (isTutup) {
        toast(tutup.get(t) ? `Ditutup: ${tutup.get(t)}` : 'Tarikh ini ditutup.');
        return;
      }
      if (S.tarikh !== t) S = { ...S, tarikh: t, slotIds: [], bilikId: '' };
      save();
      viewTarikh();
    });
    grid.append(b);
  }
  const pilihan = S.tarikh
    ? h('div', {}, h('b', {}, fmtTarikh(S.tarikh)), special.has(S.tarikh) ? h('span', {}, ` · ${special.get(S.tarikh) || 'Hari special'}`) : null)
    : h('div', {}, 'Belum pilih tarikh');
  const next = h('a', { class: 'btn', href: S.tarikh ? '#/slot' : '#/tarikh', 'aria-disabled': S.tarikh ? null : 'true' }, 'Seterusnya', icon('arrow-right'));
  if (!S.tarikh) next.addEventListener('click', (e) => e.preventDefault());

  clear(app, h('div', { class: 'page' },
    backLink('memo'),
    langkah('tarikh'),
    h('h1', {}, 'Pilih tarikh'),
    h('div', { class: 'card kal' },
      h('div', { class: 'cal-head' },
        h('button', { type: 'button', 'aria-label': 'Bulan sebelum', disabled: idx <= tp.y * 12 + tp.m, onclick: () => { bulan = bulan.m === 1 ? { y: bulan.y - 1, m: 12 } : { y: bulan.y, m: bulan.m - 1 }; viewTarikh(); } }, icon('caret-left')),
        h('h2', { class: 'mb0', 'aria-live': 'polite' }, `${BULAN[bulan.m - 1]} ${bulan.y}`),
        h('button', { type: 'button', 'aria-label': 'Bulan seterusnya', disabled: idx >= maxIdx, onclick: () => { bulan = bulan.m === 12 ? { y: bulan.y + 1, m: 1 } : { y: bulan.y, m: bulan.m + 1 }; viewTarikh(); } }, icon('caret-right'))),
      grid,
      h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'l-pl' }), 'Dipilih'), h('span', {}, h('i', { class: 'l-sp' }), 'Hari special'), h('span', {}, h('i', { class: 'l-tt' }), 'Ditutup'))),
    actionbar(pilihan, next)));
}

// ---------------------------------------------------------------------------------------------
// S-14 Pilih slot
// ---------------------------------------------------------------------------------------------
async function fetchSlots(date, force) {
  const c = slotCache.get(date);
  if (!force && c && Date.now() - c.at < 15000) return c.data;
  const r = await fetch(`/api/public/${encodeURIComponent(slug)}/slots?date=${date}`, { cache: 'no-store' }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  if (!r || !j) return { ok: false, mesej: navigator.onLine === false ? 'Perlukan sambungan internet.' : 'Gagal, cuba lagi.' };
  if (r.ok) slotCache.set(date, { data: j, at: Date.now() });
  return j;
}

function anggaran(data) {
  const per = data ? data.harga_seslot : 0;
  const addon = (C.addons || []).filter((a) => S.addonIds.includes(a.addon_id)).reduce((t, a) => t + toSen(a.harga), 0);
  return (toSen(per) * S.slotIds.length + addon) / 100;
}

async function viewSlot(force) {
  if (!S.tarikh) return go('tarikh');
  const body = h('div', {}, h('div', { class: 'slot-grid' }, Array.from({ length: 9 }, () => h('div', { class: 'skeleton' }))));
  const info = h('div', {});
  const next = h('a', { class: 'btn', href: langkahBilik() ? '#/bilik' : '#/butiran' }, 'Seterusnya', icon('arrow-right'));
  const ringkas = h('div', {}, pilihanRingkas(null));
  clear(app, h('div', { class: 'page' }, backLink('tarikh'), langkah('slot'), h('h1', {}, 'Pilih slot masa'), ringkas, body, actionbar(info, next)));

  const data = await fetchSlots(S.tarikh, force === true);
  if (location.hash !== '#/slot') return;
  if (data.tertutup) {
    C.tertutup = data.tertutup;
    return route();
  }
  if (!data.sesi) {
    clear(body, notice('urgent', data.mesej || 'Gagal, cuba lagi.'), h('button', { class: 'btn secondary', type: 'button', onclick: () => viewSlot(true) }, 'Cuba lagi'));
    return;
  }
  if (data.tutup || data.lampau) {
    clear(body, notice('warning', data.tutup ? `Tarikh ini ditutup${data.tutup.sebab ? ': ' + data.tutup.sebab : '.'}` : 'Tarikh ini sudah lepas.'), backLink('tarikh', 'Pilih tarikh lain'));
    return;
  }
  // Slot yang dipilih tetapi kini penuh dibuang dari pilihan
  const penuh = new Set(data.sesi.flatMap((g) => g.slots.filter((x) => x.penuh).map((x) => x.slot_id)));
  const ada = new Set(data.sesi.flatMap((g) => g.slots.map((x) => x.slot_id)));
  const sebelum = S.slotIds.length;
  S.slotIds = S.slotIds.filter((id) => ada.has(id) && !penuh.has(id));
  if (S.slotIds.length < sebelum) toast('Sebahagian slot pilihan anda sudah diambil.');
  save();

  const upd = () => {
    clear(ringkas, pilihanRingkas(data));
    clear(info, S.slotIds.length ? h('div', {}, `${S.slotIds.length} slot dipilih`, h('b', {}, rm(anggaran(data)))) : h('div', {}, 'Pilih satu atau lebih slot'));
    next.setAttribute('aria-disabled', S.slotIds.length ? 'false' : 'true');
  };
  next.addEventListener('click', (e) => {
    if (!S.slotIds.length) e.preventDefault();
  });
  if (!data.sesi.length) {
    clear(body, notice('info', 'Tiada slot dibuka. Sila hubungi studio.'));
    return;
  }
  clear(body,
    data.jenis_hari === 'special' ? notice('warning', `Hari special: ${rm(data.harga_seslot)} setiap slot.`) : null,
    data.sesi.map((g) => h('div', { class: 'slot-group' },
      h('h3', {}, g.kumpulan),
      h('div', { class: 'slot-grid' }, g.slots.map((x) => {
        const sisa = modBilik() && !x.penuh && senaraiBilik().length > 1 ? h('small', { class: 'sisa' }, `${x.tinggal} bilik`) : null;
        const b = h('button', { type: 'button', disabled: x.penuh, 'aria-pressed': String(S.slotIds.includes(x.slot_id)), 'aria-label': x.label + (x.penuh ? ', penuh' : '') }, x.label, x.penuh ? h('small', {}, 'Penuh') : sisa);
        b.addEventListener('click', () => {
          S.slotIds = S.slotIds.includes(x.slot_id) ? S.slotIds.filter((i) => i !== x.slot_id) : [...S.slotIds, x.slot_id];
          if (S.bilikId && !bilikKosong(data).includes(S.bilikId)) S.bilikId = '';
          b.setAttribute('aria-pressed', String(S.slotIds.includes(x.slot_id)));
          save();
          upd();
        });
        return b;
      })))));
  upd();
}

// ---------------------------------------------------------------------------------------------
// Pilih bilik/tema (Fasa 10, hanya bila studio ada lebih dari satu bilik aktif)
// ---------------------------------------------------------------------------------------------
async function viewBilik(force) {
  if (!S.tarikh) return go('tarikh');
  if (!S.slotIds.length) return go('slot');
  if (!langkahBilik()) return go('butiran');
  const body = h('div', { class: 'bilik-senarai' }, Array.from({ length: 2 }, () => h('div', { class: 'skeleton tinggi' })));
  const ringkas = h('div', {}, pilihanRingkas(null));
  const info = h('div', {});
  const next = h('a', { class: 'btn', href: '#/butiran' }, 'Seterusnya', icon('arrow-right'));
  next.addEventListener('click', (e) => {
    if (!S.bilikId) e.preventDefault();
  });
  clear(app, h('div', { class: 'page' }, backLink('slot'), langkah('bilik'), h('h1', {}, 'Pilih bilik'), ringkas, body, actionbar(info, next)));

  const data = await fetchSlots(S.tarikh, force === true);
  if (location.hash !== '#/bilik') return;
  if (!data.sesi) {
    clear(body, notice('urgent', data.mesej || 'Gagal, cuba lagi.'), h('button', { class: 'btn secondary', type: 'button', onclick: () => viewBilik(true) }, 'Cuba lagi'));
    return;
  }
  const kosong = bilikKosong(data);
  if (S.bilikId && !kosong.includes(S.bilikId)) {
    S.bilikId = '';
    save();
  }
  const upd = () => {
    clear(ringkas, pilihanRingkas(data));
    const b = bilikOf(S.bilikId);
    clear(info, b ? h('div', {}, 'Bilik dipilih', h('b', {}, b.nama)) : h('div', {}, 'Pilih satu bilik'));
    next.setAttribute('aria-disabled', S.bilikId ? 'false' : 'true');
  };
  const render = () => clear(body,
    kosong.length ? null : notice('warning', 'Tiada bilik yang kosong untuk semua slot yang dipilih. Cuba kurangkan atau tukar slot.', backLink('slot', 'Tukar slot')),
    senaraiBilik().map((b) => {
      const ada = kosong.includes(b.bilik_id);
      const dipilih = S.bilikId === b.bilik_id;
      const btn = h('button', { class: 'btn' + (dipilih ? '' : ' secondary'), type: 'button', disabled: !ada, 'aria-pressed': String(dipilih) },
        ada ? (dipilih ? [icon('check'), 'Dipilih'] : 'Pilih bilik ini') : 'Penuh untuk slot ini');
      btn.addEventListener('click', () => pilihIni());
      const n = gambarSenarai(b).length;
      const pilihIni = () => {
        S.bilikId = b.bilik_id;
        save();
        render();
        upd();
      };
      const gambar = n
        ? h('button', { class: 'bilik-kad-zum', type: 'button', 'aria-label': `Lihat ${n} gambar ${b.nama}`, onclick: () => bukaGaleri(b, 0, { pilih: pilihIni, boleh: ada }) },
          gambarBilik(b, 'bilik-kad-gambar'), h('span', { class: 'bil-gambar' }, icon('image'), String(n)))
        : gambarBilik(b, 'bilik-kad-gambar');
      return h('article', { class: 'bilik-kad' + (dipilih ? ' dipilih' : '') + (ada ? '' : ' penuh') },
        gambar,
        h('div', { class: 'bilik-kad-isi' },
          b.tema ? h('span', { class: 'lencana' }, b.tema) : null,
          h('h2', {}, b.nama),
          b.keterangan ? h('p', { class: 'muted small mb0' }, b.keterangan) : null,
          btn));
    }));
  render();
  upd();
}

// ---------------------------------------------------------------------------------------------
// S-15 Butiran dan sahkan
// ---------------------------------------------------------------------------------------------
function loadTurnstile(box) {
  if (window.ANNUR_DEMO) {
    tsToken = 'demo';
    box.textContent = 'Mod demo: pengesahan anti-spam dilangkau.';
    return;
  }
  const render = () => {
    if (!window.turnstile || !box.isConnected) return;
    tsToken = '';
    tsWidget = window.turnstile.render(box, {
      sitekey: CFG.turnstileSiteKey,
      theme: 'light',
      size: 'flexible',
      callback: (t) => { tsToken = t; },
      'expired-callback': () => { tsToken = ''; },
      'error-callback': () => { tsToken = ''; }
    });
  };
  if (window.turnstile) return render();
  if (!document.getElementById('ts-script')) {
    const sc = document.createElement('script');
    sc.id = 'ts-script';
    sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    sc.async = true;
    sc.addEventListener('load', render);
    document.head.append(sc);
  } else document.getElementById('ts-script').addEventListener('load', render);
}

function resetTurnstile() {
  tsToken = window.ANNUR_DEMO ? 'demo' : '';
  try {
    if (window.turnstile && tsWidget !== null) window.turnstile.reset(tsWidget);
  } catch {
    /* abaikan */
  }
}

async function viewButiran() {
  if (!S.tarikh) return go('tarikh');
  if (!S.slotIds.length) return go('slot');
  jejak('mula_tempah', {}, 'sesi');
  const s = C.studio;
  const data = await fetchSlots(S.tarikh);
  if (location.hash !== '#/butiran') return;
  const slotList = data && data.sesi ? data.sesi.flatMap((g) => g.slots).filter((x) => S.slotIds.includes(x.slot_id)) : [];
  if (!slotList.length) return go('slot');
  // Mod bilik: satu bilik sahaja -> pilih automatik; lebih dari satu -> mesti dipilih di langkah bilik
  if (modBilik()) {
    const kosong = bilikKosong(data);
    if (!langkahBilik()) S.bilikId = kosong[0] || '';
    if (!S.bilikId || !kosong.includes(S.bilikId)) {
      S.bilikId = '';
      save();
      if (!langkahBilik()) {
        toast('Slot ini sudah penuh. Sila pilih slot lain.');
        return go('slot');
      }
      return go('bilik');
    }
  } else S.bilikId = '';
  const bilikDipilih = bilikOf(S.bilikId);
  S.addonIds = S.addonIds.filter((id) => (C.addons || []).some((a) => a.addon_id === id));
  const errs = {};
  const jumlahEl = h('span', { class: 'jumlah' });
  const addonEl = h('div', {});
  const updJumlah = () => {
    jumlahEl.textContent = rm(anggaran(data));
    const pilih = (C.addons || []).filter((a) => S.addonIds.includes(a.addon_id));
    clear(addonEl, pilih.length ? h('div', { class: 'baris' }, h('span', {}, 'Add-on'), h('span', {}, pilih.map((a) => a.nama).join(', '))) : null);
  };

  const stepper = (key, label, min, max, hint) => {
    const out = h('output', { 'aria-live': 'polite' }, String(S[key]));
    const minus = h('button', { type: 'button', 'aria-label': 'Kurang ' + label }, icon('minus'));
    const plus = h('button', { type: 'button', 'aria-label': 'Tambah ' + label }, icon('plus'));
    const upd = () => {
      out.textContent = String(S[key]);
      minus.disabled = S[key] <= min;
      plus.disabled = S[key] >= max;
      save();
    };
    minus.addEventListener('click', () => { S[key] = Math.max(min, S[key] - 1); upd(); });
    plus.addEventListener('click', () => { S[key] = Math.min(max, S[key] + 1); upd(); });
    S[key] = Math.max(min, Math.min(max, Number(S[key]) || min));
    upd();
    return h('div', { class: 'stepper' }, h('div', {}, h('b', {}, label), hint ? h('div', { class: 'caption' }, hint) : null), h('div', { class: 'ctl' }, minus, out, plus));
  };

  const field = (key, label, attrs = {}, hint) => {
    const id = 'p-' + key;
    const input = attrs.multiline ? h('textarea', { id, maxlength: attrs.max, 'aria-describedby': id + '-err' }) : h('input', { id, type: attrs.type || 'text', inputmode: attrs.inputmode, autocomplete: attrs.autocomplete, maxlength: attrs.max, 'aria-describedby': id + '-err' });
    input.value = P[key];
    const err = h('div', { class: 'err', id: id + '-err', hidden: true });
    input.addEventListener('input', () => {
      P[key] = input.value;
      err.hidden = true;
      input.removeAttribute('aria-invalid');
    });
    errs[key] = (m) => {
      err.textContent = m;
      err.hidden = !m;
      if (m) input.setAttribute('aria-invalid', 'true');
    };
    return h('div', { class: 'field' }, h('label', { for: id }, label, attrs.optional ? h('span', { class: 'muted' }, ' (pilihan)') : null), input, hint ? h('div', { class: 'hint' }, hint) : null, err);
  };

  const pdpa = h('input', { type: 'checkbox', id: 'p-pdpa', checked: P.pdpa });
  const pdpaErr = h('div', { class: 'err', hidden: true });
  pdpa.addEventListener('change', () => {
    P.pdpa = pdpa.checked;
    pdpaErr.hidden = true;
  });
  errs.pdpa = (m) => {
    pdpaErr.textContent = m;
    pdpaErr.hidden = !m;
  };
  // Soalan tambahan studio: dipapar ikut add-on yang dipilih (validate.soalanBerkenaan)
  const soalan = Array.isArray(C.soalan) ? C.soalan : [];
  const soalanBox = h('div', {});
  const renderSoalan = () => {
    for (const k of Object.keys(errs)) if (k.startsWith('jawapan_')) delete errs[k];
    const aktif = soalan.filter((q) => !q.addon_ids.length || q.addon_ids.some((a) => S.addonIds.includes(a)));
    if (!aktif.length) return clear(soalanBox);
    clear(soalanBox, h('div', { class: 'card' }, h('h2', {}, 'Maklumat tambahan'), aktif.map((q) => {
      const id = 'p-q-' + q.id;
      const max = q.jenis === 'panjang' ? 500 : 200;
      const input = q.jenis === 'panjang' ? h('textarea', { id, maxlength: max, 'aria-describedby': id + '-err' }) : h('input', { id, type: 'text', maxlength: max, 'aria-describedby': id + '-err' });
      input.value = P.jawapan[q.id] || '';
      const err = h('div', { class: 'err', id: id + '-err', hidden: true });
      input.addEventListener('input', () => {
        P.jawapan[q.id] = input.value;
        err.hidden = true;
        input.removeAttribute('aria-invalid');
      });
      errs['jawapan_' + q.id] = (m) => {
        err.textContent = m;
        err.hidden = !m;
        if (m) input.setAttribute('aria-invalid', 'true');
      };
      return h('div', { class: 'field' }, h('label', { for: id }, q.label, q.wajib ? null : h('span', { class: 'muted' }, ' (pilihan)')), input, err);
    })));
  };
  const jawapanAktif = () => {
    const out = {};
    for (const q of soalan) if (!q.addon_ids.length || q.addon_ids.some((a) => S.addonIds.includes(a))) out[q.id] = (P.jawapan[q.id] || '').trim();
    return out;
  };

  const tsBox = h('div', { class: 'ts-wrap' });
  const msg = h('div', {});
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Sahkan Tempahan');

  const form = h('form', { novalidate: true },
    h('div', { class: 'ringkas' },
      h('div', { class: 'baris' }, h('span', {}, 'Tarikh'), h('span', {}, fmtTarikh(S.tarikh))),
      h('div', { class: 'baris' }, h('span', {}, 'Slot'), h('span', {}, slotList.map((x) => x.label).join(', '))),
      bilikDipilih ? h('div', { class: 'baris' }, h('span', {}, 'Bilik'), h('span', {}, bilikDipilih.nama)) : null,
      h('div', { class: 'baris' }, h('span', {}, `${slotList.length} slot x ${rm(data.harga_seslot)}`), h('span', {}, rm(toSen(data.harga_seslot) * slotList.length / 100))),
      addonEl,
      h('hr', {}),
      h('div', { class: 'baris' }, h('span', {}, 'Anggaran jumlah'), jumlahEl)),
    (C.addons || []).length ? h('div', { class: 'card' }, h('h2', {}, 'Add-on'), (C.addons || []).map((a) => {
      const cb = h('input', { type: 'checkbox', checked: S.addonIds.includes(a.addon_id) });
      cb.addEventListener('change', () => {
        S.addonIds = cb.checked ? [...S.addonIds, a.addon_id] : S.addonIds.filter((i) => i !== a.addon_id);
        save();
        updJumlah();
        renderSoalan();
      });
      return h('label', { class: 'addon' }, cb, h('b', {}, a.nama), h('span', { class: 'num' }, '+' + rm(a.harga)));
    })) : null,
    h('div', { class: 'card' }, h('h2', {}, 'Bilangan orang'),
      stepper('dewasa', 'Dewasa', 1, Number(s.maks_dewasa) || 10),
      stepper('kanak', 'Kanak-kanak', 0, 20, s.umur_kanak_percuma ? `Umur ${s.umur_kanak_percuma} tahun ke bawah percuma` : null)),
    h('div', { class: 'card' }, h('h2', {}, 'Maklumat anda'),
      field('nama', 'Nama', { max: 80, autocomplete: 'name' }),
      field('telefon', 'Nombor telefon', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', max: 20 }, 'Diguna untuk semak status bersama Ref ID.'),
      field('emel', 'Emel', { type: 'email', inputmode: 'email', autocomplete: 'email', max: 254 }, 'Untuk salinan tempahan dan Ref ID.'),
      field('catatan', 'Catatan', { multiline: true, max: 200, optional: true })),
    soalanBox,
    h('div', { class: 'card stack' },
      h('label', { class: 'check', for: 'p-pdpa' }, pdpa, h('span', {},
        `Saya bersetuju maklumat saya (nama, telefon, emel, maklumat tambahan dan resit deposit jika dimuat naik) disimpan oleh ${s.nama_studio} untuk menguruskan tempahan ini. Untuk akses atau pembetulan data, hubungi ${s.nama_studio}. ${adaPiksel() ? 'Halaman ini juga menggunakan piksel iklan (tanpa nama, telefon atau emel anda). ' : ''}`,
        h('a', { href: '/privasi', target: '_blank', rel: 'noopener' }, 'Notis privasi'))),
      pdpaErr,
      tsBox),
    msg,
    btn);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    Object.values(errs).forEach((f) => f(''));
    clear(msg);
    let ok = true;
    const nama = P.nama.trim();
    if (!nama) { errs.nama('Sila isi nama.'); ok = false; }
    if (!isValidPhone(normalizePhone(P.telefon))) { errs.telefon('Nombor telefon tidak sah. Contoh: 012-345 6789'); ok = false; }
    if (!P.emel.trim()) { errs.emel('Sila isi emel.'); ok = false; }
    else if (!isEmail(P.emel.trim())) { errs.emel('Format emel tidak sah.'); ok = false; }
    const jawapan = jawapanAktif();
    for (const q of soalan) {
      if (q.wajib && jawapan[q.id] === '' && errs['jawapan_' + q.id]) { errs['jawapan_' + q.id]('Sila isi maklumat ini.'); ok = false; }
    }
    if (!P.pdpa) { errs.pdpa('Sila tanda persetujuan untuk meneruskan.'); ok = false; }
    if (!ok) {
      const f = $('[aria-invalid="true"]', form) || pdpa;
      f.focus();
      return;
    }
    if (!tsToken) {
      clear(msg, notice('warning', 'Sila tunggu pengesahan anti-spam selesai, kemudian tekan sekali lagi.'));
      return;
    }
    setBusy(btn, true, 'Menghantar...');
    const body = {
      nama, telefon: P.telefon, emel: P.emel.trim(), catatan: P.catatan.trim(), tarikh: S.tarikh, slot_ids: S.slotIds, bilik_id: S.bilikId,
      addon_ids: S.addonIds, dewasa: S.dewasa, kanak: S.kanak, jawapan, pdpa: true, turnstile: tsToken
    };
    let r;
    let j;
    try {
      r = await fetch(`/api/public/${encodeURIComponent(slug)}/book`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      j = await r.json();
    } catch {
      setBusy(btn, false);
      resetTurnstile();
      clear(msg, notice('urgent', navigator.onLine === false ? 'Perlukan sambungan internet. Tempahan BELUM dibuat.' : 'Gagal menghantar. Tempahan BELUM dibuat. Cuba lagi.'));
      return;
    }
    if (r.ok && j.ok) {
      hasil = { ...j, nama, telefon: P.telefon, dewasa: S.dewasa, kanak: S.kanak };
      store.set(KEY_REF, j.ref);
      S = { tarikh: '', slotIds: [], bilikId: '', addonIds: [], dewasa: 1, kanak: 0 };
      save();
      slotCache.clear();
      P.catatan = '';
      P.jawapan = {};
      P.pdpa = false;
      go('berjaya');
      return;
    }
    setBusy(btn, false);
    resetTurnstile();
    if (j.kod === 'bilik-diambil' || j.kod === 'bilik-tiada') {
      S.bilikId = '';
      save();
      slotCache.delete(S.tarikh);
      toast(j.mesej || 'Bilik baru diambil orang lain.', 5000);
      go(langkahBilik() ? 'bilik' : 'slot');
      return;
    }
    if (j.kod === 'slot-diambil') {
      S.slotIds = S.slotIds.filter((id) => !(j.slot_ids || []).includes(id));
      save();
      slotCache.delete(S.tarikh);
      toast(j.mesej || 'Slot baru diambil orang lain.', 5000);
      go('slot');
      return;
    }
    if (j.kod === 'tertutup') {
      C.tertutup = j.tertutup || 'tidak-tersedia';
      route();
      return;
    }
    if (j.errors) {
      for (const [k, m] of Object.entries(j.errors)) {
        if (errs[k]) errs[k](m);
        else if (k === 'tarikh' || k === 'slot_ids' || k === 'bilik_id') {
          toast(m, 5000);
          go(k === 'tarikh' ? 'tarikh' : k === 'bilik_id' && langkahBilik() ? 'bilik' : 'slot');
          return;
        }
      }
    }
    clear(msg, notice('urgent', (j.mesej || 'Gagal, cuba lagi.') + ' Tempahan BELUM dibuat.'));
  });

  clear(app, h('div', { class: 'page' }, backLink(langkahBilik() ? 'bilik' : 'slot'), langkah('butiran'), h('h1', {}, 'Butiran tempahan'), form));
  updJumlah();
  renderSoalan();
  loadTurnstile(tsBox);
}

// ---------------------------------------------------------------------------------------------
// S-16 Berjaya
// ---------------------------------------------------------------------------------------------
function viewBerjaya() {
  if (!hasil) return go('status');
  const t = hasil.tempahan;
  const b = hasil.bayaran || {};
  const pax = `${t.dewasa} dewasa${t.kanak ? `, ${t.kanak} kanak-kanak` : ''}`;
  const pesan = [
    C.studio.mesej_wa || 'Salam, saya nak sahkan tempahan.',
    `Ref: ${hasil.ref}`,
    `Nama: ${hasil.nama}`,
    `Tarikh: ${fmtTarikh(t.tarikh)}`,
    `Slot: ${t.slot_label}`,
    t.bilik_nama ? `Bilik: ${t.bilik_nama}` : '',
    `Pax: ${pax}`,
    t.addon ? `Add-on: ${t.addon}` : '',
    t.maklumat_tambahan || '',
    `Jumlah: ${rm(t.jumlah)}`
  ].filter(Boolean).join('\n');
  const wa = waUrl(pesan);
  renderWa(pesan);
  jejak('tempah', { nilai: Number(t.jumlah) }, hasil.ref);
  const tempahan = { ref: hasil.ref, status: t.status, resit: false, resit_bil: 0, tamat_pada: b.tamat_pada || null };
  clear(app, h('div', { class: 'page' },
    h('div', { class: 'success-mark' }, icon('check', 'ic ic-xl')),
    h('h1', { class: 'center' }, 'Tempahan diterima'),
    h('p', { class: 'center muted' }, 'Simpan Ref ID ini. Salinan juga dihantar ke emel anda (jika studio mengaktifkan emel).'),
    h('div', { class: 'ref-box' }, h('div', { class: 'caption' }, 'Ref ID'), h('div', { class: 'ref' }, hasil.ref),
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => copyText(hasil.ref) }, icon('copy'), 'Salin')),
    kadBayaran(tempahan, { ...b, maks_resit: 3 }, hasil.telefon),
    wa ? h('div', { class: 'card stack' },
      h('h2', {}, 'Hubungi studio'),
      h('p', { class: 'mb0' }, 'Hantar maklumat tempahan kepada studio melalui WhatsApp jika ada pertanyaan.'),
      h('a', { class: 'btn wa', href: wa, target: '_blank', rel: 'noopener', onclick: () => jejak('hubungi', {}, 'wa') }, icon('whatsapp-logo'), 'Hantar WhatsApp ke studio')) : null,
    h('div', { class: 'ringkas mt' },
      h('div', { class: 'baris' }, h('span', {}, 'Tarikh'), h('span', {}, fmtTarikh(t.tarikh))),
      h('div', { class: 'baris' }, h('span', {}, 'Slot'), h('span', {}, t.slot_label)),
      t.bilik_nama ? h('div', { class: 'baris' }, h('span', {}, 'Bilik'), h('span', {}, t.bilik_nama)) : null,
      h('div', { class: 'baris' }, h('span', {}, 'Pax'), h('span', {}, pax)),
      t.addon ? h('div', { class: 'baris' }, h('span', {}, 'Add-on'), h('span', {}, t.addon)) : null,
      h('div', { class: 'baris' }, h('span', {}, 'Status'), h('span', {}, STATUS_LABEL[t.status] || t.status)),
      h('hr', {}),
      h('div', { class: 'baris' }, h('span', {}, 'Jumlah'), h('span', { class: 'jumlah' }, rm(t.jumlah)))),
    t.maklumat_tambahan ? h('div', { class: 'card' }, h('h2', {}, 'Maklumat tambahan'), h('p', { class: 'pre mb0' }, t.maklumat_tambahan)) : null,
    h('a', { class: 'btn secondary mt', href: '#/status?ref=' + encodeURIComponent(hasil.ref) }, 'Semak status tempahan'),
    footer()));
}

// Jam tamat dari ISO "2026-12-16T15:30:00+08:00" -> "3:30 PM, 16/12/2026" (waktu Malaysia, server sudah tukar)
function fmtTamat(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
  if (!m) return '';
  const jam = Number(m[4]);
  return `${((jam + 11) % 12) + 1}:${m[5]} ${jam < 12 ? 'AM' : 'PM'}, ${m[3]}/${m[2]}/${m[1]}`;
}

// Kad bayaran deposit: jumlah, akaun bank, QR, arahan, pautan bayar dan muat naik resit.
// tempahan: { ref, status, resit, resit_bil, tamat_pada }. bayaran: paymentInfo + maks_resit.
function kadBayaran(tempahan, bayaran, telefon, onKemaskini) {
  const b = bayaran || {};
  if (!b || tempahan.status !== 'PENDING') return null;
  const ada = Number(b.deposit) > 0 || b.arahan_deposit || b.link_bayaran || b.bank_akaun || b.ada_qr;
  if (!ada) return null;
  const perluResit = Number(b.deposit) > 0 || b.deposit_wajib;
  const kad = h('div', { class: 'card stack bayar' });
  const baris = (label, nilai, salin) => h('div', { class: 'bank-row' },
    h('span', { class: 'caption' }, label),
    h('b', { class: salin ? 'num' : null }, nilai),
    salin ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => copyText(nilai.replace(/\s+/g, '')) }, icon('copy'), 'Salin') : null);
  const qr = b.ada_qr ? h('img', { class: 'qr-img', src: `/api/public/${encodeURIComponent(slug)}/qr`, alt: 'Kod QR pembayaran studio', loading: 'lazy' }) : null;
  const qrBox = qr ? h('div', { class: 'qr-box' }, qr,
    h('a', { class: 'btn ghost small', href: `/api/public/${encodeURIComponent(slug)}/qr`, download: `qr-${slug}.jpg` }, icon('download-simple'), 'Simpan gambar QR')) : null;
  if (qr) qr.addEventListener('error', () => qrBox.remove());

  const resitBox = h('div', { class: 'stack' });
  const renderResit = (t) => {
    if (!perluResit) return clear(resitBox);
    const maks = b.maks_resit || 3;
    const baki = maks - (t.resit_bil || 0);
    const status = t.resit
      ? notice('ok', `Resit diterima (${t.resit_bil}/${maks}). Studio akan menyemak dan mengesahkan deposit anda.`)
      : t.tamat_pada
        ? notice('warning', `Sila bayar deposit dan muat naik resit sebelum ${fmtTamat(t.tamat_pada)}. Jika tidak, tempahan dibatalkan dan slot dilepaskan secara automatik.`)
        : null;
    if (baki <= 0) return clear(resitBox, status, h('p', { class: 'caption mb0' }, 'Had muat naik resit dicapai. Hubungi studio melalui WhatsApp jika perlu.'));
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/*', class: 'sr-only', id: 'resit-' + t.ref });
    const label = h('label', { class: 'btn' + (t.resit ? ' secondary' : ''), for: input.id }, icon('image'), t.resit ? 'Muat naik resit lain' : 'Muat naik resit');
    const out = h('div', { 'aria-live': 'polite' });
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      clear(out, h('p', { class: 'caption mb0' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), ' Memproses gambar...'));
      label.classList.add('disabled');
      const g = await mampatGambar(file);
      if (!g.ok) {
        label.classList.remove('disabled');
        return clear(out, notice('warning', g.mesej));
      }
      clear(out, h('img', { class: 'resit-pratonton', src: g.dataUrl, alt: 'Pratonton resit' }), h('p', { class: 'caption mb0' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), ' Menghantar resit...'));
      let j;
      try {
        const r = await fetch(`/api/public/${encodeURIComponent(slug)}/resit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref: t.ref, telefon, gambar: g.dataUrl }) });
        j = await r.json();
      } catch {
        j = { ok: false, mesej: navigator.onLine === false ? 'Perlukan sambungan internet. Resit BELUM dihantar.' : 'Gagal menghantar resit. Cuba lagi.' };
      }
      label.classList.remove('disabled');
      if (!j.ok) return clear(out, notice('warning', j.mesej || 'Gagal menghantar resit. Cuba lagi.'));
      toast(j.mesej || 'Resit diterima.', 4000);
      jejak('resit', {}, t.ref);
      const baru = { ...t, ...(j.tempahan || {}), resit: true, resit_bil: (j.tempahan && j.tempahan.resit_bil) || (t.resit_bil || 0) + 1 };
      if (onKemaskini) onKemaskini(j);
      renderResit(baru);
    });
    clear(resitBox, status, input, label, out,
      h('p', { class: 'caption mb0' }, 'Ambil gambar skrin resit bank atau e-wallet. Gambar dimampatkan sebelum dihantar.'));
  };
  renderResit(tempahan);

  return clear(kad,
    h('h2', {}, 'Bayaran deposit'),
    Number(b.deposit) > 0 ? h('p', { class: 'mb0' }, 'Jumlah deposit: ', h('b', { class: 'num' }, rm(b.deposit))) : null,
    b.bank_akaun ? h('div', { class: 'bank' },
      b.bank_nama ? baris('Bank', b.bank_nama) : null,
      baris('No. akaun', b.bank_akaun, true),
      b.bank_pemegang ? baris('Nama pemegang', b.bank_pemegang) : null) : null,
    qrBox,
    b.arahan_deposit ? h('p', { class: 'pre mb0' }, b.arahan_deposit) : null,
    b.link_bayaran ? h('a', { class: 'btn secondary', href: b.link_bayaran, target: '_blank', rel: 'noopener' }, icon('money'), 'Bayar deposit') : null,
    resitBox,
    h('p', { class: 'caption mb0' }, 'Tempahan disahkan oleh studio selepas deposit diterima dalam akaun mereka.'));
}

// ---------------------------------------------------------------------------------------------
// S-17 Semak status (+ Lupa Ref ID: telefon + tarikh tempahan)
// ---------------------------------------------------------------------------------------------
function viewStatus() {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const refIn = h('input', { id: 'q-ref', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'AB-XXXXXX', maxlength: 9 });
  refIn.value = (qs.get('ref') || store.get(KEY_REF, '') || '').toUpperCase();
  const telIn = h('input', { id: 'q-tel', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '012-345 6789', maxlength: 20 });
  if (P.telefon) telIn.value = P.telefon;
  const out = h('div', { 'aria-live': 'polite' });
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Semak');
  const form = h('form', { class: 'card stack', novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'q-ref' }, 'Ref ID'), refIn),
    h('div', { class: 'field mb0' }, h('label', { for: 'q-tel' }, 'Nombor telefon yang digunakan semasa tempah'), telIn),
    btn);

  const paparTempahan = (j, telefon) => {
    const t = j.tempahan;
    store.set(KEY_REF, t.ref);
    clear(out, h('div', { class: 'card stack' },
      h('div', { class: 'head-row' }, h('h2', {}, t.ref), h('span', { class: 'badge st-' + t.status }, STATUS_LABEL[t.status] || t.status)),
      h('dl', { class: 'kv' },
        h('dt', {}, 'Tarikh'), h('dd', {}, fmtTarikh(t.tarikh)),
        h('dt', {}, 'Slot'), h('dd', {}, t.slot_label),
        ...(t.bilik_nama ? [h('dt', {}, 'Bilik'), h('dd', {}, t.bilik_nama)] : []),
        h('dt', {}, 'Pax'), h('dd', {}, `${t.dewasa} dewasa${t.kanak ? `, ${t.kanak} kanak-kanak` : ''}`),
        h('dt', {}, 'Jumlah'), h('dd', { class: 'num' }, rm(t.jumlah))),
      t.tamat_tempoh ? notice('urgent', 'Tempoh bayaran deposit sudah tamat, jadi tempahan ini dibatalkan dan slot telah dilepaskan. Sila buat tempahan baharu.') : null,
      t.status === 'PENDING' && !j.bayaran ? h('p', { class: 'caption mb0' }, 'Tempahan akan disahkan oleh studio selepas deposit diterima.') : null),
    kadBayaran(t, j.bayaran, telefon));
  };

  const semak = async (ref, telefon) => {
    setBusy(btn, true, 'Menyemak...');
    let j = null;
    try {
      const r = await fetch(`/api/public/${encodeURIComponent(slug)}/status`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref, telefon }) });
      j = await r.json();
    } catch {
      j = { ok: false, mesej: 'Gagal, cuba lagi.' };
    }
    setBusy(btn, false);
    if (!j.ok) return clear(out, notice('warning', j.mesej || 'Tiada tempahan sepadan.'));
    paparTempahan(j, telefon);
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const ref = refIn.value.trim().toUpperCase();
    const telefon = telIn.value;
    if (!isValidRef(ref) || !isValidPhone(normalizePhone(telefon))) {
      clear(out, notice('warning', 'Masukkan Ref ID (contoh AB-K7M2QP) dan nombor telefon yang betul.'));
      return;
    }
    semak(ref, telefon);
  });

  // Lupa Ref ID
  const cTel = h('input', { id: 'c-tel', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '012-345 6789', maxlength: 20 });
  const cTarikh = h('input', { id: 'c-tarikh', type: 'date' });
  const cOut = h('div', { 'aria-live': 'polite' });
  const cBtn = h('button', { class: 'btn secondary', type: 'submit' }, 'Cari tempahan');
  const cForm = h('form', { class: 'stack', novalidate: true },
    h('p', { class: 'caption mb0' }, 'Masukkan nombor telefon dan tarikh sesi bergambar yang anda tempah.'),
    h('div', { class: 'field' }, h('label', { for: 'c-tel' }, 'Nombor telefon'), cTel),
    h('div', { class: 'field' }, h('label', { for: 'c-tarikh' }, 'Tarikh sesi'), cTarikh),
    cBtn, cOut);
  cForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const telefon = cTel.value;
    const tarikh = cTarikh.value;
    if (!isValidPhone(normalizePhone(telefon)) || !parseDate(tarikh)) {
      clear(cOut, notice('warning', 'Masukkan nombor telefon dan tarikh sesi yang betul.'));
      return;
    }
    setBusy(cBtn, true, 'Mencari...');
    let j;
    try {
      const r = await fetch(`/api/public/${encodeURIComponent(slug)}/cari`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ telefon, tarikh }) });
      j = await r.json();
    } catch {
      j = { ok: false, mesej: 'Gagal, cuba lagi.' };
    }
    setBusy(cBtn, false);
    if (!j.ok) return clear(cOut, notice('warning', j.mesej || 'Tiada tempahan sepadan.'));
    clear(cOut, h('ul', { class: 'cari-senarai' }, j.tempahan.map((t) => h('li', {},
      h('div', {}, h('b', { class: 'num' }, t.ref), h('div', { class: 'caption' }, `${t.slot_label}${t.bilik_nama ? ' · ' + t.bilik_nama : ''} · ${STATUS_LABEL[t.status] || t.status}`)),
      h('button', { class: 'btn ghost small', type: 'button', onclick: () => {
        refIn.value = t.ref;
        telIn.value = telefon;
        lupa.open = false;
        semak(t.ref, telefon);
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } }, 'Semak')))));
  });
  const lupa = h('details', { class: 'card lupa' }, h('summary', {}, 'Lupa Ref ID?'), cForm);

  clear(app, h('div', { class: 'page' }, h('h1', {}, 'Semak status tempahan'), form, lupa, out, footer()));
  if (qs.get('ref') && isValidRef(refIn.value) && isValidPhone(normalizePhone(telIn.value))) semak(refIn.value, telIn.value);
  else if (qs.get('ref')) telIn.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------------------------
// S-21 Tertutup
// ---------------------------------------------------------------------------------------------
function renderTertutup() {
  const s = C.studio || {};
  nav.hidden = true;
  const wa = waUrl('Salam, saya nak bertanya tentang tempahan.');
  clear(app,
    hero(h('h1', {}, s.nama_studio || 'Studio')),
    h('div', { class: 'page' },
      h('div', { class: 'card stack' },
        h('h2', {}, C.tertutup === 'ditutup' ? 'Tempahan ditutup buat masa ini' : 'Tempahan tidak tersedia buat masa ini'),
        h('p', { class: 'muted mb0' }, 'Sila cuba lagi kemudian atau hubungi studio.'),
        wa ? h('a', { class: 'btn wa', href: wa, target: '_blank', rel: 'noopener' }, icon('whatsapp-logo'), 'WhatsApp studio') : null,
        s.maps_url ? h('a', { class: 'btn secondary', href: s.maps_url, target: '_blank', rel: 'noopener' }, icon('map-pin'), 'Lokasi studio') : null),
      footer()));
}

daftarSW();
boot();
