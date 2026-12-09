// Konsol platform S-19. Sesi platform disimpan dalam sessionStorage (hilang bila tab ditutup).
import { h, clear, setBusy, toast, openModal } from '/js/lib/dom.js';
import { requestCode } from '/js/lib/google-login.js';

const app = document.getElementById('app');
const CFG = window.ANNUR_CONFIG || {};
const KEY = 'annur_plat_v1';

const sesi = {
  get() {
    try {
      return sessionStorage.getItem(KEY) || '';
    } catch {
      return '';
    }
  },
  set(v) {
    try {
      v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY);
    } catch {
      /* abaikan */
    }
  }
};

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = { 'x-requested-with': 'XMLHttpRequest' };
  const t = token || sesi.get();
  if (t) headers.authorization = 'Bearer ' + t;
  if (body !== undefined) headers['content-type'] = 'application/json';
  try {
    const r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
    const j = await r.json().catch(() => ({ ok: false, mesej: 'Respons tidak sah' }));
    return { ok: r.ok && j.ok !== false, status: r.status, j };
  } catch {
    return { ok: false, status: 0, j: { mesej: 'Gagal sambung ke server.' } };
  }
}

const RM = (n) => 'RM' + Number(n || 0).toLocaleString('ms-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tarikh = (s) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s || '-');
const masa = (s) => (s ? tarikh(s) + ' ' + String(s).slice(11, 16) : '-');
const STATE = { aktif: ['Aktif', 'b-ok'], grace: ['Tangguh', 'b-warn'], tamat: ['Tamat', 'b-bad'], tiada: ['Tiada', 'b-bad'] };
const badge = (st) => {
  const [t, c] = STATE[st] || [st, 'b-info'];
  return h('span', { class: 'badge ' + c }, t);
};

// ---------- Log masuk ----------
function loginView(mesej = '') {
  const tok = h('input', { id: 'tok', type: 'password', autocomplete: 'off', spellcheck: 'false' });
  const msg = h('p', { class: 'muted mt', role: 'status' }, mesej);
  const gBtn = h('button', { class: 'btn btn-google', type: 'button' }, 'Log masuk dengan Google');
  gBtn.addEventListener('click', () => {
    msg.textContent = '';
    // Popup mesti dibuka terus dari klik
    requestCode({ clientId: CFG.googleClientId, scope: 'openid email' })
      .then(async (code) => {
        setBusy(gBtn, true, 'Menyemak...');
        const r = await api('/api/platform/login', { method: 'POST', body: { code } });
        setBusy(gBtn, false);
        if (!r.ok) return (msg.textContent = r.j.mesej || 'Gagal log masuk.');
        sesi.set(r.j.sesi);
        muat();
      })
      .catch((e) => (msg.textContent = e.mesej || 'Gagal log masuk.'));
  });
  const f = h(
    'form',
    {
      autocomplete: 'off',
      onsubmit: async (e) => {
        e.preventDefault();
        const t = tok.value.trim();
        if (!t) return;
        const r = await api('/api/platform/overview', { token: t });
        if (!r.ok) return (msg.textContent = r.j.mesej || 'Token tidak sah.');
        sesi.set(t);
        render(r.j);
      }
    },
    h('label', { for: 'tok' }, 'Atau guna ADMIN_TOKEN (kecemasan)'),
    tok,
    h('button', { class: 'btn secondary mt', type: 'submit' }, 'Masuk dengan token')
  );
  clear(app, h('h1', {}, 'Konsol Platform'), h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Untuk pemilik platform sahaja. Emel anda mesti ada dalam OWNER_EMAILS.'), gBtn, h('hr'), f, msg));
}

// ---------- Paparan utama ----------
let data = null;
let tab = 'ringkasan';

async function muat() {
  if (!sesi.get()) return loginView();
  const r = await api('/api/platform/overview');
  if (r.status === 401) {
    sesi.set('');
    return loginView('Sesi tamat. Log masuk semula.');
  }
  if (!r.ok) return loginView(r.j.mesej || 'Gagal memuat.');
  render(r.j);
}

function render(j) {
  data = j;
  const tabs = [
    ['ringkasan', 'Ringkasan'],
    ['tindakan', `Tindakan (${j.tindakan.length})`],
    ['studio', 'Studio'],
    ['licence', 'Licence'],
    ['bayaran', 'Bayaran'],
    ['webhook', 'Log webhook'],
    ['setup', 'Setup']
  ];
  const nav = h(
    'nav',
    { class: 'chips', 'aria-label': 'Bahagian' },
    tabs.map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === tab), onclick: () => ((tab = k), render(data)) }, t))
  );
  const atas = h(
    'div',
    { class: 'summary' },
    h('span', {}, j.cara === 'token' ? 'Masuk dengan ADMIN_TOKEN' : 'Masuk sebagai ' + j.email),
    h('span', {}, 'Hari ini ' + tarikh(j.hariIni)),
    h('a', { href: '#', onclick: (e) => (e.preventDefault(), muat()) }, 'Muat semula'),
    h('a', { href: '#', onclick: (e) => (e.preventDefault(), sesi.set(''), loginView()) }, 'Log keluar')
  );
  const body = { ringkasan, tindakan, studio, licence, bayaran, webhook, setup }[tab]();
  clear(app, h('h1', {}, 'Konsol Platform'), atas, nav, body);
}

