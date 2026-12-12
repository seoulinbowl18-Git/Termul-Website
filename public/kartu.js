// Kartu anggota Ternak Mulyono: kartu di Profilku, QR, simpan sebagai gambar, dan hasil cek kartu dari QR.
import { CFG, esc, initials, avatarHTML } from "./core.js";

const monthYear = (iso) => new Date(iso).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
export const BRAND = "Ternak Mulyono";

/** Alamat yang dibuka saat QR dipindai. Selalu ke alamat utama, supaya QR tetap berlaku di mana pun kartu dibuka. */
export function cardURL(token) {
  const base = CFG.HOME_URL || location.origin + location.pathname.replace(/[^/]*$/, "");
  return `${base}?kartu=${encodeURIComponent(token)}`;
}

let qrLib;
async function makeQR(text) {
  qrLib ||= import("./vendor/qrcode.js").then((m) => m.default);
  const qrcode = await qrLib;
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  return q;
}

/** QR sebagai SVG: satu path per baris modul gelap, tajam di ukuran berapa pun. */
export async function qrSVG(text, label = "Kode QR kartu anggota") {
  const q = await makeQR(text), n = q.getModuleCount(), m = 3, size = n + m * 2;
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n;) {
      if (!q.isDark(r, c)) { c++; continue; }
      let e = c;
      while (e < n && q.isDark(r, e)) e++;
      d += `M${c + m} ${r + m}h${e - c}v1h${c - e}z`;
      c = e;
    }
  }
  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${esc(label)}"><rect width="${size}" height="${size}" style="fill:#fff;stroke:none"/><path d="${d}" style="fill:#141217;stroke:none"/></svg>`;
}

/* ---------- barcode garis Code 128 (set B) untuk scanner kasir ---------- */
// lebar batang/spasi tiap simbol 0..105, lalu simbol stop
const C128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 " +
  "123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 " +
  "111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 " +
  "231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 " +
  "141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 " +
  "124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 " +
  "311141 411131 211412 211214 211232 2331112").split(" ");

/** Batang Code 128-B: daftar [posisi, lebar] dalam satuan modul, plus lebar total (sudah termasuk zona sepi 10 modul). */
export function code128(text) {
  const vals = [...text].map((ch) => { const v = ch.charCodeAt(0) - 32; if (v < 0 || v > 94) throw new Error("Karakter barcode tidak didukung"); return v; });
  const sum = vals.reduce((a, v, i) => a + v * (i + 1), 104);
  const seq = [104, ...vals, sum % 103, 106];
  const bars = [];
  let x = 10;
  for (const sym of seq) {
    [...C128[sym]].forEach((w, i) => { w = +w; if (i % 2 === 0) bars.push([x, w]); x += w; });
  }
  return { bars, width: x + 10 };
}

export function barcodeSVG(text) {
  const { bars, width } = code128(text);
  const d = bars.map(([x, w]) => `M${x} 0h${w}v1h-${w}z`).join("");
  return `<svg viewBox="0 0 ${width} 1" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Barcode ${esc(text)}"><rect width="${width}" height="1" style="fill:#fff;stroke:none"/><path d="${d}" style="fill:#141217;stroke:none"/></svg>`;
}

/** Isi semua [data-qr] di dalam root. */
export async function fillQR(root) {
  for (const el of root.querySelectorAll("[data-qr]")) {
    const text = el.dataset.qr;
    if (el.dataset.qrDone === text) continue;
    el.dataset.qrDone = text;
    el.innerHTML = await qrSVG(text);
  }
}

/** Kartu fisik versi layar. u = akun sendiri (punya u.card). */
export function memberCardHTML(u) {
  const c = u.card;
  return `<div class="kartu__card">
      <div class="kartu__band" aria-hidden="true"></div>
      <p class="kartu__brand"><img class="kartu__mark" src="icons/mark.svg" alt="">${BRAND}<small>Kartu anggota</small></p>
      <div class="kartu__main">
        <div class="kartu__who">
          ${avatarHTML(u, "kartu__ava")}
          <div class="kartu__txt">
            <p class="kartu__name">${esc(u.name || "Anggota baru")}</p>
            <p class="kartu__posko">${u.city ? `Termul ${esc(u.city)}` : "Kota belum diisi"}</p>
          </div>
        </div>
        <dl class="kartu__meta">
          <div><dt>No. anggota</dt><dd class="kartu__no">${esc(c.code)}</dd></div>
          <div><dt>Anggota sejak</dt><dd>${esc(monthYear(c.since))}</dd></div>
        </dl>
        <button class="kartu__qr" data-card-zoom aria-label="Perbesar QR untuk dipindai"><span data-qr="${esc(cardURL(c.token))}"></span></button>
        <div class="kartu__bar">${barcodeSVG(c.code)}</div>
      </div>
    </div>
    <p class="kartu__note">Tunjukkan QR ini ke panitia atau sesama anggota. Siapa pun yang memindainya dengan kamera HP bisa memastikan kamu anggota ${BRAND}. Barcode garis berisi nomor anggotamu, untuk scanner di meja pendaftaran.</p>
    <div class="kartu__acts">
      <button class="btn btn--primary btn--sm" data-card-zoom>Perbesar QR</button>
      <button class="btn btn--share btn--sm" data-card-share>Bagikan kartu</button>
      <button class="btn btn--ghost btn--sm" data-card-save>Simpan gambar kartu</button>
      <button class="btn btn--ghost btn--sm" data-card-rotate>Ganti kode QR</button>
    </div>`;
}

