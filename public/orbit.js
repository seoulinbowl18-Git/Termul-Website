// Cincin kartu yang mengorbit lambang Termul di banner hero.
// Tiap kartu adalah panel melengkung: dipotong menjadi pita-pita tipis yang disusun di permukaan silinder,
// lalu seluruh cincin dimiringkan dan diputar pelan. Kartu di sisi belakang tampil polos abu-abu.
// Diadaptasi dari pola "orbit cards hero" ke JavaScript biasa tanpa React.

const R = 300;           // jari-jari cincin (px panggung)
const MAXSTEP = 3.4;     // lebar sudut maksimum tiap pita, makin kecil makin halus lengkungnya
const TURN_S = 52;       // detik untuk satu putaran penuh
const MIN_LIKES = 5;     // foto kiriman baru tampil di cincin setelah minimal 5 dukungan
const STAGE_W = 1100;

const ICON = {
  cerita: '<path d="M6 1.3C3.2 1.3 1.2 3.1 1.2 5.4c0 1.2.6 2.3 1.6 3l-.4 2 2.1-1.1c.5.1 1 .2 1.5.2 2.8 0 4.8-1.8 4.8-4.1S8.8 1.3 6 1.3z"/>',
  foto: '<path d="M1.5 3.5h2l1-1.3h3l1 1.3h2v6h-9z"/><circle cx="6" cy="6.3" r="1.7"/>',
  dukung: '<path d="M3.5 10V5.2L6 1.5c.8 0 1.2.6 1 1.4L6.6 4.6h3c.6 0 1 .5.9 1.1l-.7 3.4c-.1.5-.5.9-1 .9z M1.3 5.2h2.2V10H1.3z"/>',
  sebar: '<path d="M8.5 1.5 10.5 3.5 8.5 5.5 M10.5 3.5H6a3.5 3.5 0 0 0 0 7h1"/>',
  lapor: '<path d="M2.2 10.5V1.6 M2.2 2h6.6l-1.4 2.2 1.4 2.2H2.2"/>',
};

/* Kartu tetap: apa yang bisa dilakukan anggota. Bukan kiriman palsu. */
const FEATURES = [
  { ic: "cerita", tone: "merah", t: "Cerita", s: "Kerja baik di sekitarmu" },
  { ic: "foto", tone: "biru", t: "Foto & video", s: "Kegiatan di posko" },
  { ic: "dukung", tone: "kuning", t: "Dukung", s: "Kiriman sesama anggota" },
  { ic: "sebar", tone: "wa", t: "Sebarkan", s: "Ke grup WA keluarga" },
  { ic: "lapor", tone: "biru", t: "Laporkan", s: "Hoaks dan spam" },
];

// [sudut, lebar sudut, y, tinggi, jenis, isi]
// jenis: "fitur" (indeks FEATURES), "foto" (slot foto kiriman, kain kalau belum ada), "kain" (warna)
const LAYOUT = [
  [-14, 34, -36, 78, "fitur", 0],
  [22, 26, 64, 92, "foto", 0],
  [58, 32, -18, 74, "fitur", 1],
  [92, 22, 78, 70, "kain", "merah"],
  [124, 30, -40, 80, "foto", 1],
  [160, 33, 52, 74, "fitur", 2],
  [-162, 24, -26, 96, "kain", "biru"],
  [-128, 32, 70, 74, "fitur", 3],
  [-94, 26, -44, 84, "foto", 2],
  [-58, 33, 50, 74, "fitur", 4],
  [-38, 18, -70, 46, "kain", "kuning"],
  [190, 20, -78, 48, "kain", "merah"],
];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function panelHTML(slot, W, H, photos) {
  const [, , , , kind, x] = slot;
  const size = `width:${W}px;height:${H}px`;
  if (kind === "fitur") {
    const f = FEATURES[x];
    return `<div class="opn opn--fitur" style="${size}"><i class="opn__ic opn__ic--${f.tone}"><svg viewBox="0 0 12 12" aria-hidden="true">${ICON[f.ic]}</svg></i>` +
      `<b style="top:${H / 2 - 19}px">${esc(f.t)}</b><small style="top:${H / 2 + 4}px">${esc(f.s)}</small></div>`;
  }
  if (kind === "foto" && photos[x]) {
    const p = photos[x];
    return `<div class="opn opn--foto" style="${size};background-image:url('${esc(p.src)}')"><span class="opn__cap">${esc(p.cap)}</span></div>`;
  }
  const tone = kind === "kain" ? x : ["merah", "biru", "kuning"][x % 3];
  return `<div class="opn opn--kain opn--${tone}" style="${size}"></div>`;
}

