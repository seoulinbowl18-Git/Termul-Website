/* Termul — inti bersama: util + lapisan data (server Termul + MongoDB, atau Demo/localStorage).
   Dipakai oleh app.js (feed) dan moderasi.js (panel moderator). */

const CFG = window.TERMUL_CONFIG || {};
const IS_LIVE = Boolean(CFG.API_URL);
const MAX_CHARS = CFG.MAX_CHARS || 500;
const MAX_VIDEO_MB = CFG.MAX_VIDEO_MB || 50;

/* ---------------- util ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s = "") => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const fmtN = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(".", ",") + "rb" : String(n));
const initials = (name = "?") => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const avaTone = (seed = "") => ["merah", "biru", "kuning", "tinta"][[...seed].reduce((a, c) => a + c.charCodeAt(0), 0) % 4];

function timeAgo(iso) {
  const s = Math.max(1, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "barusan";
  if (s < 3600) return `${Math.floor(s / 60)} mnt`;
  if (s < 86400) return `${Math.floor(s / 3600)} jam`;
  if (s < 604800) return `${Math.floor(s / 86400)} hari`;
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}
function richText(t) {
  return esc(t)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener nofollow ugc">$1</a>')
    .replace(/(^|\s)#([\p{L}\p{N}_]{2,40})/gu, '$1<a href="#tag-$2" data-tag="$2">#$2</a>');
}
function normPhone(raw) {
  let d = String(raw).replace(/\D/g, "");
  if (d.startsWith("62")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d;
}
let toastTimer;
function toast(html, ms = 2600, action) {
  const el = $("#toast");
  el.innerHTML = html;
  el.classList.toggle("has-act", Boolean(action));
  if (action) {
    const b = document.createElement("button");
    b.className = "toast__act"; b.type = "button"; b.textContent = action.label;
    b.onclick = () => { el.classList.remove("is-on"); action.run(); };
    el.append(" ", b);
    ms = Math.max(ms, 6000);
  }
  el.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-on"), ms);
}

/* ---------------- media helpers ---------------- */
async function compressImage(file, max = 1280, q = 0.8) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const r = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", q));
  } finally { URL.revokeObjectURL(url); }
}
/* ---------------- Firebase (login Google) ---------------- */
// SDK dimuat dari CDN Google hanya bila login Google lewat Firebase dinyalakan.
const FIREBASE_SDK = "https://www.gstatic.com/firebasejs/12.6.0";
const FIREBASE_ERR = {
  "popup-blocked": "Jendela login Google diblokir browser. Izinkan pop-up untuk situs ini, lalu coba lagi.",
  "unauthorized-domain": "Alamat situs ini belum diizinkan di Firebase. Hubungi admin Termul.",
  "operation-not-allowed": "Login Google belum dinyalakan di Firebase. Hubungi admin Termul.",
  "network-request-failed": "Tidak tersambung ke Google. Periksa koneksi internetmu.",
  "web-storage-unsupported": "Browser ini memblokir penyimpanan yang dibutuhkan login Google. Buka di Chrome atau Safari biasa.",
  "operation-not-supported-in-this-environment": "Login Google tidak bisa dibuka di aplikasi ini. Buka Termul di Chrome atau Safari.",
};
let firebaseP = null;
function loadFirebase() {
  firebaseP ||= (async () => {
    const [{ initializeApp }, A] = await Promise.all([import(`${FIREBASE_SDK}/firebase-app.js`), import(`${FIREBASE_SDK}/firebase-auth.js`)]);
    const app = initializeApp(CFG.FIREBASE);
    const auth = A.initializeAuth(app, { persistence: A.inMemoryPersistence, popupRedirectResolver: A.browserPopupRedirectResolver });
    auth.languageCode = "id";
    const provider = new A.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    return { auth, provider, signInWithPopup: A.signInWithPopup, signOut: A.signOut };
  })().catch((e) => { firebaseP = null; throw new Error("Login Google tidak bisa dimuat. Periksa koneksi internetmu."); });
  return firebaseP;
}

/** Potong tengah jadi persegi, kecilkan ke 320 px: foto profil tetap ringan di HP. */
async function avatarBlob(file, size = 320) {
  if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.type) && file.type) throw new Error("Pilih file foto (JPG, PNG, atau WEBP).");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Foto ini tidak bisa dibuka. Coba foto lain.")); i.src = url; });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement("canvas");
    c.width = c.height = Math.min(size, side);
    c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, c.width, c.height);
    const webp = await new Promise((res) => c.toBlob(res, "image/webp", 0.85));
    return webp && webp.type === "image/webp" ? webp : await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
  } finally { URL.revokeObjectURL(url); }
}
const blobToDataURL = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
// kode kartu anggota di mode demo (di server dibuat acak 12 huruf yang sama polanya)
const demoCardToken = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x & 31]).join("");

/* ---------------- pembatasan akun ---------------- */
// status efektif: bisukan yang sudah lewat masanya dianggap aktif lagi
export function effRestriction(r) {
  if (!r || !r.status || r.status === "aktif") return null;
  if (r.status === "dibisukan" && r.until && new Date(r.until) <= new Date()) return null;
  return r;
}
export function fmtDate(iso) {
  return new Date(iso).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}
export function restrictionMsg(r, action) {
  if (r.status === "diblokir") return "Akunmu diblokir moderator, jadi kamu tidak bisa " + action + ".";
  return `Akunmu dibisukan sampai ${fmtDate(r.until)}, jadi kamu belum bisa ${action}.`;
}

/* ================================================================
   DEMO BACKEND
   ================================================================ */
