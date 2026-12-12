/* Termul — feed komunitas */
import { isModRole,
  CFG, IS_LIVE, MAX_CHARS, MAX_VIDEO_MB, $, $$, esc, fmtN, timeAgo, richText, normPhone, toast, rupiah,
  REPORT_REASONS, REASON_LABEL, createBackend, avatarHTML, fmtDate, restrictionMsg, EVENT_KINDS,
} from "./core.js";
import { registerSW, pushSupport, pushStatus, enablePush, disablePush, showLocal } from "./push.js";
import { bindInstall, canInstall } from "./install.js";
import { initHero } from "./hero.js";
import { memberCardHTML, noCardHTML, zoomHTML, verifyHTML, fillQR, cardPNG, BRAND } from "./kartu.js";

const heroCtl = initHero(document.getElementById("hero"), { onOpen: (id) => goToPost(id) });

/* ================================================================
   APP STATE + RENDER
   ================================================================ */
const state = {
  user: null, posts: [], sort: "new", view: "all", tag: null, q: "", file: null, fileURL: null, busy: false,
  open: new Set(),          // id kiriman yang utas komentarnya terbuka
  comments: new Map(),      // postId -> array komentar | "loading" | "error"
  drafts: new Map(),        // postId -> teks komentar yang belum terkirim
  reported: new Set(),      // "post:id" / "comment:id" yang sudah dilaporkan user ini
  notifs: [],               // notifikasi terbaru
  freshNotifs: new Set(),   // id yang belum dibaca saat panel dibuka
  hidden: new Map(),        // akun yang disembunyikan user ini: id -> {id,name,city,at}
  push: "off",              // status notifikasi browser di perangkat ini (lihat push.js)
  pushBusy: false,
  notifsLoaded: false,
  profileId: null,          // anggota yang profilnya sedang dibuka (view "mine" = profil sendiri)
  profile: null,            // data profil | "loading" | "missing" | "error"
};
const onProfile = () => state.view === "mine" || state.view === "profile";
const isHiddenAuthor = (uid) => state.hidden.has(String(uid));
const MAX_COMMENT = 300;

let api;
// cara masuk yang aktif di server (mode demo: keduanya)
const LOGIN = { google: !IS_LIVE || Boolean(CFG.GOOGLE_LOGIN), wa: !IS_LIVE || Boolean(CFG.WHATSAPP_LOGIN) };
const BASE_TITLE = document.title;


