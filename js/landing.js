// Landing S-01 dan halaman dasar: /?demo terus ke demo, harga dan pautan sokongan dari config.js
(function () {
  if (new URLSearchParams(location.search).has('demo')) {
    location.replace('/demo/');
    return;
  }
  const C = window.ANNUR_CONFIG || {};
  const rm = (n) => 'RM' + Number(n).toLocaleString('en-MY');
  document.querySelectorAll('.harga-bulan').forEach((el) => C.hargaBulan && (el.textContent = rm(C.hargaBulan)));
  document.querySelectorAll('.harga-tahun').forEach((el) => C.hargaTahun && (el.textContent = rm(C.hargaTahun)));
  // Pautan "Lihat studio sebenar" (slug dari config.js), di sebelah butang demo
  if (C.contohStudio && /^[a-z0-9-]{3,40}$/.test(C.contohStudio)) {
    document.querySelectorAll('.l-cta').forEach((el) => {
      const a = document.createElement('a');
      a.className = 'btn ghost';
      a.href = '/' + C.contohStudio;
      a.textContent = 'Lihat studio sebenar';
      el.append(a);
    });
  }
  document.querySelectorAll('.sokongan').forEach((el) => {
    const links = [];
    if (C.supportWhatsapp) links.push(['WhatsApp sokongan', 'https://wa.me/' + String(C.supportWhatsapp).replace(/[^0-9]/g, '')]);
    if (C.supportEmail) links.push([C.supportEmail, 'mailto:' + C.supportEmail]);
    for (const [t, href] of links) {
      el.append(' · ');
      const a = document.createElement('a');
      a.href = href;
      a.textContent = t;
      if (href.startsWith('http')) a.rel = 'noopener';
      el.append(a);
    }
  });
})();
