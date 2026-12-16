// S-08 Tetapan studio (F-10). Bahagian: Profil dan Tema, Banner dan Ticker, Waktu dan Lokasi, Harga dan Add-on,
// Slot, Hari Special, Tarikh Tutup, Deposit dan Terma, Buka/Tutup tempahan. Setiap bahagian disimpan berasingan.
import { h, clear, icon, setBusy, toast } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { PRESETS } from '../lib/theme.js';
import { contrastOk, contrastWithWhite, suggestAccessibleColour, MAX_BANNERS, MAX_ADDONS, MAX_SOALAN, MAX_BILIK, MAX_GAMBAR_BILIK, parseSoalan } from '../core/validate.js';
import { mampatGambar } from '../lib/gambar.js';
import { PIKSEL } from '../core/piksel.js';

let S = null; // data tetapan semasa

function field(obj, key, label, o = {}) {
  const id = 't-' + key + '-' + Math.random().toString(36).slice(2, 6);
  const el = o.multiline
    ? h('textarea', { id, maxlength: o.max, rows: o.rows || 4, disabled: o.ro })
    : h('input', { id, type: o.type || 'text', inputmode: o.inputmode, maxlength: o.max, placeholder: o.placeholder, disabled: o.ro, spellcheck: o.type === 'url' ? 'false' : null });
  el.value = obj[key] ?? '';
  el.addEventListener('input', () => {
    obj[key] = el.value;
  });
  const control = o.money ? h('div', { class: 'money' }, el) : el;
  return h('div', { class: 'field' }, h('label', { for: id }, label, o.optional ? h('span', { class: 'muted' }, ' (pilihan)') : null), control, o.hint ? h('div', { class: 'hint' }, o.hint) : null);
}

// Penyunting senarai generik: baris boleh tambah, buang dan susun semula
function listEditor(items, { cols, blank, max, ro, label, reorder = true }) {
  const wrap = h('div', {});
  const render = () => {
    clear(wrap, items.map((it, i) => {
      const line = h('div', { class: 'line' }, cols.map((c) => {
        if (c.type === 'checkbox') {
          const cb = h('input', { type: 'checkbox', checked: it[c.key] !== false, disabled: ro, 'aria-label': `${c.label} ${i + 1}` });
          cb.addEventListener('change', () => {
            it[c.key] = cb.checked;
          });
          return h('label', { class: 'toggle mini' }, cb, c.label);
        }
        const inp = h('input', { type: c.type || 'text', inputmode: c.inputmode, placeholder: c.placeholder, maxlength: c.max, disabled: ro, list: c.list, 'aria-label': `${c.label} ${i + 1}` });
        inp.value = it[c.key] ?? '';
        if (c.width) inp.style.setProperty('max-width', c.width);
        inp.addEventListener('input', () => {
          it[c.key] = inp.value;
        });
        return inp;
      }));
      const tools = h('div', { class: 'tools' },
        it.slot_id ? h('span', { class: 'mini', style: null }, it.slot_id) : null,
        h('span', { class: 'grow' }),
        reorder ? h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Naik', disabled: ro || i === 0, onclick: () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; render(); } }, icon('caret-left')) : null,
        reorder ? h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Turun', disabled: ro || i === items.length - 1, onclick: () => { [items[i + 1], items[i]] = [items[i], items[i + 1]]; render(); } }, icon('caret-right')) : null,
        h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Buang', disabled: ro, onclick: () => { items.splice(i, 1); render(); } }, icon('trash')));
      return h('div', { class: 'rowedit' }, line, tools);
    }),
    !ro && items.length < max ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { items.push(blank()); render(); const ins = wrap.querySelectorAll('.rowedit input'); if (ins.length) ins[ins.length - cols.length].focus(); } }, icon('plus'), label) : null);
  };
  render();
  return wrap;
}