function renderTopbar() {
  const el = $("#topbarActions");
  if (state.user) {
    el.innerHTML = `${api.mode === "demo" ? '<span class="demo-flag" title="Data tersimpan di browser ini saja">Mode demo</span>' : ""}
      ${state.user.role === "admin" ? `<a class="btn btn--ghost btn--sm adminlink" href="admin.html">Admin</a>` : ""}${isModRole(state.user) ? `<a class="btn btn--ghost btn--sm modlink" href="moderasi.html" aria-label="Moderasi"><svg class="modlink__ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg><span class="modlink__t">Moderasi</span><span class="modlink__n" id="modBadge" hidden></span></a>` : ""}
      <button class="bell" id="bell" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="notifPanel" aria-label="Notifikasi">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/></svg>
        <span class="bell__n" id="bellN" hidden></span>
      </button>
      ${state.user.restriction ? "" : `<button class="btn btn--primary btn--sm" id="topPost">Tulis kiriman</button>`}`;
    if ($("#topPost")) $("#topPost").onclick = focusComposer;
    $("#bell").onclick = toggleNotifs;
    paintBell();
    if (isModRole(state.user)) {
      api.modQueue().then((q) => { const b = $("#modBadge"); if (b && q.length) { b.hidden = false; b.textContent = q.length; b.setAttribute("aria-label", `${q.length} laporan menunggu`); } }).catch(() => {});
    }
  } else {
    el.innerHTML = `${api.mode === "demo" ? '<span class="demo-flag" title="Data tersimpan di browser ini saja">Mode demo</span>' : ""}
      <button class="btn btn--ghost btn--sm" data-auth="open">Masuk</button>`;
  }
  $("#hero").hidden = Boolean(state.user);
  $("#promo").hidden = Boolean(state.user);
  loadRaffle();
}

function renderMe() {
  const el = $("#meCard");
  if (!state.user) {
    el.innerHTML = `<p>Masuk untuk posting, memberi dukungan, dan menyimpan kirimanmu.</p>
      <button class="btn btn--primary btn--sm btn--block" data-auth="open">Masuk atau daftar</button>`;
    return;
  }
  const u = state.user;
  const via = u.provider === "google" ? (u.phone ? "Masuk via Google, WhatsApp terhubung" : "Masuk via Google") : "Masuk via WhatsApp";
  el.innerHTML = `<div class="me__row">${avatarHTML(u)}<div><a class="me__name" href="?u=${esc(u.id)}" data-profile="${esc(u.id)}">${esc(u.name || "Anggota baru")}</a>
    <div class="me__meta">${esc(u.city ? u.city + ", " : "")}${via}</div></div></div>
    ${u.card ? `<a class="me__kartu" href="?u=${esc(u.id)}" data-profile="${esc(u.id)}"><span>Kartu anggota</span><b>${esc(u.card.code)}</b></a>`
      : !u.phone ? '<button class="me__kartu me__kartu--get" data-link-phone>Dapatkan kartu anggota</button>' : ""}
    <button class="btn btn--ghost btn--sm btn--block me__out" data-open-hidden>Akun disembunyikan</button>
    ${isModRole(u) ? `<a class="btn btn--ghost btn--sm btn--block me__out" href="moderasi.html">Buka panel moderator</a>` : ""}${u.role === "admin" ? `<a class="btn btn--ghost btn--sm btn--block me__out" href="admin.html">Buka panel admin</a>` : ""}
    <button class="btn btn--ghost btn--sm btn--block me__out" id="btnOut">Keluar</button>`;
  $("#btnOut").onclick = signOut;
}

function renderComposer() {
  const el = $("#composer");
  const draft = $("#postText")?.value || ""; // jangan hapus tulisan yang sedang diketik
  // profil anggota lain: tidak ada form posting
  el.hidden = state.view === "profile" || state.view === "acara";
  if (!state.user) {
    el.className = "composer composer--guest";
    el.innerHTML = `<p>Punya cerita kerja baik di sekitarmu? Bagikan ke sesama Termul.</p>
      <button class="btn btn--primary" data-auth="open">Masuk untuk posting</button>`;
    return;
  }
  if (state.user.restriction) {
    const r = state.user.restriction;
    el.className = "composer composer--blocked";
    el.innerHTML = `<div class="restrict">
      <span class="restrict__tag">${r.status === "diblokir" ? "Akun diblokir" : "Akun dibisukan"}</span>
      <p class="restrict__msg">${r.status === "diblokir"
        ? "Kamu tidak bisa posting, berkomentar, memberi dukungan, atau melapor. Kiriman dan komentarmu tidak tampil untuk anggota lain."
        : `Kamu belum bisa posting atau berkomentar sampai <strong>${esc(fmtDate(r.until))}</strong>. Kamu tetap bisa membaca, memberi dukungan, dan membagikan kiriman.`}</p>
      ${r.reason ? `<p class="restrict__why">Alasan dari moderator: ${esc(r.reason)}</p>` : ""}
    </div>`;
    return;
  }
  el.className = "composer";
  el.innerHTML = `
    <div class="composer__body">${avatarHTML(state.user)}
      <label class="sr-only" for="postText">Tulis kiriman</label>
      <textarea id="postText" rows="2" maxlength="${MAX_CHARS + 50}" placeholder="Apa kabar dari Termul${state.user.city ? " " + esc(state.user.city) : ""}?"></textarea>
    </div>
    <div class="composer__preview" id="preview"></div>
    <div class="composer__bar">
      <input type="file" id="pickImg" accept="image/*" hidden>
      <input type="file" id="pickVid" accept="video/*" hidden>
      <button class="tool" type="button" id="btnImg"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="1"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-8 8"/></svg>Foto</button>
      <button class="tool" type="button" id="btnVid"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="14" height="12" rx="1"/><path d="m16 10 6-3v10l-6-3z"/></svg>Video</button>
      <span class="count" id="count">0/${MAX_CHARS}</span>
      <button class="btn btn--primary btn--sm" id="btnPost" disabled>Posting</button>
    </div>`;
  const ta = $("#postText");
  ta.value = draft;
  const sync = () => {
    ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px";
    const n = ta.value.trim().length;
    const c = $("#count");
    c.textContent = `${ta.value.length}/${MAX_CHARS}`;
    c.classList.toggle("is-warn", ta.value.length > MAX_CHARS);
    $("#btnPost").disabled = state.busy || ta.value.length > MAX_CHARS || (!n && !state.file);
  };
  ta.addEventListener("input", sync);
  ta.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") $("#btnPost").click(); });
  $("#btnImg").onclick = () => $("#pickImg").click();
  $("#btnVid").onclick = () => $("#pickVid").click();
  const pick = (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    if (f.type.startsWith("video/") && f.size > MAX_VIDEO_MB * 1024 * 1024) return toast(`Video maksimal ${MAX_VIDEO_MB} MB. Potong dulu, lalu unggah lagi.`);
    if (f.type.startsWith("image/") && f.size > 15 * 1024 * 1024) return toast("Foto maksimal 15 MB.");
    setFile(f); sync();
  };
  $("#pickImg").onchange = pick;
  $("#pickVid").onchange = pick;
  $("#btnPost").onclick = async () => {
    const body = ta.value.trim();
    if ((!body && !state.file) || body.length > MAX_CHARS) return;
    state.busy = true; $("#btnPost").disabled = true; $("#btnPost").textContent = "Mengirim…";
    try {
      const post = await api.createPost({ body, file: state.file, user: state.user });
      post._new = true;
      state.posts.unshift(post);
      ta.value = ""; setFile(null);
      if ($("#createDialog").open) $("#createDialog").close();
      if (state.view !== "all" && state.view !== "mine") setView("all");
      if (state.view === "mine") refreshProfile();
      renderPosts(); renderTrending();
      if (state.push === "off" && pushSupport() === "ok" && !localStorage.getItem("termul.pushAsked")) {
        // saat paling masuk akal untuk menawarkan notifikasi: baru saja posting
        localStorage.setItem("termul.pushAsked", "1");
        toast("Kiriman terposting. Mau dikabari lewat browser kalau ada yang berkomentar?", 9000, { label: "Nyalakan", run: turnOnPush });
      } else toast("Kiriman terposting.");
    } catch (err) { toast(esc(err.message || "Gagal memposting. Coba lagi.")); }
    finally { state.busy = false; const b = $("#btnPost"); if (b) { b.textContent = "Posting"; } sync(); }
  };
  if (state.file) setFile(state.file);
  if (draft) sync();
}

function setFile(f) {
  if (state.fileURL) URL.revokeObjectURL(state.fileURL);
  state.file = f; state.fileURL = f ? URL.createObjectURL(f) : null;
  const el = $("#preview"); if (!el) return;
  if (!f) { el.innerHTML = ""; return; }
  const media = f.type.startsWith("video/")
    ? `<video src="${state.fileURL}" controls playsinline muted></video>`
    : `<img src="${state.fileURL}" alt="Pratinjau foto">`;
  el.innerHTML = `<figure>${media}<button class="rm" type="button" aria-label="Hapus lampiran">×</button></figure>`;
  $(".rm", el).onclick = () => { setFile(null); $("#postText").dispatchEvent(new Event("input")); };
}

function visiblePosts() {
  let list = state.posts.filter((p) => !state.reported.has("post:" + p.id) && !isHiddenAuthor(p.user_id));
  if (state.mediaOnly && state.view === "all") list = list.filter((p) => p.media_url);
  if (onProfile()) list = list.filter((p) => String(p.user_id) === String(state.profileId));
  if (state.view === "liked") list = list.filter((p) => p.liked);
  if (state.tag) { const re = new RegExp(`#${state.tag}(?![\\p{L}\\p{N}_])`, "iu"); list = list.filter((p) => re.test(p.body || "")); }
  if (state.q) { const q = state.q.toLowerCase(); list = list.filter((p) => (p.body || "").toLowerCase().includes(q) || (p.author?.name || "").toLowerCase().includes(q)); }
  if (state.sort === "top") list.sort((a, b) => (b.like_count + b.share_count * 2) - (a.like_count + a.share_count * 2));
  else list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return list;
}

const ICON_LIKE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V21H3V11zM7 11l4-8c1.7 0 3 1.3 3 3v3h5.5a2 2 0 0 1 2 2.4l-1.6 7.6a2 2 0 0 1-2 1.6H7"/></svg>`;
const ICON_COMMENT = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>`;
const ICON_MORE = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/></svg>`;
const ICON_EYE_OFF = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.6 9.6 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.6 3.2M6.6 6.6C4.3 8.2 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.3-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>`;
const firstName = (n = "") => (n.trim().split(/\s+/)[0] || "akun ini").slice(0, 20);
const ICON_FLAG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4M5 4h12l-2 4 2 4H5"/></svg>`;
const ICON_SHARE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/></svg>`;

function postHTML(p) {
  const mine = state.user && p.user_id === state.user.id;
  const media = !p.media_url ? "" : p.media_type === "video"
    ? `<div class="post__media"><video src="${esc(p.media_url)}" controls playsinline preload="metadata"></video></div>`
    : `<div class="post__media"><img src="${esc(p.media_url)}" alt="Foto dari ${esc(p.author?.name || "anggota")}" loading="lazy"></div>`;
  return `<li class="post${p._new ? " is-new" : ""}" id="post-${esc(p.id)}" data-id="${esc(p.id)}">
    <a class="post__ava" href="?u=${esc(p.user_id)}" data-profile="${esc(p.user_id)}" tabindex="-1" aria-hidden="true">${avatarHTML(p.author)}</a>
    <div>
      <div class="post__head">
        <a class="post__name" href="?u=${esc(p.user_id)}" data-profile="${esc(p.user_id)}">${esc(p.author?.name || "Anggota")}</a>
        ${mine ? '<span class="post__badge">Kamu</span>' : ""}
        <span class="post__meta">${p.author?.city ? esc(p.author.city) + ", " : ""}<time datetime="${esc(p.created_at)}">${timeAgo(p.created_at)}</time></span>
      </div>
      ${p.body ? `<p class="post__text">${richText(p.body)}</p>` : ""}
      ${media}
      <div class="post__actions">
        <button class="act act--like${p.liked ? " is-on" : ""}" data-act="like" aria-pressed="${p.liked}" aria-label="${p.liked ? "Batal dukung" : "Dukung"}, ${p.like_count} dukungan">
          <span class="act__ico">${ICON_LIKE}</span><span><span class="act__word">${p.liked ? "Didukung" : "Dukung"} · </span><span class="act__n">${fmtN(p.like_count)}</span></span>
        </button>
        <button class="act act--comment${state.open.has(p.id) ? " is-on" : ""}" data-act="comment" aria-expanded="${state.open.has(p.id)}" aria-controls="thread-${esc(p.id)}" aria-label="Komentar, ${p.comment_count || 0} komentar">
          <span class="act__ico">${ICON_COMMENT}</span><span><span class="act__word">Komentar · </span><span class="act__n">${fmtN(p.comment_count || 0)}</span></span>
        </button>
        <button class="act" data-act="share" aria-label="Bagikan, ${p.share_count} kali dibagikan">
          <span class="act__ico">${ICON_SHARE}</span><span><span class="act__word">Bagikan · </span><span class="act__n">${fmtN(p.share_count)}</span></span>
        </button>
        ${mine
          ? `<button class="act act--quiet post__more" data-act="delete">Hapus</button>`
          : `<div class="more post__more">
              <button class="act act--quiet act--more" data-act="more" aria-haspopup="menu" aria-expanded="false" aria-label="Pilihan lain untuk kiriman ini">${ICON_MORE}</button>
              <div class="more__menu" role="menu" hidden>
                <button role="menuitem" data-act="report">${ICON_FLAG}Laporkan kiriman</button>
                <button role="menuitem" data-act="hide-author">${ICON_EYE_OFF}Sembunyikan ${esc(firstName(p.author?.name))}</button>
              </div>
            </div>`}
      </div>
      ${state.open.has(p.id) ? threadHTML(p) : ""}
    </div>
  </li>`;
}

function threadHTML(p) {
  const data = state.comments.get(p.id);
  let list;
  if (data === "loading" || data === undefined) list = `<li class="thread__note">Memuat komentar…</li>`;
  else if (data === "error") list = `<li class="thread__note">Komentar gagal dimuat. <button class="linkbtn" data-act="comment-retry">Coba lagi</button></li>`;
  else {
    const vis = data.filter((c) => !state.reported.has("comment:" + c.id) && !isHiddenAuthor(c.user_id));
    list = vis.length ? vis.map((c) => commentHTML(c)).join("") : `<li class="thread__note">Belum ada komentar. Mulai obrolannya dengan santun.</li>`;
  }
  const draft = state.drafts.get(p.id) || "";
  const form = state.user?.restriction
    ? `<p class="thread__note thread__note--restricted">${esc(restrictionMsg(state.user.restriction, "berkomentar"))}</p>`
    : state.user
    ? `<form class="thread__form" data-post="${esc(p.id)}">
        ${avatarHTML(state.user, "ava--sm")}
        <label class="sr-only" for="cmt-${esc(p.id)}">Tulis komentar</label>
        <textarea id="cmt-${esc(p.id)}" rows="1" maxlength="${MAX_COMMENT}" placeholder="Tulis komentar…">${esc(draft)}</textarea>
        <button class="btn btn--primary btn--sm" ${draft.trim() ? "" : "disabled"}>Kirim</button>
      </form>`
    : `<div class="thread__guest"><button class="btn btn--ghost btn--sm" data-auth="open">Masuk untuk berkomentar</button></div>`;
  return `<div class="thread" id="thread-${esc(p.id)}"><ul class="thread__list">${list}</ul>${form}</div>`;
}

function commentHTML(c) {
  const mine = state.user && c.user_id === state.user.id;
  return `<li class="cmt" data-cid="${esc(c.id)}">
    ${avatarHTML(c.author, "ava--sm")}
    <div class="cmt__bubble">
      <div class="cmt__head"><a class="cmt__name" href="?u=${esc(c.user_id)}" data-profile="${esc(c.user_id)}">${esc(c.author?.name || "Anggota")}</a>
        <span class="post__meta">${c.author?.city ? esc(c.author.city) + ", " : ""}<time datetime="${esc(c.created_at)}">${timeAgo(c.created_at)}</time></span></div>
      <p class="cmt__text">${richText(c.body)}</p>
      <div class="cmt__acts">${mine
        ? `<button class="linkbtn" data-act="comment-delete">Hapus</button>`
        : `<button class="linkbtn" data-act="comment-report">Laporkan</button>
           <button class="linkbtn" data-act="comment-hide">Sembunyikan akun</button>`}</div>
    </div>
  </li>`;
}

async function loadComments(p) {
  state.comments.set(p.id, "loading");
  rerenderThread(p);
  try { state.comments.set(p.id, await api.listComments(p.id)); }
  catch (err) { console.error(err); state.comments.set(p.id, "error"); }
  rerenderThread(p);
}

function rerenderThread(p, focus = false) {
  const li = document.getElementById("post-" + p.id);
  if (!li) return;
  const old = li.querySelector(".thread");
  const tmp = document.createElement("div");
  tmp.innerHTML = threadHTML(p);
  if (old) old.replaceWith(tmp.firstElementChild); else li.querySelector(".post__actions").after(tmp.firstElementChild);
  const n = li.querySelector(".act--comment .act__n");
  if (n) n.textContent = fmtN(p.comment_count || 0);
  if (focus) li.querySelector(".thread textarea")?.focus();
}

function renderPosts() {
  const acara = state.view === "acara";
  $("#acara").hidden = !acara;
  $(".feedbar").hidden = acara; $("#posts").hidden = acara;
  if (acara) { $("#feedEnd").hidden = true; return; }
  $("#mediaToggle").hidden = state.view !== "all";
  const list = visiblePosts();
  const ol = $("#posts");
  const chip = $("#filterChip");
  const label = state.tag ? `#${state.tag}` : state.q ? `“${state.q}”` : "";
  chip.hidden = !label; chip.textContent = label ? `${label}  ×` : "";
  if (!list.length && onProfile()) {
    const pr = state.profile, first = firstName(pr?.name);
    let msg;
    if (!pr || typeof pr === "string" || pr.unavailable) { ol.innerHTML = ""; $("#feedEnd").hidden = true; return; }
    if (isHiddenAuthor(state.profileId)) {
      ol.innerHTML = `<li class="empty"><h3>Kamu menyembunyikan ${esc(first)}</h3><p>Kiriman dan komentarnya tidak muncul di feed-mu. ${esc(first)} tidak diberi tahu.</p><button class="btn btn--ghost btn--sm" data-unhide="${esc(state.profileId)}">Tampilkan lagi</button></li>`;
      $("#feedEnd").hidden = true; return;
    }
    msg = state.view === "mine"
      ? ["Belum ada kirimanmu", "Mulai dengan cerita singkat dari lingkunganmu."]
      : (state.tag || state.q) ? ["Tidak ada yang cocok", "Coba kata lain atau hapus filter."] : [`${esc(first)} belum posting`, "Kirimannya akan muncul di sini."];
    ol.innerHTML = `<li class="empty"><h3>${msg[0]}</h3><p>${msg[1]}</p>${state.view === "mine" ? '<button class="btn btn--primary btn--sm" data-focus-composer>Tulis kiriman</button>' : ""}</li>`;
    $("#feedEnd").hidden = true;
    return;
  }
  if (!list.length) {
    const msg = {
      mine: ["Belum ada kirimanmu", "Mulai dengan cerita singkat dari lingkunganmu."],
      liked: ["Belum ada yang kamu dukung", "Tekan Dukung pada kiriman yang kamu setujui."],
      media: ["Belum ada foto atau video", "Unggah dokumentasi kegiatan Termul pertamamu."],
    }[state.mediaOnly && state.view === "all" ? "media" : state.view] || (label ? ["Tidak ada yang cocok", "Coba kata lain atau hapus filter."] : ["Termul masih sepi", "Jadilah yang pertama bercerita."]);
    ol.innerHTML = `<li class="empty"><h3>${msg[0]}</h3><p>${msg[1]}</p>${state.user ? '<button class="btn btn--primary btn--sm" data-focus-composer>Tulis kiriman</button>' : '<button class="btn btn--primary btn--sm" data-auth="open">Masuk untuk posting</button>'}</li>`;
    $("#feedEnd").hidden = true;
    return;
  }
  ol.innerHTML = list.map(postHTML).join("");
  list.forEach((p) => delete p._new);
  $("#feedEnd").hidden = list.length < 3;
}

