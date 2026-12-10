// Terowongan perspektif di banner hero.
// Kartu (foto dan kutipan kiriman anggota, atau kain kotak-kotak kalau feed masih kosong)
// terbang dari kejauhan ke arah pengunjung. Digerakkan oleh: satu animasi pembuka saat halaman dibuka,
// lalu oleh scroll halaman biasa (scroll TIDAK dibajak), plus parallax kecil mengikuti kursor.
// Diadaptasi dari pola "perspective tunnel hero" ke JavaScript biasa tanpa React/framer-motion.

const TOTAL = 9;
const STAGGER = 0.55;      // porsi lintasan yang ditempuh tiap kartu
const INTRO_TO = 0.42;     // seberapa jauh animasi pembuka membawa terowongan
const INTRO_MS = 1900;
const MIN_LIKES = 5;     // ambang dukungan agar kiriman tampil di terowongan

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// interpolasi bertahap seperti useTransform: nilai v pada titik-titik xs dipetakan ke ys
function lerpStops(v, xs, ys) {
  if (v <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (v <= xs[i]) { const t = (v - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] + (ys[i] - ys[i - 1]) * t; }
  }
  return ys[ys.length - 1];
}
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/** Tata letak tetap tiap slot (sudut emas, seperti komponen aslinya), didorong ke tepi agar teks di tengah tetap terbaca. */
const SLOTS = Array.from({ length: TOTAL }, (_, i) => {
  const a = i * 137.5 * (Math.PI / 180);
  return {
    cos: Math.cos(a), sin: Math.sin(a),
    rx: 0.34 + (i % 3) * 0.06,
    ry: 0.30 + (i % 2) * 0.08,
    rot: (i % 2 === 0 ? 1 : -1) * (3 + (i % 5) * 2),
    colorway: ["merah", "biru", "kuning"][i % 3],
  };
});

/**
 * @param {HTMLElement} hero  elemen <section class="hero">
 * @param {{ onOpen?: (postId: string) => void }} opts
 */