/**
 * @param {HTMLElement} hero
 * @param {{ onOpen?: (postId: string) => void }} opts
 */
export function initOrbit(hero, { onOpen } = {}) {
  const box = hero.querySelector(".orbit");
  const spin = hero.querySelector(".orbit__spin");
  const stack = hero.querySelector(".orbit__stack");
  if (!box || !spin) return { setPosts() {} };

  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let panels = [];
  let angle = 0, last = 0, raf = 0, visible = true, hovering = false;

  // Skala panggung 1100px mengikuti lebar hero; di layar sempit sisi kiri-kanan terpotong, bukan mengecil berlebihan.
  const fit = () => {
    const w = box.clientWidth;
    const s = Math.min(1, Math.max(0.52, w / 760));
    box.style.setProperty("--os", s.toFixed(3));
    box.style.setProperty("--ox", ((w - STAGE_W * s) / 2).toFixed(1) + "px");
  };
  new ResizeObserver(fit).observe(box);
  fit();

  function build(photos) {
    spin.textContent = "";
    const rad = Math.PI / 180;
    panels = LAYOUT.map((slot) => {
      const [phi, arc, y, H, kind, x] = slot;
      const n = Math.ceil(arc / MAXSTEP), d = arc / n;
      const W = R * arc * rad, slice = W / n, chord = 2 * R * Math.sin((d * rad) / 2) + 1.2;
      const inner = panelHTML(slot, W.toFixed(1), H, photos);
      const el = document.createElement("div");
      el.className = "orbit__pnl";
      let html = "";
      for (let i = 0; i < n; i++) {
        const a = phi - arc / 2 + d * (i + 0.5);
        html += `<div class="orbit__st" style="width:${chord.toFixed(2)}px;height:${H}px;left:${(-chord / 2).toFixed(2)}px;top:${y - H / 2}px;` +
          `transform:rotateY(${a.toFixed(3)}deg) translateZ(${(R * Math.cos((d * rad) / 2)).toFixed(2)}px)">` +
          `<div style="position:absolute;top:0;left:${(-(i * slice) - (chord - slice) / 2).toFixed(2)}px">${inner}</div></div>`;
      }
      el.innerHTML = html;
      const post = kind === "foto" ? photos[x] : null;
      if (post) {
        el.classList.add("is-link");
        el.addEventListener("click", () => { if (!el.classList.contains("bk")) onOpen?.(post.id); });
      }
      spin.append(el);
      return { el, phi, back: null };
    });
    place();
  }

  function place() {
    spin.style.transform = `rotateY(${angle.toFixed(2)}deg)`;
    for (const p of panels) {
      const b = Math.cos(((p.phi + angle) * Math.PI) / 180) < 0.02;
      if (b !== p.back) { p.back = b; p.el.classList.toggle("bk", b); }
    }
  }

  function frame(t) {
    raf = 0;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    if (!hovering) angle = (angle + dt * (360 / TURN_S)) % 360;
    place();
    kick();
  }
  function kick() {
    if (raf || reduce.matches || !visible || hero.hidden) { if (!raf) last = 0; return; }
    raf = requestAnimationFrame(frame);
  }

  box.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") hovering = true; });
  box.addEventListener("pointerleave", () => { hovering = false; });
  reduce.addEventListener?.("change", () => { place(); kick(); });
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; kick(); }).observe(box);

  build([]);
  kick();

  return {
    /** Foto dari kiriman yang paling banyak didukung mengisi slot foto; inisial penulisnya mengisi tumpukan avatar. */
    setPosts(all = []) {
      const top = all.filter((p) => !p.hidden && (p.like_count || 0) >= MIN_LIKES)
        .sort((a, b) => (b.like_count || 0) - (a.like_count || 0));
      const photos = top.filter((p) => p.media_type === "image" && p.media_url).slice(0, 3).map((p) => ({
        id: p.id, src: p.media_url,
        cap: p.author?.city ? `Posko ${p.author.city}` : (p.author?.name || "Anggota Termul"),
      }));
      build(photos);
      if (stack) {
        const names = [...new Set(top.map((p) => p.author?.name).filter(Boolean))].slice(0, 3);
        const ini = (n) => n.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
        stack.innerHTML = names.map((n, i) => `<i class="orbit__ava orbit__ava--${["merah", "biru", "kuning"][i]}" title="${esc(n)}">${esc(ini(n))}</i>`).join("") +
          '<i class="orbit__ava orbit__ava--plus">+</i>';
      }
      kick();
    },
  };
}
