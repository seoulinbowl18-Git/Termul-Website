/* Vercel Web Analytics untuk situs HTML biasa (tanpa build), sesuai panduan resmi Vercel.
   Skrip pelacak dilayani Vercel di /_vercel/insights/script.js, jadi hanya dimuat di domain yang
   disajikan Vercel (ternakmulyono.my.id dan *.vercel.app), tidak di Railway atau saat uji lokal. */
(function () {
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  // Jangan kirim isi tautan yang bersifat pribadi (kode kartu anggota ?kartu=, id profil ?u=, dll.).
  // Yang dipertahankan hanya parameter kampanye utm_* dan ?acara.
  window.va("beforeSend", function (event) {
    try {
      var u = new URL(event.url), keep = new URLSearchParams();
      u.searchParams.forEach(function (v, k) { if (/^utm_/.test(k) || k === "acara") keep.set(k, v); });
      u.search = keep.toString();
      u.hash = "";
      return Object.assign({}, event, { url: u.toString() });
    } catch (e) { return event; }
  });
  var h = location.hostname;
  if (h === "localhost" || h === "127.0.0.1" || /\.railway\.app$/.test(h)) return;
  var s = document.createElement("script");
  s.defer = true;
  s.src = "/_vercel/insights/script.js";
  document.head.appendChild(s);
})();