function plaidPoster(title, sub) {
  title = esc(title); sub = esc(sub);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 675'>
  <defs><pattern id='p' width='80' height='80' patternUnits='userSpaceOnUse'>
  <rect width='80' height='80' fill='#fff'/><rect width='40' height='80' fill='#C8102E' fill-opacity='.82'/>
  <rect width='80' height='40' fill='#1B2A6B' fill-opacity='.78'/></pattern></defs>
  <rect width='1200' height='675' fill='url(#p)'/>
  <rect x='70' y='380' width='1060' height='230' fill='#fff' stroke='#161A2E' stroke-width='6'/>
  <text x='110' y='490' font-family='Archivo,Arial Narrow,sans-serif' font-weight='900' font-size='92' fill='#161A2E'>${title}</text>
  <text x='112' y='560' font-family='Archivo,Arial,sans-serif' font-weight='600' font-size='38' fill='#4A4F66'>${sub}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

// Profil anggota contoh untuk mode demo (bio + tanggal bergabung)
const dAgo = (d) => new Date(Date.now() - d * 864e5).toISOString();
const SEED_PROFILES = {
  "u-sri": { bio: "Ibu dua anak, pengurus RW 05 Laweyan. Paling semangat kalau ada kerja bakti.", joined: dAgo(410) },
  "u-andi": { bio: "Dulu cuma baca, sekarang ikut ngobrol. Silent majority dari Makassar.", joined: dAgo(38) },
  "u-rina": { bio: "Guru SD di Medan. Suka cerita soal jalan, jembatan, dan mudik.", joined: dAgo(220) },
  "u-bayu": { bio: "Koordinator Termul Bandung. Nobar, ngopi, diskusi santai.", joined: dAgo(300) },
  "u-lia": { bio: "Cek dulu sebelum share. Relawan literasi digital di Surabaya.", joined: dAgo(520) },
  "u-dewi": { bio: "Perawat di Kendari.", joined: dAgo(95) },
  "u-yosef": { bio: "Dari Jayapura, untuk Indonesia.", joined: dAgo(150) },
};
const SEED = () => {
  const h = (x) => new Date(Date.now() - x * 3600e3).toISOString();
  return [
    { id: "s1", user_id: "u-sri", author: { name: "Sri Wahyuni", city: "Solo" }, body: "Minggu pagi kerja bakti bareng warga RW 05. Selokan bersih, jalan kampung rapi, gorengan habis duluan 😄\n\nKerja, kerja, kerja itu bukan slogan, itu kebiasaan. #KerjaBakti #Solo", media_url: plaidPoster("KERJA BAKTI RW 05", "Minggu pagi · Laweyan, Surakarta"), media_type: "image", like_count: 214, share_count: 38, created_at: h(2) },
    { id: "s2", user_id: "u-andi", author: { name: "Andi Pratama", city: "Makassar" }, body: "Dulu saya cuma baca-baca di grup tanpa komentar. Ternyata banyak yang sama. Silent majority bukan berarti tidak peduli, cuma belum ketemu tempat ngobrol yang adem. Salam kenal dari Makassar! #SilentMajority", like_count: 487, share_count: 102, created_at: h(5) },
    { id: "s3", user_id: "u-rina", author: { name: "Rina Marpaung", city: "Medan" }, body: "Tol yang dulu cuma wacana sekarang kami pakai tiap mudik. Perjalanan ke kampung di Siantar jauh lebih cepat. Ada yang punya cerita serupa di daerahnya? #Infrastruktur", like_count: 352, share_count: 61, created_at: h(9) },
    { id: "s4", user_id: "u-bayu", author: { name: "Bayu Setiawan", city: "Bandung" }, body: "Ngajak teman-teman Bandung nobar dan diskusi santai Sabtu depan. Bawa kopi masing-masing, kursi disediakan. Detail menyusul di sini. #TermulBandung", media_url: plaidPoster("NOBAR & NGOPI", "Sabtu malam · Termul Bandung"), media_type: "image", like_count: 129, share_count: 44, created_at: h(20) },
    { id: "s5", user_id: "u-lia", author: { name: "Lia Kurniasih", city: "Surabaya" }, body: "Pengingat buat kita semua: sebelum share, cek dulu sumbernya. Termul itu militan, tapi militan yang waras dan santun. #AntiHoaks", like_count: 611, share_count: 190, created_at: h(30) },
  ];
};

const SEED_COMMENTS = () => {
  const h = (x) => new Date(Date.now() - x * 3600e3).toISOString();
  return [
    { id: "c1", post_id: "s2", user_id: "u-dewi", author: { name: "Dewi Lestari", city: "Kendari" }, body: "Sama, Mas. Akhirnya ketemu tempat yang nggak isinya marah-marah. Salam dari Kendari.", created_at: h(4) },
    { id: "c2", post_id: "s2", user_id: "u-yosef", author: { name: "Yosef Wenda", city: "Jayapura" }, body: "Salam kenal dari Jayapura! Di sini juga banyak yang diam-diam setia 💪", created_at: h(3) },
    { id: "c3", post_id: "s5", user_id: "u-andi", author: { name: "Andi Pratama", city: "Makassar" }, body: "Setuju. Kalau ragu, tanya dulu di sini sebelum diteruskan ke grup keluarga.", created_at: h(26) },
    { id: "c4", post_id: "s1", user_id: "u-bayu", author: { name: "Bayu Setiawan", city: "Bandung" }, body: "Mantap, Bu Sri. Termul Bandung mau tiru minggu depan.", created_at: h(1) },
  ];
};

// Kasus contoh untuk panel moderator (pelapor fiktif)
const SEED_MOD = () => {
  const h = (x) => new Date(Date.now() - x * 3600e3).toISOString();
  const rep = (type, id, reason, n, note0, hoursAgo) => Array.from({ length: n }, (_, i) => ({
    type, id, reason, note: i === 0 ? note0 : "", reporter: `r-${id}-${i}`, status: "baru", at: h(hoursAgo - i * 0.3),
  }));
  return {
    posts: [
      { id: "m1", user_id: "u-hadiah", author: { name: "Hadiah Termul Resmi", city: "" }, body: "🔥 BAGI-BAGI SALDO DANA 500RB khusus anggota Termul! Cukup transfer biaya admin 50rb ke nomor di bio, saldo langsung cair. Kuota terbatas!!", like_count: 3, share_count: 12, created_at: h(7) },
      { id: "m2", user_id: "u-infocepat", author: { name: "Info Cepat 24", city: "" }, body: "PENTING!!! Besok semua ATM se-Indonesia mati 3 hari karena ganti sistem. Tarik uang tunai sekarang juga, sebarkan ke keluarga!!", like_count: 9, share_count: 40, created_at: h(12), hidden: true },
    ],
    comments: [
      { id: "mc1", post_id: "s4", user_id: "u-anon99", author: { name: "anonim_99", city: "" }, body: "Nobar apaan, kumpulan orang bodoh semua 🤡", created_at: h(15) },
    ],
    reports: [
      ...rep("post", "m1", "spam", 3, "Penipuan, minta transfer biaya admin.", 6),
      ...rep("post", "m2", "hoaks", 4, "Sudah dibantah bank, ini pesan berantai lama.", 11),
      { type: "post", id: "m2", reason: "spam", note: "", reporter: "r-m2-x", status: "baru", at: h(9) },
      ...rep("comment", "mc1", "serangan", 2, "Menghina anggota yang datang nobar.", 14),
      { type: "post", id: "s3", reason: "hoaks", note: "Tol di daerah saya belum jadi.", reporter: "r-s3-0", status: "baru", at: h(8) },
    ],
    actions: [
      { id: "a0", type: "post", target_id: "old1", author_id: "u-hadiah", author_name: "Hadiah Termul Resmi", decision: "hapus", note: "Penipuan berkedok hadiah.", report_count: 6, snapshot: "Klaim hadiah pulsa 100rb, isi data KTP di link ini…", moderator_name: "Moderator Termul", created_at: h(48) },
    ],
  };
};

export const EVENT_KINDS = { acara: "Acara", kegiatan: "Kegiatan", bonus: "Bonus", lomba: "Lomba" };
function checkEvent(ev) {
  if (!EVENT_KINDS[ev.kind]) throw new Error("Pilih jenis: Acara, Kegiatan, Bonus, atau Lomba.");
  if (!ev.title?.trim()) throw new Error("Judul wajib diisi.");
  if (!ev.starts_at || Number.isNaN(new Date(ev.starts_at).getTime())) throw new Error("Tanggal mulai wajib diisi.");
  if (ev.ends_at && new Date(ev.ends_at) < new Date(ev.starts_at)) throw new Error("Tanggal selesai tidak boleh sebelum tanggal mulai.");
  if (ev.link_url) { let u; try { u = new URL(ev.link_url); } catch { throw new Error("Tautan harus diawali https://"); } if (!/^https?:$/.test(u.protocol)) throw new Error("Tautan harus diawali https://"); }
}
function splitEvents(list) {
  const now = Date.now();
  const past = (e) => e.ends_at ? new Date(e.ends_at) < now : new Date(e.starts_at) < now - 6 * 3600e3;
  return {
    upcoming: list.filter((e) => !past(e)).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)),
    past: list.filter(past).sort((a, b) => new Date(b.starts_at) - new Date(a.starts_at)).slice(0, 12),
  };
}

