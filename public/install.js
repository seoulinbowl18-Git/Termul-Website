/* Pasang Termul sebagai aplikasi (PWA).
   - Chrome/Edge/Samsung Internet di Android dan laptop: memakai jendela pasang bawaan browser.
   - iPhone/iPad: Apple tidak punya tombol pasang, jadi kita tunjukkan langkah "Tambahkan ke Layar Utama".
   - Browser di dalam aplikasi (Facebook, Instagram, TikTok, Line): tidak bisa memasang, jadi diarahkan ke Chrome/Safari. */
import { $, esc, toast } from "./core.js";

const ua = navigator.userAgent;
export const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isAndroid = /Android/i.test(ua);
const inApp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat|Twitter|; wv\)/i.test(ua);
const iosOtherBrowser = isIOS && /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
const isMobile = isIOS || isAndroid || matchMedia("(pointer: coarse) and (max-width: 820px)").matches;

export const isStandalone = () => matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: minimal-ui)").matches || navigator.standalone === true;

const DISMISS_KEY = "termul:install-dismissed";
const DISMISS_DAYS = 14;
let deferred = window.__termulInstall || null; // ditangkap lebih awal di index.html
let installed = false;

/** Apakah tombol "Pasang aplikasi" layak ditampilkan di perangkat ini. */
export const canInstall = () => !installed && !isStandalone();

function dismissedRecently() {
  const t = Number(localStorage.getItem(DISMISS_KEY) || 0);
  return t && Date.now() - t < DISMISS_DAYS * 864e5;
}

const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="inst__ico"><path d="M12 15V3M7.5 7.5 12 3l4.5 4.5"/><path d="M8 10H5v11h14V10h-3"/></svg>';
const DOTS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" class="inst__ico"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>';

function guideHTML() {
  const steps = (items) => `<ol class="inst__steps">${items.map((s) => `<li>${s}</li>`).join("")}</ol>`;
  if (inApp) {
    return `<p class="inst__lede">Termul sedang terbuka di dalam aplikasi lain, dan aplikasi itu tidak bisa memasang Termul.</p>
      ${steps([
        `Ketuk menu ${DOTS_ICON} atau ${SHARE_ICON} di pojok layar.`,
        `Pilih <b>Buka di browser</b>, <b>Buka di Chrome</b>, atau <b>Buka di Safari</b>.`,
        `Di browser, buka lagi menu ini dan tekan <b>Pasang aplikasi</b>.`,
      ])}
      <button class="btn btn--ghost btn--sm inst__copy" type="button" data-install-copy>Salin tautan Termul</button>`;
  }
  if (isIOS) {
    return `<p class="inst__lede">Di iPhone dan iPad, Termul dipasang lewat menu Bagikan${iosOtherBrowser ? "" : " di Safari"}.</p>
      ${steps([
        `Ketuk tombol <b>Bagikan</b> ${SHARE_ICON} ${iosOtherBrowser ? "di samping alamat situs atau di menu browser" : "di bilah Safari (bawah di iPhone, kanan atas di iPad)"}.`,
        `Gulir ke bawah, lalu pilih <b>Tambahkan ke Layar Utama</b>.`,
        `Ketuk <b>Tambah</b>. Ikon Termul muncul di layar utama, dan notifikasi bisa dinyalakan dari sana.`,
      ])}
      ${iosOtherBrowser ? '<p class="inst__note">Kalau pilihan itu tidak ada, buka ternakmulyono.my.id di Safari lalu ulangi langkahnya.</p>' : ""}`;
  }
  if (isAndroid) {
    return `<p class="inst__lede">Browser ini belum menawarkan tombol pasang otomatis. Pasang lewat menunya:</p>
      ${steps([
        `Ketuk menu ${DOTS_ICON} di pojok kanan atas browser.`,
        `Pilih <b>Instal aplikasi</b> atau <b>Tambahkan ke layar utama</b>.`,
        `Ketuk <b>Instal</b>. Termul muncul di layar utama dan daftar aplikasi.`,
      ])}
      <p class="inst__note">Pilihan itu tidak ada? Buka ternakmulyono.my.id di Google Chrome.</p>`;
  }
  return `<p class="inst__lede">Pasang Termul di laptop supaya terbuka di jendela sendiri, tanpa tab browser.</p>
    ${steps([
      `Di Chrome atau Edge, klik ikon pasang di ujung kanan kolom alamat, atau buka menu ${DOTS_ICON} lalu <b>Pasang Termul</b>.`,
      `Di Safari (Mac), buka menu <b>File</b> lalu <b>Tambahkan ke Dock</b>.`,
      `Firefox belum bisa memasang aplikasi web. Pakai Chrome, Edge, atau Safari.`,
    ])}`;
}

function openGuide() {
  const dlg = $("#installDialog");
  $("#installBody").innerHTML = `<h2 class="sheet__title" id="installTitle">Pasang Termul</h2>${guideHTML()}`;
  dlg.showModal();
}

/** Dipanggil oleh semua tombol "Pasang aplikasi". */
export async function startInstall() {
  if (isStandalone()) return toast("Termul sudah terpasang dan sedang kamu pakai sebagai aplikasi.");
  if (deferred && !inApp) {
    const ev = deferred; deferred = null;
    try {
      await ev.prompt();
      const { outcome } = await ev.userChoice;
      if (outcome === "accepted") { hideBar(); return; }
      return; // ditolak: browser biasanya menawarkan lagi lain waktu
    } catch { /* jatuh ke panduan manual */ }
  }
  openGuide();
}

function hideBar() { const b = $("#installBar"); if (b) b.hidden = true; document.body.classList.remove("has-installbar"); }

function render() {
  const can = canInstall();
  const card = $("#installCard");
  if (card) card.hidden = !can;
  const bar = $("#installBar");
  if (!bar) return;
  // banner HP: hanya kalau browser bisa memasang langsung, atau iPhone/iPad (panduan Bagikan), atau browser dalam aplikasi
  const show = can && isMobile && !dismissedRecently() && (deferred || isIOS || inApp);
  bar.hidden = !show;
  document.body.classList.toggle("has-installbar", Boolean(show));
  if (show) $("#installBarText").textContent = inApp ? "Buka di Chrome atau Safari untuk memasang Termul." : "Pasang Termul di layar utama HP-mu.";
}

export function bindInstall({ onChange } = {}) {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // tampilkan tombol kita sendiri, bukan bilah mini bawaan
    deferred = e; render(); onChange?.();
  });
  window.addEventListener("appinstalled", () => {
    installed = true; deferred = null; render(); onChange?.();
    toast("Termul terpasang. Buka dari layar utama atau daftar aplikasimu.");
  });
  matchMedia("(display-mode: standalone)").addEventListener?.("change", () => { render(); onChange?.(); });
  document.addEventListener("click", async (e) => {
    if (e.target.closest("[data-install]")) return startInstall();
    if (e.target.closest("[data-install-dismiss]")) { localStorage.setItem(DISMISS_KEY, String(Date.now())); hideBar(); return; }
    if (e.target.closest("[data-install-copy]")) {
      const url = location.origin + location.pathname;
      try { await navigator.clipboard.writeText(url); toast("Tautan disalin. Tempel di Chrome atau Safari."); }
      catch { toast(`Buka alamat ini di Chrome atau Safari: ${esc(url)}`); }
    }
  });
  render();
}
