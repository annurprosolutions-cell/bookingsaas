// Mampat gambar di telefon sebelum dihantar (resit deposit, kod QR studio).
// Output: data URL JPEG (atau PNG untuk QR supaya garisan kekal tajam), sisi terpanjang <= maks px,
// saiz binari <= hadBait. CSP tidak membenarkan blob: untuk <img>, jadi guna createImageBitmap atau data URL.

const bacaDataUrl = (file) =>
  new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = () => rej(new Error('baca'));
    fr.readAsDataURL(file);
  });

async function nyahkod(file) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(file);
    } catch {
      /* cuba cara lama */
    }
  }
  const url = await bacaDataUrl(file);
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('nyahkod'));
    img.src = url;
  });
}

export const saizBinari = (dataUrl) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

// Pulangkan { ok, dataUrl, bait } atau { ok:false, mesej }
export async function mampatGambar(file, { maks = 1600, hadBait = 1200 * 1024, png = false } = {}) {
  if (!file || !/^image\//.test(file.type || 'image/')) return { ok: false, mesej: 'Sila pilih fail gambar (JPG atau PNG).' };
  if (file.size > 25 * 1024 * 1024) return { ok: false, mesej: 'Gambar terlalu besar. Cuba ambil gambar skrin resit.' };
  let src;
  try {
    src = await nyahkod(file);
  } catch {
    return { ok: false, mesej: 'Gambar tidak dapat dibaca. Guna gambar JPG atau PNG.' };
  }
  const w0 = src.width || src.naturalWidth;
  const h0 = src.height || src.naturalHeight;
  if (!w0 || !h0) return { ok: false, mesej: 'Gambar tidak dapat dibaca.' };
  let skala = Math.min(1, maks / Math.max(w0, h0));
  for (let cubaan = 0; cubaan < 6; cubaan++) {
    const w = Math.max(1, Math.round(w0 * skala));
    const hh = Math.max(1, Math.round(h0 * skala));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = hh;
    const cx = cv.getContext('2d');
    cx.fillStyle = '#fff'; // latar putih untuk PNG lutsinar -> JPEG
    cx.fillRect(0, 0, w, hh);
    cx.drawImage(src, 0, 0, w, hh);
    const dataUrl = png ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', cubaan === 0 ? 0.82 : 0.72);
    const bait = saizBinari(dataUrl);
    if (bait <= hadBait) {
      if (src.close) src.close();
      return { ok: true, dataUrl, bait };
    }
    skala *= 0.75;
  }
  if (src.close) src.close();
  return { ok: false, mesej: 'Gambar terlalu besar walaupun selepas dimampatkan.' };
}
