// Daftar service worker dan sokong butang "Pasang ke skrin utama" (F-13).
let tunda = null;
const pendengar = new Set();

export function daftarSW() {
  if (!('serviceWorker' in navigator) || window.ANNUR_DEMO) return;
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  tunda = e;
  pendengar.forEach((f) => f(true));
});
window.addEventListener('appinstalled', () => {
  tunda = null;
  pendengar.forEach((f) => f(false));
});

export const bolehPasang = () => !!tunda;
export const sudahDipasang = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const iPhone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !sudahDipasang();
export function onBolehPasang(f) {
  pendengar.add(f);
}
export async function pasang() {
  if (!tunda) return false;
  tunda.prompt();
  const r = await tunda.userChoice.catch(() => null);
  tunda = null;
  pendengar.forEach((f) => f(false));
  return !!(r && r.outcome === 'accepted');
}