function renderTrending() {
  const counts = new Map();
  state.posts.filter((p) => !isHiddenAuthor(p.user_id)).forEach((p) => (p.body || "").match(/#[\p{L}\p{N}_]{2,40}/gu)?.forEach((t) => {
    const k = t.slice(1); counts.set(k, (counts.get(k) || 0) + 1);
  }));
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6);
  $("#trending").innerHTML = top.length
    ? top.map(([t, n]) => `<li><button data-tag="${esc(t)}"><span class="tags__name">#${esc(t)}</span><span class="tags__n">${n} kiriman</span></button></li>`).join("")
    : `<li class="tags__n">Belum ada tagar. Tambahkan #tagar di kirimanmu.</li>`;
}

function setView(v, { push = true } = {}) {
  if (v === "mine") return state.user ? openProfile(state.user.id, { push }) : openAuth();
  state.view = v; state.profileId = null; state.profile = null;
  if (push && new URLSearchParams(location.search).has("u")) history.pushState(null, "", location.pathname);
  paintNav();
  renderProfile(); renderComposer();
  renderPosts();
  if (v === "acara") { loadAcara(); raffleAt = 0; loadRaffle(); window.scrollTo({ top: 0 }); }
}

/* ---------------- Tab Acara: undian di atas, lalu acara dari admin ---------------- */
let acaraData = null, acaraKind = "";
async function loadAcara() {
  const el = $("#acaraList");
  if (!acaraData) el.innerHTML = `<p class="acara__empty">Memuat acara…</p>`;
  try { acaraData = await api.listEvents(); }
  catch (e) { if (!acaraData) { el.innerHTML = `<p class="acara__empty">${esc(e.message)} <button class="linkbtn" type="button" data-acara-retry>Coba lagi</button></p>`; return; } }
  renderAcara();
}
const DAY = 864e5;
const isLive = (e, now) => { const s = new Date(e.starts_at); return s <= now && (e.ends_at ? new Date(e.ends_at) >= now : now - s < 6 * 3600e3); };
function evWhen(e) {
  const now = Date.now();
  if (isLive(e, now)) return "Sedang berlangsung";
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const d1 = new Date(e.starts_at); d1.setHours(0, 0, 0, 0);
  const days = Math.round((d1 - d0) / DAY);
  return days <= 0 ? "Hari ini" : days === 1 ? "Besok" : `${days} hari lagi`;
}
function evTime(e) {
  const s = new Date(e.starts_at), t = (d) => d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  const day = s.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  if (!e.ends_at) return `${day}, pukul ${t(s)}`;
  const en = new Date(e.ends_at);
  return s.toDateString() === en.toDateString() ? `${day}, ${t(s)} sampai ${t(en)}`
    : `${day}, ${t(s)} sampai ${en.toLocaleDateString("id-ID", { day: "numeric", month: "long" })}, ${t(en)}`;
}
function eventHTML(e, past) {
  const s = new Date(e.starts_at), when = past ? "" : evWhen(e);
  const body = e.body ? `<p class="ev__body">${esc(e.body).replace(/\n/g, "<br>")}</p>` : "";
  const btn = e.link_url && !past ? `<a class="btn btn--primary btn--sm ev__cta" href="${esc(e.link_url)}" target="_blank" rel="noopener noreferrer">${esc(e.link_label || "Buka tautan")}</a>` : "";
  return `<li class="ev ev--${esc(e.kind)}${past ? " ev--past" : ""}">
    ${e.image_url ? `<img class="ev__img" src="${esc(e.image_url)}" alt="" loading="lazy">` : ""}
    <div class="ev__row">
      <time class="ev__date" datetime="${esc(e.starts_at)}"><small>${s.toLocaleDateString("id-ID", { weekday: "short" })}</small><b>${s.getDate()}</b><span>${s.toLocaleDateString("id-ID", { month: "short" })}</span></time>
      <div class="ev__main">
        <p class="ev__meta"><span class="ev__kind">${EVENT_KINDS[e.kind] || "Acara"}</span>${when ? `<span class="ev__soon${when === "Sedang berlangsung" ? " is-live" : ""}">${when}</span>` : ""}</p>
        <h3 class="ev__title">${esc(e.title)}</h3>
        <p class="ev__info">${esc(evTime(e))}${e.place ? `<br>${esc(e.place)}` : ""}</p>
        ${body}${btn}
      </div>
    </div>
  </li>`;
}
function renderAcara() {
  const el = $("#acaraList");
  if (!acaraData) return;
  const f = (l) => acaraKind ? l.filter((e) => e.kind === acaraKind) : l;
  const up = f(acaraData.upcoming), past = f(acaraData.past);
  const add = state.user?.role === "admin" ? `<a class="btn btn--ghost btn--sm" href="admin#acara">Tambah acara</a>` : "";
  const label = acaraKind ? EVENT_KINDS[acaraKind].toLowerCase() : "acara";
  el.innerHTML = `
    <section class="acara__group" aria-labelledby="acaraUp">
      <div class="acara__gh"><h2 id="acaraUp">Akan datang</h2>${add}</div>
      ${up.length ? `<ol class="evlist">${up.map((e) => eventHTML(e, false)).join("")}</ol>`
        : `<p class="acara__empty">Belum ada ${label} yang dijadwalkan. Pengumuman berikutnya muncul di sini begitu admin menambahkannya.</p>`}
    </section>
    ${past.length ? `<section class="acara__group acara__group--past" aria-labelledby="acaraPast"><div class="acara__gh"><h2 id="acaraPast">Sudah lewat</h2></div>
      <ol class="evlist">${past.map((e) => eventHTML(e, true)).join("")}</ol></section>` : ""}`;
}
function bindAcara() {
  $("#acara").addEventListener("click", (e) => {
    const k = e.target.closest("[data-akind]");
    if (k) {
      acaraKind = k.dataset.akind;
      $$("[data-akind]").forEach((b) => { const on = b === k; b.classList.toggle("is-active", on); b.setAttribute("aria-pressed", on); });
      return renderAcara();
    }
    if (e.target.closest("[data-acara-retry]")) loadAcara();
  });
  $("#mediaToggle").onclick = () => {
    state.mediaOnly = !state.mediaOnly;
    $("#mediaToggle").setAttribute("aria-pressed", state.mediaOnly);
    renderPosts();
  };
}
function paintNav() {
  $$("[data-view]").forEach((b) => b.classList.toggle("is-active", b.dataset.view === state.view));
}
function focusComposer() {
  if (!state.user) return openAuth();
  if (state.user.restriction) return toast(esc(restrictionMsg(state.user.restriction, "posting")));
  const ta = $("#postText");
  ta?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  ta?.focus({ preventScroll: true });
}

/* ---------------- Undian 1.000 anggota (penghitung di promo tamu + panel di kolom kanan) ---------------- */
let raffleAt = 0;
async function loadRaffle() {
  if (Date.now() - raffleAt < 60e3) return;
  raffleAt = Date.now();
  try { renderRaffle(await api.raffle()); } catch { /* penghitung tidak wajib tampil */ }
}
function renderRaffle(d) {
  const num = (n) => Number(n || 0).toLocaleString("id-ID");
  const pct = Math.min(100, Math.round((d.members / d.target) * 100));
  const bar = `<div class="ucount__bar" role="progressbar" aria-valuemin="0" aria-valuemax="${d.target}" aria-valuenow="${d.members}" aria-label="Anggota terdaftar"><span style="width:${pct}%"></span></div>`;
  const left = Math.max(0, d.target - d.members);
  const last = d.draws[0];
  const winners = last ? `<ol class="uwin">${last.winners.map((w) => `<li><span class="uwin__rank">${w.rank}</span>
      <span class="uwin__who"><b>${esc(w.name || "Anggota")}</b><small>${esc([w.phone_masked, w.city].filter(Boolean).join(" · "))}</small></span>
      <span class="uwin__prize">${rupiah(w.prize)}<small>${w.status === "terkirim" ? "Terkirim" : "Diproses"}</small></span></li>`).join("")}</ol>` : "";
  const pc = $("#promoCount");
  pc.hidden = false;
  pc.innerHTML = `<p class="ucount__n"><b>${num(d.members)}</b> dari ${num(d.target)} anggota</p>${bar}
    <p class="ucount__s">${d.active ? (last ? `Undian putaran ${last.round} sudah dikocok.` : "Target tercapai. Undian segera dikocok.") : `Kurang ${num(left)} anggota lagi sampai undian dikocok.`}</p>${last ? winners : ""}`;
  const ac = $("#acaraCount");
  ac.innerHTML = `<h2 class="aund__title">Undian ${num(d.target)} anggota</h2>
    <p class="ucount__n"><b>${num(d.members)}</b> dari ${num(d.target)} anggota</p>${bar}
    <p class="ucount__s">${d.active ? (last ? `Pemenang putaran ${last.round}:` : "Target tercapai. Undian segera dikocok.")
      : `Kurang ${num(left)} anggota lagi. Hadiah ${d.prizes.map((p) => rupiah(p.amount)).join(" dan ")} untuk 2 anggota yang nomor WhatsApp-nya terverifikasi.`}</p>
    ${last ? winners : ""}
    ${state.user && !state.user.card && state.user.role !== "admin" ? `<button class="btn btn--ghost btn--sm" type="button" data-view="mine">Hubungkan WhatsApp supaya ikut undian</button>` : !state.user ? `<button class="btn btn--primary btn--sm" type="button" data-auth="open">Gabung sekarang</button>` : ""}`;
  const pn = $("#undianPanel");
  pn.hidden = false;
  pn.innerHTML = `<h2 class="panel__title">Undian ${num(d.target)} anggota</h2>
    <p class="ucount__n"><b>${num(d.members)}</b> dari ${num(d.target)}</p>${bar}
    ${last ? `<p class="ucount__s">Pemenang putaran ${last.round}</p>${winners}`
      : `<p class="ucount__s">${d.active ? "Target tercapai. Undian segera dikocok." : `Kurang ${num(left)} anggota lagi.`} Hadiah ${d.prizes.map((p) => rupiah(p.amount)).join(" dan ")} untuk 2 anggota yang nomor WhatsApp-nya terverifikasi.</p>`}`;
}

