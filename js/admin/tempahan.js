// S-05 Tempahan harian, S-06 Senarai penuh, S-07 Edit tempahan. AFD A3 "Pemilik uruskan tempahan harian".
import { h, clear, icon, setBusy, toast, openModal, $ } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { getSession } from '../lib/store.js';
import { formatRM } from '../core/pricing.js';
import { addDays } from '../core/dates.js';

const STATUS = ['PENDING', 'DEPOSIT', 'SELESAI', 'CANCEL'];
const STATUS_LABEL = { PENDING: 'Pending', DEPOSIT: 'Deposit', SELESAI: 'Selesai', CANCEL: 'Cancel' };
const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
const todayMY = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const dayName = (d) => HARI[new Date(d + 'T00:00:00Z').getUTCDay()];
const waLink = (tel) => `https://wa.me/${String(tel || '').replace(/[^0-9]/g, '')}`;
const pax = (b) => `${b.dewasa || 0} dewasa${b.kanak ? `, ${b.kanak} kanak-kanak` : ''}`;

const adaResit = (b) => b.status === 'PENDING' && !!(b.resit_pada || /^https:\/\//.test(String(b.resit_url || '')));
const padan = (b, f) => !f || (f === 'SEMAK' ? adaResit(b) : b.status === f);

function pautanResit(b) {
  if (!/^https:\/\//.test(String(b.resit_url || ''))) return null;
  return h('a', { class: 'btn ghost small', href: b.resit_url, target: '_blank', rel: 'noopener noreferrer' }, icon('image'), 'Lihat resit' + (b.resit_bil > 1 ? ` (${b.resit_bil})` : ''));
}

// Sahkan deposit selepas pemilik menyemak duit sudah masuk akaun (resit boleh dipalsukan)
function butangSahkan(ctx, b, after) {
  if (!adaResit(b)) return null;
  const btn = h('button', { class: 'btn small', type: 'button', disabled: ctx.ro }, icon('check'), 'Sahkan deposit');
  btn.addEventListener('click', async () => {
    if (!confirm(`Sahkan deposit ${b.ref}?\n\nPastikan duit sudah masuk akaun bank anda. Resit boleh dipalsukan.`)) return;
    setBusy(btn, true, 'Menyimpan...');
    const r = await api('/api/admin/bookings/' + b.ref, { method: 'PATCH', body: { status: 'DEPOSIT' } });
    setBusy(btn, false);
    if (!r.ok) return ctx.handleApiError(r);
    b.status = 'DEPOSIT';
    toast(`Deposit ${b.ref} disahkan` + (r.data.emel ? '. Emel dihantar kepada pelanggan.' : ''));
    if (after) after();
  });
  return btn;
}

let tarikh = null;
let filter = '';

function segmen(aktif) {
  return h('div', { class: 'seg', role: 'tablist' },
    h('a', { href: '#/tempahan', 'aria-current': aktif === 'harian' ? 'page' : null }, 'Harian'),
    h('a', { href: '#/senarai', 'aria-current': aktif === 'senarai' ? 'page' : null }, 'Senarai penuh'));
}

function badge(st) {
  return h('span', { class: 'badge st-' + st }, STATUS_LABEL[st] || st);
}

// Tukar status melalui dropdown. CANCEL melepaskan slot serta-merta; dari CANCEL hanya jika slot masih kosong.
async function tukarStatus(ctx, b, sel, after) {
  const asal = b.status;
  const baru = sel.value;
  if (baru === asal) return;
  if (baru === 'CANCEL' && !confirm(`Batalkan tempahan ${b.ref}? Slot akan dilepaskan untuk orang lain. Rekod asal kekal dalam Sheet.`)) {
    sel.value = asal;
    return;
  }
  sel.disabled = true;
  const r = await api('/api/admin/bookings/' + b.ref, { method: 'PATCH', body: { status: baru } });
  sel.disabled = false;
  if (!r.ok) {
    sel.value = asal;
    ctx.handleApiError(r);
    return;
  }
  b.status = baru;
  toast(`Status ${b.ref}: ${STATUS_LABEL[baru]}`);
  if (after) after();
}

function statusSelect(ctx, b, after) {
  const sel = h('select', { 'aria-label': 'Status ' + b.ref, disabled: ctx.ro }, STATUS.map((s) => h('option', { value: s, selected: s === b.status }, STATUS_LABEL[s])));
  sel.addEventListener('change', () => tukarStatus(ctx, b, sel, after));
  return sel;
}

// ---------------------------------------------------------------------------------------------
// S-05 Harian
// ---------------------------------------------------------------------------------------------
export function viewTempahan(el, ctx) {
  if (!tarikh) tarikh = todayMY();
  const list = h('div', { 'aria-live': 'polite' });
  const summary = h('div', { class: 'summary' });
  const dateIn = h('input', { type: 'date', value: tarikh, 'aria-label': 'Tarikh' });
  const setTarikh = (t) => {
    tarikh = t;
    dateIn.value = t;
    load();
  };
  dateIn.addEventListener('change', () => dateIn.value && setTarikh(dateIn.value));
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Tapis status' });
  let data = null;

  const renderChips = () =>
    clear(chips, ['', 'SEMAK', ...STATUS].map((s) => h('button', {
      type: 'button', 'aria-pressed': String(filter === s),
      onclick: () => {
        filter = s;
        renderChips();
        renderList();
      }
    }, s === 'SEMAK' ? `Perlu semak (${data ? data.tempahan.filter(adaResit).length : 0})` : s ? STATUS_LABEL[s] : 'Semua')));

  const renderList = () => {
    if (!data) return;
    renderChips();
    const rows = data.tempahan.filter((b) => padan(b, filter));
    const r = data.ringkasan;
    clear(summary, h('span', {}, h('b', {}, String(r.bil)), ' tempahan'), '·', h('span', {}, h('b', {}, String(r.pax)), ' pax'), '·', h('span', {}, h('b', {}, formatRM(r.jumlah))), h('span', { class: 'mini' }, '(tidak termasuk Cancel)'));
    if (!rows.length) {
      clear(list, h('div', { class: 'card flat center muted' }, data.tempahan.length ? 'Tiada tempahan dengan status ini.' : 'Tiada tempahan pada tarikh ini.'));
      return;
    }
    clear(list, rows.map((b) => h('div', { class: 'bk' + (b.status === 'CANCEL' ? ' cancel' : '') },
      h('div', { class: 'top' }, h('span', { class: 'slot' }, b.slot_label, b.bilik_nama ? h('span', { class: 'bilik-tag' }, b.bilik_nama) : null), badge(b.status)),
      h('div', { class: 'nama' }, b.nama),
      h('div', { class: 'meta' },
        h('a', { class: 'tel', href: 'tel:+' + b.telefon }, '+' + b.telefon), ' · ',
        h('a', { href: waLink(b.telefon), target: '_blank', rel: 'noopener' }, 'WhatsApp')),
      h('div', { class: 'meta' }, pax(b), b.addon ? ' · ' + b.addon : '', ' · ', h('b', {}, formatRM(b.jumlah))),
      b.catatan ? h('div', { class: 'meta' }, 'Catatan: ', b.catatan) : null,
      b.maklumat_tambahan ? h('div', { class: 'meta maklumat-tambahan' }, b.maklumat_tambahan) : null,
      adaResit(b) ? h('div', { class: 'meta' }, h('b', {}, 'Resit dimuat naik: semak akaun bank sebelum sahkan.')) : null,
      h('div', { class: 'meta mini' }, b.ref),
      h('div', { class: 'acts' }, statusSelect(ctx, b, () => load(true)), butangSahkan(ctx, b, () => load(true)), pautanResit(b),
        h('button', { class: 'btn secondary small', type: 'button', disabled: ctx.ro, onclick: () => editModal(ctx, b, data.slots, () => load(true)) }, icon('pencil-simple'), 'Edit')))));
  };

  async function load(senyap) {
    if (!senyap) clear(list, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton mt' }));
    clear(summary);
    const r = await api('/api/admin/bookings?date=' + tarikh);
    if (!r.ok) {
      clear(list);
      ctx.handleApiError(r, list);
      return;
    }
    data = r.data;
    renderList();
  }

  clear(el,
    h('h1', {}, 'Tempahan'),
    segmen('harian'),
    h('div', { class: 'datebar' },
      h('button', { class: 'btn secondary', type: 'button', 'aria-label': 'Hari sebelum', onclick: () => setTarikh(addDays(tarikh, -1)) }, icon('caret-left')),
      dateIn,
      h('button', { class: 'btn secondary', type: 'button', 'aria-label': 'Hari seterusnya', onclick: () => setTarikh(addDays(tarikh, 1)) }, icon('caret-right'))),
    h('div', { class: 'head-row mt' }, h('span', { class: 'muted small' }, dayName(tarikh)), h('button', { class: 'btn ghost small', type: 'button', onclick: () => setTarikh(todayMY()) }, 'Hari ini')),
    chips,
    summary,
    list);
  renderChips();
  load();
}

// ---------------------------------------------------------------------------------------------
// S-06 Senarai penuh + export CSV
// ---------------------------------------------------------------------------------------------
export function viewSenarai(el, ctx) {
  const q = h('input', { type: 'text', placeholder: 'Cari nama, telefon atau Ref', 'aria-label': 'Carian', autocomplete: 'off' });
  const st = h('select', { 'aria-label': 'Status' }, h('option', { value: '' }, 'Semua status'), h('option', { value: 'SEMAK' }, 'Perlu semak (ada resit)'), STATUS.map((s) => h('option', { value: s }, STATUS_LABEL[s])));
  const out = h('div', {});
  const info = h('div', { class: 'summary' });
  const csvBtn = h('button', { class: 'btn secondary', type: 'button' }, icon('download-simple'), 'Muat turun CSV');
  let slots = [];
  let timer;

  csvBtn.addEventListener('click', async () => {
    setBusy(csvBtn, true, 'Menyediakan...');
    try {
      const res = await fetch('/api/admin/export.csv', { headers: { authorization: 'Bearer ' + getSession(), 'x-requested-with': 'XMLHttpRequest' } });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const m = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '');
      const a = h('a', { href: URL.createObjectURL(blob), download: m ? m[1] : 'tempahan.csv' });
      document.body.append(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1000);
    } catch {
      toast('Gagal memuat turun. Cuba lagi.');
    }
    setBusy(csvBtn, false);
  });

  async function load() {
    clear(out, h('div', { class: 'skeleton' }));
    const p = new URLSearchParams();
    if (q.value.trim()) p.set('q', q.value.trim());
    if (st.value) p.set('status', st.value === 'SEMAK' ? 'PENDING' : st.value);
    const r = await api('/api/admin/bookings?' + p.toString());
    if (!r.ok) {
      clear(out);
      ctx.handleApiError(r, out);
      return;
    }
    slots = r.data.slots;
    const rows = r.data.tempahan.filter((b) => padan(b, st.value));
    clear(info, h('span', {}, h('b', {}, String(rows.length)), ' rekod'));
    if (!rows.length) {
      clear(out, h('div', { class: 'card flat center muted' }, 'Tiada tempahan.'));
      return;
    }
    clear(out, h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, ['Ref', 'Tarikh', 'Nama', 'Pax', 'Telefon', 'Slot', 'Harga', 'Status', 'Resit', 'Tindakan'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rows.map((b) => h('tr', {},
        h('td', {}, b.ref),
        h('td', {}, ctx.fmtDate(b.tarikh)),
        h('td', {}, b.nama),
        h('td', {}, pax(b)),
        h('td', {}, h('a', { href: waLink(b.telefon), target: '_blank', rel: 'noopener' }, '+' + b.telefon)),
        h('td', {}, b.slot_label, b.bilik_nama ? h('div', { class: 'mini' }, b.bilik_nama) : null),
        h('td', { class: 'num' }, formatRM(b.jumlah)),
        h('td', {}, statusSelect(ctx, b, load)),
        h('td', {}, pautanResit(b), butangSahkan(ctx, b, load)),
        h('td', {}, h('button', { class: 'btn ghost small', type: 'button', disabled: ctx.ro, onclick: () => editModal(ctx, b, slots, load) }, icon('pencil-simple'), 'Edit'))))))));
  }
  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(load, 350);
  });
  st.addEventListener('change', load);
  clear(el, h('h1', {}, 'Tempahan'), segmen('senarai'), h('div', { class: 'stack' }, q, st, csvBtn), info, out,
    h('p', { class: 'caption mt' }, 'Fail CSV dibuka terus dalam Excel. Data juga sentiasa ada dalam Google Sheet anda.'));
  load();
}