function section(title, ro, body, saveFn, { open = false, hint } = {}) {
  const out = h('div', {});
  const btn = h('button', { class: 'btn', type: 'button', disabled: ro }, 'Simpan');
  btn.addEventListener('click', async () => {
    clear(out);
    setBusy(btn, true, 'Menyimpan...');
    try {
      const err = await saveFn();
      if (err) clear(out, err);
      else toast(title + ': disimpan');
    } finally {
      setBusy(btn, false);
    }
  });
  return h('details', { class: 'sect', open }, h('summary', {}, title, icon('caret-down')), h('div', { class: 'body' }, hint ? h('p', { class: 'muted small' }, hint) : null, ...body, out, saveFn ? btn : null));
}

async function put(ctx, bahagian, data) {
  const r = await api('/api/admin/settings', { method: 'PUT', body: { bahagian, data } });
  if (r.ok) return { ok: true, warnings: r.data.warnings || {} };
  if (r.status === 401 || r.data.kod === 'google-putus') {
    ctx.handleApiError(r);
    return { err: ctx.notice('urgent', r.data.mesej || 'Gagal.') };
  }
  const detail = r.data.errors ? Object.entries(r.data.errors).map(([k, v]) => `${k}: ${v}`).join(' ') : '';
  return { err: ctx.notice('urgent', [r.data.mesej || 'Gagal, cuba lagi.', detail].filter(Boolean).join(' ')) };
}

function toggle(obj, key, label, ro) {
  const cb = h('input', { type: 'checkbox', checked: !!obj[key], disabled: ro });
  cb.addEventListener('change', () => {
    obj[key] = cb.checked;
  });
  return h('label', { class: 'toggle' }, cb, label);
}