/* ---------------- Panel "Buat kiriman" (tombol plus di bilah bawah) ---------------- */
// Form posting yang sama dipindah ke dalam panel, lalu dikembalikan saat panel ditutup,
// jadi tulisan dan foto yang sedang disiapkan tidak hilang.
let composerHome = null;
function openCreate() {
  if (!state.user) return openAuth();
  const dlg = $("#createDialog");
  $("#createMenu").hidden = false; $("#createCompose").hidden = true;
  dlg.showModal();
}
function composeInSheet(kind) {
  if (state.user.restriction) { $("#createDialog").close(); return toast(esc(restrictionMsg(state.user.restriction, "posting"))); }
  const comp = $("#composer");
  if (!composerHome) { composerHome = document.createComment("composer"); comp.before(composerHome); }
  comp.dataset.wasHidden = comp.hidden ? "1" : "";
  comp.hidden = false;
  $("#createSlot").append(comp);
  $("#createMenu").hidden = true; $("#createCompose").hidden = false;
  if (kind === "foto") $("#pickImg").click();
  else if (kind === "video") $("#pickVid").click();
  else $("#postText")?.focus();
}
function bindCreate() {
  const dlg = $("#createDialog");
  dlg.addEventListener("click", async (e) => {
    if (e.target === dlg) return dlg.close(); // ketuk di luar panel
    const b = e.target.closest("[data-create]"); if (!b) return;
    const kind = b.dataset.create;
    if (kind !== "kartu") return composeInSheet(kind);
    dlg.close();
    if (state.user.card) {
      $("#qrInner").innerHTML = zoomHTML(state.user);
      fillQR($("#qrInner"));
      $("#qrDialog").showModal();
    } else {
      await openProfile(state.user.id);
      $("#memberCard")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    }
  });
  dlg.addEventListener("close", () => {
    const comp = $("#composer");
    if (composerHome && comp && comp.parentElement?.id === "createSlot") {
      composerHome.after(comp);
      renderComposer(); // kembalikan aturan tampil/sembunyi untuk halaman yang sedang dibuka
    }
  });
}

/* ---------------- Auth dialog ---------------- */
const authDlg = () => $("#authDialog");
let resendTimer;

function openAuth(step = "choose", ctx = {}) {
  renderAuth(step, ctx);
  if (!authDlg().open) authDlg().showModal();
}

function renderAuth(step, ctx = {}) {
  const body = $("#authBody");
  clearInterval(resendTimer);
  if (step === "choose") {
    body.innerHTML = `<div class="auth__flag" aria-hidden="true"></div>
      <h2 class="sheet__title" id="authTitle">Gabung Ternak Mulyono</h2>
      <p>Satu akun untuk posting, mendukung, dan membagikan kiriman sesama Termul.</p>
      <div class="auth__stack">
        ${LOGIN.google ? `<button class="btn btn--google btn--block" data-auth="google">${$(".btn--google svg").outerHTML}Lanjut dengan Google</button>` : ""}
        ${LOGIN.google && LOGIN.wa ? '<div class="auth__or">atau</div>' : ""}
        ${LOGIN.wa ? `<button class="btn btn--wa btn--block" id="goWa">${$(".btn--wa svg").outerHTML}Lanjut dengan WhatsApp</button>` : ""}
        ${!LOGIN.google && !LOGIN.wa ? '<p class="auth__err">Pendaftaran belum dibuka. Admin perlu mengaktifkan login Google atau WhatsApp di server.</p>' : ""}
      </div>
      <p class="auth__err" id="authErr"></p>
      <p class="auth__legal">Dengan masuk, kamu setuju menaati aturan Termul: tanpa hoaks, tanpa SARA, tanpa ujaran kebencian.</p>`;
    $("#goWa")?.addEventListener("click", () => renderAuth("phone"));
  }
  if (step === "phone") {
    body.innerHTML = `<div class="auth__flag" aria-hidden="true"></div>
      ${ctx.link ? "" : '<button class="auth__back" id="back">‹ Pilih cara lain</button>'}
      <h2 class="sheet__title" id="authTitle">${ctx.link ? "Hubungkan WhatsApp" : "Nomor WhatsApp"}</h2>
      <p>${ctx.link ? "Kami kirim 6 digit kode ke WhatsApp-mu. Setelah kodenya cocok, kartu anggota Ternak Mulyono langsung jadi. Nomor tidak ditampilkan ke anggota lain." : "Kami kirim 6 digit kode ke WhatsApp-mu. Nomor tidak ditampilkan ke anggota lain."}</p>
      <form id="phoneForm" novalidate>
        <label class="field"><span class="field__label">Nomor HP</span>
          <span class="field__input"><span class="field__prefix">+62</span>
          <input id="phone" type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="812 3456 7890" value="${esc(ctx.phone || "")}" required></span>
        </label>
        <button class="btn btn--wa btn--block" id="sendBtn">Kirim kode</button>
        <p class="auth__err" id="authErr"></p>
      </form>`;
    if ($("#back")) $("#back").onclick = () => renderAuth("choose");
    $("#phone").focus();
    $("#phoneForm").onsubmit = async (e) => {
      e.preventDefault();
      const phone = normPhone($("#phone").value);
      if (!/^8\d{7,11}$/.test(phone)) { $("#authErr").textContent = "Nomor belum valid. Contoh: 0812 3456 7890."; return; }
      const b = $("#sendBtn"); b.disabled = true; b.textContent = "Mengirim kode…";
      try {
        const r = ctx.link ? await api.linkPhoneSend(phone) : await api.sendOtp(phone);
        renderAuth("otp", { link: ctx.link, phone, demoCode: r.demoCode });
      } catch (err) { $("#authErr").textContent = err.message; b.disabled = false; b.textContent = "Kirim kode"; }
    };
  }
  if (step === "otp") {
    const pretty = "+62 " + ctx.phone.replace(/(\d{3})(\d{4})(\d+)/, "$1 $2 $3");
    body.innerHTML = `<div class="auth__flag" aria-hidden="true"></div>
      <button class="auth__back" id="back">‹ Ganti nomor</button>
      <h2 class="sheet__title" id="authTitle">Masukkan kode</h2>
      <p>Kode dikirim ke WhatsApp <strong>${esc(pretty)}</strong>.</p>
      ${ctx.demoCode ? `<p class="auth__demo">${IS_LIVE ? "Mode pengembangan, kode tidak dikirim ke WhatsApp." : "Mode demo, tidak ada pesan sungguhan."} Kodemu: <b>${ctx.demoCode}</b></p>` : ""}
      <form id="otpForm" novalidate>
        <div class="otp" role="group" aria-label="Kode 6 digit">
          ${Array.from({ length: 6 }, (_, i) => `<input inputmode="numeric" autocomplete="${i === 0 ? "one-time-code" : "off"}" maxlength="6" aria-label="Digit ${i + 1}">`).join("")}
        </div>
        <button class="btn btn--primary btn--block" id="verifyBtn">Verifikasi</button>
        <p class="auth__err" id="authErr"></p>
        <button class="resend" type="button" id="resend" disabled></button>
      </form>`;
    $("#back").onclick = () => renderAuth("phone", ctx);
    const boxes = $$(".otp input");
    boxes[0].focus();
    const code = () => boxes.map((b) => b.value).join("");
    boxes.forEach((b, i) => {
      b.addEventListener("input", () => {
        const v = b.value.replace(/\D/g, "");
        if (v.length > 1) { v.split("").slice(0, 6 - i).forEach((d, j) => (boxes[i + j].value = d)); boxes[Math.min(5, i + v.length)].focus(); }
        else { b.value = v; if (v && i < 5) boxes[i + 1].focus(); }
        if (code().length === 6) $("#otpForm").requestSubmit();
      });
      b.addEventListener("keydown", (e) => { if (e.key === "Backspace" && !b.value && i) boxes[i - 1].focus(); });
    });
    let left = 60;
    const rs = $("#resend");
    const tick = () => { rs.textContent = left > 0 ? `Kirim ulang dalam ${left} dtk` : "Kirim ulang kode"; rs.disabled = left > 0; left--; };
    tick(); resendTimer = setInterval(tick, 1000);
    rs.onclick = async () => {
      try { const r = ctx.link ? await api.linkPhoneSend(ctx.phone) : await api.sendOtp(ctx.phone); if (!r.demoCode) toast("Kode baru dikirim."); renderAuth("otp", { ...ctx, demoCode: r.demoCode }); }
      catch (err) { $("#authErr").textContent = err.message; }
    };
    $("#otpForm").onsubmit = async (e) => {
      e.preventDefault();
      if (code().length !== 6) { $("#authErr").textContent = "Isi keenam digit kode."; return; }
      const b = $("#verifyBtn"); b.disabled = true; b.textContent = "Memeriksa…";
      try {
        if (!ctx.link) await api.verifyOtp(ctx.phone, code());
        else {
          await api.linkPhoneVerify(ctx.phone, code());
          authDlg().close();
          toast(state.user?.card ? `WhatsApp terhubung. Kartu anggotamu sudah jadi: ${state.user.card.code.replace("-", "\u2011")}.` : "WhatsApp terhubung.");
          $("#memberCard")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        }
      }
      catch (err) { $("#authErr").textContent = err.message; b.disabled = false; b.textContent = "Verifikasi"; boxes.forEach((x) => (x.value = "")); boxes[0].focus(); }
    };
  }
  if (step === "profile") {
    body.innerHTML = `<div class="auth__flag" aria-hidden="true"></div>
      <h2 class="sheet__title" id="authTitle">${ctx.edit ? "Ubah profil" : "Kenalan dulu"}</h2>
      <p>${ctx.edit ? "Nama, kota, dan perkenalan ini tampil di kartu anggotamu dan bisa dilihat semua orang." : "Nama ini tampil di setiap kirimanmu. Kota membantu sesama anggota menemukan Termul di daerahnya."}</p>
      <form id="profForm" novalidate>
        ${ctx.edit ? `<div class="avedit">
          <span id="avPreview">${avatarHTML(state.user, "ava--xl")}</span>
          <div class="avedit__side">
            <span class="field__label">Foto profil</span>
            <div class="avedit__btns">
              <label class="btn btn--ghost btn--sm avedit__pick">${state.user?.avatar_url ? "Ganti foto" : "Pasang foto"}<input type="file" id="avFile" accept="image/jpeg,image/png,image/webp,image/heic" class="sr-only"></label>
              ${state.user?.avatar_url ? '<button type="button" class="btn btn--ghost btn--sm" id="avDel">Hapus foto</button>' : ""}
            </div>
            <p class="avedit__note" id="avNote">Foto dipotong jadi persegi dan tampil di semua kirimanmu.</p>
          </div>
        </div>` : ""}
        <label class="field"><span class="field__label">Nama panggilan</span>
          <span class="field__input"><input id="pName" maxlength="40" autocomplete="nickname" value="${esc(state.user?.name || "")}" required></span></label>
        <label class="field"><span class="field__label">Kota atau kabupaten</span>
          <span class="field__input"><input id="pCity" maxlength="40" autocomplete="address-level2" placeholder="Misal: Solo" value="${esc(state.user?.city || "")}"></span></label>
        ${ctx.edit ? `<label class="field"><span class="field__label">Perkenalan singkat <span class="field__count" id="pBioN">${(state.user?.bio || "").length}/160</span></span>
          <textarea id="pBio" class="note" rows="3" maxlength="160" placeholder="Misal: Guru SD di Medan. Suka cerita soal jalan dan mudik.">${esc(state.user?.bio || "")}</textarea></label>` : ""}
        <button class="btn btn--primary btn--block" id="saveProf">${ctx.edit ? "Simpan profil" : "Simpan dan mulai"}</button>
        <p class="auth__err" id="authErr"></p>
      </form>`;
    if (!ctx.edit) $("#pName").focus();
    const avBusy = (on, msg) => {
      $("#avNote").textContent = msg; $("#avNote").classList.remove("is-err");
      document.querySelectorAll(".avedit button, .avedit input").forEach((x) => (x.disabled = on));
    };
    const avFail = (err) => { avBusy(false, err.message); $("#avNote").classList.add("is-err"); };
    $("#avFile")?.addEventListener("change", async (e) => {
      const f = e.target.files[0]; if (!f) return;
      avBusy(true, "Mengunggah foto…");
      try { await api.setAvatar(f); toast("Foto profil diganti."); refreshProfile(); renderAuth("profile", { ...ctx, keep: profDraft() }); }
      catch (err) { avFail(err); }
    });
    $("#avDel")?.addEventListener("click", async () => {
      avBusy(true, "Menghapus foto…");
      try { await api.removeAvatar(); toast("Foto profil dihapus."); refreshProfile(); renderAuth("profile", { ...ctx, keep: profDraft() }); }
      catch (err) { avFail(err); }
    });
    if (ctx.keep) {
      $("#pName").value = ctx.keep.name; $("#pCity").value = ctx.keep.city;
      if ($("#pBio")) { $("#pBio").value = ctx.keep.bio; $("#pBioN").textContent = `${ctx.keep.bio.length}/160`; }
    }
    $("#pBio")?.addEventListener("input", (e) => { $("#pBioN").textContent = `${e.target.value.length}/160`; });
    $("#profForm").onsubmit = async (e) => {
      e.preventDefault();
      const name = $("#pName").value.trim();
      if (name.length < 2) { $("#authErr").textContent = "Nama minimal 2 huruf."; return; }
      try {
        const patch = { name, city: $("#pCity").value.trim() };
        if (ctx.edit) patch.bio = $("#pBio").value.trim().replace(/\s+/g, " ");
        await api.updateProfile(patch);
        authDlg().close();
        if (ctx.edit) { toast("Profil tersimpan."); refreshProfile(); }
        else toast(`Selamat datang di Termul, ${esc(name)}.`);
      } catch (err) { $("#authErr").textContent = err.message; }
    };
  }
}

