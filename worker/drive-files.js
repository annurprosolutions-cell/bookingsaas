// Fail studio dalam Google Drive PEMILIK STUDIO (Fasa 9): resit deposit pelanggan dan gambar QR bayaran.
// Satu folder "Annur Booking - <studio> (fail)" dicipta sekali; ID-nya disimpan dalam rekod tenant (KV).
// Skop drive.file: aplikasi hanya boleh nampak folder/fail yang ia cipta sendiri. Fail resit kekal PERIBADI
// (tidak dikongsi); hanya pemilik studio boleh membukanya. Platform tidak menyimpan salinan.

import { withGoogle, getTenant, putTenant } from './registry.js';
import { driveCreateFolder, driveUpload, driveFileMeta, GoogleError } from './lib/google.js';

export const MAX_GAMBAR = 1536 * 1024; // 1.5 MB selepas dimampatkan di telefon

// Kenal pasti jenis gambar dari bait sebenar (bukan nama fail / content-type yang dihantar klien)
export function jenisGambar(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  return null;
}

// "data:image/jpeg;base64,..." atau base64 biasa -> { bytes, mime } atau null
export function bacaGambar(input) {
  if (typeof input !== 'string' || input.length < 16 || input.length > Math.ceil((MAX_GAMBAR * 4) / 3) + 64) return null;
  const b64 = input.replace(/^data:image\/(?:jpeg|png);base64,/, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  let bin;
  try {
    bin = atob(b64);
  } catch {
    return null;
  }
  if (bin.length > MAX_GAMBAR) return null;
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const mime = jenisGambar(bytes);
  return mime ? { bytes, mime } : null;
}

async function folderBaru(env, d, tenant, access) {
  const f = await driveCreateFolder(d.fetch, access, `Annur Booking - ${tenant.shopName || 'Studio'} (fail resit dan QR)`);
  const semasa = (await getTenant(env, tenant.tid)) || tenant;
  await putTenant(env, { ...semasa, folderId: f.id });
  tenant.folderId = f.id;
  return f.id;
}

// Muat naik satu gambar ke folder studio. Folder dicipta semula jika hilang/dibuang.
// Pulangkan { id, webViewLink }
export async function muatNaikGambar(env, d, tenant, { nama, bytes, mime }) {
  const t = { ...tenant, ...((await getTenant(env, tenant.tid)) || {}) };
  return withGoogle(env, d, t, async (access) => {
    let folder = t.folderId;
    if (folder) {
      const meta = await driveFileMeta(d.fetch, access, folder).catch(() => null);
      if (!meta || meta.trashed) folder = null;
    }
    if (!folder) folder = await folderBaru(env, d, t, access);
    try {
      return await driveUpload(d.fetch, access, { name: nama, mimeType: mime, parents: [folder], bytes });
    } catch (e) {
      if (!(e instanceof GoogleError) || e.status !== 404) throw e;
      folder = await folderBaru(env, d, t, access);
      return driveUpload(d.fetch, access, { name: nama, mimeType: mime, parents: [folder], bytes });
    }
  });
}