/** Akun Google tidak punya nomor WA terverifikasi, jadi belum dapat kartu. */
export function noCardHTML() {
  return `<div class="kartu__none">
      <div class="kartu__band" aria-hidden="true"></div>
      <div class="kartu__none-body">
        <p class="kartu__none-t">Dapatkan kartu anggota ${BRAND}</p>
        <p>Hubungkan nomor WhatsApp-mu. Kami kirim 6 digit kode ke WhatsApp. Setelah kodenya cocok, nomor anggota, QR, dan barcode langsung jadi. Nomormu tidak ditampilkan ke anggota lain.</p>
        <button class="btn btn--wa btn--sm" data-link-phone>Hubungkan nomor WhatsApp</button>
      </div>
    </div>`;
}

/** Isi jendela QR besar. */
export function zoomHTML(u) {
  return `<p class="qrz__name">${esc(u.name || "Anggota")}</p>
    <p class="qrz__no">${esc(u.card.code)}</p>
    <div class="qrz__qr" data-qr="${esc(cardURL(u.card.token))}"></div>
    <div class="qrz__bar">${barcodeSVG(u.card.code)}</div>
    <p class="qrz__hint">Naikkan kecerahan layar supaya QR dan barcode mudah dipindai.</p>`;
}

/** Hasil cek kartu dari QR. r = jawaban server, atau { error }. */
export function verifyHTML(r, { loading = false } = {}) {
  if (loading) return `<div class="cek cek--loading"><p class="cek__state">Memeriksa kartu…</p></div>`;
  if (r.error && !r.notFound) {
    return `<div class="cek cek--bad">
        <h2 class="sheet__title" id="cekTitle">Kartu belum bisa diperiksa</h2>
        <p class="cek__lede">${esc(r.error)}</p>
        <div class="cek__acts"><button class="btn btn--primary btn--sm" data-cek-retry>Coba lagi</button></div>
      </div>`;
  }
  if (r.error) {
    return `<div class="cek cek--bad">
        <p class="cek__stamp">Tidak dikenali</p>
        <h2 class="sheet__title" id="cekTitle">Kartu tidak ditemukan</h2>
        <p class="cek__lede">QR ini bukan kartu anggota ${BRAND} yang berlaku. Mungkin pemiliknya sudah mengganti kode QR, atau QR-nya bukan dari ${BRAND}.</p>
      </div>`;
  }
  if (r.status !== "aktif") {
    return `<div class="cek cek--bad">
        <p class="cek__stamp">Tidak berlaku</p>
        <h2 class="sheet__title" id="cekTitle">${esc(r.code)}</h2>
        <p class="cek__lede">Kartu ini sedang tidak berlaku karena akunnya dibatasi moderator.</p>
      </div>`;
  }
  return `<div class="cek cek--ok">
      <p class="cek__stamp">Anggota terdaftar</p>
      <div class="cek__who">${avatarHTML(r, "ava--xl")}
        <div><h2 class="sheet__title" id="cekTitle">${esc(r.name || "Anggota")}</h2>
          <p class="cek__posko">${r.city ? `Termul ${esc(r.city)}` : "Kota belum diisi"}</p></div>
      </div>
      <dl class="cek__meta">
        <div><dt>No. anggota</dt><dd>${esc(r.code)}</dd></div>
        <div><dt>Anggota sejak</dt><dd>${esc(monthYear(r.since))}</dd></div>
      </dl>
      <p class="cek__lede">Cocokkan nama dan foto dengan orang yang menunjukkan kartu.</p>
      <div class="cek__acts"><button class="btn btn--primary btn--sm" data-profile="${esc(r.id)}">Lihat profil</button></div>
    </div>`;
}

/* ---------- simpan kartu sebagai gambar PNG (ukuran KTP, 300 dpi) ---------- */
const INK = "#141217", PAPER = "#FFFDF9", RED = "#C2410C", MUTED = "#6A6370", BLUE = "#4B2FB8";

