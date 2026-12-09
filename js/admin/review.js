// S-09 Moderasi review (F-08): MENUNGGU / LULUS / TOLAK. Hanya LULUS dipaparkan kepada awam.
import { h, clear, icon, toast } from '../lib/dom.js';
import { api } from '../lib/api.js';

const TABS = [['MENUNGGU', 'Menunggu'], ['LULUS', 'Lulus'], ['TOLAK', 'Ditolak']];
let tab = 'MENUNGGU';

export const stars = (n) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);

export async function viewReview(el, ctx) {
  const list = h('div', {});
  const seg = h('div', { class: 'seg' });
  let data = [];

  const render = () => {
    clear(seg, TABS.map(([k, label]) => h('a', {
      href: '#/review', 'aria-current': tab === k ? 'page' : null,
      onclick: (e) => { e.preventDefault(); tab = k; render(); }
    }, `${label} (${data.filter((x) => x.status === k).length})`)));
    const rows = data.filter((x) => x.status === tab);
    if (!rows.length) {
      clear(list, h('div', { class: 'card flat center muted' }, tab === 'MENUNGGU' ? 'Tiada review menunggu kelulusan.' : 'Tiada review.'));
      return;
    }
    clear(list, rows.map((x) => h('div', { class: 'rv' },
      h('div', { class: 'head-row' }, h('b', {}, x.nama), h('span', { class: 'stars', 'aria-label': `${x.bintang} bintang` }, stars(x.bintang))),
      h('div', { class: 'komen' }, x.komen),
      h('div', { class: 'mini' }, ctx.fmtDate(x.tarikh)),
      h('div', { class: 'btn-row mt' },
        x.status !== 'LULUS' ? h('button', { class: 'btn small', type: 'button', disabled: ctx.ro, onclick: () => ubah(x, { status: 'LULUS' }) }, icon('check'), 'Lulus') : null,
        x.status !== 'TOLAK' ? h('button', { class: 'btn secondary small', type: 'button', disabled: ctx.ro, onclick: () => ubah(x, { status: 'TOLAK' }) }, icon('x'), 'Tolak') : null,
        h('button', { class: 'btn ghost small', type: 'button', disabled: ctx.ro, 'aria-label': 'Padam review', onclick: () => confirm('Padam review ini terus?') && ubah(x, { padam: true }) }, icon('trash'))))));
  };

  async function ubah(x, body) {
    const r = await api('/api/admin/reviews', { method: 'PATCH', body: { id: x.id, ...body } });
    if (!r.ok) return ctx.handleApiError(r);
    if (body.padam) data = data.filter((y) => y.id !== x.id);
    else x.status = body.status;
    toast(body.padam ? 'Review dipadam' : body.status === 'LULUS' ? 'Review diluluskan dan kini dipaparkan' : 'Review ditolak');
    render();
  }

  clear(el, h('h1', {}, 'Review'), h('p', { class: 'muted small' }, 'Review pelanggan hanya dipaparkan di halaman awam selepas anda luluskan.'), seg, list);
  clear(list, h('div', { class: 'skeleton' }));
  const r = await api('/api/admin/reviews');
  if (!r.ok) {
    clear(list);
    ctx.handleApiError(r, list);
    return;
  }
  data = r.data.reviews;
  render();
}
