// Emel automatik studio (Fasa 9). Dihantar dari Gmail PEMILIK STUDIO melalui skop gmail.send, hanya jika
// pemilik menghidupkannya (tenant.gmail === 'ok'). Kegagalan emel TIDAK pernah menggagalkan tempahan.
//
// Emel yang dihantar:
//  1. Pelanggan: tempahan diterima (Ref ID, butiran, cara bayar deposit, pautan semak status)
//  2. Pemilik:   tempahan baharu
//  3. Pemilik:   resit deposit diterima, perlu disemak
//  4. Pelanggan: deposit disahkan

import { withGoogle, getTenant, putTenant } from './registry.js';
import { gmailSend, GoogleError } from './lib/google.js';
import { buildMime, escapeHtml } from './lib/email.js';
import { isEmail } from '../js/core/validate.js';

const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];

export function fmtTarikh(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${HARI[d.getUTCDay()]}, ${m[3]}/${m[2]}/${m[1]}`;
}

const rm = (n) => 'RM' + (Number(n) || 0).toFixed(2).replace(/\.00$/, '');

function baris(rec, studio = {}) {
  const pax = `${rec.dewasa || 0} dewasa${rec.kanak ? `, ${rec.kanak} kanak-kanak` : ''}`;
  const min = Number(studio.tempoh_sesi_minit) || 0;
  const bil = Number(rec.bil_slot) || 0;
  const out = [
    ['Ref ID', rec.ref],
    ['Nama', rec.nama],
    ['Tarikh', fmtTarikh(rec.tarikh)],
    ['Masa', rec.slot_label],
    ...(min > 0 && bil > 0 ? [['Tempoh', `${bil} sesi x ${min} minit (${bil * min} minit)`]] : []),
    ...(rec.bilik_nama ? [['Bilik', rec.bilik_nama]] : []),
    ['Pax', pax],
    ...(rec.addon ? [['Add-on', rec.addon]] : []),
    ['Jumlah', rm(rec.jumlah)]
  ];
  if (rec.maklumat_tambahan) {
    for (const l of String(rec.maklumat_tambahan).split('\n')) {
      const i = l.indexOf(': ');
      if (i > 0) out.push([l.slice(0, i), l.slice(i + 2)]);
    }
  }
  return out;
}

function render({ tajuk, perenggan = [], jadual = [], blok = [], butang = null, nota = '' }, studio) {
  const text = [
    tajuk,
    '',
    ...perenggan.flatMap((p) => [p, '']),
    ...jadual.map(([k, v]) => `${k}: ${v}`),
    '',
    ...blok.flatMap((b) => [b.tajuk, ...b.baris, ...(b.pautan ? [`${b.pautan.teks}: ${b.pautan.url}`] : []), '']),
    ...(butang ? [`${butang.teks}: ${butang.url}`, ''] : []),
    ...(nota ? [nota, ''] : []),
    `${studio.nama_studio || 'Studio'}`,
    ...(studio.whatsapp ? [`WhatsApp: +${studio.whatsapp}`] : []),
    '',
    'Dihantar melalui Annur Booking'
  ].join('\n');

  const e = escapeHtml;
  const nl = (s) => e(s).replace(/\n/g, '<br>');
  const html = `<!doctype html><html><body style="margin:0;background:#F6FAFE;font-family:Arial,Helvetica,sans-serif;color:#0F172A">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:20px">
<h1 style="font-size:20px;margin:0 0 12px">${e(tajuk)}</h1>
${perenggan.map((p) => `<p style="margin:0 0 12px;line-height:1.5">${nl(p)}</p>`).join('')}
${jadual.length ? `<table style="width:100%;border-collapse:collapse;margin:8px 0 16px">${jadual.map(([k, v]) => `<tr><td style="padding:6px 0;color:#64748B;vertical-align:top;width:40%">${e(k)}</td><td style="padding:6px 0;font-weight:bold">${nl(v)}</td></tr>`).join('')}</table>` : ''}
${blok.map((b) => `<div style="background:#F1F5F9;border-radius:12px;padding:12px 14px;margin:0 0 12px"><b>${e(b.tajuk)}</b><br>${b.baris.map(nl).join('<br>')}${b.pautan ? `<br><a href="${e(b.pautan.url)}" style="color:#2563EB;font-weight:bold">${e(b.pautan.teks)}</a>` : ''}</div>`).join('')}
${butang ? `<p style="margin:16px 0"><a href="${e(butang.url)}" style="display:inline-block;background:#2563EB;color:#fff;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:bold">${e(butang.teks)}</a></p>` : ''}
${nota ? `<p style="margin:12px 0 0;color:#64748B;font-size:13px">${nl(nota)}</p>` : ''}
</div>
<p style="color:#64748B;font-size:12px;text-align:center;margin:16px 0 0">${e(studio.nama_studio || 'Studio')}${studio.whatsapp ? ` · WhatsApp +${e(studio.whatsapp)}` : ''}<br>Dihantar melalui Annur Booking</p>
</div></body></html>`;
  return { text, html };
}

function blokBayaran(bayaran) {
  const b = [];
  if (bayaran.bank_akaun) b.push(`${bayaran.bank_nama || 'Bank'}: ${bayaran.bank_akaun}${bayaran.bank_pemegang ? ` (${bayaran.bank_pemegang})` : ''}`);
  if (bayaran.arahan_deposit) b.push(bayaran.arahan_deposit);
  if (bayaran.link_bayaran) b.push(`Pautan bayaran: ${bayaran.link_bayaran}`);
  return b;
}

// Lokasi studio untuk pelanggan: alamat + pautan Google Maps (hanya https, sudah disemak sanitizeStudio)
function blokLokasi(studio) {
  const maps = /^https:\/\//.test(String(studio.maps_url || '')) ? studio.maps_url : '';
  if (!studio.alamat && !maps) return [];
  return [{ tajuk: 'Lokasi studio', baris: studio.alamat ? [studio.alamat] : [], ...(maps ? { pautan: { teks: 'Buka di Google Maps', url: maps } } : {}) }];
}

// ---- templat ----
export function emelPelangganTempahan({ rec, studio, bayaran, tamatJam, statusUrl }) {
  const wajib = bayaran.deposit_wajib && bayaran.deposit > 0;
  const perenggan = [`Terima kasih ${rec.nama}. Tempahan anda di ${studio.nama_studio} telah diterima. Simpan Ref ID ini untuk semak status.`];
  const blok = [...blokLokasi(studio)];
  if (bayaran.deposit > 0) {
    const baris = [`Jumlah deposit: ${rm(bayaran.deposit)}`, ...blokBayaran(bayaran)];
    if (wajib) baris.push(`Muat naik resit sebelum ${tamatJam}. Jika tiada resit selepas itu, slot akan dilepaskan secara automatik.`);
    blok.push({ tajuk: 'Bayaran deposit', baris });
  }
  return {
    subject: `Tempahan diterima: ${rec.ref} (${studio.nama_studio})`,
    ...render(
      {
        tajuk: 'Tempahan diterima',
        perenggan,
        jadual: baris(rec, studio),
        blok,
        butang: { teks: wajib ? 'Muat naik resit / semak status' : 'Semak status tempahan', url: statusUrl },
        nota: 'Status: Menunggu deposit. Studio akan mengesahkan selepas deposit diterima.'
      },
      studio
    )
  };
}

export function emelPemilikTempahan({ rec, studio, dashUrl }) {
  return {
    subject: `Tempahan baharu ${rec.ref}: ${fmtTarikh(rec.tarikh)}, ${rec.slot_label}${rec.bilik_nama ? ' (' + rec.bilik_nama + ')' : ''}`,
    ...render({ tajuk: 'Tempahan baharu', perenggan: [`Telefon pelanggan: ${rec.telefon}`, `Emel pelanggan: ${rec.emel}`], jadual: baris(rec, studio), butang: { teks: 'Buka dashboard', url: dashUrl } }, studio)
  };
}

export function emelPemilikResit({ rec, studio, dashUrl, resitUrl }) {
  return {
    subject: `Resit deposit diterima: ${rec.ref}`,
    ...render(
      {
        tajuk: 'Resit deposit diterima',
        perenggan: [`${rec.nama} telah memuat naik resit deposit. Semak akaun bank anda dahulu, kemudian tekan "Sahkan deposit" di dashboard.`],
        jadual: baris(rec, studio),
        blok: [{ tajuk: 'Resit', baris: [resitUrl] }],
        butang: { teks: 'Buka dashboard', url: dashUrl },
        nota: 'Resit boleh dipalsukan. Sahkan hanya selepas duit masuk ke akaun anda.'
      },
      studio
    )
  };
}

export function emelPelangganDeposit({ rec, studio, statusUrl }) {
  return {
    subject: `Deposit disahkan: ${rec.ref} (${studio.nama_studio})`,
    ...render(
      {
        tajuk: 'Deposit disahkan',
        perenggan: [`Terima kasih ${rec.nama}. ${studio.nama_studio} telah mengesahkan deposit anda. Jumpa anda nanti.`],
        jadual: baris(rec, studio),
        blok: blokLokasi(studio),
        butang: { teks: 'Semak status tempahan', url: statusUrl }
      },
      studio
    )
  };
}

// ---- hantar ----
// mesej: [{ to, toName, subject, text, html }]. Pulangkan bilangan yang berjaya.
export async function hantarEmel(env, d, tenant, studioNama, mesej) {
  if (!tenant || tenant.gmail !== 'ok' || !isEmail(tenant.ownerEmail)) return 0;
  let n = 0;
  for (const m of mesej) {
    if (!m || !isEmail(m.to)) continue;
    try {
      const raw = buildMime({ fromName: studioNama || tenant.shopName || 'Studio', fromEmail: tenant.ownerEmail, to: m.to, toName: m.toName, subject: m.subject, text: m.text, html: m.html });
      await withGoogle(env, d, tenant, (a) => gmailSend(d.fetch, a, raw));
      n++;
    } catch (e) {
      // Kebenaran Gmail ditarik balik / tiada skop: tanda supaya pemilik nampak "Sambung semula emel"
      if (e instanceof GoogleError && (e.status === 401 || e.status === 403)) {
        const semasa = (await getTenant(env, tenant.tid)) || tenant;
        if (semasa.gmail === 'ok') await putTenant(env, { ...semasa, gmail: 'putus' });
        return n;
      }
      // ralat lain (rangkaian, kuota): teruskan ke mesej seterusnya
    }
  }
  return n;
}
