// Config AWAM untuk pelayar. Jangan letak apa-apa rahsia di sini.
// Nilai GOOGLE_CLIENT_ID dan TURNSTILE_SITE_KEY mesti sama dengan "vars" dalam wrangler.jsonc.
window.ANNUR_CONFIG = Object.freeze({
  version: '0.10.3',
  googleClientId: '166391390903-21ubr3c3oclihgl7inpu4t2vg2en7lhe.apps.googleusercontent.com',
  turnstileSiteKey: '0x4AAAAAAGT5W0cOHVd9nvKA',
  scopes: 'openid email https://www.googleapis.com/auth/drive.file',
  // Pautan sokongan awam (isi sendiri). Contoh WhatsApp: '60123456789'. Kosong = tidak dipaparkan.
  supportWhatsapp: '601120879149',
  supportEmail: 'annurprosolutions@gmail.com',
  hargaBulan: 150,
  hargaTahun: 1000,
  // Studio sebenar untuk ditunjuk di landing page (slug sahaja). Kosong = tidak dipaparkan.
  contohStudio: 'wakanda-studio',
  buyUrl: 'https://annurprosolutions1.bcl.my/form/annur-booking'
});