function profDraft() { return { name: $("#pName").value, city: $("#pCity").value, bio: $("#pBio")?.value || "" }; }

/* ---------------- Versi baru ---------------- */
// Situs ini satu halaman: tab yang dibuka sebelum pembaruan tetap memakai kode lama sampai dimuat ulang.
function watchVersion() {
  if (!IS_LIVE || !CFG.VERSION) return;
  let told = false, last = 0;
  const check = async () => {
    if (told || Date.now() - last < 60e3) return;
    last = Date.now();
    try {
      const r = await fetch(CFG.API_URL + "/version", { cache: "no-store" });
      const { version } = await r.json();
      if (version && version !== CFG.VERSION) {
        told = true;
        toast("Termul baru saja diperbarui. Muat ulang untuk memakai versi terbaru.", 600000, { label: "Muat ulang", run: () => location.reload() });
      }
    } catch {}
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  setInterval(check, 5 * 60e3);
}

/* ---------------- Share ---------------- */
let sharing = null, shareUrl = "";
function postLink(p) { return `${location.origin}${location.pathname}?post=${encodeURIComponent(p.id)}`; }
async function sharePost(p) {
  sharing = p;
  const url = shareUrl = postLink(p);
  $("#shareTitle").textContent = "Bagikan kiriman"; $("#shareImg").hidden = true;
  const text = `${(p.body || "Lihat kiriman ini di Termul").slice(0, 180)}${(p.body || "").length > 180 ? "…" : ""}`;
  $("#sharePreview").textContent = text;
  $("#shareWa").href = `https://wa.me/?text=${encodeURIComponent(text + "\n\n" + url)}`;
  $("#shareX").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  $("#shareFb").href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  $("#shareDialog").showModal();
}
async function countShare() {
  if (!sharing) return;
  const p = sharing;
  p.share_count++;
  renderPosts();
  try { await api.recordShare(p); } catch {}
}

/* ---------------- Report ---------------- */
let reporting = null;
function openReport(target) {
  reporting = target;
  const what = target.type === "post" ? "kiriman" : "komentar";
  $("#reportTitle").textContent = `Laporkan ${what}`;
  $("#reportPreview").textContent = target.preview.slice(0, 200) + (target.preview.length > 200 ? "…" : "");
  $("#reportReasons").innerHTML = REPORT_REASONS.map(([v, label, hint]) => `
    <label class="reason"><input type="radio" name="reason" value="${v}">
      <span class="reason__box"><span class="reason__label">${label}</span><span class="reason__hint">${hint}</span></span></label>`).join("");
  $("#reportNote").value = "";
  $("#reportErr").textContent = "";
  $("#reportSend").disabled = true;
  $("#reportDialog").showModal();
}

/* ---------------- Events ---------------- */
function closeMenus() {
  $$(".more__menu").forEach((m) => { if (!m.hidden) { m.hidden = true; m.previousElementSibling?.setAttribute("aria-expanded", "false"); } });
}

/* ---------------- Sembunyikan akun ---------------- */
async function loadHides() {
  if (!state.user) { state.hidden = new Map(); return; }
  try { state.hidden = new Map((await api.listHides()).map((h) => [String(h.id), h])); } catch (err) { console.error(err); }
}

async function hideAuthor(target) {
  if (!state.user) return openAuth();
  if (String(target.id) === String(state.user.id)) return;
  try {
    await api.hideUser(target);
    state.hidden.set(String(target.id), { ...target, at: new Date().toISOString() });
    renderPosts(); renderTrending(); renderProfile();
    state.open.forEach((id) => { const p = state.posts.find((x) => x.id === id); if (p) rerenderThread(p); });
    toast(`Kiriman dan komentar ${esc(target.name)} disembunyikan dari feed-mu.`, 6000, { label: "Urungkan", run: () => unhideAuthor(target.id, true) });
  } catch (err) { toast(esc(err.message || "Gagal menyembunyikan akun.")); }
}

async function unhideAuthor(id, quiet) {
  const h = state.hidden.get(String(id));
  try {
    await api.unhideUser(id);
    state.hidden.delete(String(id));
    renderPosts(); renderTrending(); renderProfile();
    state.open.forEach((pid) => { const p = state.posts.find((x) => x.id === pid); if (p) rerenderThread(p); });
    if ($("#hiddenDialog").open) renderHiddenList();
    toast(quiet ? "Dibatalkan. Akun tampil lagi di feed-mu." : `${esc(h?.name || "Akun")} tampil lagi di feed-mu.`);
  } catch { toast("Gagal menampilkan akun. Coba lagi."); }
}

function renderHiddenList() {
  const list = [...state.hidden.values()].sort((a, b) => new Date(b.at) - new Date(a.at));
  $("#hiddenCount").textContent = list.length ? `${list.length} akun` : "";
  $("#hiddenList").innerHTML = list.length
    ? list.map((h) => `<li class="hid">
        ${avatarHTML(h, "ava--sm")}
        <div class="hid__who"><strong>${esc(h.name || "Anggota")}</strong><span>${h.city ? esc(h.city) + ", " : ""}disembunyikan ${timeAgo(h.at)} lalu</span></div>
        <button class="btn btn--ghost btn--sm" data-unhide="${esc(h.id)}">Tampilkan lagi</button>
      </li>`).join("")
    : `<li class="hid__empty">Belum ada akun yang kamu sembunyikan. Pilih <strong>⋯</strong> pada kiriman lalu <strong>Sembunyikan</strong> untuk berhenti melihat kiriman seseorang.</li>`;
}

function openHidden() { renderHiddenList(); $("#hiddenDialog").showModal(); }

/* ---------------- Profil anggota (kartu anggota) ---------------- */
async function openProfile(id, { push = true } = {}) {
  id = String(id);
  const own = state.user && String(state.user.id) === id;
  state.view = own ? "mine" : "profile";
  state.profileId = id; state.tag = null; state.q = ""; $("#search").value = "";
  if (push && new URLSearchParams(location.search).get("u") !== id) history.pushState(null, "", `${location.pathname}?u=${encodeURIComponent(id)}`);
  paintNav();
  state.profile = "loading";
  renderProfile(); renderComposer(); renderPosts();
  window.scrollTo({ top: 0 });
  try {
    const [prof, posts] = await Promise.all([api.getProfile(id), api.listUserPosts(id)]);
    if (state.profileId !== id) return; // sudah pindah halaman
    mergePosts(posts);
    state.profile = prof || "missing";
  } catch (err) { console.error(err); if (state.profileId === id) state.profile = "error"; }
  if (state.profileId !== id) return;
  renderProfile(); renderPosts();
  if (state.profile?.name) document.title = `${state.profile.name} — Termul`;
}

async function refreshProfile() {
  if (!onProfile() || !state.profileId) return;
  try { const prof = await api.getProfile(state.profileId); if (prof) { state.profile = prof; renderProfile(); } } catch {}
}

function mergePosts(list) {
  const byId = new Map(state.posts.map((p) => [String(p.id), p]));
  list.forEach((p) => { if (!byId.has(String(p.id))) state.posts.push(p); });
}

function profileLink(id) { return `${location.origin}${location.pathname}?u=${encodeURIComponent(id)}`; }
const monthYear = (iso) => new Date(iso).toLocaleDateString("id-ID", { month: "long", year: "numeric" });

/* ---------------- Kartu anggota ---------------- */
function renderMemberCard() {
  const el = $("#memberCard"); if (!el) return;
  const pr = state.profile, u = state.user;
  if (!onProfile() || !u || !pr || typeof pr !== "object" || pr.id !== u.id) { el.hidden = true; el.innerHTML = ""; el.dataset.key = ""; return; }
  el.hidden = false;
  const key = u.card ? [u.card.token, u.name, u.city, u.avatar_url].join("|") : "none";
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.innerHTML = u.card ? memberCardHTML(u) : noCardHTML();
  fillQR(el);
}

/** Bagikan kartu: di HP lewat menu bagikan bawaan (gambar kartu + ajakan), di laptop lewat jendela bagikan. */
async function shareCard(btn) {
  const u = state.user; if (!u?.card) return;
  const url = profileLink(u.id);
  const text = `Aku resmi jadi anggota ${BRAND} dengan nomor ${u.card.code}. Ayo gabung di Termul, wadah online pendukung Jokowi.`;
  btn.disabled = true;
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      let file = null;
      try { file = new File([await cardPNG(u)], `kartu-anggota-${u.card.code}.png`, { type: "image/png" }); } catch {}
      const withFile = file && navigator.canShare?.({ files: [file] });
      try {
        await navigator.share(withFile ? { files: [file], title: `Kartu anggota ${BRAND}`, text: `${text}\n${url}` } : { title: `Kartu anggota ${BRAND}`, text, url });
        return;
      } catch (e) { if (e.name === "AbortError") return; }
    }
    sharing = null; shareUrl = url;
    $("#shareTitle").textContent = "Bagikan kartu anggota";
    $("#sharePreview").textContent = text;
    $("#shareWa").href = `https://wa.me/?text=${encodeURIComponent(text + "\n\n" + url)}`;
    $("#shareX").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
    $("#shareFb").href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
    $("#shareImg").hidden = false;
    $("#shareDialog").showModal();
  } finally { btn.disabled = false; }
}