export function initTunnel(hero, { onOpen } = {}) {
  const stage = hero.querySelector(".tunnel");
  const plane = hero.querySelector(".tunnel__plane");
  if (!stage || !plane) return { setPosts() {} };

  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let cards = [];
  const readMax = () => parseFloat(getComputedStyle(hero).getPropertyValue("--tunnel-max")) || 1;
  let dims = { w: innerWidth, h: hero.offsetHeight || innerHeight, mobile: innerWidth < 768, max: readMax() };
  let intro = 0, introStart = 0;
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  let raf = 0, visible = true;

  function build(items) {
    plane.textContent = "";
    cards = SLOTS.map((slot, i) => {
      const item = items[i] || { kind: "kain" };
      const el = document.createElement(item.postId ? "button" : "div");
      el.className = `tcard tcard--${item.kind} tcard--${slot.colorway}`;
      if (item.postId) {
        el.type = "button";
        el.setAttribute("aria-label", item.label);
        el.addEventListener("click", () => onOpen?.(item.postId));
      } else el.setAttribute("aria-hidden", "true");
      if (item.kind === "foto") {
        const img = new Image();
        img.src = item.src; img.alt = ""; img.draggable = false; img.loading = "eager"; img.decoding = "async";
        img.onerror = () => { el.className = `tcard tcard--kain tcard--${slot.colorway}`; img.remove(); cap.remove(); };
        const cap = document.createElement("span");
        cap.className = "tcard__cap"; cap.textContent = item.caption;
        el.append(img, cap);
      } else if (item.kind === "kutipan") {
        const q = document.createElement("p"); q.className = "tcard__quote"; q.textContent = item.text;
        const who = document.createElement("span"); who.className = "tcard__who"; who.textContent = item.caption;
        el.append(q, who);
      }
      plane.append(el);
      return { el, slot, i };
    });
    paint();
  }

  function progress() {
    if (reduce.matches) return INTRO_TO;
    const rect = hero.getBoundingClientRect();
    const scrolled = clamp(-rect.top / Math.max(1, rect.height), 0, 1);
    return clamp(intro * INTRO_TO + scrolled * (1 - INTRO_TO), 0, 1);
  }

  function paint() {
    const p = progress();
    const { w, h, mobile } = dims;
    const farZ = mobile ? -1200 : -1700, nearZ = mobile ? 320 : 460;
    const cardW = mobile ? clamp(w * 0.32, 104, 150) : clamp(w * 0.15, 150, 230);
    const pan = mobile ? 16 : 40;
    for (const c of cards) {
      const start = (c.i / TOTAL) * (1 - STAGGER);
      const local = clamp((p - start) / STAGGER, 0, 1);
      const z = farZ + (nearZ - farZ) * local;
      const op = lerpStops(local, [0, 0.18, 0.8, 0.96], [0, 1, 1, 0]) * dims.max;
      const x = c.slot.cos * w * c.slot.rx - ptr.x * pan;
      const y = c.slot.sin * h * c.slot.ry - ptr.y * pan;
      const s = c.el.style;
      s.width = cardW + "px";
      s.opacity = op.toFixed(3);
      s.transform = `translate3d(calc(-50% + ${x.toFixed(1)}px), calc(-50% + ${y.toFixed(1)}px), ${z.toFixed(0)}px) rotateZ(${c.slot.rot}deg)`;
      s.visibility = op < 0.01 ? "hidden" : "visible";
      s.pointerEvents = op > 0.6 * dims.max ? "auto" : "none";
    }
  }

  function frame(t) {
    raf = 0;
    if (!reduce.matches) {
      if (!introStart) introStart = t;
      intro = easeOut(clamp((t - introStart) / INTRO_MS, 0, 1));
      ptr.x += (ptr.tx - ptr.x) * 0.08;
      ptr.y += (ptr.ty - ptr.y) * 0.08;
    }
    paint();
    const settling = intro < 1 || Math.abs(ptr.tx - ptr.x) > 0.001 || Math.abs(ptr.ty - ptr.y) > 0.001;
    if (settling && visible) kick();
  }
  const kick = () => { if (!raf && !hero.hidden) raf = requestAnimationFrame(frame); };

  const measure = () => { dims = { w: innerWidth, h: hero.offsetHeight || innerHeight, mobile: innerWidth < 768, max: readMax() }; kick(); };
  addEventListener("resize", measure, { passive: true });
  addEventListener("scroll", kick, { passive: true });
  addEventListener("pointermove", (e) => {
    if (reduce.matches || e.pointerType === "touch") return;
    ptr.tx = (e.clientX / innerWidth - 0.5) * 2;
    ptr.ty = (e.clientY / innerHeight - 0.5) * 2;
    kick();
  }, { passive: true });
  reduce.addEventListener?.("change", kick);
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) kick(); }).observe(hero);

  build([]);
  kick();

  return {
    /**
     * Isi kartu dari kiriman yang paling banyak didukung: foto dan kutipan teks berselang-seling.
     * Hanya kiriman dengan minimal 5 dukungan, supaya kiriman baru yang belum disaring komunitas
     * (misalnya spam atau hoaks yang belum sempat dilaporkan) tidak tampil di halaman depan.
     * Slot yang kosong diisi kain kotak-kotak.
     */
    setPosts(all = []) {
      const posts = all.filter((p) => !p.hidden && (p.like_count || 0) >= MIN_LIKES)
        .sort((a, b) => (b.like_count || 0) - (a.like_count || 0));
      const fotos = posts.filter((p) => p.media_type === "image" && p.media_url).map((p) => ({
        kind: "foto", src: p.media_url, postId: p.id,
        caption: p.author?.city ? `Posko ${p.author.city}` : (p.author?.name || "Anggota Termul"),
        label: `Buka kiriman foto dari ${p.author?.name || "anggota"}`,
      }));
      const quotes = posts.filter((p) => !p.media_url && (p.body || "").trim().length >= 12).map((p) => {
        const t = p.body.trim().replace(/\s+/g, " ");
        return {
          kind: "kutipan", postId: p.id, text: t.length > 90 ? t.slice(0, 88).replace(/\s\S*$/, "") + "…" : t,
          caption: p.author?.name || "Anggota Termul",
          label: `Buka kiriman dari ${p.author?.name || "anggota"}`,
        };
      });
      // selang-seling foto dan kutipan supaya terowongan tidak seragam
      const mixed = [];
      while ((fotos.length || quotes.length) && mixed.length < TOTAL) {
        if (fotos.length) mixed.push(fotos.shift());
        if (quotes.length && mixed.length < TOTAL && (mixed.length % 3 === 1 || !fotos.length)) mixed.push(quotes.shift());
      }
      build(mixed);
      kick();
    },
  };
}
