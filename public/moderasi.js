/* Termul — panel moderator */
import { HOME, isModRole, $, $$, esc, timeAgo, richText, toast, avatarHTML, createBackend, REASON_LABEL, fmtDate } from "./core.js";

const st = { api: null, user: null, view: "queue", type: "all", queue: [], history: [], accounts: [], decided: new Map(), notes: new Map(), loading: false };
const STAMP = {
  hapus: ["DIHAPUS", "merah"], tolak: ["DITOLAK", "biru"],
  bisukan: ["DIBISUKAN", "kuning"], blokir: ["DIBLOKIR", "merah"], pulihkan: ["DIPULIHKAN", "hijau"], peran: ["PERAN DIUBAH", "biru"], hapus_foto: ["FOTO DIHAPUS", "merah"],
};

/* ---------------- gate ---------------- */
function showGate(kind) {
  $("#modShell").hidden = true;
  const g = $("#gate");
  g.hidden = false;
  if (kind === "guest") {
    g.innerHTML = `<div class="gate__card"><h2>Masuk dulu</h2>
      <p>Panel ini hanya untuk moderator Termul. Masuk dengan akun moderatormu di halaman utama.</p>
      <a class="btn btn--primary" href="${HOME}">Ke halaman masuk</a></div>`;
  } else {
    g.innerHTML = `<div class="gate__card"><h2>Khusus moderator</h2>
      <p>Akun <strong>${esc(st.user.name || "ini")}</strong> belum punya akses moderator. Minta admin Termul menambahkan peran moderator untuk akunmu.</p>
      ${st.api.mode === "demo"
        ? `<button class="btn btn--primary" id="beMod">Jadikan saya moderator (khusus demo)</button>
           <p class="gate__fine">Di mode demo, tombol ini hanya mengubah data di browser ini.</p>`
        : `<a class="btn btn--ghost" href="${HOME}">Kembali ke feed</a>`}</div>`;
    $("#beMod")?.addEventListener("click", () => st.api.becomeModeratorDemo());
  }
}

function renderWho() {
  $("#modWho").innerHTML = st.user
    ? `${st.api.mode === "demo" ? '<span class="demo-flag">Mode demo</span>' : ""}
       <span class="mod__me">${avatarHTML(st.user, "ava--sm")}<span>${esc(st.user.name || "Moderator")}</span></span>
       <a class="btn btn--ghost btn--sm" href="${HOME}">Ke feed</a>`
    : `<a class="btn btn--ghost btn--sm" href="${HOME}">Ke feed</a>`;
}

/* ---------------- data ---------------- */
async function load() {
  st.loading = true; render();
  try {
    const [q, h, a] = await Promise.all([st.api.modQueue(), st.api.modHistory(), st.api.modRestrictedList()]);
    st.queue = q; st.history = h; st.accounts = a; st.decided.clear();
  } catch (err) {
    toast(esc(err.message || "Gagal memuat antrean."));
    st.queue = []; st.history = []; st.accounts = [];
  }
  st.loading = false; render();
}

/* ---------------- render ---------------- */
const byType = (x) => st.type === "all" || x.type === st.type;

function render() {
  const pending = st.queue.filter((c) => !st.decided.has(key(c)));
  $("#qCount").textContent = pending.length;
  $("#aCount").textContent = st.accounts.length;
  $("#typeFilter").hidden = st.view === "accounts";
  const main = $("#cases");
  if (st.loading) { main.innerHTML = `<div class="skeleton"></div><div class="skeleton"></div>`; return; }
  if (st.view === "queue") {
    const list = st.queue.filter(byType);
    main.innerHTML = list.length
      ? `<p class="mod__hint">Diurutkan: konten yang sudah tersembunyi otomatis dulu, lalu yang paling banyak dilaporkan.</p>
         <ol class="cases">${list.map(caseHTML).join("")}</ol>`
      : emptyHTML("Antrean bersih", st.type === "all" ? "Tidak ada laporan yang menunggu keputusan." : "Tidak ada laporan untuk jenis konten ini.");
  } else if (st.view === "accounts") {
    main.innerHTML = st.accounts.length
      ? `<ol class="accts">${st.accounts.map(acctHTML).join("")}</ol>`
      : emptyHTML("Tidak ada akun yang dibatasi", "Akun yang kamu bisukan atau blokir dari berkas laporan akan muncul di sini.");
  } else {
    const list = st.history.filter((a) => st.type === "all" || a.type === st.type || (a.type === "account" && st.type === "all"));
    main.innerHTML = list.length
      ? `<ol class="hist">${list.map(histHTML).join("")}</ol>`
      : emptyHTML("Belum ada keputusan", "Keputusan yang kamu atau moderator lain ambil akan tercatat di sini.");
  }
}