function stat(label, val) {
  return h('div', { class: 'card flat' }, h('div', { class: 'muted' }, label), h('div', { class: 'stat' }, val));
}

function ringkasan() {
  const s = data.stats;
  return h(
    'div',
    {},
    h(
      'div',
      { class: 'row-2' },
      stat('Studio aktif', s.studio),
      stat('Draf (belum siap setup)', s.draf),
      stat('Percubaan', s.percubaan),
      stat('Berbayar', s.berbayar),
      stat('Tempoh tangguh', s.grace),
      stat('Tamat', s.tamat),
      stat('MRR anggaran', RM(s.mrr)),
      stat('Hasil 30 hari', RM(s.hasil30)),
      stat('Pilot', s.pilot),
      stat('Webhook gagal (7 hari)', s.webhookGagal7)
    ),
    h('p', { class: 'muted' }, 'MRR = pelan bulanan × harga bulan + pelan tahunan × harga tahun ÷ 12. Pilot dan percubaan tidak dikira.'),
    h('a', { class: 'btn secondary', href: '#', onclick: (e) => (e.preventDefault(), muatCsv()) }, 'Muat turun registry (CSV)')
  );
}

async function muatCsv() {
  const r = await fetch('/api/platform/registry.csv', { headers: { authorization: 'Bearer ' + sesi.get() }, cache: 'no-store' });
  if (!r.ok) return toast('Gagal muat turun');
  const blob = await r.blob();
  const a = h('a', { href: URL.createObjectURL(blob), download: `annur-booking-registry-${data.hariIni}.csv` });
  document.body.append(a);
  a.click();
  a.remove();
}

function tindakan() {
  if (!data.tindakan.length) return h('div', { class: 'notice ok' }, h('p', {}, 'Tiada apa yang perlu diuruskan sekarang.'));
  return h(
    'div',
    { class: 'card' },
    data.tindakan.map((t) =>
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'badge ' + (t.jenis === 'hampir-tamat' ? 'b-warn' : 'b-bad') }, t.jenis),
        h(
          'div',
          {},
          h('div', { class: 'nama' }, t.email || t.order),
          h('div', { class: 'muted' }, t.nota),
          t.jenis === 'webhook-gagal' ? h('button', { class: 'btn small secondary mt', type: 'button', onclick: (e) => prosesOrder(t.order, e.currentTarget) }, 'Semak semula order ini') : null,
          t.email ? h('button', { class: 'btn small secondary mt', type: 'button', onclick: () => editLicence(t.email) }, 'Urus licence') : null
        )
      )
    )
  );
}

function jadual(heads, rows) {
  return h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', {}, h('tr', {}, heads.map((x) => h('th', {}, x)))), h('tbody', {}, rows)));
}

function cari(list, fields) {
  const wrap = h('div');
  const input = h('input', { type: 'search', placeholder: 'Cari...', 'aria-label': 'Cari' });
  const isi = h('div');
  const lukis = () => {
    const q = input.value.trim().toLowerCase();
    clear(isi, fields(list.filter((x) => !q || JSON.stringify(x).toLowerCase().includes(q))));
  };
  input.addEventListener('input', lukis);
  lukis();
  wrap.append(input, isi);
  return wrap;
}

function studio() {
  return cari(data.studio, (list) =>
    jadual(
      ['Studio', 'Pemilik', 'Licence', 'Google', 'Status', 'Dicipta', ''],
      list.map((t) =>
        h(
          'tr',
          {},
          h('td', {}, t.slug ? h('a', { href: '/' + t.slug, target: '_blank', rel: 'noopener' }, t.shopName || t.slug) : h('span', { class: 'muted' }, 'draf')),
          h('td', {}, t.ownerEmail),
          h('td', {}, badge(t.state), ' ', t.plan, ' ', tarikh(t.expires)),
          h('td', {}, t.conn === 'ok' ? 'OK' : h('span', { class: 'badge b-bad' }, 'putus')),
          h('td', {}, t.status === 'aktif' ? 'Aktif' : h('span', { class: 'badge b-bad' }, 'Digantung')),
          h('td', {}, tarikh(t.createdAt)),
          h('td', {}, h('button', { class: 'btn small secondary', type: 'button', onclick: () => urusStudio(t) }, 'Urus'))
        )
      )
    )
  );
}

