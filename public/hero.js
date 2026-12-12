// Hero tamu bergaya Kite: kartu anggota hologram yang miring mengikuti kursor,
// stiker yang bergeser berlawanan arah, dan isi stiker dari kiriman teratas.

const MIN_LIKES = 5; // kiriman yang baru masuk belum tentu sudah diperiksa sesama anggota
const WARNA = ["var(--lilac)", "var(--mint)", "var(--kuning)", "var(--pink)"];

export function initHero(hero, { onOpen } = {}) {
  const card = hero.querySelector(".holo__card");
  const shadow = hero.querySelector(".holo__shadow");
  const stickers = [...hero.querySelectorAll(".hero__st")];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  // posisi kursor dinormalkan (-0.5..0.5), dihaluskan dengan pegas sederhana
  let tx = 0, ty = 0, x = 0, y = 0, vx = 0, vy = 0;
  let pointer = false, raf = 0, visible = true, t0 = performance.now();

  const paint = () => {
    const lerp = (a, b, k) => a + (b - a) * k;
    card.style.setProperty("--ry", (x * 48).toFixed(2) + "deg");
    card.style.setProperty("--rx", (-y * 36).toFixed(2) + "deg");
    card.style.setProperty("--gx", ((x + .5) * 100).toFixed(1) + "%");
    card.style.setProperty("--gy", ((y + .5) * 100).toFixed(1) + "%");
    card.style.setProperty("--tx", lerp(44, 66, x + .5).toFixed(1) + "%");
    card.style.setProperty("--ty", lerp(30, 50, y + .5).toFixed(1) + "%");
    card.style.setProperty("--foil", ((x + .5) * 100).toFixed(1) + "%");
    card.style.setProperty("--hue", (x * 80).toFixed(1) + "deg");
    shadow.style.setProperty("--shx", (-x * 60).toFixed(1) + "px");
    for (const s of stickers) {
      const d = +s.dataset.depth || 1;
      s.style.setProperty("--px", (x * 36 * d).toFixed(1) + "px");
      s.style.setProperty("--py", (y * 28 * d).toFixed(1) + "px");
    }
  };

  const tick = (now) => {
    raf = 0;
    if (!pointer) { // tanpa kursor kartu tetap melayang pelan supaya kilaunya hidup
      tx = Math.sin((now - t0) / 1500) * .22;
      ty = Math.cos((now - t0) / 2100) * .14;
    }
    vx = (vx + (tx - x) * .08) * .78;
    vy = (vy + (ty - y) * .08) * .78;
    x += vx; y += vy;
    paint();
    loop();
  };
  const loop = () => { if (!raf && visible && !hero.hidden && !reduce.matches) raf = requestAnimationFrame(tick); };

  hero.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || reduce.matches) return;
    const r = hero.getBoundingClientRect();
    pointer = true;
    tx = (e.clientX - r.left) / r.width - .5;
    ty = (e.clientY - r.top) / r.height - .5;
    loop();
  });
  hero.addEventListener("pointerleave", () => { pointer = false; });

  new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    if (visible) loop(); else if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }).observe(hero);
  new MutationObserver(loop).observe(hero, { attributes: true, attributeFilter: ["hidden"] });
  reduce.addEventListener?.("change", () => { x = y = 0; paint(); loop(); });
  paint();
  loop();

  // stiker "dukung" bisa diklik untuk membuka kiriman yang ditampilkannya
  const note = hero.querySelector(".hero__st--note");
  let noteId = null;
  note.addEventListener("click", () => { if (noteId) onOpen?.(noteId); });

  return {
    setPosts(all) {
      const top = (all || [])
        .filter((p) => !p.hidden && (p.like_count || 0) >= MIN_LIKES)
        .sort((a, b) => b.like_count - a.like_count);

      const who = hero.querySelector("#heroNoteWho");
      const val = hero.querySelector("#heroNoteVal");
      const best = top[0];
      noteId = best ? best.id : null;
      note.classList.toggle("is-link", !!best);
      if (best) {
        const name = best.author?.city ? "Termul " + best.author.city : best.author?.name || "Anggota";
        who.textContent = name + " didukung";
        val.textContent = "+" + best.like_count.toLocaleString("id-ID") + " dukungan";
      } else {
        who.textContent = "Kiriman sesama anggota";
        val.textContent = "Tekan Dukung";
      }

      // baris bukti: inisial penulis teratas dan kota asal mereka, hanya dari data sungguhan
      const proof = hero.querySelector("#heroProof");
      const authors = [];
      const seen = new Set();
      for (const p of top) {
        if (p.author && !seen.has(p.user_id)) { seen.add(p.user_id); authors.push(p.author); }
        if (authors.length === 4) break;
      }
      const cities = [...new Set(authors.map((a) => a.city).filter(Boolean))].slice(0, 3);
      if (!authors.length || !cities.length) { proof.hidden = true; return; }
      const avas = hero.querySelector("#heroAvas");
      avas.replaceChildren(...authors.map((a, i) => {
        const el = document.createElement("i");
        el.style.background = WARNA[i % WARNA.length];
        el.textContent = (a.name || "?").trim().charAt(0).toUpperCase();
        return el;
      }));
      const list = cities.length > 1 ? cities.slice(0, -1).join(", ") + " dan " + cities.at(-1) : cities[0];
      hero.querySelector("#heroProofText").textContent = "Anggota dari " + list + " sudah bercerita";
      proof.hidden = false;
    },
  };
}
