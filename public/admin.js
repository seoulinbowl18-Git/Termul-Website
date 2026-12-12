/* Termul — panel admin: angka ringkas dan pengaturan peran */
import { HOME, $, $$, esc, fmtN, timeAgo, toast, avatarHTML, createBackend, maskPhone, rupiah } from "./core.js";

const st = { api: null, user: null, q: "", role: "", users: [], seq: 0, und: null, arming: false, rolling: false };
const ROLE_LABEL = { anggota: "Anggota", moderator: "Moderator", admin: "Admin" };
const STATS = [
  ["members", "Anggota", "new_members_7d", "baru minggu ini"],
  ["posts", "Kiriman", "new_posts_7d", "baru minggu ini"],
  ["comments", "Komentar"],
  ["open_reports", "Laporan menunggu", null, null, "moderasi.html"],
  ["restricted", "Akun dibatasi"],
  ["mod_actions_7d", "Keputusan moderator", null, "7 hari terakhir"],
  ["moderators", "Moderator"],
  ["admins", "Admin"],
];

function showGate(kind) {
  $("#admShell").hidden = true;
  const g = $("#gate");
  g.hidden = false;
  g.innerHTML = kind === "guest"
    ? `<div class="gate__card"><h2>Masuk dulu</h2><p>Panel ini hanya untuk admin Termul. Masuk dengan akun adminmu di halaman utama.</p>
       <a class="btn btn--primary" href="${HOME}">Ke halaman masuk</a></div>`
    : `<div class="gate__card"><h2>Khusus admin</h2>
       <p>Akun <strong>${esc(st.user.name || "ini")}</strong> belum punya akses admin. Peran admin pertama dipasang lewat perintah <code>npm run admin</code> di server.</p>
       ${st.api.mode === "demo"
        ? `<button class="btn btn--primary" id="beAdmin">Jadikan saya admin (khusus demo)</button><p class="gate__fine">Di mode demo, tombol ini hanya mengubah data di browser ini.</p>`
        : `<a class="btn btn--ghost" href="${HOME}">Kembali ke feed</a>`}</div>`;
  $("#beAdmin")?.addEventListener("click", () => st.api.becomeAdminDemo());
}

function renderWho() {
  $("#admWho").innerHTML = `${st.api.mode === "demo" ? '<span class="demo-flag">Mode demo</span>' : ""}
    ${st.user ? `<span class="mod__me">${avatarHTML(st.user, "ava--sm")}<span>${esc(st.user.name || "Admin")}</span></span>` : ""}
    <a class="btn btn--ghost btn--sm" href="${HOME}">Ke feed</a>`;
}

async function loadStats() {
  try {
    const d = await st.api.adminStats();
    $("#stats").innerHTML = STATS.map(([k, label, sub, subLabel, href]) => `
      <div class="adm__stat${k === "open_reports" && d[k] ? " is-hot" : ""}">
        <dt>${label}</dt>
        <dd><span class="adm__n">${fmtN(d[k] || 0)}</span>
          ${sub ? `<small>+${fmtN(d[sub] || 0)} ${subLabel}</small>` : subLabel ? `<small>${subLabel}</small>` : ""}
          ${href && d[k] ? `<a href="${href}">Buka antrean</a>` : ""}</dd>
      </div>`).join("");
  } catch (e) { $("#stats").innerHTML = `<p class="adm__err">${esc(e.message || "Angka gagal dimuat.")}</p>`; }
}

function userRow(u) {
  const self = u.id === st.user.id;
  const r = u.restriction;
  return `<li class="adm__u" data-id="${esc(u.id)}">
    ${avatarHTML(u)}
    <div class="adm__who">
      <p class="adm__name">${esc(u.name || "Tanpa nama")}${u.owner ? ' <span class="adm__you adm__owner">Pemilik</span>' : ""}${self ? ' <span class="adm__you">Kamu</span>' : ""}</p>
      <p class="adm__meta">${[u.member_code, u.city, u.contact, `${fmtN(u.post_count || 0)} kiriman`, u.created_at ? `gabung ${timeAgo(u.created_at)}` : ""].filter(Boolean).map(esc).join(" · ")}</p>
      ${r ? `<p class="adm__restr">${r.status === "diblokir" ? "Diblokir" : "Dibisukan"}</p>` : ""}
    </div>
    <div class="adm__set">
      <label class="sr-only" for="role-${esc(u.id)}">Peran ${esc(u.name || "anggota")}</label>
      <select id="role-${esc(u.id)}" class="adm__select" data-was="${u.role}" ${self || u.owner ? "disabled" : ""}>
        ${Object.entries(ROLE_LABEL).map(([k, l]) => `<option value="${k}" ${k === u.role ? "selected" : ""}>${l}</option>`).join("")}
      </select>
      <button class="btn btn--primary btn--sm adm__save" hidden>Simpan</button>
    </div>
  </li>`;
}