// ---------------------------------------------------------------------------------------------
// S-07 Edit tempahan (semak kekosongan melalui kunci server)
// ---------------------------------------------------------------------------------------------
function editModal(ctx, b, _slots, after) {
  const asal = { ...b, slot_ids: String(b.slot_ids).split(',').map((x) => x.trim()).filter(Boolean) };
  const f = { ...asal };
  const out = h('div', {});
  const grid = h('div', { class: 'slot-grid' });
  const bilikBox = h('div', {});
  let dataSlot = null;
  // Bilik (jika studio ada bilik): pilihan ditanda "penuh" jika tidak kosong untuk semua slot dipilih
  const renderBilik = () => {
    const senarai = (dataSlot && dataSlot.bilik) || [];
    if (!senarai.length && !f.bilik_id) return clear(bilikBox);
    const pilih = dataSlot ? dataSlot.slots.filter((s) => f.slot_ids.includes(s.slot_id)) : [];
    const kosong = (id) => pilih.length > 0 && pilih.every((s) => !s.bilik || s.bilik.includes(id));
    const sel = h('select', { id: 'e-bilik' },
      h('option', { value: '' }, '(tiada bilik)'),
      senarai.filter((x) => x.aktif || x.bilik_id === f.bilik_id).map((x) => h('option', { value: x.bilik_id, selected: x.bilik_id === f.bilik_id },
        x.nama + (x.aktif ? '' : ' (tidak aktif)') + (x.bilik_id !== asal.bilik_id && !kosong(x.bilik_id) ? ' (penuh)' : ''))));
    sel.addEventListener('change', () => { f.bilik_id = sel.value; });
    clear(bilikBox, h('div', { class: 'field' }, h('label', { for: 'e-bilik' }, 'Bilik'), sel));
  };
  const input = (key, label, attrs = {}) => {
    const el = attrs.multiline ? h('textarea', { id: 'e-' + key, maxlength: attrs.max }) : h('input', { id: 'e-' + key, type: attrs.type || 'text', inputmode: attrs.inputmode, maxlength: attrs.max });
    el.value = f[key] ?? '';
    el.addEventListener('input', () => {
      f[key] = el.value;
    });
    return h('div', { class: 'field' }, h('label', { for: 'e-' + key }, label), el);
  };
  const dateIn = h('input', { type: 'date', id: 'e-tarikh', value: f.tarikh });
  const stSel = h('select', { id: 'e-status' }, STATUS.map((s) => h('option', { value: s, selected: s === f.status }, STATUS_LABEL[s])));
  stSel.addEventListener('change', () => {
    f.status = stSel.value;
  });

  async function loadSlots() {
    clear(grid, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }));
    const r = await api(`/api/admin/slots?date=${f.tarikh}&ref=${encodeURIComponent(b.ref)}`);
    if (!r.ok) {
      clear(grid, h('p', { class: 'err' }, r.data.mesej || 'Gagal memuatkan slot.'));
      return;
    }
    dataSlot = r.data;
    renderBilik();
    clear(grid, r.data.slots.map((s) => {
      const pilih = f.slot_ids.includes(s.slot_id);
      const btn = h('button', { type: 'button', 'aria-pressed': String(pilih), disabled: s.penuh && !pilih, title: s.aktif ? '' : 'Slot tidak aktif' }, s.label, s.penuh && !pilih ? h('small', {}, 'Penuh') : !s.aktif ? h('small', {}, 'Tidak aktif') : null);
      btn.addEventListener('click', () => {
        f.slot_ids = f.slot_ids.includes(s.slot_id) ? f.slot_ids.filter((x) => x !== s.slot_id) : [...f.slot_ids, s.slot_id];
        btn.setAttribute('aria-pressed', String(f.slot_ids.includes(s.slot_id)));
        renderBilik();
      });
      return btn;
    }));
  }
  dateIn.addEventListener('change', () => {
    if (!dateIn.value) return;
    f.tarikh = dateIn.value;
    if (f.tarikh !== asal.tarikh) f.slot_ids = [];
    else f.slot_ids = asal.slot_ids.slice();
    loadSlots();
  });

  const save = h('button', { class: 'btn', type: 'button' }, 'Simpan');
  const close = openModal('Edit ' + b.ref,
    input('nama', 'Nama', { max: 80 }),
    input('telefon', 'Telefon', { type: 'tel', inputmode: 'tel', max: 20 }),
    input('emel', 'Emel', { type: 'email', max: 254 }),
    h('div', { class: 'field' }, h('label', { for: 'e-tarikh' }, 'Tarikh'), dateIn),
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Slot'), grid, h('div', { class: 'hint' }, 'Harga slot dikira semula jika tarikh atau slot berubah. Add-on kekal.')),
    bilikBox,
    h('div', { class: 'field' }, h('label', { for: 'e-status' }, 'Status'), stSel),
    input('catatan', 'Catatan', { multiline: true, max: 200 }),
    out,
    save);
  loadSlots();

  save.addEventListener('click', async () => {
    const changes = {};
    for (const k of ['nama', 'telefon', 'emel', 'catatan', 'status', 'tarikh', 'bilik_id']) if (String(f[k] ?? '') !== String(asal[k] ?? '')) changes[k] = f[k];
    if (f.slot_ids.join(',') !== asal.slot_ids.join(',')) changes.slot_ids = f.slot_ids;
    if (changes.slot_ids && !changes.slot_ids.length) {
      clear(out, ctx.notice('warning', 'Pilih sekurang-kurangnya satu slot.'));
      return;
    }
    if (!Object.keys(changes).length) {
      close();
      return;
    }
    setBusy(save, true, 'Menyimpan...');
    const r = await api('/api/admin/bookings/' + b.ref, { method: 'PATCH', body: changes });
    setBusy(save, false);
    if (!r.ok) {
      const errs = r.data.errors ? Object.values(r.data.errors).join(' ') : '';
      if (r.status === 400 || r.status === 409) clear(out, ctx.notice('urgent', [r.data.mesej, errs].filter(Boolean).join(' ')));
      else ctx.handleApiError(r, out);
      return;
    }
    close();
    toast('Tempahan dikemas kini');
    if (after) after();
  });
  return $('.modal');
}