async function saveCard(btn) {
  const u = state.user; if (!u?.card) return;
  btn.disabled = true;
  try {
    const blob = await cardPNG(u);
    const name = `kartu-anggota-${u.card.code}.png`;
    const file = new File([blob], name, { type: "image/png" });
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "Kartu anggota Ternak Mulyono" }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Gambar kartu disimpan.");
  } catch { toast("Gambar kartu gagal dibuat. Coba lagi."); } finally { btn.disabled = false; }
}

let cekToken = null;
async function openCek(token) {
  cekToken = token;
  const dlg = $("#cekDialog"), box = $("#cekInner");
  box.innerHTML = verifyHTML(null, { loading: true });
  if (!dlg.open) dlg.showModal();
  let r;
  try { r = await api.verifyCard(token); } catch (e) { r = { error: e.message, notFound: e.status === 404 }; }
  if (cekToken === token) box.innerHTML = verifyHTML(r);
}

function bindCard() {
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-card-zoom]") && state.user?.card) {
      $("#qrInner").innerHTML = zoomHTML(state.user);
      fillQR($("#qrInner"));
      $("#qrDialog").showModal();
    }
    const sh = e.target.closest("[data-card-share]");
    if (sh) shareCard(sh);
    const sv = e.target.closest("[data-card-save]");
    if (sv) saveCard(sv);
    const rt = e.target.closest("[data-card-rotate]");
    if (rt && confirm("Ganti kode QR? QR lama, termasuk gambar kartu yang sudah kamu simpan atau bagikan, langsung tidak berlaku. Nomor anggotamu tetap sama.")) {
      rt.disabled = true;
      api.rotateCard().then(() => toast("Kode QR sudah diganti. Simpan ulang gambar kartumu kalau perlu.")).catch((err) => toast(err.message)).finally(() => { rt.disabled = false; });
    }
    if (e.target.closest("[data-cek-retry]") && cekToken) openCek(cekToken);
    if (e.target.closest("[data-link-phone]") && state.user && !state.user.phone) openAuth("phone", { link: true });
    if (e.target.closest("#cekDialog [data-profile]")) $("#cekDialog").close();
  });
}

function renderProfile() {
  renderMemberCard();
  const el = $("#profileCard"); if (!el) return;
  if (!onProfile()) { el.hidden = true; el.innerHTML = ""; if (document.title !== BASE_TITLE) document.title = BASE_TITLE; return; }
  el.hidden = false;
  const pr = state.profile;
  if (pr === "loading") { el.className = "kta is-loading"; el.innerHTML = '<div class="kta__band" aria-hidden="true"></div><div class="kta__body"><div class="kta__skel"></div></div>'; return; }
  if (pr === "missing" || pr === "error" || !pr) {
    el.className = "kta kta--void";
    el.innerHTML = `<div class="kta__band" aria-hidden="true"></div><div class="kta__body">
      <h2 class="kta__name">${pr === "error" ? "Profil gagal dimuat" : "Anggota tidak ditemukan"}</h2>
      <p class="kta__bio">${pr === "error" ? "Periksa koneksi, lalu coba lagi." : "Tautannya mungkin salah, atau akunnya sudah dihapus."}</p>
      <div class="kta__acts">${pr === "error" ? `<button class="btn btn--primary btn--sm" data-profile="${esc(state.profileId)}">Coba lagi</button>` : ""}<button class="btn btn--ghost btn--sm" data-view="all">Kembali ke beranda</button></div></div>`;
    return;
  }
  const own = state.view === "mine";
  if (pr.unavailable) {
    el.className = "kta kta--void";
    el.innerHTML = `<div class="kta__band" aria-hidden="true"></div><div class="kta__body">
      <div class="kta__id">${avatarHTML(pr, "ava--xl")}<div><h2 class="kta__name">${esc(pr.name || "Anggota")}</h2></div></div>
      <p class="kta__bio">Akun ini sedang tidak tersedia.</p>
      <div class="kta__acts"><button class="btn btn--ghost btn--sm" data-view="all">Kembali ke beranda</button></div></div>`;
    return;
  }
  const u = own ? state.user : null;
  const hidden = isHiddenAuthor(pr.id), first = firstName(pr.name);
  const year = pr.created_at ? new Date(pr.created_at).getFullYear() : null;
  const bio = pr.bio
    ? `<p class="kta__bio">${esc(pr.bio)}</p>`
    : own ? `<p class="kta__bio kta__bio--empty">Belum ada perkenalan. <button class="linkbtn" data-edit-profile>Tulis perkenalan singkat</button></p>` : "";
  const acts = own
    ? `<button class="btn btn--primary btn--sm" data-edit-profile>Ubah profil</button>
       <button class="btn btn--ghost btn--sm" data-share-profile>Bagikan profil</button>
       ${canInstall() ? '<button class="btn btn--ghost btn--sm" data-install>Pasang aplikasi</button>' : ""}
       <button class="btn btn--ghost btn--sm" data-open-hidden>Akun disembunyikan${state.hidden.size ? ` (${state.hidden.size})` : ""}</button>
       ${isModRole(u) ? `<a class="btn btn--ghost btn--sm" href="moderasi.html">Panel moderator</a>` : ""}${u.role === "admin" ? `<a class="btn btn--ghost btn--sm" href="admin.html">Panel admin</a>` : ""}
       <button class="btn btn--ghost btn--sm" data-signout>Keluar</button>`
    : `<button class="btn btn--ghost btn--sm" data-share-profile>Bagikan profil</button>
       ${state.user ? (hidden
         ? `<button class="btn btn--ghost btn--sm" data-unhide="${esc(pr.id)}">Tampilkan lagi ${esc(first)}</button>`
         : `<button class="btn btn--ghost btn--sm" data-hide-profile>Sembunyikan ${esc(first)}</button>`) : ""}
       ${isModRole(u) && pr.avatar_custom ? `<button class="btn btn--ghost btn--sm" data-mod-avatar="${esc(pr.id)}">Hapus foto profil</button>` : ""}`;
  el.className = "kta";
  el.innerHTML = `<div class="kta__band" aria-hidden="true"></div>
    <div class="kta__body">
      <p class="kta__kind">Profil anggota</p>
      <div class="kta__id">${own ? `<button class="kta__ava" data-edit-profile aria-label="Ganti foto profil">${avatarHTML(pr, "ava--xl")}<span class="kta__ava-pen" aria-hidden="true">✎</span></button>` : avatarHTML(pr, "ava--xl")}
        <div class="kta__who">
          <h2 class="kta__name">${esc(pr.name || "Anggota baru")}</h2>
          <p class="kta__posko">${pr.city ? `Termul ${esc(pr.city)}` : own ? "Kota belum diisi" : "Anggota Termul"}</p>
          ${isModRole(pr) || own ? `<p class="kta__tags">${isModRole(pr) ? `<span class="kta__tag kta__tag--mod">${pr.role === "admin" ? "Admin" : "Moderator"}</span>` : ""}${own ? '<span class="kta__tag">Profilmu</span>' : ""}</p>` : ""}
        </div>
      </div>
      ${bio}
      <dl class="kta__stats">
        <div><dt>Kiriman</dt><dd>${fmtN(pr.post_count || 0)}</dd></div>
        <div><dt>Dukungan diterima</dt><dd>${fmtN(pr.like_total || 0)}</dd></div>
        <div><dt>Komentar</dt><dd>${fmtN(pr.comment_count || 0)}</dd></div>
      </dl>
      <div class="kta__acts">${acts}</div>
    </div>
    ${year ? `<span class="kta__stamp" title="Bergabung ${esc(monthYear(pr.created_at))}"><small>Sejak</small>${year}</span>` : ""}`;
}

async function shareProfile() {
  const pr = state.profile; if (!pr?.id) return;
  const url = profileLink(pr.id);
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ title: `${pr.name} di Termul`, url }); } catch {}
    return;
  }
  try { await navigator.clipboard.writeText(url); toast("Tautan profil disalin."); }
  catch { prompt("Salin tautan profil ini:", url); }
}