function urusStudio(t) {
  const msg = h('p', { class: 'muted', role: 'status' });
  const gantung = t.status === 'aktif';
  const sahkan = h('input', { type: 'text', placeholder: t.slug || t.tid, 'aria-label': 'Pengesahan' });
  let close;
  const b1 = h(
    'button',
    {
      class: 'btn ' + (gantung ? 'danger' : ''),
      type: 'button',
      onclick: async () => {
        setBusy(b1, true);
        const r = await api('/api/platform/tenant', { method: 'POST', body: { tid: t.tid, op: gantung ? 'gantung' : 'aktifkan' } });
        setBusy(b1, false);
        if (!r.ok) return (msg.textContent = r.j.mesej || 'Gagal');
        close();
        toast(gantung ? 'Studio digantung' : 'Studio diaktifkan');
        muat();
      }
    },
    gantung ? 'Gantung studio' : 'Aktifkan semula'
  );
  const b2 = h(
    'button',
    {
      class: 'btn danger mt',
      type: 'button',
      onclick: async () => {
        setBusy(b2, true);
        const r = await api('/api/platform/tenant', { method: 'POST', body: { tid: t.tid, op: 'padam', sahkan: sahkan.value } });
        setBusy(b2, false);
        if (!r.ok) return (msg.textContent = r.j.mesej || 'Gagal');
        close();
        toast('Studio dipadam dari registry');
        muat();
      }
    },
    'Padam dari registry'
  );
  close = openModal(
    t.shopName || t.slug || 'Studio draf',
    h('p', { class: 'muted' }, t.ownerEmail),
    h('p', {}, 'Gantung: halaman awam dan dashboard studio ditutup serta-merta. Data dalam Sheet tidak disentuh.'),
    b1,
    h('hr'),
    h('p', {}, `Padam: alamat /${t.slug || '-'} dilepaskan dan sambungan Google ditarik balik. Sheet milik studio TIDAK dipadam. Licence emel kekal. Taip "${t.slug || t.tid}" untuk sahkan.`),
    sahkan,
    b2,
    msg
  );
}

function licence() {
  const baru = h('button', { class: 'btn small secondary', type: 'button', onclick: () => editLicence('') }, 'Tambah licence manual');
  return h(
    'div',
    {},
    baru,
    cari(data.licence, (list) =>
      jadual(
        ['Emel', 'Studio', 'Pelan', 'Tamat', 'Keadaan', ''],
        list.map((l) =>
          h(
            'tr',
            {},
            h('td', {}, l.email),
            h('td', {}, l.shop || l.slug || '-'),
            h('td', {}, l.plan),
            h('td', {}, tarikh(l.expires)),
            h('td', {}, badge(l.state), l.daysLeft !== null ? ` ${l.daysLeft} hari` : ''),
            h('td', {}, h('button', { class: 'btn small secondary', type: 'button', onclick: () => editLicence(l.email) }, 'Urus'))
          )
        )
      )
    )
  );
}

function editLicence(email) {
  const l = data.licence.find((x) => x.email === email) || {};
  const em = h('input', { type: 'email', value: email, required: true, 'aria-label': 'Emel' });
  const shop = h('input', { type: 'text', value: l.shop || '', 'aria-label': 'Nama studio', placeholder: 'Nama studio (pilihan)' });
  const msg = h('p', { class: 'muted', role: 'status' });
  let close;
  const hantar = async (body, btn) => {
    setBusy(btn, true);
    const r = await api('/api/platform/licence', { method: 'POST', body: { email: em.value.trim(), shop: shop.value, ...body } });
    setBusy(btn, false);
    if (!r.ok) return (msg.textContent = r.j.mesej || 'Gagal');
    close();
    toast(body.op === 'padam' ? 'Licence dipadam' : 'Licence dikemas kini');
    muat();
  };
  const tambah = (m, label) => {
    const b = h('button', { class: 'btn small', type: 'button', onclick: () => hantar({ op: 'tambah', months: m }, b) }, label);
    return b;
  };
  const plan = h('select', { 'aria-label': 'Pelan' }, ['bulanan', 'tahunan', 'pilot', 'percubaan'].map((p) => h('option', { value: p, selected: p === l.plan }, p)));
  const exp = h('input', { type: 'date', value: l.expires || '', 'aria-label': 'Tarikh tamat' });
  const set = h('button', { class: 'btn secondary', type: 'button', onclick: () => hantar({ op: 'set', plan: plan.value, expires: exp.value }, set) }, 'Simpan pelan dan tarikh');
  const padam = h(
    'button',
    { class: 'btn danger mt', type: 'button', onclick: () => (confirm('Padam licence ' + em.value + '? Studio akan terkunci.') ? hantar({ op: 'padam' }, padam) : null) },
    'Padam licence'
  );
  close = openModal(
    email ? 'Urus licence' : 'Licence manual',
    h('label', {}, 'Emel Google'),
    em,
    h('label', {}, 'Nama studio'),
    shop,
    l.expires ? h('p', { class: 'muted' }, `Sekarang: ${l.plan}, tamat ${tarikh(l.expires)}`) : null,
    h('p', {}, 'Lanjutkan (dari tarikh tamat jika masih aktif, atau dari hari ini):'),
    h('div', { class: 'btn-row' }, tambah(1, '+1 bulan'), tambah(3, '+3 bulan'), tambah(12, '+12 bulan')),
    h('hr'),
    h('p', {}, 'Atau tetapkan terus:'),
    h('div', { class: 'row-2' }, plan, exp),
    set,
    email ? padam : null,
    msg
  );
}