function DemoBackend() {
  const K = { posts: "termul.posts", likes: "termul.likes", user: "termul.user", comments: "termul.comments", reports: "termul.reports", actions: "termul.modactions", seed: "termul.seed", restrict: "termul.restrict", notifs: "termul.notifs", hides: "termul.hides", push: "termul.push", roles: "termul.roles", draws: "termul.draws", events: "termul.events" };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  if (!localStorage.getItem(K.posts)) write(K.posts, SEED());
  if (!localStorage.getItem(K.comments)) write(K.comments, SEED_COMMENTS());
  if (read(K.seed, 0) < 2) {
    const m = SEED_MOD();
    write(K.posts, [...read(K.posts, []).filter((p) => !m.posts.some((x) => x.id === p.id)), ...m.posts]);
    write(K.comments, [...read(K.comments, []).filter((c) => !m.comments.some((x) => x.id === c.id)), ...m.comments]);
    // laporan lama (tanpa pelapor) dianggap milik user saat ini
    const me0 = read(K.user, null)?.id || "me";
    write(K.reports, [...read(K.reports, []).map((r) => ({ status: "baru", reporter: me0, ...r })), ...m.reports]);
    write(K.actions, [...read(K.actions, []), ...m.actions]);
    write(K.seed, 2);
  }
  const listeners = new Set();
  const sessionVideo = new Map(); // object URL video tidak bisa disimpan permanen
  let pendingOtp = null;

  const me = () => {
    const u = read(K.user, null);
    return u ? { ...u, restriction: effRestriction(read(K.restrict, {})[u.id]) } : null;
  };
  const emit = () => listeners.forEach((f) => f(me()));
  const withMyAvatar = (x) => { const my = read(K.user, null); return my && x.user_id === my.id ? { ...x, author: { ...x.author, avatar_url: my.avatar_url || null } } : x; };
  const mine = (r) => me() && r.reporter === me().id;
  const banned = (uid) => read(K.restrict, {})[uid]?.status === "diblokir";
  const visibleTo = (item) => (me() && item.user_id === me().id) || (!item.hidden && !banned(item.user_id));
  // posting/komentar butuh akun aktif; dukung & lapor hanya terhalang blokir
  const guard = (kind) => {
    const r = me()?.restriction;
    if (!r) return;
    if (kind === "post") throw new Error(restrictionMsg(r, "posting atau berkomentar"));
    if (r.status === "diblokir") throw new Error(restrictionMsg(r, "memberi dukungan atau melapor"));
  };
  const hidesOf = (uid) => read(K.hides, {})[uid] || [];
  const notify = (userId, type, data, actorId) => {
    if (!userId) return;
    if (actorId && hidesOf(userId).some((h) => h.id === actorId)) return;
    write(K.notifs, [{ id: uid(), user_id: userId, type, data, read_at: null, created_at: new Date().toISOString() }, ...read(K.notifs, [])].slice(0, 300));
  };
  const topReason = (type, id) => {
    const c = {};
    read(K.reports, []).filter((r) => r.type === type && r.id === id && r.status === "baru").forEach((r) => (c[r.reason] = (c[r.reason] || 0) + 1));
    return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  };
  const requireMod = () => { if (!isModRole(me())) throw new Error("Hanya moderator yang bisa membuka panel ini."); };
  const demoUsers = () => {
    const roles = read(K.roles, {}), posts = read(K.posts, []), out = new Map();
    for (const p of posts) {
      if (!out.has(p.user_id)) out.set(p.user_id, { id: p.user_id, name: p.author?.name || "Anggota", city: p.author?.city || "", provider: "whatsapp", contact: "", created_at: SEED_PROFILES[p.user_id]?.joined || p.created_at, post_count: 0 });
      out.get(p.user_id).post_count++;
    }
    const u = me();
    if (u) out.set(u.id, { ...(out.get(u.id) || { post_count: 0 }), id: u.id, name: u.name || "Kamu", city: u.city || "", provider: u.provider, contact: u.phone || u.email || "", created_at: u.created_at || new Date().toISOString() });
    const restr = read(K.restrict, {});
    return [...out.values()].map((x) => ({ ...x, role: x.id === u?.id ? u.role || "anggota" : roles[x.id] || "anggota", restriction: effRestriction(restr[x.id]) || null }));
  };
  // nomor WA contoh untuk anggota contoh di mode demo (data contoh, bukan orang sungguhan)
  const demoPhone = (id) => "628" + String([...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 1e10, 7)).padStart(10, "1");
  const raffleBag = () => {
    const restr = read(K.restrict, {});
    return demoUsers().filter((u) => u.role !== "admin" && restr[u.id]?.status !== "diblokir")
      .map((u) => ({ ...u, phone: (u.contact || "").replace(/\D/g, "") || demoPhone(u.id) })).filter((u) => u.phone);
  };
  const raffleDemo = (full) => {
    const target = Number(localStorage.getItem("termul.demoRaffleTarget")) || 1000, members = demoUsers().length;
    return { members, target, active: members >= target, eligible: raffleBag().length,
      prizes: [{ rank: 1, amount: 200000 }, { rank: 2, amount: 100000 }],
      draws: read(K.draws, []).map((d) => ({ ...d, ...(full ? {} : { drawn_by: undefined }),
        winners: d.winners.map((w) => ({ ...w, phone_masked: maskPhone(w.phone), ...(full ? {} : { phone: undefined, user_id: undefined, note: undefined }) })) })) };
  };
  const requireAdmin = () => { if (me()?.role !== "admin") throw new Error("Hanya admin yang bisa membuka panel ini."); };

  return {
    mode: "demo",
    onAuth(f) { listeners.add(f); f(me()); },
    async refreshUser() { emit(); },
    async signInGoogle() {
      await new Promise((r) => setTimeout(r, 600));
      write(K.user, { id: "me-google", name: "", provider: "google", email: "kamu@gmail.com", role: "anggota" });
      emit();
    },
    async sendOtp(phone) {
      await new Promise((r) => setTimeout(r, 500));
      pendingOtp = { phone, code: String(Math.floor(100000 + Math.random() * 900000)) };
      return { demoCode: pendingOtp.code };
    },
    async verifyOtp(phone, code) {
      await new Promise((r) => setTimeout(r, 400));
      if (!pendingOtp || pendingOtp.phone !== phone || pendingOtp.code !== code) throw new Error("Kode tidak cocok. Periksa lagi pesan WhatsApp-mu.");
      pendingOtp = null;
      const old = read(K.user, null);
      write(K.user, { id: "me-wa-" + phone, name: "", provider: "whatsapp", phone: "+62" + phone, role: "anggota",
        card: old?.phone === "+62" + phone && old.card ? old.card : { no: 1, code: "TM-000001", token: demoCardToken(), since: new Date().toISOString() } });
      emit();
    },
    async updateProfile(patch) { write(K.user, { ...read(K.user, {}), ...patch }); emit(); },
    async setAvatar(file) { const url = await blobToDataURL(await avatarBlob(file, 160)); write(K.user, { ...read(K.user, {}), avatar_url: url }); emit(); },
    async removeAvatar() { write(K.user, { ...read(K.user, {}), avatar_url: null }); emit(); },
    async modResetAvatar() { throw new Error("Di mode demo, anggota lain tidak punya foto unggahan."); },
    async linkPhoneSend(phone) {
      await new Promise((r) => setTimeout(r, 400));
      if (read(K.user, {}).phone) throw new Error("Akunmu sudah terhubung dengan nomor WhatsApp.");
      pendingOtp = { phone, code: String(Math.floor(100000 + Math.random() * 900000)) };
      return { demoCode: pendingOtp.code };
    },
    async linkPhoneVerify(phone, code) {
      await new Promise((r) => setTimeout(r, 400));
      if (!pendingOtp || pendingOtp.phone !== phone || pendingOtp.code !== code) throw new Error("Kode tidak cocok. Periksa lagi pesan WhatsApp-mu.");
      pendingOtp = null;
      write(K.user, { ...read(K.user, {}), phone: "+62" + phone, card: { no: 2, code: "TM-000002", token: demoCardToken(), since: new Date().toISOString() } });
      emit();
    },
    async rotateCard() { const u = read(K.user, {}); if (!u.card) throw new Error("Kartu anggota hanya untuk akun yang masuk lewat WhatsApp."); write(K.user, { ...u, card: { ...u.card, token: demoCardToken() } }); emit(); },
    async verifyCard(token) {
      await new Promise((r) => setTimeout(r, 300));
      const u = read(K.user, null);
      if (!u?.card || u.card.token !== String(token).toUpperCase()) throw Object.assign(new Error("Kartu tidak dikenali."), { status: 404 });
      return { status: "aktif", code: u.card.code, id: u.id, name: u.name, city: u.city || "", avatar_url: u.avatar_url || null, since: u.card.since };
    },
    async signOut() { localStorage.removeItem(K.user); emit(); },
    async listUserPosts(userId) { return (await this.listPosts()).filter((p) => p.user_id === userId); },
    async getProfile(id) {
      const u = me();
      let base;
      if (u && id === u.id) {
        if (!u.created_at) { u.created_at = new Date().toISOString(); write(K.user, { ...read(K.user, {}), created_at: u.created_at }); }
        base = { id, name: u.name, city: u.city || "", bio: u.bio || "", role: u.role || "anggota", created_at: u.created_at };
      } else {
        const found = [...read(K.posts, []), ...read(K.comments, [])].find((x) => x.user_id === id);
        const seed = SEED_PROFILES[id];
        if (!found && !seed) return null;
        base = { id, name: found?.author?.name || seed?.name, city: found?.author?.city || "", bio: seed?.bio || "", role: read(K.roles, {})[id] || "anggota", created_at: seed?.joined || found?.created_at };
      }
      if (banned(id) && id !== u?.id && !isModRole(u)) return { id, name: base.name, unavailable: true };
      const posts = read(K.posts, []).filter((p) => p.user_id === id && !p.hidden);
      return { ...base, unavailable: false,
        post_count: posts.length,
        like_total: posts.reduce((n, p) => n + (p.like_count || 0), 0),
        comment_count: read(K.comments, []).filter((c) => c.user_id === id && !c.hidden).length };
    },
    async listPosts() {
      const likes = read(K.likes, []);
      const reps = read(K.reports, []).filter(mine);
      const repP = new Set(reps.filter((r) => r.type === "post").map((r) => r.id));
      const repC = new Set(reps.filter((r) => r.type === "comment").map((r) => r.id));
      const cc = {};
      read(K.comments, []).forEach((c) => { if (!repC.has(c.id) && visibleTo(c)) cc[c.post_id] = (cc[c.post_id] || 0) + 1; });
      return read(K.posts, []).filter((p) => !repP.has(p.id) && visibleTo(p))
        .map((p) => ({ ...withMyAvatar(p), comment_count: cc[p.id] || 0, media_url: p.media_url || sessionVideo.get(p.id) || null, liked: likes.includes(p.id) }))
        .filter((p) => !(p.media_type === "video" && !p.media_url));
    },
    async createPost({ body, file, user }) {
      guard("post");
      const post = { id: uid(), user_id: user.id, author: { name: user.name, city: user.city || "" }, body, media_url: null, media_type: null, like_count: 0, share_count: 0, comment_count: 0, created_at: new Date().toISOString() };
      if (file && file.type.startsWith("image/")) {
        post.media_url = await blobToDataURL(await compressImage(file));
        post.media_type = "image";
      } else if (file && file.type.startsWith("video/")) {
        post.media_type = "video";
        sessionVideo.set(post.id, URL.createObjectURL(file));
      }
      const posts = read(K.posts, []);
      posts.unshift(post);
      if (!write(K.posts, posts)) throw new Error("Penyimpanan browser penuh. Coba foto yang lebih kecil.");
      simulateReply(post);
      return { ...post, media_url: post.media_url || sessionVideo.get(post.id) || null, liked: false };
    },
    async toggleLike(post, on) {
      guard("interact");
      const likes = new Set(read(K.likes, []));
      on ? likes.add(post.id) : likes.delete(post.id);
      write(K.likes, [...likes]);
      const posts = read(K.posts, []);
      const p = posts.find((x) => x.id === post.id);
      if (p) { p.like_count = Math.max(0, p.like_count + (on ? 1 : -1)); write(K.posts, posts); }
    },
    async recordShare(post) {
      const posts = read(K.posts, []);
      const p = posts.find((x) => x.id === post.id);
      if (p) { p.share_count++; write(K.posts, posts); }
    },
    async deletePost(post) {
      write(K.posts, read(K.posts, []).filter((x) => x.id !== post.id));
      write(K.comments, read(K.comments, []).filter((c) => c.post_id !== post.id));
    },
    async listComments(postId) {
      const repC = new Set(read(K.reports, []).filter((r) => mine(r) && r.type === "comment").map((r) => r.id));
      return read(K.comments, []).filter((c) => c.post_id === postId && !repC.has(c.id) && visibleTo(c))
        .map(withMyAvatar).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    },
    async addComment({ postId, body, user }) {
      guard("post");
      const c = { id: uid(), post_id: postId, user_id: user.id, author: { name: user.name, city: user.city || "" }, body, created_at: new Date().toISOString() };
      if (!write(K.comments, [...read(K.comments, []), c])) throw new Error("Penyimpanan browser penuh.");
      const post = read(K.posts, []).find((p) => p.id === postId);
      if (post && post.user_id !== user.id) notify(post.user_id, "komentar", { post_id: postId, actor_name: user.name, snippet: body.slice(0, 120) }, user.id);
      return c;
    },
    async deleteComment(c) {
      write(K.comments, read(K.comments, []).filter((x) => x.id !== c.id));
    },
    async report({ type, id, reason, note }) {
      guard("interact");
      const reps = read(K.reports, []);
      if (reps.some((r) => mine(r) && r.type === type && r.id === id)) throw new Error("Kamu sudah melaporkan ini. Moderator sedang meninjau.");
      reps.push({ type, id, reason, note, reporter: me().id, status: "baru", at: new Date().toISOString() });
      write(K.reports, reps);
      // sembunyikan otomatis setelah 5 pelapor
      if (reps.filter((r) => r.type === type && r.id === id && r.status === "baru").length >= 5) setHidden(type, id, true);
    },
    async myReports() { return read(K.reports, []).filter(mine); },

    /* ---------- moderasi ---------- */
    async becomeModeratorDemo() { write(K.user, { ...read(K.user, {}), role: "moderator" }); emit(); },
    async becomeAdminDemo() { write(K.user, { ...read(K.user, {}), role: "admin" }); emit(); },

    /* ---------- admin (demo: anggota contoh + akunmu, peran disimpan di browser) ---------- */
    async adminStats() {
      requireAdmin();
      const users = demoUsers(), posts = read(K.posts, []);
      const week = Date.now() - 7 * 864e5;
      return {
        members: users.length, new_members_7d: users.filter((u) => new Date(u.created_at) > week).length,
        posts: posts.length, new_posts_7d: posts.filter((p) => new Date(p.created_at) > week).length,
        comments: read(K.comments, []).length,
        open_reports: read(K.reports, []).filter((r) => r.status === "baru").length,
        restricted: Object.values(read(K.restrict, {})).filter((r) => effRestriction(r)).length,
        mod_actions_7d: read(K.actions, []).filter((a) => new Date(a.created_at) > week).length,
        moderators: users.filter((u) => u.role === "moderator").length, admins: users.filter((u) => u.role === "admin").length,
      };
    },
    async adminUsers(q = "", role = "") {
      requireAdmin();
      const t = q.trim().toLowerCase();
      return demoUsers()
        .filter((u) => (!role || (role === "anggota" ? !isModRole(u) : u.role === role)) && (!t || u.name.toLowerCase().includes(t) || (u.contact || "").includes(t.replace(/^0/, ""))))
        .sort((a, b) => ({ admin: 0, moderator: 1 }[a.role] ?? 2) - ({ admin: 0, moderator: 1 }[b.role] ?? 2));
    },
    async adminSetRole(user, role) {
      requireAdmin();
      if (user.id === me().id) throw new Error("Kamu tidak bisa mengubah peranmu sendiri. Minta admin lain.");
      write(K.roles, { ...read(K.roles, {}), [user.id]: role });
      write(K.actions, [{ id: uid(), type: "account", target_id: user.id, author_id: user.id, author_name: user.name, decision: "peran", note: `${user.role} → ${role}`, report_count: 0, snapshot: null, moderator_name: me().name || "Admin", created_at: new Date().toISOString() }, ...read(K.actions, [])]);
    },
    /* ---------- acara (demo: gambar disimpan sebagai data URL) ---------- */
    async listEvents() { return splitEvents(read(K.events, [])); },
    async adminSaveEvent(ev, file) {
      requireAdmin();
      checkEvent(ev);
      const list = read(K.events, []);
      const prev = ev.id ? list.find((e) => e.id === ev.id) : null;
      if (ev.id && !prev) throw new Error("Acara tidak ditemukan.");
      let image_url = prev?.image_url || null;
      if (ev.remove_image) image_url = null;
      if (file) image_url = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); compressImage(file).then((b) => fr.readAsDataURL(b)); });
      const link_url = ev.link_url ? new URL(ev.link_url).href : null;
      const e = { ...prev, kind: ev.kind, title: ev.title.trim(), body: (ev.body || "").trim(), place: (ev.place || "").trim(),
        starts_at: new Date(ev.starts_at).toISOString(), ends_at: ev.ends_at ? new Date(ev.ends_at).toISOString() : null,
        link_url, link_label: link_url ? ((ev.link_label || "").trim() || "Buka tautan") : "", image_url,
        id: prev?.id || uid(), created_at: prev?.created_at || new Date().toISOString(), updated_at: prev ? new Date().toISOString() : null };
      if (!write(K.events, prev ? list.map((x) => x.id === e.id ? e : x) : [...list, e])) throw new Error("Penyimpanan browser penuh. Pakai gambar yang lebih kecil.");
      return e;
    },
    async adminDeleteEvent(id) { requireAdmin(); write(K.events, read(K.events, []).filter((e) => e.id !== id)); },
    /* ---------- undian (demo: target bisa diturunkan lewat localStorage "termul.demoRaffleTarget" untuk mencoba) ---------- */
    async raffle() { return raffleDemo(false); },
    async adminRaffle() { requireAdmin(); return raffleDemo(true); },
    async adminDraw() {
      requireAdmin();
      const st = raffleDemo(true);
      if (!st.active) throw new Error(`Undian baru bisa dikocok setelah ${st.target.toLocaleString("id-ID")} anggota. Sekarang ${st.members.toLocaleString("id-ID")}.`);
      const bag = raffleBag();
      if (bag.length < 2) throw new Error(`Peserta yang memenuhi syarat baru ${bag.length}. Butuh minimal 2.`);
      const picked = [];
      for (let i = 0; i < 2; i++) picked.push(bag.splice(Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * bag.length), 1)[0]);
      const draws = read(K.draws, []);
      const d = { round: (draws[0]?.round || 0) + 1, drawn_at: new Date().toISOString(), pool_size: raffleBag().length, drawn_by: me().name || "Admin",
        winners: picked.map((u, i) => ({ rank: i + 1, prize: [200000, 100000][i], user_id: u.id, name: u.name, city: u.city, phone: "+" + u.phone, status: "belum dikirim", sent_at: null, note: "" })) };
      write(K.draws, [d, ...draws]);
      const state = raffleDemo(true);
      return { draw: state.draws[0], state };
    },
    async adminRaffleStatus(round, rank, status, note) {
      requireAdmin();
      write(K.draws, read(K.draws, []).map((d) => d.round !== round ? d : { ...d, winners: d.winners.map((w) => w.rank !== rank ? w
        : { ...w, status, sent_at: status === "terkirim" ? new Date().toISOString() : null, ...(note !== undefined ? { note } : {}) }) }));
      return raffleDemo(true);
    },
    async modQueue() {
      requireMod();
      const groups = new Map();
      read(K.reports, []).filter((r) => r.status === "baru").forEach((r) => {
        const key = r.type + ":" + r.id;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      });
      const posts = read(K.posts, []), comments = read(K.comments, []), actions = read(K.actions, []);
      const out = [];
      for (const [, rs] of groups) {
        const { type, id } = rs[0];
        const c = type === "post" ? posts.find((p) => p.id === id) : comments.find((x) => x.id === id);
        if (!c) continue;
        const reasons = {};
        rs.forEach((r) => (reasons[r.reason] = (reasons[r.reason] || 0) + 1));
        out.push({
          type, id, post_id: type === "post" ? id : c.post_id, body: c.body, media_url: c.media_url || null, media_type: c.media_type || null,
          author_id: c.user_id, author: c.author || { name: "Anggota" }, hidden: Boolean(c.hidden), created_at: c.created_at,
          report_count: rs.length, reasons, notes: rs.map((r) => r.note).filter(Boolean),
          first_report: rs.map((r) => r.at).sort()[0],
          prior_removals: actions.filter((a) => a.author_id === c.user_id && a.decision === "hapus").length,
          author_restriction: effRestriction(read(K.restrict, {})[c.user_id]),
        });
      }
      return out.sort((a, b) => (b.hidden - a.hidden) || (b.report_count - a.report_count) || (new Date(a.first_report) - new Date(b.first_report)));
    },
    async modDecide(item, decision, note) {
      requireMod();
      if (!["hapus", "tolak"].includes(decision)) throw new Error("Keputusan tidak dikenal.");
      const reason = topReason(item.type, item.id);
      setHidden(item.type, item.id, decision === "hapus");
      if (decision === "hapus") notify(item.author_id, "konten_dihapus", { target_type: item.type, post_id: item.post_id, reason, note: note || "", snippet: (item.body || "").slice(0, 120) });
      const reps = read(K.reports, []);
      let n = 0;
      reps.forEach((r) => { if (r.type === item.type && r.id === item.id && r.status === "baru") { r.status = decision === "hapus" ? "dihapus" : "ditolak"; n++; } });
      write(K.reports, reps);
      write(K.actions, [{ id: uid(), type: item.type, target_id: item.id, author_id: item.author_id, author_name: item.author?.name, decision, note: note || "", report_count: n, snapshot: (item.body || "").slice(0, 280), moderator_name: me().name || "Moderator", created_at: new Date().toISOString() }, ...read(K.actions, [])]);
    },
    async modHistory() {
      requireMod();
      return read(K.actions, []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 100);
    },
    async modRestrict(target, status, days, reason) {
      requireMod();
      if (target.id === me().id) throw new Error("Kamu tidak bisa membatasi akunmu sendiri.");
      if (!["dibisukan", "diblokir", "aktif"].includes(status)) throw new Error("Status tidak dikenal.");
      if (status !== "aktif" && !(reason || "").trim()) throw new Error("Tulis alasan pembatasan. Alasan ini dikirim ke pemilik akun.");
      const all = read(K.restrict, {});
      const until = status === "dibisukan" ? new Date(Date.now() + days * 864e5).toISOString() : null;
      if (status === "aktif") delete all[target.id];
      else all[target.id] = { status, until, reason: reason.trim(), by: me().name || "Moderator", at: new Date().toISOString(), name: target.name, city: target.city || "" };
      write(K.restrict, all);
      const decision = status === "aktif" ? "pulihkan" : status === "dibisukan" ? "bisukan" : "blokir";
      write(K.actions, [{ id: uid(), type: "account", target_id: target.id, author_id: target.id, author_name: target.name, decision, note: (reason || "").trim(), report_count: 0, snapshot: status === "dibisukan" ? `Dibisukan ${days} hari` : null, moderator_name: me().name || "Moderator", created_at: new Date().toISOString() }, ...read(K.actions, [])]);
      notify(target.id, status === "aktif" ? "akun_dipulihkan" : "akun_dibatasi", { status, until, reason: (reason || "").trim() });
    },
    async modRestrictedList() {
      requireMod();
      return Object.entries(read(K.restrict, {}))
        .map(([id, r]) => ({ id, name: r.name, city: r.city, ...r }))
        .filter((r) => effRestriction(r))
        .sort((a, b) => new Date(b.at) - new Date(a.at));
    },

    /* ---------- sembunyikan akun (pribadi) ---------- */
    async listHides() { const u = me(); return u ? hidesOf(u.id) : []; },
    async hideUser(target) {
      const u = me(); if (!u) throw new Error("Masuk dulu untuk menyembunyikan akun.");
      if (target.id === u.id) throw new Error("Kamu tidak bisa menyembunyikan akunmu sendiri.");
      const all = read(K.hides, {});
      const list = (all[u.id] || []).filter((h) => h.id !== target.id);
      if (list.length >= 500) throw new Error("Batas 500 akun tersembunyi tercapai. Tampilkan lagi beberapa akun dulu.");
      all[u.id] = [{ id: target.id, name: target.name, city: target.city || "", at: new Date().toISOString() }, ...list];
      write(K.hides, all);
    },
    async unhideUser(id) {
      const u = me(); if (!u) return;
      const all = read(K.hides, {});
      all[u.id] = (all[u.id] || []).filter((h) => h.id !== id);
      write(K.hides, all);
    },

    /* ---------- notifikasi ---------- */
    async listNotifications() {
      const u = me(); if (!u) return [];
      return read(K.notifs, []).filter((n) => n.user_id === u.id).slice(0, 50);
    },
    async markNotificationsRead() {
      const u = me(); if (!u) return;
      const now = new Date().toISOString();
      write(K.notifs, read(K.notifs, []).map((n) => (n.user_id === u.id && !n.read_at ? { ...n, read_at: now } : n)));
    },

    /* ---------- push browser (demo: tanpa server push, notifikasi ditampilkan dari tab ini) ---------- */
    async savePushSubscription() {
      const u = me(); if (!u) throw new Error("Masuk dulu untuk menyalakan notifikasi.");
      write(K.push, { user_id: u.id, at: new Date().toISOString() });
    },
    async deletePushSubscription() { localStorage.removeItem(K.push); },
    async hasPushSubscription() { const u = me(); return Boolean(u && read(K.push, null)?.user_id === u.id); },
  };

  // Demo: anggota fiktif membalas kiriman baru supaya notifikasi bisa dicoba
  function simulateReply(post) {
    const who = [["Dewi Lestari", "Kendari", "u-dewi"], ["Yosef Wenda", "Jayapura", "u-yosef"], ["Rina Marpaung", "Medan", "u-rina"]][Math.floor(Math.random() * 3)];
    const lines = ["Mantap, semangat terus dari Termul " + who[1] + "!", "Setuju. Kabari kalau ada kegiatan lagi ya.", "Terima kasih sudah berbagi, jadi semangat juga di sini."];
    setTimeout(() => {
      if (!read(K.posts, []).some((p) => p.id === post.id)) return;
      const body = lines[Math.floor(Math.random() * lines.length)];
      write(K.comments, [...read(K.comments, []), { id: uid(), post_id: post.id, user_id: who[2], author: { name: who[0], city: who[1] }, body, created_at: new Date().toISOString() }]);
      notify(post.user_id, "komentar", { post_id: post.id, actor_name: who[0], snippet: body }, who[2]);
      window.dispatchEvent(new CustomEvent("termul:notif"));
    }, 4000);
  }

  function setHidden(type, id, hidden) {
    const k = type === "post" ? K.posts : K.comments;
    const list = read(k, []);
    const x = list.find((i) => i.id === id);
    if (x) { x.hidden = hidden; write(k, list); }
  }
}