function bindGlobal() {
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".more")) closeMenus();
    if (e.target.closest("[data-open-hidden]")) openHidden();
    const u = e.target.closest("[data-unhide]");
    if (u) { u.disabled = true; unhideAuthor(u.dataset.unhide); }
    if (e.target.closest("[data-signout]")) signOut();
    if (e.target.closest("[data-edit-profile]")) openAuth("profile", { edit: true });
    if (e.target.closest("[data-share-profile]")) shareProfile();
    const ma = e.target.closest("[data-mod-avatar]");
    if (ma && confirm("Hapus foto profil anggota ini? Tindakan ini tercatat di riwayat moderator.")) {
      ma.disabled = true;
      api.modResetAvatar(ma.dataset.modAvatar).then(() => { toast("Foto profil dihapus."); refreshProfile(); }).catch((err) => { ma.disabled = false; toast(err.message); });
    }
    if (e.target.closest("[data-hide-profile]") && state.profile?.id) hideAuthor({ id: state.profile.id, name: state.profile.name, city: state.profile.city || "" });
  });
  window.addEventListener("popstate", () => {
    const id = new URLSearchParams(location.search).get("u");
    if (id) openProfile(id, { push: false }); else if (onProfile()) setView("all", { push: false });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const open = $(".more__menu:not([hidden])");
    if (open) { const btn = open.previousElementSibling; closeMenus(); btn?.focus(); }
  });
  $("#hiddenDialog").addEventListener("click", (e) => { if (e.target === $("#hiddenDialog")) $("#hiddenDialog").close(); });
  document.addEventListener("click", async (e) => {
    const prof = e.target.closest("[data-profile]");
    if (prof && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); return openProfile(prof.dataset.profile); }
    const t = e.target.closest("[data-auth],[data-act],[data-tag],[data-view],[data-sort],[data-focus-composer]");
    if (!t) return;
    if (t.dataset.auth === "open") return openAuth();
    if (t.dataset.auth === "whatsapp") return openAuth("phone");
    if (t.dataset.auth === "google") {
      try { t.disabled = true; await api.signInGoogle(); } catch (err) { toast(esc(err.message || "Gagal masuk dengan Google.")); } finally { t.disabled = false; }
      return;
    }
    if (t.dataset.focusComposer !== undefined) return focusComposer();
    if (t.dataset.tag) { e.preventDefault(); state.tag = t.dataset.tag; state.q = ""; $("#search").value = ""; setView("all"); window.scrollTo({ top: $("#feed").offsetTop - 90 }); return; }
    if (t.dataset.view) {
      if ((t.dataset.view === "mine" || t.dataset.view === "liked") && !state.user) return openAuth();
      return setView(t.dataset.view);
    }
    if (t.dataset.sort) {
      state.sort = t.dataset.sort;
      $$("[data-sort]").forEach((b) => { const on = b === t; b.classList.toggle("is-active", on); b.setAttribute("aria-selected", on); });
      return renderPosts();
    }
    const li = t.closest(".post"); if (!li) return;
    const p = state.posts.find((x) => String(x.id) === li.dataset.id); if (!p) return;
    if (t.dataset.act === "like") {
      if (!state.user) return openAuth();
      if (state.user.restriction?.status === "diblokir") return toast(esc(restrictionMsg(state.user.restriction, "memberi dukungan")));
      const on = !p.liked;
      p.liked = on; p.like_count += on ? 1 : -1;
      renderPosts();
      if (on) $(`#post-${CSS.escape(p.id)} .act--like`)?.classList.add("pop");
      try { await api.toggleLike(p, on); } catch (err) { p.liked = !on; p.like_count += on ? -1 : 1; renderPosts(); toast(esc(err.message || "Dukungan gagal tersimpan. Coba lagi.")); }
    }
    if (t.dataset.act === "share") {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        try { await navigator.share({ title: "Termul", text: p.body?.slice(0, 180), url: postLink(p) }); sharing = p; countShare(); } catch {}
      } else sharePost(p);
    }
    if (t.dataset.act === "comment") {
      if (state.open.has(p.id)) state.open.delete(p.id); else state.open.add(p.id);
      const open = state.open.has(p.id);
      t.classList.toggle("is-on", open); t.setAttribute("aria-expanded", open);
      if (!open) { li.querySelector(".thread")?.remove(); return; }
      rerenderThread(p, true);
      if (!Array.isArray(state.comments.get(p.id))) loadComments(p);
      return;
    }
    if (t.dataset.act === "comment-retry") return loadComments(p);
    if (t.dataset.act === "report") {
      closeMenus();
      if (!state.user) return openAuth();
      if (state.user.restriction?.status === "diblokir") return toast(esc(restrictionMsg(state.user.restriction, "melapor")));
      return openReport({ type: "post", id: p.id, preview: p.body || "Kiriman foto/video", post: p });
    }
    if (t.dataset.act === "more") {
      const menu = t.nextElementSibling;
      const open = menu.hidden;
      closeMenus();
      if (open) { menu.hidden = false; t.setAttribute("aria-expanded", "true"); menu.querySelector("button")?.focus(); }
      return;
    }
    if (t.dataset.act === "hide-author") {
      closeMenus();
      return hideAuthor({ id: p.user_id, name: p.author?.name || "Anggota", city: p.author?.city || "" });
    }
    if (t.dataset.act === "comment-hide") {
      const c = (state.comments.get(p.id) || []).find?.((x) => String(x.id) === t.closest(".cmt")?.dataset.cid);
      if (c) return hideAuthor({ id: c.user_id, name: c.author?.name || "Anggota", city: c.author?.city || "" });
      return;
    }
    if (t.dataset.act === "comment-report" || t.dataset.act === "comment-delete") {
      const cid = t.closest(".cmt")?.dataset.cid;
      const list = state.comments.get(p.id);
      const c = Array.isArray(list) && list.find((x) => String(x.id) === cid);
      if (!c) return;
      if (t.dataset.act === "comment-report") {
        if (!state.user) return openAuth();
        if (state.user.restriction?.status === "diblokir") return toast(esc(restrictionMsg(state.user.restriction, "melapor")));
        return openReport({ type: "comment", id: c.id, preview: c.body, post: p });
      }
      if (!confirm("Hapus komentar ini?")) return;
      try {
        await api.deleteComment(c);
        state.comments.set(p.id, list.filter((x) => x !== c));
        p.comment_count = Math.max(0, (p.comment_count || 1) - 1);
        rerenderThread(p); toast("Komentar dihapus.");
      } catch { toast("Gagal menghapus komentar."); }
      return;
    }
    if (t.dataset.act === "delete") {
      if (!confirm("Hapus kiriman ini? Tindakan ini tidak bisa dibatalkan.")) return;
      try { await api.deletePost(p); state.posts = state.posts.filter((x) => x !== p); renderPosts(); renderTrending(); toast("Kiriman dihapus."); }
      catch { toast("Gagal menghapus kiriman."); }
    }
  });

  // komentar: ketik & kirim
  document.addEventListener("input", (e) => {
    const ta = e.target.closest(".thread__form textarea"); if (!ta) return;
    const pid = ta.closest("form").dataset.post;
    state.drafts.set(pid, ta.value);
    ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px";
    ta.form.querySelector("button").disabled = !ta.value.trim();
  });
  document.addEventListener("keydown", (e) => {
    const ta = e.target.closest?.(".thread__form textarea");
    if (ta && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ta.form.requestSubmit(); }
  });
  document.addEventListener("submit", async (e) => {
    const f = e.target.closest(".thread__form"); if (!f) return;
    e.preventDefault();
    const p = state.posts.find((x) => String(x.id) === f.dataset.post);
    const ta = f.querySelector("textarea"), btn = f.querySelector("button");
    const body = ta.value.trim();
    if (!p || !body || !state.user) return;
    btn.disabled = true; btn.textContent = "Mengirim…"; ta.readOnly = true;
    try {
      const c = await api.addComment({ postId: p.id, body: body.slice(0, MAX_COMMENT), user: state.user });
      const list = state.comments.get(p.id);
      state.comments.set(p.id, [...(Array.isArray(list) ? list : []), c]);
      p.comment_count = (p.comment_count || 0) + 1;
      state.drafts.delete(p.id);
      rerenderThread(p, true);
      document.querySelector(`[data-cid="${CSS.escape(String(c.id))}"]`)?.classList.add("is-new");
    } catch (err) {
      toast(esc(err.message || "Komentar gagal terkirim."));
      btn.disabled = false; btn.textContent = "Kirim"; ta.readOnly = false;
    }
  });

  // laporan
  $("#reportForm").addEventListener("change", () => { $("#reportSend").disabled = !$("#reportForm").reason.value; $("#reportErr").textContent = ""; });
  $("#reportForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!reporting) return;
    const reason = e.target.reason.value;
    if (!reason) { $("#reportErr").textContent = "Pilih salah satu alasan."; return; }
    const btn = $("#reportSend"); btn.disabled = true; btn.textContent = "Mengirim…";
    try {
      await api.report({ type: reporting.type, id: reporting.id, reason, note: $("#reportNote").value.trim().slice(0, 300) });
      state.reported.add(reporting.type + ":" + reporting.id);
      $("#reportDialog").close();
      if (reporting.type === "post") { state.open.delete(reporting.id); renderPosts(); toast("Laporan terkirim. Kiriman ini disembunyikan untukmu."); }
      else {
        const p = reporting.post;
        p.comment_count = Math.max(0, (p.comment_count || 1) - 1);
        rerenderThread(p); toast("Laporan terkirim. Komentar ini disembunyikan untukmu.");
      }
    } catch (err) { $("#reportErr").textContent = err.message || "Laporan gagal terkirim."; }
    finally { btn.textContent = "Kirim laporan"; btn.disabled = !$("#reportForm").reason.value; }
  });

  $("#filterChip").onclick = () => { state.tag = null; state.q = ""; $("#search").value = ""; renderPosts(); };
  let sT; $("#search").addEventListener("input", (e) => {
    clearTimeout(sT); sT = setTimeout(() => {
      const v = e.target.value.trim();
      if (v.startsWith("#") && v.length > 2) { state.tag = v.slice(1); state.q = ""; } else { state.q = v; state.tag = null; }
      renderPosts();
    }, 180);
  });
  $("#fabPost").onclick = openCreate;
  bindCreate();

  ["shareWa", "shareX", "shareFb"].forEach((id) => $("#" + id).addEventListener("click", () => { countShare(); $("#shareDialog").close(); }));
  $("#shareImg").onclick = (e) => saveCard(e.currentTarget);
  $("#shareCopy").onclick = async () => {
    try { await navigator.clipboard.writeText(shareUrl); toast("Tautan disalin."); countShare(); $("#shareDialog").close(); }
    catch { toast("Tidak bisa menyalin otomatis. Salin dari bilah alamat."); }
  };
  [authDlg(), $("#shareDialog"), $("#reportDialog")].forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));
  authDlg().addEventListener("close", () => clearInterval(resendTimer));
}

/* ---------------- Notifikasi ---------------- */
const ICON_N = {
  komentar: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>`,
  konten_dihapus: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4M5 4h12l-2 4 2 4H5"/></svg>`,
  akun_dibatasi: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/></svg>`,
  akun_dipulihkan: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>`,
};
const unreadCount = () => state.notifs.filter((n) => !n.read_at).length;

function paintBell() {
  const b = $("#bellN"); if (!b) return;
  const n = unreadCount();
  b.hidden = !n; b.textContent = n > 9 ? "9+" : n;
  $("#bell").setAttribute("aria-label", n ? `Notifikasi, ${n} belum dibaca` : "Notifikasi");
}

async function loadNotifs() {
  if (!state.user) { state.notifs = []; state.notifsLoaded = false; return; }
  const before = new Set(state.notifs.map((n) => n.id));
  try { state.notifs = await api.listNotifications(); } catch (err) { console.error(err); return; }
  // mode demo tidak punya server push: tampilkan notifikasi baru dari tab ini saat tab sedang tidak dilihat
  if (api.mode === "demo" && state.notifsLoaded && state.push === "on" && document.visibilityState === "hidden") {
    state.notifs.filter((n) => !before.has(n.id) && !n.read_at).slice(0, 3).forEach((n) => showLocal(n));
  }
  state.notifsLoaded = true;
  // pembatasan/pemulihan akun baru: segarkan status akun tanpa memuat ulang halaman
  if (state.notifs.some((n) => !before.has(n.id) && !n.read_at && n.type.startsWith("akun_"))) api.refreshUser?.();
  paintBell();
  if (!$("#notifPanel").hidden) renderNotifs();
}

function notifHTML(n) {
  const d = n.data || {};
  let text = "", extra = "", go = d.post_id && n.type !== "akun_dibatasi" ? d.post_id : null;
  if (n.type === "komentar") {
    text = `<strong>${esc(d.actor_name || "Anggota")}</strong> mengomentari kirimanmu`;
    extra = d.snippet ? `<q>${esc(d.snippet)}</q>` : "";
  } else if (n.type === "konten_dihapus") {
    const what = d.target_type === "comment" ? "Komentarmu" : "Kirimanmu";
    text = `${what} dihapus dari feed oleh moderator${d.reason ? ` karena <strong>${esc((REASON_LABEL[d.reason] || d.reason).toLowerCase())}</strong>` : ""}.`;
    extra = `${d.snippet ? `<q>${esc(d.snippet)}</q>` : ""}${d.note ? `<span class="notif__note">Catatan moderator: ${esc(d.note)}</span>` : ""}`;
    go = null;
  } else if (n.type === "akun_dibatasi") {
    text = d.status === "diblokir"
      ? "Akunmu <strong>diblokir</strong>. Kamu tidak bisa posting, berkomentar, memberi dukungan, atau melapor."
      : `Akunmu <strong>dibisukan</strong> sampai ${esc(fmtDate(d.until))}. Kamu belum bisa posting atau berkomentar.`;
    extra = d.reason ? `<span class="notif__note">Alasan: ${esc(d.reason)}</span>` : "";
  } else if (n.type === "akun_dipulihkan") {
    text = "Pembatasan akunmu sudah dicabut. Kamu bisa posting dan berkomentar lagi.";
  }
  const fresh = state.freshNotifs.has(n.id);
  const inner = `<span class="notif__ico notif__ico--${n.type}">${ICON_N[n.type] || ""}</span>
    <span class="notif__body"><span class="notif__text">${text}</span>${extra}<time class="notif__time" datetime="${esc(n.created_at)}">${timeAgo(n.created_at)}</time></span>
    ${fresh ? '<span class="notif__dot" aria-label="Baru"></span>' : ""}`;
  return go
    ? `<li><button class="notif${fresh ? " is-fresh" : ""}" data-goto="${esc(go)}">${inner}</button></li>`
    : `<li><div class="notif${fresh ? " is-fresh" : ""}">${inner}</div></li>`;
}