function bayaran() {
  return cari(data.bayaran, (list) =>
    jadual(
      ['Masa', 'Order', 'Emel', 'Pelan', 'Bulan', 'Jumlah'],
      list.map((p) => h('tr', {}, h('td', {}, masa(p.at)), h('td', {}, p.order), h('td', {}, p.email), h('td', {}, p.plan), h('td', {}, String(p.months)), h('td', {}, RM(p.amount))))
    )
  );
}

async function prosesOrder(order, btn) {
  if (!order) return;
  setBusy(btn, true, 'Menyemak...');
  const r = await api('/api/platform/bcl', { method: 'POST', body: { order } });
  setBusy(btn, false);
  toast(r.j.hasil && r.j.hasil.ok ? `Order ${order}: ${r.j.hasil.reason}` : r.j.mesej || 'Gagal');
  muat();
}

function webhook() {
  const order = h('input', { type: 'text', placeholder: 'Nombor order BCL', 'aria-label': 'Nombor order BCL' });
  const btn = h('button', { class: 'btn small', type: 'button', onclick: () => prosesOrder(order.value.trim(), btn) }, 'Semak dan proses');
  return h(
    'div',
    {},
    h(
      'div',
      { class: 'card' },
      h('p', {}, 'BCL tidak menghantar semula webhook yang gagal. Jika pelanggan sudah bayar tetapi licence belum dilanjutkan, masukkan nombor order di sini. Sistem akan semak terus dengan API BCL (tiada lanjutan berganda).'),
      h('div', { class: 'datebar' }, order, btn)
    ),
    jadual(
      ['Masa', 'Order', 'Keputusan', 'Emel', 'Bulan'],
      data.weblog.map((w) => h('tr', {}, h('td', {}, masa(w.at)), h('td', {}, w.order || '-'), h('td', {}, h('span', { class: 'badge ' + (w.ok ? 'b-ok' : 'b-bad') }, w.reason)), h('td', {}, w.email || ''), h('td', {}, w.months ? String(w.months) : '')))
    ),
    h('p', { class: 'muted' }, 'Log disimpan 90 hari.')
  );
}

function setup() {
  const out = h('div');
  const btn = h(
    'button',
    {
      class: 'btn',
      type: 'button',
      onclick: async () => {
        setBusy(btn, true, 'Menyemak...');
        const r = await api('/api/platform/setup-check');
        setBusy(btn, false);
        if (!r.j.items) return clear(out, h('p', {}, r.j.mesej || 'Gagal'));
        const L = { ok: ['OK', 'b-ok'], kemudian: ['Kemudian', 'b-warn'], tiada: ['Tiada', 'b-bad'], salah: ['Semak', 'b-bad'] };
        clear(
          out,
          h('p', { class: 'muted' }, r.j.ok ? `Semua yang wajib sudah hijau (versi ${r.j.versi}).` : 'Belum lengkap: ' + r.j.gagal.join(', ')),
          r.j.items.map((it) => {
            const [t, c] = L[it.status] || ['?', 'b-warn'];
            return h('div', { class: 'row' }, h('span', { class: 'badge ' + c }, t), h('div', {}, h('div', { class: 'nama' }, it.nama), h('div', { class: 'muted' }, it.jenis + ' · ' + it.nota)));
          })
        );
      }
    },
    'Semak setup sekarang'
  );
  return h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Semak semua binding, rahsia dan pemboleh ubah Cloudflare.'), btn, out);
}

muat();
