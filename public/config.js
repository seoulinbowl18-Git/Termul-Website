// Konfigurasi Termul untuk MODE DEMO (data tersimpan di browser, login disimulasikan).
// Saat situs dijalankan lewat server Termul (folder server/), file ini TIDAK dipakai:
// server membuat /config.js sendiri dari isi server/.env.
window.TERMUL_CONFIG = {
  API_URL: "",          // kosong = mode demo
  MAX_CHARS: 500,
  MAX_VIDEO_MB: 50,
  VAPID_PUBLIC_KEY: "",
};