function renderNotifs() {
  $("#notifList").innerHTML = state.notifs.length
    ? state.notifs.map(notifHTML).join("")
    : `<li class="notif__empty">Belum ada notifikasi. Kabar soal kiriman dan akunmu akan muncul di sini.</li>`;
}

async function toggleNotifs(force) {
  const panel = $("#notifPanel");
  const open = typeof force === "boolean" ? force : panel.hidden;
  panel.hidden = !open;
  $("#bell")?.setAttribute("aria-expanded", open);
  if (!open) { state.freshNotifs.clear(); return; }
  state.freshNotifs = new Set(state.notifs.filter((n) => !n.read_at).map((n) => n.id));
  renderNotifs();
  refreshPush();
  $("#notifPanel").focus();
  if (state.freshNotifs.size) {
    const now = new Date().toISOString();
    state.notifs.forEach((n) => { if (!n.read_at) n.read_at = now; });
    paintBell();
    try { await api.markNotificationsRead(); } catch {}
  }
}

async function goToPost(id) {
  toggleNotifs(false);
  let p = state.posts.find((x) => String(x.id) === String(id));
  if (!p) { await loadPosts(); p = state.posts.find((x) => String(x.id) === String(id)); }
  if (!p) return toast("Kiriman ini sudah tidak tersedia.");
  state.tag = null; state.q = ""; $("#search").value = "";
  state.open.add(p.id);
  setView("all");
  loadComments(p);
  const el = document.getElementById("post-" + p.id);
  el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  el?.classList.add("is-new");
}

/* ---------------- Notifikasi push browser ---------------- */
const ICON_PUSH = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/><path d="M3 8.5A9 9 0 0 1 5.5 4M21 8.5A9 9 0 0 0 18.5 4"/></svg>`;

function renderPushCard() {
  const el = $("#pushCard"); if (!el) return;
  const st = state.push;
  if (!state.user || st === "off-config") { el.hidden = true; return; }
  const copy = {
    off: ["Notifikasi browser", "Dapat kabar komentar baru walau Termul sedang tidak dibuka."],
    on: ["Notifikasi browser menyala", api.mode === "demo"
      ? "Mode demo: posting sesuatu, lalu pindah tab. Balasan anggota datang sekitar 4 detik kemudian."
      : "Kabar komentar dan info dari moderator masuk ke perangkat ini."],
    denied: ["Notifikasi diblokir browser", "Izinkan lewat ikon di sebelah alamat situs (Setelan situs, lalu Notifikasi), kemudian muat ulang halaman."],
    "ios-install": ["Pasang Termul dulu", "Di iPhone dan iPad, tekan Bagikan lalu Tambah ke Layar Utama. Buka Termul dari ikon itu untuk menyalakan notifikasi."],
    unsupported: ["Notifikasi browser", "Browser ini belum mendukung notifikasi push. Kabar tetap muncul di daftar ini."],
    insecure: ["Notifikasi browser", "Notifikasi push hanya jalan di alamat https."],
  }[st] || ["Notifikasi browser", ""];
  const acts = st === "off"
    ? `<button class="btn btn--primary btn--sm" data-push="on" ${state.pushBusy ? "disabled" : ""}>${state.pushBusy ? "Menyalakan…" : "Nyalakan"}</button>`
    : st === "on"
      ? `<button class="linkbtn" data-push="test">Kirim tes</button><button class="linkbtn" data-push="off" ${state.pushBusy ? "disabled" : ""}>Matikan</button>`
      : "";
  el.className = `pushcard pushcard--${st}`;
  el.innerHTML = `<span class="pushcard__ico">${ICON_PUSH}</span>
    <div class="pushcard__body"><p><strong>${copy[0]}</strong>${copy[1]}</p>${acts ? `<div class="pushcard__acts">${acts}</div>` : ""}</div>`;
  el.hidden = false;
}

async function refreshPush() {
  if (!state.user) { state.push = "off"; return renderPushCard(); }
  state.push = await pushStatus(api);
  renderPushCard();
}

async function turnOnPush() {
  if (state.pushBusy) return;
  if (pushSupport() !== "ok") { await refreshPush(); return toggleNotifs(true); }
  state.pushBusy = true; renderPushCard();
  try {
    state.push = await enablePush(api);
    if (state.push === "on") toast("Notifikasi browser menyala. Kamu akan dikabari walau Termul sedang tidak dibuka.");
    else if (state.push === "denied") toast("Izin notifikasi ditolak. Kamu bisa mengizinkannya lewat setelan situs di browser.");
  } catch (err) {
    console.error(err);
    toast(esc(err.message || "Notifikasi belum bisa dinyalakan. Coba lagi."));
  } finally { state.pushBusy = false; renderPushCard(); }
}

async function turnOffPush() {
  state.pushBusy = true; renderPushCard();
  try { await disablePush(api); state.push = "off"; toast("Notifikasi browser dimatikan di perangkat ini."); }
  finally { state.pushBusy = false; renderPushCard(); }
}

async function signOut() {
  // lepas langganan perangkat ini dulu (butuh sesi), supaya akun berikutnya di browser ini tidak menerima kabarmu
  if (state.push === "on") await disablePush(api).catch(() => {});
  state.push = "off";
  await api.signOut();
  toast("Kamu sudah keluar.");
}

// Dibuka dari notifikasi: ./?post=ID (utas komentar) atau ./?notif=1 (daftar notifikasi)
function openFromUrl(href) {
  const u = new URL(href, location.href);
  const post = u.searchParams.get("post");
  if (post) goToPost(post);
  else if (u.searchParams.has("notif") && state.user) toggleNotifs(true);
}

function bindPush() {
  registerSW();
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-push]"); if (!b) return;
    if (b.dataset.push === "on") turnOnPush();
    else if (b.dataset.push === "off") turnOffPush();
    else if (b.dataset.push === "test") showLocal({ id: "tes", type: "tes" }).then((ok) => toast(ok ? "Notifikasi tes dikirim ke perangkat ini." : "Notifikasi tes gagal. Periksa izin notifikasi di browser."));
  });
  navigator.serviceWorker?.addEventListener("message", (e) => {
    if (e.data?.type === "termul:notif") loadNotifs();
    if (e.data?.type === "termul:open") openFromUrl(e.data.url);
  });
}

function bindNotifs() {
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-goto]");
    if (g) return goToPost(g.dataset.goto);
    const panel = $("#notifPanel");
    if (!panel.hidden && !e.target.closest("#notifPanel, #bell")) toggleNotifs(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#notifPanel").hidden) { toggleNotifs(false); $("#bell")?.focus(); }
  });
  $("#notifRead").onclick = () => toggleNotifs(false);
  window.addEventListener("termul:notif", loadNotifs);
  setInterval(() => { if (state.user && document.visibilityState === "visible") loadNotifs(); }, 45000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") loadNotifs(); });
}

/* ---------------- Boot ---------------- */
async function loadPosts() {
  $("#posts").innerHTML = '<li class="skeleton"></li><li class="skeleton"></li>';
  try {
    const [posts, reps, , mine] = await Promise.all([api.listPosts(), state.user ? api.myReports() : [], loadHides(), onProfile() ? api.listUserPosts(state.profileId) : []]);
    state.posts = posts;
    mergePosts(mine);
    state.reported = new Set(reps.map((r) => r.type + ":" + r.id));
    state.comments.clear();
    // muat ulang utas yang sedang terbuka
    state.open.forEach((id) => { const p = posts.find((x) => x.id === id); if (p) setTimeout(() => loadComments(p)); else state.open.delete(id); });
  }
  catch (err) { state.posts = []; toast("Gagal memuat kiriman. Periksa koneksi lalu muat ulang."); console.error(err); }
  renderPosts(); renderTrending(); renderProfile();
  if (!state.user) heroCtl.setPosts(state.posts);
}

(async function boot() {
  // sembunyikan tombol masuk yang tidak aktif di server
  if (!LOGIN.google) $$('#hero [data-auth="google"]').forEach((b) => { b.hidden = true; });
  if (!LOGIN.wa) $$('#hero [data-auth="whatsapp"]').forEach((b) => { b.hidden = true; });
  api = await createBackend();
  bindGlobal();
  bindNotifs();
  bindPush();
  bindCard();
  bindAcara();
  bindInstall({ onChange: () => renderProfile() });
  // pintasan dari ikon aplikasi: ./?app=1, ./?tulis=1, ./?kartuku=1 (lihat manifest.webmanifest)
  const sp = new URLSearchParams(location.search);
  const shortcut = sp.has("tulis") ? "tulis" : sp.has("kartuku") ? "kartuku" : null;
  if (["app", "tulis", "kartuku"].some((k) => sp.has(k))) {
    ["app", "tulis", "kartuku"].forEach((k) => sp.delete(k));
    history.replaceState(null, "", location.pathname + (sp.size ? "?" + sp : "") + location.hash);
  }
  // QR kartu anggota dipindai: ./?kartu=KODE
  const kartu = new URLSearchParams(location.search).get("kartu");
  if (kartu) {
    openCek(kartu);
    const q = new URLSearchParams(location.search); q.delete("kartu");
    history.replaceState(null, "", location.pathname + (q.size ? "?" + q : "") + location.hash);
  }
  let first = true, openedFromUrl = false;
  watchVersion();
  api.onAuth(async (user) => {
    if (!user && LOGIN.google) (window.requestIdleCallback || setTimeout)(() => api.preloadGoogle?.());
    const changed = (user?.id || null) !== (state.user?.id || null);
    state.user = user;
    renderTopbar(); renderMe(); renderComposer(); renderMemberCard();
    if (user && !changed) state.posts.forEach((p) => { if (p.user_id === user.id) p.author = { ...p.author, name: user.name, avatar_url: user.avatar_url || null }; });
    if (!first && !changed) renderPosts(); // status akun berubah: perbarui form komentar
    if (user && !user.name) openAuth("profile");
    else if (user && authDlg().open && changed) { authDlg().close(); toast(`Halo, ${esc(user.name)}. Selamat datang kembali.`); }
    if (!user && (state.view === "mine" || state.view === "liked")) setView("all");
    if (first || changed) {
      first = false;
      refreshPush();
      await Promise.all([loadNotifs(), loadPosts()]);
      const uParam = new URLSearchParams(location.search).get("u");
      if (shortcut && !openedFromUrl) {
        openedFromUrl = true;
        if (!user) openAuth();
        else if (shortcut === "tulis") focusComposer();
        else { await openProfile(user.id); $("#memberCard")?.scrollIntoView({ block: "start" }); }
      }
      else if (!openedFromUrl && new URLSearchParams(location.search).has("acara")) { openedFromUrl = true; setView("acara", { push: false }); }
      else if (uParam && (!openedFromUrl || onProfile())) { openedFromUrl = true; openProfile(uParam, { push: false }); }
      else if (!openedFromUrl && /[?&](post|notif)=/.test(location.search)) {
        openedFromUrl = true;
        openFromUrl(location.href);
        history.replaceState(null, "", location.pathname + location.hash);
      }
    }
  });
})();