function loadImg(src) {
  return new Promise((res) => {
    if (!src) return res(null);
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function fitText(g, text, max, size, family, weight = "") {
  let s = size;
  do { g.font = `${weight} ${s}px ${family}`; } while (g.measureText(text).width > max && (s -= 2) > 20);
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

async function drawCard(u, photo) {
  const W = 1011, H = 638, c = u.card;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d");
  const display = '"Bagel Fat One", "Gabarito", sans-serif', body = '"Gabarito", system-ui, sans-serif';

  // badan kartu
  rrect(g, 0, 0, W, H, 40); g.fillStyle = PAPER; g.fill();
  g.save(); rrect(g, 0, 0, W, H, 40); g.clip();
  // pita kotak-kotak merah-biru di atas
  const bh = 92, k = 23;
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, bh);
  g.fillStyle = "rgba(200,16,46,.82)"; for (let x = 0; x < W; x += k * 2) g.fillRect(x, 0, k, bh);
  g.fillStyle = "rgba(27,42,107,.78)"; for (let y = 0; y < bh; y += k * 2) g.fillRect(0, y, W, k);
  g.fillStyle = INK; g.fillRect(0, bh, W, 5);
  g.restore();
  rrect(g, 3, 3, W - 6, H - 6, 38); g.lineWidth = 6; g.strokeStyle = INK; g.stroke();

  // merek
  g.fillStyle = INK; g.textBaseline = "alphabetic";
  const mark = await loadImg("icons/mark.svg");
  const bx = mark ? 140 : 56;
  if (mark) g.drawImage(mark, 56, 128, 70, 70);
  g.font = `44px ${display}`; g.fillText(BRAND, bx, 168);
  g.font = `600 26px ${body}`; g.fillStyle = MUTED; g.fillText("Kartu anggota", bx, 204);

  // foto
  const px = 56, py = 246, ps = 176;
  g.save(); rrect(g, px, py, ps, ps, 16); g.clip();
  if (photo) {
    const s = Math.min(photo.naturalWidth, photo.naturalHeight);
    g.drawImage(photo, (photo.naturalWidth - s) / 2, (photo.naturalHeight - s) / 2, s, s, px, py, ps, ps);
  } else {
    g.fillStyle = "#FFE15A"; g.fillRect(px, py, ps, ps);
    g.fillStyle = INK; g.font = `72px ${display}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(initials(u.name || "Anggota"), px + ps / 2, py + ps / 2 + 4);
    g.textAlign = "left"; g.textBaseline = "alphabetic";
  }
  g.restore();
  rrect(g, px, py, ps, ps, 16); g.lineWidth = 5; g.strokeStyle = INK; g.stroke();

  // nama dan posko
  const tx = 262, tmax = 600 - tx;
  g.fillStyle = INK; const nm = fitText(g, u.name || "Anggota baru", tmax, 54, display); g.fillText(nm, tx, 300);
  g.fillStyle = RED; const pk = fitText(g, u.city ? `Termul ${u.city}` : "Anggota", tmax, 32, body, "700"); g.fillText(pk, tx, 346);
  g.fillStyle = MUTED; g.font = `600 24px ${body}`; g.fillText(`Anggota sejak ${monthYear(c.since)}`, tx, 392);

  // nomor anggota dan barcode garisnya
  g.fillStyle = MUTED; g.font = `600 24px ${body}`; g.fillText("No. anggota", 56, 466);
  g.fillStyle = INK; g.font = `44px ${display}`; g.fillText(c.code, 56, 514);
  const bc = code128(c.code), mod = Math.max(2, Math.floor(540 / bc.width)), by = 532, bhh = 74;
  g.fillStyle = "#fff"; g.fillRect(56, by, bc.width * mod, bhh);
  g.fillStyle = INK; for (const [x, w] of bc.bars) g.fillRect(56 + x * mod, by, w * mod, bhh);

  // QR dengan bingkai tebal dan bayangan keras
  const q = await makeQR(cardURL(c.token)), n = q.getModuleCount();
  const qs = 300, qx = W - qs - 56, qy = 150, cell = (qs - 36) / n;
  g.fillStyle = BLUE; rrect(g, qx + 10, qy + 10, qs, qs, 18); g.fill();
  g.fillStyle = "#fff"; rrect(g, qx, qy, qs, qs, 18); g.fill();
  g.lineWidth = 5; g.strokeStyle = INK; g.stroke();
  g.fillStyle = INK;
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) {
    if (q.isDark(r, col)) g.fillRect(Math.floor(qx + 18 + col * cell), Math.floor(qy + 18 + r * cell), Math.ceil(cell), Math.ceil(cell));
  }
  g.fillStyle = MUTED; g.font = `600 22px ${body}`; g.textAlign = "center";
  g.fillText("Pindai untuk cek keanggotaan", qx + qs / 2, qy + qs + 52);
  g.textAlign = "left";
  return cv;
}

/** Gambar PNG kartu. Foto dari situs lain yang menolak dipakai di kanvas diganti inisial. */
export async function cardPNG(u) {
  await Promise.all([document.fonts.load('44px "Bagel Fat One"'), document.fonts.load('600 24px "Gabarito"'), document.fonts.load('700 32px "Gabarito"')]).catch(() => {});
  const toBlob = (cv) => new Promise((res, rej) => { try { cv.toBlob((b) => (b ? res(b) : rej(new Error("kosong"))), "image/png"); } catch (e) { rej(e); } });
  const photo = await loadImg(u.avatar_url);
  try { return await toBlob(await drawCard(u, photo)); } catch { return toBlob(await drawCard(u, null)); }
}