const key = (c) => c.type + ":" + c.id;
const emptyHTML = (h, p) => `<div class="mod__empty"><span class="stamp stamp--quiet" aria-hidden="true">BERSIH</span><h2>${h}</h2><p>${p}</p></div>`;

function caseHTML(c) {
  const k = key(c);
  const done = st.decided.get(k);
  const max = Math.max(...Object.values(c.reasons));
  const reasons = Object.entries(c.reasons).sort((a, b) => b[1] - a[1]).map(([r, n]) => `
    <li><span class="why__label">${esc(REASON_LABEL[r] || r)}</span>
      <span class="why__bar" aria-hidden="true"><span style="width:${(n / max) * 100}%"></span></span>
      <span class="why__n">${n}</span></li>`).join("");
  const media = c.media_url
    ? c.media_type === "video"
      ? `<video class="case__media" src="${esc(c.media_url)}" controls preload="metadata"></video>`
      : `<img class="case__media" src="${esc(c.media_url)}" alt="Lampiran foto" loading="lazy">`
    : "";
  const link = `./?post=${encodeURIComponent(c.post_id)}`;
  return `<li class="case${done ? " is-done" : ""}" data-key="${esc(k)}">
    <header class="case__head">
      <span class="case__type">${c.type === "post" ? "Kiriman" : "Komentar"}</span>
      ${c.hidden
        ? `<span class="case__state case__state--hidden">Tersembunyi otomatis</span>`
        : `<span class="case__state">Masih tampil di feed</span>`}
      <span class="case__when">${c.report_count} laporan, pertama ${timeAgo(c.first_report)} lalu</span>
    </header>

    <div class="case__body">
      <div class="case__author">
        ${avatarHTML(c.author, "ava--sm")}
        <div><strong>${esc(c.author?.name || "Anggota")}</strong>${c.author?.city ? `<span class="case__city">${esc(c.author.city)}</span>` : ""}
        ${c.prior_removals ? `<span class="case__warn">${c.prior_removals} kontennya pernah dihapus</span>` : ""}
        ${c.author_restriction ? `<span class="case__acct case__acct--${c.author_restriction.status}">${c.author_restriction.status === "diblokir" ? "Akun diblokir" : "Dibisukan sampai " + esc(shortDate(c.author_restriction.until))}</span>` : ""}</div>
        <time class="case__posted" datetime="${esc(c.created_at)}">diposting ${timeAgo(c.created_at)} lalu</time>
      </div>
      ${c.body ? `<blockquote class="case__text">${richText(c.body)}</blockquote>` : ""}
      ${media}
    </div>

    <div class="case__evidence">
      <div>
        <h3>Alasan pelapor</h3>
        <ul class="why">${reasons}</ul>
      </div>
      ${c.notes.length ? `<div><h3>Catatan pelapor</h3><ul class="notes">${c.notes.slice(0, 5).map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
        ${c.notes.length > 5 ? `<p class="notes__more">dan ${c.notes.length - 5} catatan lain</p>` : ""}</div>` : ""}
    </div>

    ${done ? doneHTML(done) : `
    <form class="case__decide" data-key="${esc(k)}">
      <label class="sr-only" for="note-${esc(k)}">Catatan keputusan</label>
      <textarea id="note-${esc(k)}" rows="1" maxlength="500" placeholder="Catatan keputusan (opsional)" title="Catatan ini tercatat di riwayat keputusan">${esc(st.notes.get(k) || "")}</textarea>
      <div class="case__btns">
        <button type="button" class="btn btn--primary btn--sm" data-decide="hapus">Hapus dari feed</button>
        <button type="button" class="btn btn--ghost btn--sm" data-decide="tolak">Tolak laporan</button>
        <button type="button" class="btn btn--ghost btn--sm case__restrict" data-restrict="${esc(c.author_id)}">${c.author_restriction ? "Ubah pembatasan akun" : "Batasi akun penulis"}</button>
        ${c.hidden ? "" : `<a class="case__ctx" href="${link}" target="_blank" rel="noopener">Lihat konteks di feed</a>`}
      </div>
    </form>`}
  </li>`;
}

const shortDate = (iso) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });

function acctHTML(a) {
  const muted = a.status === "dibisukan";
  return `<li class="acct" data-uid="${esc(a.id)}">
    ${avatarHTML({ name: a.name }, "")}
    <div class="acct__main">
      <div class="acct__head"><strong>${esc(a.name || "Anggota")}</strong>${a.city ? `<span class="case__city">${esc(a.city)}</span>` : ""}
        <span class="stamp stamp--mini ${muted ? "stamp--kuning" : "stamp--merah"}">${muted ? "DIBISUKAN" : "DIBLOKIR"}</span></div>
      <p class="acct__until">${muted ? `Sampai ${esc(fmtDate(a.until))}` : "Sampai dipulihkan moderator"}</p>
      <p class="hist__note">${esc(a.reason || "")}</p>
      <p class="hist__meta">Oleh ${esc(a.by || "moderator")}, ${timeAgo(a.at)} lalu</p>
    </div>
    <button class="btn btn--ghost btn--sm" data-unrestrict="${esc(a.id)}">Pulihkan akun</button>
  </li>`;
}