async function loadUsers() {
  const my = ++st.seq;
  $("#users").innerHTML = '<li class="skeleton"></li>';
  try {
    const list = await st.api.adminUsers(st.q, st.role);
    if (my !== st.seq) return;
    st.users = list;
    $("#users").innerHTML = list.length ? list.map(userRow).join("")
      : `<li class="adm__none">Tidak ada anggota yang cocok${st.q ? ` dengan “${esc(st.q)}”` : ""}.</li>`;
  } catch (e) { if (my === st.seq) $("#users").innerHTML = `<li class="adm__none">${esc(e.message || "Daftar gagal dimuat.")}</li>`; }
}

function bind() {
  let t = 0;
  $("#q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value.trim(); loadUsers(); }, 250); });
  $("#findForm").addEventListener("submit", (e) => { e.preventDefault(); st.q = $("#q").value.trim(); loadUsers(); });
  $("#roleFilter").addEventListener("click", (e) => {
    const b = e.target.closest("[data-role]"); if (!b) return;
    $$("#roleFilter button").forEach((x) => { x.classList.toggle("is-active", x === b); x.setAttribute("aria-checked", x === b); });
    st.role = b.dataset.role; loadUsers();
  });
  $("#users").addEventListener("change", (e) => {
    const sel = e.target.closest(".adm__select"); if (!sel) return;
    const save = sel.parentElement.querySelector(".adm__save");
    save.hidden = sel.value === sel.dataset.was;
    save.textContent = `Jadikan ${ROLE_LABEL[sel.value].toLowerCase()}`;
  });
  $("#users").addEventListener("click", async (e) => {
    const btn = e.target.closest(".adm__save"); if (!btn) return;
    const li = btn.closest(".adm__u"), sel = li.querySelector(".adm__select");
    const u = st.users.find((x) => x.id === li.dataset.id);
    const role = sel.value;
    if (role === "admin" && !confirm(`Jadikan ${u.name || "anggota ini"} admin? Admin bisa mengubah peran semua anggota, termasuk mencabut peranmu.`)) return;
    btn.disabled = true;
    try {
      await st.api.adminSetRole(u, role);
      u.role = role; sel.dataset.was = role; btn.hidden = true;
      toast(`${u.name || "Anggota"} sekarang ${ROLE_LABEL[role].toLowerCase()}.`);
      loadStats();
    } catch (err) { toast(err.message || "Peran gagal diubah."); }
    finally { btn.disabled = false; }
  });
}

(async function boot() {
  st.api = await createBackend();
  document.querySelectorAll('a[href="./"]').forEach((a) => { a.href = HOME; });
  bind();
  bindUnd();
  bindEvents();
  let ready = false;
  st.api.onAuth((user) => {
    const changed = (user?.id || null) !== (st.user?.id || null) || user?.role !== st.user?.role;
    st.user = user;
    renderWho();
    if (ready && !changed) return;
    ready = true;
    if (!user) return showGate("guest");
    if (user.role !== "admin") return showGate("member");
    $("#gate").hidden = true;
    $("#admShell").hidden = false;
    loadStats();
    loadUnd();
    loadEvents();
    loadUsers();
    if (location.hash === "#acara") setTimeout(() => $("#acara").scrollIntoView({ block: "start" }), 300);
  });
})();


/* ---------------- Undian arisan ---------------- */
const num = (n) => Number(n || 0).toLocaleString("id-ID");
const fmtTime = (iso) => new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function undStatusHTML(d) {
  const pct = Math.min(100, Math.round((d.members / d.target) * 100));
  return `<p class="und__count"><b>${num(d.members)}</b> dari ${num(d.target)} anggota</p>
    <div class="und__bar" role="progressbar" aria-valuemin="0" aria-valuemax="${d.target}" aria-valuenow="${d.members}" aria-label="Anggota terdaftar"><span style="width:${pct}%"></span></div>
    <p class="und__state ${d.active ? "is-on" : ""}">${d.active ? "Undian aktif. Siap dikocok." : `Undian terbuka setelah ${num(d.target)} anggota. Kurang ${num(d.target - d.members)} lagi.`}</p>
    <dl class="und__facts">
      <div><dt>Peserta</dt><dd>${num(d.eligible)} nomor WA</dd></div>
      ${d.prizes.map((p) => `<div><dt>Hadiah ke-${p.rank}</dt><dd>${rupiah(p.amount)}</dd></div>`).join("")}
    </dl>
    <p class="und__fine">Peserta: anggota dengan nomor WhatsApp terverifikasi, 1 nomor = 1 tiket. Admin dan akun yang diblokir tidak ikut. Pemenang ke-1 tidak bisa terpilih lagi di putaran yang sama.</p>`;
}

function undActsHTML() {
  const d = st.und;
  if (st.rolling) return `<p class="und__busy">Mengocok…</p>`;
  if (!d.active) return `<button class="btn btn--primary" disabled>Kocok undian</button><p class="und__note">Tombol menyala otomatis saat anggota mencapai ${num(d.target)}.</p>`;
  if (st.arming) return `<p class="und__ask">Kocok sekarang? Hasilnya langsung tersimpan dan tampil di halaman depan, tidak bisa dibatalkan.</p>
    <div class="und__row"><button class="btn btn--primary" data-und="go">Ya, kocok sekarang</button><button class="btn btn--ghost" data-und="cancel">Batal</button></div>`;
  return `<button class="btn btn--primary" data-und="arm">Kocok undian</button>`;
}

function winnerRow(d, w) {
  const sent = w.status === "terkirim";
  return `<li class="und__w">
    <span class="und__rank">${w.rank}</span>
    <div class="und__wwho"><p class="und__wname">${esc(w.name || "Anggota")}${w.member_code ? ` <small>${esc(w.member_code)}</small>` : ""}</p>
      <p class="und__wmeta">${[w.phone, w.city].filter(Boolean).map(esc).join(" · ")}</p></div>
    <span class="und__prize">${rupiah(w.prize)}</span>
    <div class="und__wst">
      <span class="und__pill ${sent ? "is-sent" : ""}">${sent ? `Terkirim${w.sent_at ? " " + esc(timeAgo(w.sent_at)) : ""}` : "Belum dikirim"}</span>
      <button class="btn btn--ghost btn--sm" data-und-status="${sent ? "belum dikirim" : "terkirim"}" data-round="${d.round}" data-rank="${w.rank}">${sent ? "Batalkan" : "Tandai terkirim"}</button>
    </div>
  </li>`;
}

function undHistoryHTML(d) {
  if (!d.draws.length) return `<p class="adm__none und__none">Belum ada undian.</p>`;
  return d.draws.map((x) => `<article class="und__round">
      <header><h4>Putaran ${x.round}</h4><p>${esc(fmtTime(x.drawn_at))} · ${num(x.pool_size)} peserta${x.drawn_by ? ` · dikocok ${esc(x.drawn_by)}` : ""}</p></header>
      <ol class="und__ws">${x.winners.map((w) => winnerRow(x, w)).join("")}</ol>
    </article>`).join("");
}

function renderUnd() {
  const d = st.und; if (!d) return;
  $("#undStatus").innerHTML = undStatusHTML(d);
  $("#undActs").innerHTML = undActsHTML();
  $("#undHistory").innerHTML = undHistoryHTML(d);
}

async function loadUnd() {
  try { st.und = await st.api.adminRaffle(); renderUnd(); }
  catch (e) { $("#undStatus").innerHTML = `<p class="adm__err">${esc(e.message || "Data undian gagal dimuat.")}</p>`; }
}

/** Angka berputar lalu berhenti di nomor (tersamar) pemenang. Hanya efek tampilan: pemenang sudah ditentukan server. */
function roll(el, finalText, ms) {
  return new Promise((res) => {
    if (reduceMotion()) { el.textContent = finalText; return res(); }
    const t0 = performance.now();
    const tick = (now) => {
      const k = (now - t0) / ms;
      if (k >= 1) { el.textContent = finalText; return res(); }
      el.textContent = [...finalText].map((ch, i) => /\d/.test(ch) && i / finalText.length > k * 1.2 - 0.2 ? String(Math.floor(Math.random() * 10)) : ch).join("");
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function draw() {
  st.arming = false; st.rolling = true; renderUnd();
  const can = $("#undCan"), box = $("#undReveal");
  box.innerHTML = "";
  can.classList.add("is-shaking");
  let r;
  try {
    [r] = await Promise.all([st.api.adminDraw(), new Promise((ok) => setTimeout(ok, reduceMotion() ? 0 : 1400))]);
  } catch (e) {
    can.classList.remove("is-shaking"); st.rolling = false; renderUnd();
    return toast(esc(e.message || "Undian gagal dikocok."));
  }
  can.classList.remove("is-shaking");
  for (const w of r.draw.winners) {
    const card = document.createElement("div");
    card.className = "und__win und__win--" + w.rank;
    card.innerHTML = `<p class="und__wl">Pemenang ke-${w.rank} · ${rupiah(w.prize)}</p><p class="und__num">0000****0000</p><p class="und__wn"></p>`;
    box.append(card);
    await roll(card.querySelector(".und__num"), w.phone_masked || maskPhone(w.phone), 1600);
    card.querySelector(".und__wn").textContent = [w.name, w.city].filter(Boolean).join(", ");
    card.classList.add("is-done");
  }
  st.und = r.state; st.rolling = false; renderUnd();
  toast(`Putaran ${r.draw.round} selesai. Hasil tersimpan di riwayat.`);
}

function bindUnd() {
  document.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-und]");
    if (a) {
      const k = a.dataset.und;
      if (k === "arm") { st.arming = true; renderUnd(); $("[data-und='go']")?.focus(); }
      else if (k === "cancel") { st.arming = false; renderUnd(); }
      else if (k === "go") draw();
      return;
    }
    const b = e.target.closest("[data-und-status]");
    if (b) {
      b.disabled = true;
      try { st.und = await st.api.adminRaffleStatus(Number(b.dataset.round), Number(b.dataset.rank), b.dataset.undStatus); renderUnd(); toast(b.dataset.undStatus === "terkirim" ? "Ditandai terkirim." : "Status dikembalikan ke belum dikirim."); }
      catch (err) { b.disabled = false; toast(esc(err.message || "Status gagal disimpan.")); }
    }
  });
}


/* ---------------- Acara (tab Acara di halaman depan) ---------------- */
const AEV_KINDS = { acara: "Acara", kegiatan: "Kegiatan", bonus: "Bonus", lomba: "Lomba" };
const aev = { list: [], editing: null, file: null, fileURL: null, removeImage: false, confirmDel: null };
const pad = (n) => String(n).padStart(2, "0");
const toLocalInput = (iso) => { if (!iso) return ""; const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const evDate = (iso) => new Date(iso).toLocaleString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

async function loadEvents() {
  const el = $("#aevList");
  try {
    const d = await st.api.listEvents();
    aev.list = [...d.upcoming.map((e) => ({ ...e, past: false })), ...d.past.map((e) => ({ ...e, past: true }))];
    renderEvents();
  } catch (err) { el.innerHTML = `<li class="aev__empty">${esc(err.message)}</li>`; }
}
function renderEvents() {
  const el = $("#aevList");
  if (!aev.list.length) { el.innerHTML = `<li class="aev__empty">Belum ada acara. Tekan Tambah acara untuk mengumumkan yang pertama.</li>`; return; }
  el.innerHTML = aev.list.map((e) => `<li class="aev__item${e.past ? " is-past" : ""}">
      ${e.image_url ? `<img src="${esc(e.image_url)}" alt="" loading="lazy">` : `<span class="aev__noimg" aria-hidden="true"></span>`}
      <div class="aev__who">
        <p><span class="aev__kind aev__kind--${esc(e.kind)}">${AEV_KINDS[e.kind]}</span>${e.past ? `<span class="aev__past">Sudah lewat</span>` : ""}</p>
        <p class="aev__t">${esc(e.title)}</p>
        <p class="adm__meta">${esc(evDate(e.starts_at))}${e.place ? `, ${esc(e.place)}` : ""}</p>
      </div>
      <div class="aev__btns">
        ${aev.confirmDel === e.id
          ? `<button class="btn btn--sm aev__del" type="button" data-aev-delok="${esc(e.id)}">Ya, hapus</button><button class="btn btn--ghost btn--sm" type="button" data-aev-delno>Batal</button>`
          : `<button class="btn btn--ghost btn--sm" type="button" data-aev-edit="${esc(e.id)}">Ubah</button><button class="btn btn--ghost btn--sm" type="button" data-aev-del="${esc(e.id)}">Hapus</button>`}
      </div>
    </li>`).join("");
}
function paintImg() {
  const box = $("#aevImg");
  const url = aev.fileURL || (!aev.removeImage && aev.editing?.image_url) || null;
  box.innerHTML = url
    ? `<img src="${esc(url)}" alt="Gambar acara"><span class="aev__imgbtns"><button class="btn btn--ghost btn--sm" type="button" data-aev-pick>Ganti gambar</button><button class="btn btn--ghost btn--sm" type="button" data-aev-rmimg>Hapus gambar</button></span>`
    : `<button class="btn btn--ghost btn--sm" type="button" data-aev-pick>Pilih gambar</button>`;
}
function setFile(f) {
  if (aev.fileURL) URL.revokeObjectURL(aev.fileURL);
  aev.file = f; aev.fileURL = f ? URL.createObjectURL(f) : null;
  paintImg();
}
function openForm(e = null) {
  const f = $("#aevForm");
  aev.editing = e; aev.removeImage = false; setFile(null);
  f.reset();
  $("#aevFormTitle").textContent = e ? "Ubah acara" : "Acara baru";
  if (e) {
    f.kind.value = e.kind; f.title.value = e.title; f.body.value = e.body || ""; f.place.value = e.place || "";
    f.starts_at.value = toLocalInput(e.starts_at); f.ends_at.value = toLocalInput(e.ends_at);
    f.link_url.value = e.link_url || ""; f.link_label.value = e.link_url ? e.link_label || "" : "";
  }
  $("#aevErr").hidden = true;
  f.hidden = false;
  paintImg();
  f.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  f.title.focus({ preventScroll: true });
}
function closeForm() { $("#aevForm").hidden = true; aev.editing = null; setFile(null); }

function bindEvents() {
  $("#aevNew").onclick = () => openForm();
  $("#aevCancel").onclick = closeForm;
  $("#aevFile").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return toast("Pakai gambar JPG, PNG, atau WEBP."); aev.removeImage = false; setFile(f); };
  $("#aevImg").addEventListener("click", (e) => {
    if (e.target.closest("[data-aev-pick]")) $("#aevFile").click();
    if (e.target.closest("[data-aev-rmimg]")) { aev.removeImage = true; setFile(null); }
  });
  $("#aevForm").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = $("#aevSave"), err = $("#aevErr");
    const ev = {
      id: aev.editing?.id, kind: f.kind.value, title: f.title.value, body: f.body.value, place: f.place.value,
      starts_at: f.starts_at.value ? new Date(f.starts_at.value).toISOString() : "", ends_at: f.ends_at.value ? new Date(f.ends_at.value).toISOString() : null,
      link_url: f.link_url.value.trim(), link_label: f.link_label.value, remove_image: aev.removeImage && !aev.file,
    };
    btn.disabled = true; btn.textContent = "Menyimpan…"; err.hidden = true;
    try {
      await st.api.adminSaveEvent(ev, aev.file);
      toast(ev.id ? "Acara diperbarui." : "Acara ditambahkan ke tab Acara.");
      closeForm();
      await loadEvents();
    } catch (x) { err.textContent = x.message || "Acara gagal disimpan."; err.hidden = false; }
    finally { btn.disabled = false; btn.textContent = "Simpan acara"; }
  };
  $("#aevList").addEventListener("click", async (e) => {
    const ed = e.target.closest("[data-aev-edit]"), del = e.target.closest("[data-aev-del]"), ok = e.target.closest("[data-aev-delok]");
    if (ed) return openForm(aev.list.find((x) => x.id === ed.dataset.aevEdit));
    if (del) { aev.confirmDel = del.dataset.aevDel; return renderEvents(); }
    if (e.target.closest("[data-aev-delno]")) { aev.confirmDel = null; return renderEvents(); }
    if (ok) {
      ok.disabled = true;
      try { await st.api.adminDeleteEvent(ok.dataset.aevDelok); aev.confirmDel = null; if (aev.editing?.id === ok.dataset.aevDelok) closeForm(); toast("Acara dihapus."); await loadEvents(); }
      catch (x) { toast(x.message || "Acara gagal dihapus."); ok.disabled = false; }
    }
  });
}
