/* Termul — panel admin: angka ringkas dan pengaturan peran */
import { HOME, $, $$, esc, fmtN, timeAgo, toast, avatarHTML, createBackend } from "./core.js";

const st = { api: null, user: null, q: "", role: "", users: [], seq: 0 };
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
    loadUsers();
  });
})();