function doneHTML(d) {
  return `<div class="case__verdict">
    <span class="stamp ${d === "hapus" ? "stamp--merah" : "stamp--biru"}">${d === "hapus" ? "DIHAPUS" : "DITOLAK"}</span>
    <p>${d === "hapus" ? "Konten disembunyikan dari feed. Penulisnya masih bisa melihatnya." : "Laporan ditolak. Konten tetap tampil di feed."}</p>
  </div>`;
}

function histHTML(a) {
  const [label, tone] = STAMP[a.decision] || [a.decision.toUpperCase(), "biru"];
  const acct = a.type === "account";
  return `<li class="hist__row">
    <span class="stamp stamp--mini stamp--${tone}">${label}</span>
    <div class="hist__main">
      <p class="hist__snap">${acct ? `Akun <strong>${esc(a.author_name || "Anggota")}</strong>${a.snapshot ? ", " + esc(a.snapshot.toLowerCase()) : ""}` : esc(a.snapshot || "(tanpa teks)")}</p>
      <p class="hist__meta">${acct ? "Tindakan akun" : `${a.type === "post" ? "Kiriman" : "Komentar"} dari <strong>${esc(a.author_name || "Anggota")}</strong>, ${a.report_count} laporan`}.
        Diputuskan ${esc(a.moderator_name || "moderator")} ${timeAgo(a.created_at)} lalu.</p>
      ${a.note ? `<p class="hist__note">${esc(a.note)}</p>` : ""}
    </div>
  </li>`;
}

/* ---------------- events ---------------- */
function bind() {
  document.addEventListener("click", async (e) => {
    const v = e.target.closest("[data-mview]");
    if (v) {
      st.view = v.dataset.mview;
      $$("[data-mview]").forEach((b) => { const on = b === v; b.classList.toggle("is-active", on); b.setAttribute("aria-selected", on); });
      return render();
    }
    const t = e.target.closest("[data-type]");
    if (t) {
      st.type = t.dataset.type;
      $$("[data-type]").forEach((b) => { const on = b === t; b.classList.toggle("is-active", on); b.setAttribute("aria-checked", on); });
      return render();
    }
    const r = e.target.closest("[data-restrict]");
    if (r) {
      const c = st.queue.find((x) => x.author_id === r.dataset.restrict);
      return openRestrict({ id: r.dataset.restrict, name: c?.author?.name || "Anggota", city: c?.author?.city || "", current: c?.author_restriction });
    }
    const u = e.target.closest("[data-unrestrict]");
    if (u) {
      const a = st.accounts.find((x) => x.id === u.dataset.unrestrict);
      if (!a || !confirm(`Pulihkan akun ${a.name}? Ia bisa posting dan berkomentar lagi, dan kontennya tampil kembali.`)) return;
      u.disabled = true; u.textContent = "Memulihkan…";
      try {
        await st.api.modRestrict({ id: a.id, name: a.name }, "aktif", null, "");
        st.accounts = st.accounts.filter((x) => x !== a);
        st.queue.forEach((x) => { if (x.author_id === a.id) x.author_restriction = null; });
        st.history.unshift({ type: "account", target_id: a.id, author_name: a.name, decision: "pulihkan", note: "", report_count: 0, snapshot: null, moderator_name: st.user.name, created_at: new Date().toISOString() });
        render(); toast(`Akun ${esc(a.name)} dipulihkan.`);
      } catch (err) { toast(esc(err.message)); u.disabled = false; u.textContent = "Pulihkan akun"; }
      return;
    }
    const d = e.target.closest("[data-decide]");
    if (d) {
      const form = d.closest(".case__decide");
      const k = form.dataset.key;
      const c = st.queue.find((x) => key(x) === k);
      if (!c) return;
      const decision = d.dataset.decide;
      const note = form.querySelector("textarea").value.trim();
      $$("button", form).forEach((b) => (b.disabled = true));
      d.textContent = decision === "hapus" ? "Menghapus…" : "Menolak…";
      try {
        await st.api.modDecide(c, decision, note);
        st.decided.set(k, decision);
        st.notes.delete(k);
        st.history.unshift({ type: c.type, target_id: c.id, author_name: c.author?.name, decision, note, report_count: c.report_count, snapshot: (c.body || "").slice(0, 280), moderator_name: st.user.name, created_at: new Date().toISOString() });
        if (decision === "hapus") st.queue.forEach((x) => { if (x.author_id === c.author_id && x !== c) x.prior_removals++; });
        render();
        const li = document.querySelector(`.case[data-key="${CSS.escape(k)}"]`);
        li?.querySelector(".stamp")?.classList.add("is-landing");
        // fokus ke berkas berikutnya yang belum diputuskan
        const next = $$(".case:not(.is-done) textarea")[0];
        next?.closest(".case")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
        toast(decision === "hapus" ? "Konten dihapus dari feed." : "Laporan ditolak.");
      } catch (err) {
        toast(esc(err.message || "Keputusan gagal disimpan. Coba lagi."));
        $$("button", form).forEach((b) => (b.disabled = false));
        d.textContent = decision === "hapus" ? "Hapus dari feed" : "Tolak laporan";
      }
    }
  });
  document.addEventListener("input", (e) => {
    const ta = e.target.closest(".case__decide textarea");
    if (!ta) return;
    st.notes.set(ta.closest("form").dataset.key, ta.value);
    ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px";
  });
}