/* ================================================================
   SERVER TERMUL (Node.js + MongoDB) — lihat folder server/
   ================================================================ */
function ApiBackend() {
  const base = CFG.API_URL.replace(/\/+$/, "");
  let current = null;
  let listener = null;
  const emit = () => listener?.(current);

  async function call(method, path, body) {
    const isBlob = typeof Blob !== "undefined" && body instanceof Blob;
    let r;
    try {
      r = await fetch(base + path, {
        method, credentials: "same-origin",
        headers: { "X-Termul": "1", ...(isBlob ? { "Content-Type": body.type || "application/octet-stream" } : body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: isBlob ? body : body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch { throw new Error("Tidak tersambung ke server. Periksa koneksi internetmu."); }
    if (r.status === 204) return null;
    const data = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error(data?.error || "Server sedang bermasalah. Coba lagi sebentar."); e.status = r.status; throw e; }
    return data;
  }
  const withRestriction = (u) => (u ? { ...u, restriction: effRestriction(u.restriction ? { ...u.restriction } : null) } : null);
  async function loadMe() { current = withRestriction((await call("GET", "/auth/me")).user); return current; }

  return {
    mode: "live",
    async refreshUser() { await loadMe().catch(() => {}); emit(); },
    onAuth(f) {
      listener = f;
      const q = new URLSearchParams(location.search);
      if (q.get("masuk") === "gagal") {
        q.delete("masuk");
        history.replaceState(null, "", location.pathname + (q.size ? "?" + q : "") + location.hash);
        setTimeout(() => toast("Masuk dengan Google gagal. Coba lagi, atau masuk lewat WhatsApp."), 300);
      }
      loadMe().catch(() => { current = null; }).finally(emit);
    },
    async signInGoogle() {
      if (!CFG.FIREBASE) { location.href = base + "/auth/google"; await new Promise(() => {}); }
      const fb = await loadFirebase();
      let cred;
      try { cred = await fb.signInWithPopup(fb.auth, fb.provider); }
      catch (e) {
        const code = e?.code || "";
        if (/popup-closed-by-user|cancelled-popup-request|user-cancelled/.test(code)) return; // pengguna menutup jendela Google
        throw new Error(FIREBASE_ERR[code.replace("auth/", "")] || "Masuk dengan Google gagal. Coba lagi, atau masuk lewat WhatsApp.");
      }
      const id_token = await cred.user.getIdToken();
      fb.signOut(fb.auth).catch(() => {}); // sesi Termul dipegang server, bukan Firebase
      const r = await call("POST", "/auth/firebase", { id_token });
      current = withRestriction(r.user); emit();
    },
    preloadGoogle() { if (CFG.FIREBASE) loadFirebase().catch(() => {}); },
    async sendOtp(phone) {
      const r = await call("POST", "/auth/otp/send", { phone });
      return { demoCode: r?.dev_code || null };
    },
    async verifyOtp(phone, code) {
      const r = await call("POST", "/auth/otp/verify", { phone, code });
      current = withRestriction(r.user); emit();
    },
    async updateProfile(patch) {
      const r = await call("PATCH", "/me", patch);
      current = withRestriction(r.user); emit();
    },
    async setAvatar(file) {
      const r = await call("POST", "/me/avatar", await avatarBlob(file));
      current = withRestriction(r.user); emit();
    },
    async removeAvatar() {
      const r = await call("DELETE", "/me/avatar");
      current = withRestriction(r.user); emit();
    },
    async modResetAvatar(userId) { await call("POST", "/mod/avatar-reset", { user: userId }); },
    async linkPhoneSend(phone) { const r = await call("POST", "/me/phone/send", { phone }); return { demoCode: r?.dev_code || null }; },
    async linkPhoneVerify(phone, code) { const r = await call("POST", "/me/phone/verify", { phone, code }); current = withRestriction(r.user); emit(); },
    async rotateCard() { const r = await call("POST", "/me/card/rotate"); current = withRestriction({ ...current, card: r.card }); emit(); },
    verifyCard(token) { return call("GET", "/cards/" + encodeURIComponent(token)); },
    async signOut() { await call("POST", "/auth/logout").catch(() => {}); current = null; emit(); },

    async listPosts(userId) { return call("GET", "/posts" + (userId ? `?user=${encodeURIComponent(userId)}` : "")); },
    listUserPosts(userId) { return this.listPosts(userId); },
    async getProfile(id) {
      try { return await call("GET", `/members/${encodeURIComponent(id)}`); }
      catch (e) { if (e.status === 404) return null; throw e; }
    },
    async createPost({ body, file }) {
      if (current?.restriction) throw new Error(restrictionMsg(current.restriction, "posting atau berkomentar"));
      let media_id = null;
      if (file) {
        const isImg = file.type.startsWith("image/");
        const blob = isImg && file.type !== "image/gif" ? await compressImage(file) : file;
        try { media_id = (await call("POST", "/media", blob)).id; }
        catch (e) { throw new Error("Gagal mengunggah media: " + e.message); }
      }
      return call("POST", "/posts", { body, media_id });
    },
    async toggleLike(post, on) { await call(on ? "POST" : "DELETE", `/posts/${post.id}/like`); },
    async recordShare(post) { await call("POST", `/posts/${post.id}/share`).catch(() => {}); },
    async deletePost(post) { await call("DELETE", `/posts/${post.id}`); },
    async listComments(postId) { return call("GET", `/posts/${postId}/comments`); },
    async addComment({ postId, body }) { return call("POST", `/posts/${postId}/comments`, { body }); },
    async deleteComment(c) { await call("DELETE", `/comments/${c.id}`); },
    async report({ type, id, reason, note }) { await call("POST", "/reports", { type, id, reason, note: note || "" }); },
    async myReports() { return current ? call("GET", "/reports/mine") : []; },

    async modQueue() {
      return (await call("GET", "/mod/queue")).map((x) => ({ ...x, author_restriction: effRestriction(x.author_restriction) }));
    },
    async modDecide(item, decision, note) { await call("POST", "/mod/decide", { type: item.type, id: item.id, decision, note: note || "" }); },
    async modHistory() { return call("GET", "/mod/history"); },
    async modRestrict(target, status, days, reason) { await call("POST", "/mod/restrict", { user: target.id, status, days: days || null, reason: reason || "" }); },
    async modRestrictedList() { return call("GET", "/mod/restricted"); },
    async adminStats() { return call("GET", "/admin/stats"); },
    async adminUsers(q = "", role = "") { return call("GET", `/admin/users?q=${encodeURIComponent(q)}&role=${encodeURIComponent(role)}`); },
    async adminSetRole(user, role) { await call("POST", "/admin/role", { user: user.id, role }); },
    async raffle() { return call("GET", "/undian"); },
    async listEvents() { return call("GET", "/acara"); },
    async adminSaveEvent(ev, file) {
      checkEvent(ev);
      const body = { kind: ev.kind, title: ev.title, body: ev.body || "", place: ev.place || "",
        starts_at: new Date(ev.starts_at).toISOString(), ends_at: ev.ends_at ? new Date(ev.ends_at).toISOString() : null,
        link_url: ev.link_url || "", link_label: ev.link_label || "" };
      if (ev.remove_image) body.image_id = null;
      if (file) {
        try { body.image_id = (await call("POST", "/media", await compressImage(file))).id; }
        catch (e) { throw new Error("Gagal mengunggah gambar: " + e.message); }
      }
      return ev.id ? call("PATCH", `/admin/acara/${ev.id}`, body) : call("POST", "/admin/acara", body);
    },
    async adminDeleteEvent(id) { await call("DELETE", `/admin/acara/${id}`); },
    async adminRaffle() { return call("GET", "/admin/undian"); },
    async adminDraw() { return call("POST", "/admin/undian", { confirm: "KOCOK" }); },
    async adminRaffleStatus(round, rank, status, note) { return call("PATCH", `/admin/undian/${round}/${rank}`, { status, ...(note !== undefined ? { note } : {}) }); },

    async listHides() { return current ? call("GET", "/hides") : []; },
    async hideUser(target) {
      if (!current) throw new Error("Masuk dulu untuk menyembunyikan akun.");
      await call("POST", "/hides", { id: target.id });
    },
    async unhideUser(id) { if (current) await call("DELETE", `/hides/${encodeURIComponent(id)}`); },
    async listNotifications() { return current ? call("GET", "/notifications") : []; },
    async markNotificationsRead() { if (current) await call("POST", "/notifications/read"); },
    async savePushSubscription(sub) { await call("POST", "/push", sub.toJSON()); },
    async deletePushSubscription(endpoint) { if (current && endpoint) await call("DELETE", "/push", { endpoint }); },
    async hasPushSubscription(endpoint) {
      if (!current || !endpoint) return false;
      return (await call("GET", `/push?endpoint=${encodeURIComponent(endpoint)}`)).saved;
    },
  };
}

export const REPORT_REASONS = [
  ["hoaks", "Hoaks atau informasi palsu", "Klaim yang bisa dibuktikan keliru, foto atau video yang dipelintir."],
  ["sara", "SARA atau ujaran kebencian", "Menyerang suku, agama, ras, golongan, atau kelompok tertentu."],
  ["serangan", "Serangan pribadi atau perundungan", "Menghina, mengancam, atau mempermalukan orang."],
  ["data_pribadi", "Menyebar data pribadi", "Nomor HP, alamat, KTP, atau foto orang tanpa izin."],
  ["spam", "Spam atau penipuan", "Promosi berulang, tautan mencurigakan, minta transfer."],
  ["tidak_pantas", "Kekerasan atau konten tidak pantas", "Sadis, pornografi, atau tidak layak untuk semua umur."],
];
export const REASON_LABEL = Object.fromEntries(REPORT_REASONS.map(([k, l]) => [k, l]));

export async function createBackend() {
  try { return IS_LIVE ? ApiBackend() : DemoBackend(); }
  catch (err) { console.error(err); toast("Gagal tersambung ke server, memakai mode demo."); return DemoBackend(); }
}

export function avatarHTML(person = {}, cls = "") {
  const name = person.name || "Anggota";
  if (person.avatar_url) return `<span class="ava ${cls}"><img src="${esc(person.avatar_url)}" alt=""></span>`;
  return `<span class="ava ava--${avaTone(name)} ${cls}" aria-hidden="true">${esc(initials(name))}</span>`;
}

/** Halaman feed. Di subdomain moderator./admin./api. arahkan ke member. di domain yang sama. */
const HOME = !/^(moderator|admin|api)\./.test(location.hostname) ? "./"
  : CFG.HOME_URL || `${location.protocol}//${location.hostname.replace(/^[a-z]+\./, "member.")}/`;
/** 6281234567890 / +6281234567890 → 0812****7890 (sama dengan server) */
export function maskPhone(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  const local = d.startsWith("62") ? "0" + d.slice(2) : d;
  return local.length < 9 ? local.slice(0, 2) + "****" : local.slice(0, 4) + "****" + local.slice(-4);
}
export const rupiah = (n) => "Rp" + Number(n || 0).toLocaleString("id-ID");

const isModRole = (u) => u?.role === "moderator" || u?.role === "admin";

export { HOME, isModRole, CFG, IS_LIVE, MAX_CHARS, MAX_VIDEO_MB, $, $$, esc, uid, fmtN, initials, avaTone, timeAgo, richText, normPhone, toast, compressImage };