// Muat naik / buang gambar QR pembayaran (disimpan dalam Drive pemilik studio)
function qrEditor(ctx, t, ro) {
  const wrap = h('div', { class: 'field' });
  const slug = ctx.me.studio.slug;
  const render = (msg) => {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/*', class: 'sr-only', id: 'qr-fail', disabled: ro });
    const label = h('label', { class: 'btn secondary small' + (ro ? ' disabled' : ''), for: 'qr-fail' }, icon('image'), t.qr_fail ? 'Tukar gambar QR' : 'Muat naik gambar QR');
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      label.classList.add('disabled');
      const g = await mampatGambar(file, { maks: 1000, hadBait: 1200 * 1024, png: file.type === 'image/png' });
      if (!g.ok) return render(ctx.notice('warning', g.mesej));
      const r = await api('/api/admin/qr', { method: 'POST', body: { gambar: g.dataUrl } });
      if (!r.ok) {
        if (r.status === 401 || r.data.kod === 'google-putus') ctx.handleApiError(r);
        return render(ctx.notice('urgent', r.data.mesej || 'Gagal memuat naik QR.'));
      }
      t.qr_fail = 'ada';
      toast('Gambar QR disimpan');
      render();
    });
    const buang = h('button', { class: 'btn ghost small', type: 'button', disabled: ro }, icon('trash'), 'Buang QR');
    buang.addEventListener('click', async () => {
      if (!confirm('Buang gambar QR dari halaman pelanggan?')) return;
      setBusy(buang, true, 'Membuang...');
      const r = await api('/api/admin/qr', { method: 'POST', body: { padam: true } });
      if (!r.ok) return render(ctx.notice('urgent', r.data.mesej || 'Gagal.'));
      t.qr_fail = '';
      toast('Gambar QR dibuang');
      render();
    });
    clear(wrap,
      h('span', { class: 'label' }, 'Gambar QR pembayaran (DuitNow / e-wallet)', h('span', { class: 'muted' }, ' (pilihan)')),
      t.qr_fail ? h('img', { class: 'qr-pratonton', src: `/api/public/${encodeURIComponent(slug)}/qr?v=${Date.now()}`, alt: 'Gambar QR semasa' }) : null,
      h('div', { class: 'row-btn' }, input, label, t.qr_fail ? buang : null),
      h('div', { class: 'hint' }, 'Disimpan dalam Google Drive anda (folder "Annur Booking"). Dipaparkan kepada pelanggan selepas mereka menempah.'),
      msg || null);
  };
  render();
  return wrap;
}

// Penyunting soalan tambahan (cth alamat pos bila pilih add-on frame)
function soalanEditor(list, addons, ro) {
  const wrap = h('div', {});
  const render = () => {
    clear(wrap, list.map((q, i) => {
      const label = h('input', { type: 'text', maxlength: 60, placeholder: 'cth Alamat penghantaran', value: q.label, disabled: ro, 'aria-label': `Soalan ${i + 1}` });
      label.addEventListener('input', () => { q.label = label.value; });
      const jenis = h('select', { disabled: ro, 'aria-label': `Jenis jawapan soalan ${i + 1}` },
        h('option', { value: 'pendek' }, 'Jawapan pendek'), h('option', { value: 'panjang' }, 'Jawapan panjang (cth alamat)'));
      jenis.value = q.jenis;
      jenis.addEventListener('change', () => { q.jenis = jenis.value; });
      const wajib = h('input', { type: 'checkbox', checked: q.wajib, disabled: ro });
      wajib.addEventListener('change', () => { q.wajib = wajib.checked; });
      const addonBox = addons.length ? h('div', { class: 'soalan-addon' },
        h('span', { class: 'caption' }, 'Tanya hanya jika pelanggan pilih (kosong = tanya semua):'),
        addons.map((a) => {
          const cb = h('input', { type: 'checkbox', checked: q.addon_ids.includes(a.addon_id), disabled: ro });
          cb.addEventListener('change', () => {
            q.addon_ids = cb.checked ? [...q.addon_ids, a.addon_id] : q.addon_ids.filter((x) => x !== a.addon_id);
          });
          return h('label', { class: 'toggle mini' }, cb, a.nama || a.addon_id);
        })) : null;
      return h('div', { class: 'rowedit stack' }, label, h('div', { class: 'row-btn' }, jenis, h('label', { class: 'toggle mini' }, wajib, 'Wajib diisi')), addonBox,
        h('div', { class: 'tools' }, h('span', { class: 'grow' }),
          h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Buang soalan', disabled: ro, onclick: () => { list.splice(i, 1); render(); } }, icon('trash'))));
    }),
    !ro && list.length < MAX_SOALAN ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { list.push({ label: '', jenis: 'pendek', wajib: false, addon_ids: [] }); render(); } }, icon('plus'), 'Tambah soalan') : null);
  };
  render();
  return wrap;
}

// Penyunting bilik/tema studio (pilihan). Kosong = studio satu bilik, pelanggan tidak ditanya.
function bilikEditor(list, ro) {
  const wrap = h('div', {});
  const input = (b, key, label, o = {}) => {
    const el = h('input', { type: o.type || 'text', maxlength: o.max, placeholder: o.placeholder, value: b[key] ?? '', disabled: ro, 'aria-label': label, spellcheck: o.type === 'url' ? 'false' : null });
    el.addEventListener('input', () => { b[key] = el.value; });
    return el;
  };
  // Beberapa gambar bagi satu bilik: satu pautan satu baris (disimpan dalam sel yang sama dalam Sheet)
  const gambarInput = (b, i) => {
    const el = h('textarea', { rows: 3, disabled: ro, spellcheck: 'false', 'aria-label': `Gambar bilik ${i + 1}`, placeholder: `Pautan gambar https:// (pilihan)\nSatu baris satu gambar, maksimum ${MAX_GAMBAR_BILIK}` });
    el.value = b.gambar_url ?? '';
    const kira = h('span', { class: 'mini' });
    const upd = () => {
      const n = el.value.split(/\s+/).filter(Boolean).length;
      kira.textContent = n ? `${n} gambar${n > MAX_GAMBAR_BILIK ? ` (maksimum ${MAX_GAMBAR_BILIK})` : ''}. Gambar pertama jadi kulit.` : 'Satu baris satu gambar. Gambar pertama jadi kulit.';
    };
    el.addEventListener('input', () => { b.gambar_url = el.value; upd(); });
    upd();
    return h('div', { class: 'stack' }, el, kira);
  };
  const render = () => {
    clear(wrap, list.map((b, i) => {
      const aktif = h('input', { type: 'checkbox', checked: b.aktif !== false, disabled: ro });
      aktif.addEventListener('change', () => { b.aktif = aktif.checked; });
      return h('div', { class: 'rowedit stack' },
        input(b, 'nama', `Nama bilik ${i + 1}`, { max: 40, placeholder: 'cth Bilik Tradisional' }),
        h('div', { class: 'row-2' },
          input(b, 'tema', `Tema bilik ${i + 1}`, { max: 20, placeholder: 'Tema (cth Klasik)' }),
          h('label', { class: 'toggle mini' }, aktif, 'Aktif')),
        input(b, 'keterangan', `Keterangan bilik ${i + 1}`, { max: 120, placeholder: 'cth Latar songket, muat 10 orang' }),
        gambarInput(b, i),
        h('div', { class: 'tools' },
          b.bilik_id ? h('span', { class: 'mini' }, b.bilik_id) : null,
          h('span', { class: 'grow' }),
          h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Naik', disabled: ro || i === 0, onclick: () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; render(); } }, icon('caret-left')),
          h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Turun', disabled: ro || i === list.length - 1, onclick: () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; render(); } }, icon('caret-right')),
          h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Buang bilik', disabled: ro, onclick: () => { list.splice(i, 1); render(); } }, icon('trash'))));
    }),
    !ro && list.length < MAX_BILIK ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { list.push({ nama: '', tema: '', keterangan: '', gambar_url: '', aktif: true }); render(); } }, icon('plus'), 'Tambah bilik') : null);
  };
  render();
  return wrap;
}

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? '']));

export async function viewTetapan(el, ctx) {
  clear(el, h('h1', {}, 'Tetapan'), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton mt' }));
  const r = await api('/api/admin/settings');
  if (!r.ok) {
    clear(el, h('h1', {}, 'Tetapan'));
    ctx.handleApiError(r, el);
    return;
  }
  S = r.data;
  const ro = ctx.ro || !S.bolehUbah;
  const t = { ...S.tetapan };
  // Nilai "ikut lalai" dipaparkan kosong supaya kekal mengikut medan asal bila disimpan
  if (t.harga_special === t.harga_normal) t.harga_special = '';
  if (t.tajuk_hero === t.nama_studio) t.tajuk_hero = '';
  const tSave = (keys) => async () => {
    const res = await put(ctx, 'tetapan', pick(t, keys));
    if (res.err) return res.err;
    if (res.warnings && res.warnings.warna_utama) toast(res.warnings.warna_utama.mesej, 5000);
    return null;
  };

  // Profil dan tema: warna dengan amaran kontras (DBD B3)
  const contrastBox = h('div', {});
  const swatches = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Warna preset' });
  const updWarna = () => {
    for (const b of swatches.querySelectorAll('.swatch')) b.setAttribute('aria-pressed', String(b.dataset.hex === t.warna_utama));
    const hex = t.warna_utama;
    clear(contrastBox, contrastOk(hex) ? null : ctx.notice('warning', `Teks putih pada warna ini sukar dibaca (kontras ${contrastWithWhite(hex).toFixed(1)}:1).`,
      h('button', { class: 'btn secondary small', type: 'button', disabled: ro, onclick: () => { t.warna_utama = suggestAccessibleColour(hex); picker.value = t.warna_utama; updWarna(); } }, 'Guna ', suggestAccessibleColour(hex))));
  };
  const picker = h('input', { type: 'color', value: t.warna_utama, 'aria-label': 'Warna sendiri', disabled: ro });
  picker.addEventListener('input', () => { t.warna_utama = picker.value.toUpperCase(); updWarna(); });
  for (const p of PRESETS) {
    const b = h('button', { class: 'swatch', type: 'button', title: p.nama, 'aria-label': p.nama, dataset: { hex: p.hex }, disabled: ro });
    b.style.setProperty('background', p.hex);
    b.addEventListener('click', () => { t.warna_utama = p.hex; picker.value = p.hex; updWarna(); });
    swatches.append(b);
  }
  swatches.append(picker);
  updWarna();

  const banners = S.banners.map((b) => ({ url: b.url, aktif: b.aktif }));
  const addons = S.addons.map((a) => ({ addon_id: a.addon_id, nama: a.nama, harga: a.harga, aktif: a.aktif }));
  const slots = S.slots.map((s) => ({ slot_id: s.slot_id, label: s.label, kumpulan: s.kumpulan, kapasiti: s.kapasiti, aktif: s.aktif }));
  const special = S.hari_special.map((x) => ({ tarikh: x.tarikh, label: x.label }));
  const tutup = S.tarikh_tutup.map((x) => ({ tarikh: x.tarikh, sebab: x.sebab }));
  const soalan = parseSoalan(t.soalan_tambahan);
  const bilik = (S.bilik || []).map((b) => ({ bilik_id: b.bilik_id, nama: b.nama, tema: b.tema, keterangan: b.keterangan, gambar_url: b.gambar_url, aktif: b.aktif }));
  let bilikBox = bilikEditor(bilik, ro);

  const aktif = h('input', { type: 'checkbox', checked: !!t.tempahan_aktif, disabled: ro });
  aktif.addEventListener('change', async () => {
    const buka = aktif.checked;
    if (!confirm(buka ? 'Buka tempahan untuk pelanggan?' : 'Tutup tempahan? Pelanggan akan nampak "Tempahan ditutup buat masa ini".')) {
      aktif.checked = !buka;
      return;
    }
    aktif.disabled = true;
    const res = await put(ctx, 'tetapan', { tempahan_aktif: buka });
    aktif.disabled = false;
    if (res.err) {
      aktif.checked = !buka;
      toast('Gagal. Cuba lagi.');
    } else toast(buka ? 'Tempahan dibuka' : 'Tempahan ditutup');
  });

  const datalist = h('datalist', { id: 'kumpulan-list' }, ['Pagi', 'Petang', 'Malam'].map((k) => h('option', { value: k })));
  const listSave = (bahagian, data) => async () => (await put(ctx, bahagian, data)).err || null;

  clear(el,
    h('h1', {}, 'Tetapan'),
    ro ? ctx.notice('warning', 'Tetapan dalam mod baca sahaja kerana langganan tamat.') : h('p', { class: 'muted small' }, 'Perubahan dipaparkan di halaman tempahan awam sebaik sahaja disimpan.'),
    datalist,
    h('div', { class: 'card stack' },
      h('label', { class: 'toggle' }, aktif, 'Terima tempahan baharu'),
      h('p', { class: 'caption mb0' }, 'Matikan untuk menutup tempahan sementara (contohnya bila slot sudah penuh untuk musim ini).')),
    section('Profil dan tema', ro, [
      field(t, 'nama_studio', 'Nama studio', { max: 60, ro }),
      field(t, 'tajuk_hero', 'Tajuk utama halaman', { max: 80, ro, optional: true, hint: 'Kosongkan untuk guna nama studio.' }),
      field(t, 'subtajuk_hero', 'Ayat pendek di bawah tajuk', { max: 140, ro, optional: true }),
      field(t, 'logo_url', 'Pautan logo', { type: 'url', ro, optional: true, hint: 'Pautan imej https. Pautan Google Drive (dikongsi "Sesiapa yang mempunyai pautan") ditukar secara automatik.' }),
      field(t, 'gambar_header', 'Pautan gambar header (banner atas)', { type: 'url', ro, optional: true, hint: 'Gambar landskap, cth 1600 x 600 piksel. Teks tajuk dipaparkan di atas gambar dengan lapisan gelap.' }),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Warna utama'), swatches, contrastBox)
    ], tSave(['nama_studio', 'tajuk_hero', 'subtajuk_hero', 'logo_url', 'gambar_header', 'warna_utama']), { open: true }),
    section('Banner dan ticker', ro, [
      field(t, 'ticker', 'Teks bergerak (ticker)', { max: 200, ro, optional: true }),
      h('span', { class: 'label' }, `Banner (maksimum ${MAX_BANNERS} aktif)`),
      listEditor(banners, { cols: [{ key: 'url', type: 'url', placeholder: 'https://...', label: 'Pautan banner' }, { key: 'aktif', type: 'checkbox', label: 'Aktif' }], blank: () => ({ url: '', aktif: true }), max: 12, ro, label: 'Tambah banner' })
    ], async () => {
      const a = await put(ctx, 'tetapan', pick(t, ['ticker']));
      if (a.err) return a.err;
      return (await put(ctx, 'banners', banners.filter((b) => (b.url || '').trim()))).err || null;
    }),
    section('Waktu dan lokasi', ro, [
      field(t, 'whatsapp', 'Nombor WhatsApp studio', { type: 'tel', inputmode: 'tel', ro }),
      field(t, 'alamat', 'Alamat', { multiline: true, max: 300, ro, rows: 3, optional: true }),
      field(t, 'maps_url', 'Pautan Google Maps', { type: 'url', ro, optional: true }),
      field(t, 'waktu_pagi', 'Waktu pagi', { max: 40, ro }),
      field(t, 'waktu_petang', 'Waktu petang', { max: 40, ro }),
      field(t, 'waktu_malam', 'Waktu malam', { max: 40, ro })
    ], tSave(['whatsapp', 'alamat', 'maps_url', 'waktu_pagi', 'waktu_petang', 'waktu_malam'])),
    section('Harga dan add-on', ro, [
      field(t, 'harga_normal', 'Harga satu slot (hari biasa)', { money: true, inputmode: 'decimal', ro }),
      field(t, 'harga_special', 'Harga satu slot (hari special)', { money: true, inputmode: 'decimal', ro, optional: true, hint: 'Kosongkan untuk ikut harga hari biasa.' }),
      h('span', { class: 'label' }, `Add-on (maksimum ${MAX_ADDONS})`),
      listEditor(addons, { cols: [{ key: 'nama', placeholder: 'Nama', label: 'Nama add-on', max: 60 }, { key: 'harga', inputmode: 'decimal', placeholder: 'RM', label: 'Harga', width: '90px' }, { key: 'aktif', type: 'checkbox', label: 'Aktif' }], blank: () => ({ nama: '', harga: '', aktif: true }), max: MAX_ADDONS, ro, label: 'Tambah add-on' })
    ], async () => {
      const a = await put(ctx, 'tetapan', pick(t, ['harga_normal', 'harga_special']));
      if (a.err) return a.err;
      return (await put(ctx, 'addons', addons.filter((x) => (x.nama || '').trim()))).err || null;
    }),
    section('Slot', ro, [
      listEditor(slots, {
        cols: [{ key: 'label', placeholder: '09:00 AM', label: 'Masa', max: 20 }, { key: 'kumpulan', placeholder: 'Sesi', label: 'Sesi', list: 'kumpulan-list', max: 20 }, { key: 'kapasiti', type: 'number', inputmode: 'numeric', label: 'Kapasiti', width: '64px' }, { key: 'aktif', type: 'checkbox', label: 'Aktif' }],
        blank: () => ({ label: '', kumpulan: slots.length ? slots[slots.length - 1].kumpulan : 'Pagi', kapasiti: 1, aktif: true }), max: 80, ro, label: 'Tambah slot'
      })
    ], listSave('slots', slots), { hint: 'Kapasiti = bilangan tempahan dibenarkan serentak untuk satu slot. Slot yang sudah ada tempahan tidak boleh dibuang: nyahaktifkan sahaja.' }),
    section('Bilik / tema studio', ro, [
      bilikBox
    ], async () => {
      const res = await put(ctx, 'bilik', bilik.filter((b) => (b.nama || '').trim()));
      if (res.err) return res.err;
      // Ambil ID yang diberi server supaya simpanan seterusnya tidak mencipta bilik berganda
      const g = await api('/api/admin/settings');
      if (g.ok) bilik.splice(0, bilik.length, ...(g.data.bilik || []).map((x) => ({ bilik_id: x.bilik_id, nama: x.nama, tema: x.tema, keterangan: x.keterangan, gambar_url: x.gambar_url, aktif: x.aktif })));
      bilikBox.replaceWith(bilikBox = bilikEditor(bilik, ro));
      return null;
    }, {
      hint: `Pilihan. Isi hanya jika studio anda ada lebih dari satu bilik atau set tema (maksimum ${MAX_BILIK}). Bila ada bilik aktif, pelanggan pilih bilik selepas memilih slot, dan setiap bilik menerima satu tempahan bagi setiap slot (kapasiti slot tidak digunakan). Kosongkan senarai untuk kembali kepada cara biasa. Bilik yang sudah ada tempahan tidak boleh dibuang: nyahaktifkan sahaja.`
    }),
    section('Hari special', ro, [
      listEditor(special, { cols: [{ key: 'tarikh', type: 'date', label: 'Tarikh' }, { key: 'label', placeholder: 'cth Hari Raya', label: 'Label', max: 40 }], blank: () => ({ tarikh: '', label: '' }), max: 120, ro, label: 'Tambah tarikh', reorder: false })
    ], listSave('hari_special', special), { hint: 'Tarikh ini guna harga hari special dan ditanda kuning pada kalendar.' }),
    section('Tarikh tutup', ro, [
      listEditor(tutup, { cols: [{ key: 'tarikh', type: 'date', label: 'Tarikh' }, { key: 'sebab', placeholder: 'Sebab (dipaparkan kepada pelanggan)', label: 'Sebab', max: 100 }], blank: () => ({ tarikh: '', sebab: '' }), max: 120, ro, label: 'Tambah tarikh', reorder: false })
    ], listSave('tarikh_tutup', tutup), { hint: 'Pelanggan tidak boleh memilih tarikh ini.' }),
    section('Bayaran dan deposit', ro, [
      field(t, 'deposit', 'Jumlah deposit', { money: true, inputmode: 'decimal', ro, hint: 'Sistem tidak mengutip bayaran. Pelanggan bayar terus ke akaun anda.' }),
      toggle(t, 'deposit_wajib', 'Deposit wajib dengan resit', ro),
      h('p', { class: 'caption' }, 'Bila dihidupkan, pelanggan mesti muat naik resit. Tempahan tanpa resit dibatalkan automatik selepas tempoh di bawah dan slot dibuka semula. Resit masuk Google Drive anda; semak akaun bank sebelum sahkan kerana resit boleh dipalsukan.'),
      field(t, 'tempoh_bayar_minit', 'Tempoh bayar (minit)', { type: 'number', inputmode: 'numeric', ro, hint: 'Lalai 60 minit (1 jam). Minimum 15, maksimum 1440 (24 jam).' }),
      field(t, 'bank_nama', 'Nama bank', { max: 60, ro, optional: true, placeholder: 'cth Maybank' }),
      field(t, 'bank_akaun', 'Nombor akaun', { max: 40, ro, optional: true, inputmode: 'numeric' }),
      field(t, 'bank_pemegang', 'Nama pemegang akaun', { max: 80, ro, optional: true }),
      qrEditor(ctx, t, ro),
      field(t, 'arahan_deposit', 'Arahan tambahan', { multiline: true, max: 500, ro, optional: true, hint: 'Contoh: "Tulis Ref ID dalam rujukan bayaran." Dipaparkan selepas pelanggan menempah sahaja.' }),
      field(t, 'link_bayaran', 'Pautan bayaran', { type: 'url', ro, optional: true })
    ], tSave(['deposit', 'deposit_wajib', 'tempoh_bayar_minit', 'bank_nama', 'bank_akaun', 'bank_pemegang', 'arahan_deposit', 'link_bayaran'])),
    section('Soalan tambahan', ro, [
      soalanEditor(soalan, S.addons, ro)
    ], async () => (await put(ctx, 'tetapan', { soalan_tambahan: soalan.filter((q) => (q.label || '').trim()) })).err || null,
    { hint: `Maksimum ${MAX_SOALAN} soalan. Jawapan disimpan dalam lajur maklumat_tambahan di Sheet dan dipaparkan dalam senarai tempahan.` }),
    section('Piksel iklan', ro, [
      field(t, 'piksel_fb', PIKSEL.piksel_fb.nama, { ro, optional: true, inputmode: 'numeric', placeholder: PIKSEL.piksel_fb.contoh, max: 25, hint: 'Meta Events Manager > Data sources > pilih pixel > salin "Pixel ID" (nombor sahaja).' }),
      field(t, 'piksel_tiktok', PIKSEL.piksel_tiktok.nama, { ro, optional: true, placeholder: PIKSEL.piksel_tiktok.contoh, max: 35, hint: 'TikTok Ads Manager > Tools > Events > Web events > pilih pixel > salin Pixel ID.' }),
      field(t, 'piksel_ga4', PIKSEL.piksel_ga4.nama, { ro, optional: true, placeholder: PIKSEL.piksel_ga4.contoh, max: 25, hint: 'Google Analytics > Admin > Data streams > pilih stream web > salin Measurement ID (bermula G-).' })
    ], tSave(['piksel_fb', 'piksel_tiktok', 'piksel_ga4']), {
      hint: 'Isi ID sahaja, bukan kod. Acara dihantar: PageView, lihat kalendar (ViewContent), isi butiran (InitiateCheckout), tempahan berjaya (Lead / PlaceAnOrder / generate_lead, dengan nilai RM), muat naik resit (AddPaymentInfo) dan tekan WhatsApp (Contact). Nama, telefon dan emel pelanggan TIDAK dihantar. Kosongkan untuk matikan.'
    }),
    section('Terma dan mesej', ro, [
      field(t, 'terma', 'Terma (satu baris satu terma)', { multiline: true, max: 2000, ro, rows: 5 }),
      field(t, 'faedah', 'Apa pelanggan dapat (satu baris satu perkara)', { multiline: true, max: 2000, ro, rows: 4, optional: true }),
      field(t, 'mesej_wa', 'Pembuka mesej WhatsApp pelanggan', { max: 300, ro }),
      h('div', { class: 'row-2' }, field(t, 'tempoh_sesi_minit', 'Minit setiap sesi', { type: 'number', inputmode: 'numeric', ro }), field(t, 'maks_dewasa', 'Maksimum dewasa', { type: 'number', inputmode: 'numeric', ro })),
      field(t, 'umur_kanak_percuma', 'Umur kanak-kanak percuma (tahun ke bawah)', { type: 'number', inputmode: 'numeric', ro })
    ], tSave(['terma', 'faedah', 'mesej_wa', 'tempoh_sesi_minit', 'maks_dewasa', 'umur_kanak_percuma'])),
    h('a', { class: 'btn secondary mt', href: ctx.me.studio.url, target: '_blank', rel: 'noopener' }, icon('eye'), 'Lihat halaman awam'));
}