/* ---------------- batasi akun ---------------- */
let restricting = null;
function syncRestrictForm() {
  const f = $("#restrictForm");
  const kind = f.kind.value;
  $("#daysWrap").hidden = kind !== "dibisukan";
  $("#restrictSend").textContent = kind === "diblokir" ? "Blokir akun" : `Bisukan ${f.days.value} hari`;
  $("#restrictErr").textContent = "";
}
function openRestrict(target) {
  restricting = target;
  const f = $("#restrictForm");
  f.reset();
  $("#restrictTitle").textContent = `Batasi akun ${target.name}`;
  $("#restrictWho").innerHTML = target.current
    ? `Saat ini: <strong>${target.current.status === "diblokir" ? "diblokir" : "dibisukan sampai " + esc(fmtDate(target.current.until))}</strong>. Pembatasan baru akan menggantikannya.`
    : "Pilih jenis pembatasan. Pemilik akun langsung mendapat notifikasi.";
  syncRestrictForm();
  $("#restrictDialog").showModal();
  $("#restrictReason").focus();
}
function bindRestrict() {
  const f = $("#restrictForm");
  f.addEventListener("change", syncRestrictForm);
  $("#restrictDialog").addEventListener("click", (e) => { if (e.target === $("#restrictDialog")) $("#restrictDialog").close(); });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const kind = f.kind.value, days = Number(f.days.value), reason = $("#restrictReason").value.trim();
    if (reason.length < 3) { $("#restrictErr").textContent = "Tulis alasan pembatasan. Alasan ini dikirim ke pemilik akun."; $("#restrictReason").focus(); return; }
    const btn = $("#restrictSend"); btn.disabled = true;
    try {
      await st.api.modRestrict(restricting, kind, kind === "dibisukan" ? days : null, reason);
      const until = kind === "dibisukan" ? new Date(Date.now() + days * 864e5).toISOString() : null;
      const entry = { id: restricting.id, name: restricting.name, city: restricting.city, status: kind, until, reason, by: st.user.name, at: new Date().toISOString() };
      st.accounts = [entry, ...st.accounts.filter((a) => a.id !== restricting.id)];
      st.queue.forEach((x) => { if (x.author_id === restricting.id) x.author_restriction = { status: kind, until, reason }; });
      st.history.unshift({ type: "account", target_id: restricting.id, author_name: restricting.name, decision: kind === "diblokir" ? "blokir" : "bisukan", note: reason, report_count: 0, snapshot: kind === "dibisukan" ? `Dibisukan ${days} hari` : null, moderator_name: st.user.name, created_at: new Date().toISOString() });
      $("#restrictDialog").close();
      render();
      toast(kind === "diblokir" ? `Akun ${esc(restricting.name)} diblokir.` : `Akun ${esc(restricting.name)} dibisukan ${days} hari.`);
    } catch (err) { $("#restrictErr").textContent = err.message || "Pembatasan gagal disimpan."; }
    finally { btn.disabled = false; }
  });
}

/* ---------------- boot ---------------- */
(async function boot() {
  st.api = await createBackend();
  document.querySelectorAll('a[href="./"]').forEach((a) => { a.href = HOME; });
  bind();
  bindRestrict();
  let booted = false;
  st.api.onAuth((user) => {
    const changed = (user?.id || null) !== (st.user?.id || null) || user?.role !== st.user?.role;
    st.user = user;
    renderWho();
    if (booted && !changed) return;
    booted = true;
    if (!user) return showGate("guest");
    if (!isModRole(user)) return showGate("member");
    $("#gate").hidden = true;
    $("#modShell").hidden = false;
    load();
  });
})();
