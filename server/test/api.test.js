// Tes API Termul terhadap MongoDB sungguhan.
// Jalankan: MONGODB_URI=mongodb://127.0.0.1:27017 npm test
// Memakai database sementara "termul_test_<acak>" yang dihapus setelah selesai.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { loadConfig } from "../src/config.js";
import { connect } from "../src/db.js";
import { createApp } from "../src/app.js";
import { backfillCards } from "../src/cards.js";

const b64u = (b) => Buffer.from(b).toString("base64url");
const vapid = (() => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pub = publicKey.export({ format: "jwk" });
  return { pub: b64u(Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, "base64url"), Buffer.from(pub.y, "base64url")])), priv: privateKey.export({ format: "jwk" }).d };
})();

// kunci palsu Firebase: server mengambil "sertifikat" dari fakeFetch
const fbKey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const fbPem = fbKey.publicKey.export({ type: "spki", format: "pem" });
function fbToken(over = {}, { kid = "k1", key = fbKey.privateKey } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://securetoken.google.com/termul-tes", aud: "termul-tes", sub: "fb-uid-1", auth_time: now, iat: now, exp: now + 3600,
    name: "Rina Firebase", email: "Rina@Example.com", email_verified: true, picture: "https://example.com/rina.jpg",
    firebase: { sign_in_provider: "google.com", identities: { "google.com": ["google-777"], email: ["rina@example.com"] } }, ...over,
  };
  const h = b64u(JSON.stringify({ alg: "RS256", kid, typ: "JWT" })), b = b64u(JSON.stringify(claims));
  return `${h}.${b}.${b64u(crypto.sign("RSA-SHA256", Buffer.from(`${h}.${b}`), key))}`;
}

let s, server, base, app;
const outbound = []; // permintaan keluar (push, Google) yang ditangkap
let pushStatus = 201;
const fakeFetch = async (url, init = {}) => {
  url = String(url);
  outbound.push({ url, init });
  if (url === "https://google.test/token") {
    const claims = { iss: "https://accounts.google.com", aud: "gid", sub: "google-123", email: "Sri@Example.com", email_verified: true, name: "Sri Wahyuni", picture: "https://example.com/sri.jpg", exp: Math.floor(Date.now() / 1000) + 600 };
    return new Response(JSON.stringify({ id_token: `x.${b64u(JSON.stringify(claims))}.y` }), { status: 200 });
  }
  if (url === "https://certs.test/firebase") return new Response(JSON.stringify({ k1: fbPem }), { status: 200, headers: { "cache-control": "public, max-age=3600" } });
  if (url.startsWith("https://push.test/")) return new Response("", { status: url.includes("gone") ? 410 : pushStatus });
  return new Response("{}", { status: 404 });
};

before(async () => {
  const cfg = loadConfig({
    MONGODB_URI: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017", MONGODB_DB: "termul_test_" + crypto.randomBytes(4).toString("hex"),
    OTP_PROVIDER: "console", PUBLIC_URL: "http://localhost", GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gsecret",
    GOOGLE_TOKEN_URL: "https://google.test/token", VAPID_PUBLIC_KEY: vapid.pub, VAPID_PRIVATE_KEY: vapid.priv,
    ORIGIN_SECRET: "rahasia-tes", EXTRA_PUBLIC_URLS: "https://termul.vercel.app/, https://member.termul.test",
    OWNER_PHONES: "0812 7000 0009", CANONICAL_URL: "https://termul.test/",
    FIREBASE_API_KEY: "AIza-tes", FIREBASE_PROJECT_ID: "termul-tes", FIREBASE_APP_ID: "1:2:web:3", FIREBASE_CERT_URL: "https://certs.test/firebase",
  });
  s = await connect(cfg);
  const quiet = { info() {}, error() {}, warn() {} };
  app = createApp(s, cfg, { fetchFn: fakeFetch, log: quiet });
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await s.db.dropDatabase(); await s.client.close(); });

/** Klien kecil dengan cookie jar */
function client() {
  let cookie = "";
  async function call(method, path, body, headers = {}) {
    const isBuf = Buffer.isBuffer(body);
    const r = await fetch(base + path, {
      method, redirect: "manual",
      headers: { "X-Termul": "1", ...(cookie ? { cookie } : {}), ...(body !== undefined && !isBuf ? { "content-type": "application/json" } : {}), ...headers },
      body: isBuf ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const c of r.headers.getSetCookie()) {
      const [kv] = c.split(";"); const [k, v] = kv.split("=");
      const jar = new Map(cookie.split("; ").filter(Boolean).map((x) => x.split("=")));
      if (v) jar.set(k, v); else jar.delete(k);
      cookie = [...jar].map(([a, b]) => `${a}=${b}`).join("; ");
    }
    const ct = r.headers.get("content-type") || "";
    return { status: r.status, headers: r.headers, body: ct.includes("json") ? await r.json() : await r.arrayBuffer() };
  }
  return { call, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}
async function login(phone, name) {
  const c = client();
  const sent = await c.call("POST", "/api/auth/otp/send", { phone });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const v = await c.call("POST", "/api/auth/otp/verify", { phone, code: sent.body.dev_code });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  if (name) assert.equal((await c.call("PATCH", "/api/me", { name, city: "Solo" })).status, 200);
  c.id = v.body.user.id;
  return c;
}
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(2000)]);
const tick = () => new Promise((r) => setTimeout(r, 150));

let A, B, C;

test("login WhatsApp: OTP, batas kirim, kode salah, sesi", async () => {
  const c = client();
  assert.equal((await c.call("POST", "/api/auth/otp/send", { phone: "12" })).status, 400);
  const sent = await c.call("POST", "/api/auth/otp/send", { phone: "0812-1111-0001" });
  assert.match(sent.body.dev_code, /^\d{6}$/);
  assert.equal((await c.call("POST", "/api/auth/otp/send", { phone: "6281211110001" })).status, 429, "kirim ulang < 60 detik ditolak");
  const wrong = sent.body.dev_code === "000000" ? "111111" : "000000";
  assert.equal((await c.call("POST", "/api/auth/otp/verify", { phone: "81211110001", code: wrong })).status, 400);
  const ok = await c.call("POST", "/api/auth/otp/verify", { phone: "81211110001", code: sent.body.dev_code });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.name, "");
  assert.equal(ok.body.user.phone, "6281211110001");
  assert.match(c.cookie, /termul_sid=/);
  const stored = await s.otps.findOne({ _id: "6281211110001" });
  assert.equal(stored.code_hash, null, "kode sekali pakai");
  assert.equal((await c.call("POST", "/api/auth/otp/verify", { phone: "81211110001", code: sent.body.dev_code })).status, 400, "kode tidak bisa dipakai ulang");
  const me = await c.call("GET", "/api/auth/me");
  assert.equal(me.body.user.id, ok.body.user.id);
  assert.equal((await c.call("PATCH", "/api/me", { name: "A" })).status, 400, "nama minimal 2 huruf");
  assert.equal((await c.call("PATCH", "/api/me", { name: "Andi", city: "Makassar", bio: "x".repeat(161) })).status, 400);
  assert.equal((await c.call("PATCH", "/api/me", { name: "Andi", city: "Makassar", bio: "Silent majority", role: "moderator" })).body.user.role, "anggota", "role tidak bisa diubah sendiri");
  A = c; A.id = ok.body.user.id;
});

test("CSRF: perubahan tanpa header X-Termul ditolak", async () => {
  const r = await fetch(base + "/api/posts", { method: "POST", headers: { cookie: A.cookie, "content-type": "application/json" }, body: JSON.stringify({ body: "hai" }) });
  assert.equal(r.status, 403);
});

let postA, postImg;
test("kiriman teks & foto, media dengan Range, file palsu ditolak", async () => {
  B = await login("081211110002", "Bayu");
  C = await login("081211110003", "Citra");
  assert.equal((await A.call("POST", "/api/posts", { body: "" })).status, 400);
  assert.equal((await A.call("POST", "/api/posts", { body: "x".repeat(501) })).status, 400);
  postA = (await A.call("POST", "/api/posts", { body: "Kerja bakti Minggu pagi #KerjaBakti" })).body;
  assert.equal(postA.author.name, "Andi");
  const fake = await A.call("POST", "/api/media", Buffer.from("<html><script>alert(1)</script></html>......"), { "content-type": "image/jpeg" });
  assert.equal(fake.status, 415);
  assert.equal((await A.call("POST", "/api/media", Buffer.from("abc"), { "content-type": "text/html" })).status, 415);
  const up = await A.call("POST", "/api/media", JPEG, { "content-type": "image/jpeg" });
  assert.equal(up.status, 201);
  assert.equal((await B.call("POST", "/api/posts", { body: "curi", media_id: up.body.id })).status, 400, "tidak bisa memakai unggahan orang lain");
  postImg = (await A.call("POST", "/api/posts", { body: "", media_id: up.body.id })).body;
  assert.equal(postImg.media_type, "image");
  assert.equal((await A.call("POST", "/api/posts", { body: "lagi", media_id: up.body.id })).status, 400, "satu unggahan untuk satu kiriman");
  const full = await B.call("GET", postImg.media_url);
  assert.equal(full.status, 200);
  assert.equal(Buffer.from(full.body).compare(JPEG), 0);
  assert.equal(full.headers.get("x-content-type-options"), "nosniff");
  const part = await B.call("GET", postImg.media_url, undefined, { range: "bytes=10-19" });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), `bytes 10-19/${JPEG.length}`);
  assert.equal(Buffer.from(part.body).compare(JPEG.subarray(10, 20)), 0);
  const feed = await client().call("GET", "/api/posts");
  assert.deepEqual(feed.body.map((p) => p.id).slice(0, 2), [postImg.id, postA.id]);
});

test("dukung: idempoten dan hitungan benar", async () => {
  await B.call("POST", `/api/posts/${postA.id}/like`);
  await B.call("POST", `/api/posts/${postA.id}/like`);
  await C.call("POST", `/api/posts/${postA.id}/like`);
  let p = (await B.call("GET", "/api/posts")).body.find((x) => x.id === postA.id);
  assert.equal(p.like_count, 2); assert.equal(p.liked, true);
  await B.call("DELETE", `/api/posts/${postA.id}/like`);
  await B.call("DELETE", `/api/posts/${postA.id}/like`);
  p = (await B.call("GET", "/api/posts")).body.find((x) => x.id === postA.id);
  assert.equal(p.like_count, 1); assert.equal(p.liked, false);
  assert.equal((await client().call("POST", `/api/posts/${postA.id}/like`)).status, 401);
});

test("komentar + notifikasi; akun yang disembunyikan tidak memicu notifikasi", async () => {
  const c1 = await B.call("POST", `/api/posts/${postA.id}/comments`, { body: "Mantap, semangat!" });
  assert.equal(c1.status, 201);
  let notifs = (await A.call("GET", "/api/notifications")).body;
  assert.equal(notifs.length, 1);
  assert.equal(notifs[0].type, "komentar");
  assert.equal(notifs[0].data.actor_name, "Bayu");
  assert.equal(notifs[0].data.post_id, postA.id);
  await A.call("POST", `/api/posts/${postA.id}/comments`, { body: "Terima kasih" });
  assert.equal((await A.call("GET", "/api/notifications")).body.length, 1, "komentar sendiri tidak memberi notifikasi");
  assert.equal((await A.call("POST", "/api/hides", { id: A.id })).status, 400);
  assert.equal((await A.call("POST", "/api/hides", { id: B.id })).status, 204);
  assert.deepEqual((await A.call("GET", "/api/hides")).body.map((h) => h.name), ["Bayu"]);
  assert.deepEqual((await B.call("GET", "/api/hides")).body, [], "daftar sembunyi bersifat pribadi");
  await B.call("POST", `/api/posts/${postA.id}/comments`, { body: "Halo lagi" });
  assert.equal((await A.call("GET", "/api/notifications")).body.length, 1, "tidak ada notifikasi dari akun yang disembunyikan");
  await A.call("DELETE", `/api/hides/${B.id}`);
  const p = (await A.call("GET", "/api/posts")).body.find((x) => x.id === postA.id);
  assert.equal(p.comment_count, 3);
  assert.equal((await A.call("POST", "/api/notifications/read")).status, 204);
  assert.ok((await A.call("GET", "/api/notifications")).body.every((n) => n.read_at));
  assert.equal((await A.call("DELETE", `/api/comments/${c1.body.id}`)).status, 404, "tidak bisa menghapus komentar orang lain");
  assert.equal((await B.call("DELETE", `/api/comments/${c1.body.id}`)).status, 204);
  assert.equal((await A.call("GET", `/api/posts/${postA.id}/comments`)).body.length, 2);
});

test("laporan: duplikat, laporan sendiri, sembunyi otomatis di 5 laporan", async () => {
  assert.equal((await A.call("POST", "/api/reports", { type: "post", id: postA.id, reason: "spam" })).status, 400);
  assert.equal((await B.call("POST", "/api/reports", { type: "post", id: postA.id, reason: "bukan" })).status, 400);
  assert.equal((await B.call("POST", "/api/reports", { type: "post", id: postA.id, reason: "spam", note: "promo" })).status, 201);
  assert.equal((await B.call("POST", "/api/reports", { type: "post", id: postA.id, reason: "hoaks" })).status, 409);
  assert.deepEqual((await B.call("GET", "/api/reports/mine")).body, [{ type: "post", id: postA.id }]);
  for (const n of [4, 5, 6, 7]) {
    const r = await login(`08121111000${n}`, `Pelapor ${n}`);
    assert.equal((await r.call("POST", "/api/reports", { type: "post", id: postA.id, reason: n === 4 ? "hoaks" : "spam" })).status, 201);
  }
  assert.ok(!(await client().call("GET", "/api/posts")).body.some((p) => p.id === postA.id), "disembunyikan dari publik");
  assert.ok((await A.call("GET", "/api/posts")).body.some((p) => p.id === postA.id), "pemilik masih melihat");
  assert.equal((await C.call("GET", `/api/posts/${postA.id}/comments`)).status, 404);
});

test("panel moderator: akses, antrean, putusan, pembatasan akun", async () => {
  assert.equal((await B.call("GET", "/api/mod/queue")).status, 403);
  assert.equal((await client().call("GET", "/api/mod/queue")).status, 401);
  await s.users.updateOne({ _id: (await s.users.findOne({ phone: "6281211110003" }))._id }, { $set: { role: "moderator" } });
  const q = (await C.call("GET", "/api/mod/queue")).body;
  assert.equal(q.length, 1);
  assert.equal(q[0].report_count, 5);
  assert.equal(q[0].hidden, true);
  assert.deepEqual(q[0].reasons, { spam: 4, hoaks: 1 });
  assert.deepEqual(q[0].notes, ["promo"]);
  assert.equal(q[0].author.name, "Andi");
  assert.ok((await C.call("GET", "/api/posts")).body.some((p) => p.id === postA.id), "moderator melihat konten tersembunyi");
  // tolak -> tampil lagi
  assert.equal((await C.call("POST", "/api/mod/decide", { type: "post", id: postA.id, decision: "tolak" })).status, 204);
  assert.ok((await client().call("GET", "/api/posts")).body.some((p) => p.id === postA.id));
  assert.equal((await C.call("GET", "/api/mod/queue")).body.length, 0);
  // komentar dilaporkan lalu dihapus -> hitungan komentar turun, pemilik dapat notifikasi
  const cm = (await B.call("POST", `/api/posts/${postA.id}/comments`, { body: "kata kasar" })).body;
  await A.call("POST", "/api/reports", { type: "comment", id: cm.id, reason: "serangan" });
  const before = (await A.call("GET", "/api/posts")).body.find((x) => x.id === postA.id).comment_count;
  assert.equal((await C.call("POST", "/api/mod/decide", { type: "comment", id: cm.id, decision: "hapus", note: "Jaga bahasa" })).status, 204);
  assert.equal((await A.call("GET", "/api/posts")).body.find((x) => x.id === postA.id).comment_count, before - 1);
  const nb = (await B.call("GET", "/api/notifications")).body.find((n) => n.type === "konten_dihapus");
  assert.equal(nb.data.reason, "serangan"); assert.equal(nb.data.note, "Jaga bahasa"); assert.equal(nb.data.target_type, "comment");
  // bisukan B 3 hari
  assert.equal((await C.call("POST", "/api/mod/restrict", { user: B.id, status: "dibisukan", days: 3, reason: "" })).status, 400, "alasan wajib");
  assert.equal((await C.call("POST", "/api/mod/restrict", { user: C.id, status: "diblokir", reason: "coba" })).status, 400, "tidak bisa membatasi diri sendiri");
  assert.equal((await C.call("POST", "/api/mod/restrict", { user: B.id, status: "dibisukan", days: 3, reason: "Tiga kali spam" })).status, 204);
  const meB = (await B.call("GET", "/api/auth/me")).body.user;
  assert.equal(meB.restriction.status, "dibisukan");
  const post403 = await B.call("POST", "/api/posts", { body: "halo" });
  assert.equal(post403.status, 403); assert.match(post403.body.error, /dibisukan sampai/);
  assert.equal((await B.call("POST", `/api/posts/${postA.id}/like`)).status, 204, "yang dibisukan masih bisa mendukung");
  // blokir B: kontennya hilang
  const postB = await s.posts.insertOne({ user_id: (await s.users.findOne({ phone: "6281211110002" }))._id, body: "punya Bayu", like_count: 0, share_count: 0, comment_count: 0, hidden: false, created_at: new Date() });
  assert.equal((await C.call("POST", "/api/mod/restrict", { user: B.id, status: "diblokir", reason: "Penipuan berulang" })).status, 204);
  assert.ok(!(await A.call("GET", "/api/posts")).body.some((p) => p.id === String(postB.insertedId)));
  assert.equal((await B.call("POST", `/api/posts/${postA.id}/like`)).status, 403);
  assert.equal((await A.call("GET", `/api/members/${B.id}`)).body.unavailable, true);
  assert.equal((await A.call("GET", `/api/members/${B.id}`)).body.reason, undefined, "alasan blokir tetap privat");
  assert.equal((await B.call("GET", `/api/members/${B.id}`)).body.unavailable, false, "pemilik tetap melihat profilnya");
  const restricted = (await C.call("GET", "/api/mod/restricted")).body;
  assert.equal(restricted.length, 1); assert.equal(restricted[0].status, "diblokir"); assert.equal(restricted[0].by, "Citra");
  assert.equal((await C.call("POST", "/api/mod/restrict", { user: B.id, status: "aktif" })).status, 204);
  assert.equal((await B.call("GET", "/api/auth/me")).body.user.restriction, null);
  const types = (await B.call("GET", "/api/notifications")).body.map((n) => n.type);
  assert.deepEqual(types.slice(0, 3), ["akun_dipulihkan", "akun_dibatasi", "akun_dibatasi"]);
  const hist = (await C.call("GET", "/api/mod/history")).body.map((h) => h.decision);
  assert.deepEqual(hist, ["pulihkan", "blokir", "bisukan", "hapus", "tolak"]);
});

test("foto profil: unggah, tampil publik, ganti, hapus, dihapus moderator, akun diblokir", async () => {
  const a = await login("0812 7100 0001", "Punya Foto");
  const other = await login("0812 7100 0002", "Penonton");
  const send = (c, body, type) => c.call("POST", "/api/me/avatar", body, { "content-type": type });
  assert.equal((await client().call("POST", "/api/me/avatar", JPEG, { "content-type": "image/jpeg" })).status, 401);
  assert.equal((await send(a, JPEG, "image/gif")).status, 415, "hanya jpg/png/webp");
  assert.equal((await send(a, Buffer.from("<html>bukan foto</html>"), "image/jpeg")).status, 415, "isi palsu ditolak");
  assert.equal((await send(a, Buffer.concat([JPEG, Buffer.alloc(2.1 * 1024 * 1024)]), "image/jpeg")).status, 413);

  const up = await send(a, JPEG, "image/jpeg");
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const url1 = up.body.user.avatar_url;
  assert.match(url1, /^\/api\/media\/[0-9a-f]{24}$/);
  assert.equal(up.body.user.avatar_custom, true);
  assert.equal((await client().call("GET", url1)).status, 200, "tamu bisa melihat foto profil");
  await a.call("POST", "/api/posts", { body: "halo dengan foto" });
  const post = (await other.call("GET", "/api/posts")).body.find((p) => p.user_id === a.id);
  assert.equal(post.author.avatar_url, url1, "foto tampil di kiriman");
  assert.equal((await other.call("GET", "/api/members/" + a.id)).body.avatar_custom, true);

  const up2 = await send(a, JPEG, "image/jpeg");
  assert.notEqual(up2.body.user.avatar_url, url1);
  assert.equal((await client().call("GET", url1)).status, 404, "foto lama dibuang");

  const del = await a.call("DELETE", "/api/me/avatar");
  assert.equal(del.body.user.avatar_url, null);
  assert.equal((await client().call("GET", up2.body.user.avatar_url)).status, 404);

  // moderator menghapus foto yang tidak pantas
  const url3 = (await send(a, JPEG, "image/jpeg")).body.user.avatar_url;
  const mod = await login("0812 7100 0003", "Mod Foto");
  await s.users.updateOne({ _id: (await s.users.findOne({ phone: "6281271000003" }))._id }, { $set: { role: "moderator" } });
  assert.equal((await other.call("POST", "/api/mod/avatar-reset", { user: a.id })).status, 403);
  assert.equal((await mod.call("POST", "/api/mod/avatar-reset", { user: a.id })).status, 204);
  assert.equal((await client().call("GET", url3)).status, 404);
  assert.equal((await mod.call("POST", "/api/mod/avatar-reset", { user: a.id })).status, 400, "tidak ada foto lagi");
  assert.ok((await mod.call("GET", "/api/mod/history")).body.some((x) => x.decision === "hapus_foto"));

  // akun diblokir: fotonya tidak lagi dilayani untuk orang lain, dan tidak bisa mengganti foto
  const url4 = (await send(a, JPEG, "image/jpeg")).body.user.avatar_url;
  assert.equal((await mod.call("POST", "/api/mod/restrict", { user: a.id, status: "diblokir", reason: "spam berulang" })).status, 204);
  assert.equal((await client().call("GET", url4)).status, 404);
  assert.equal((await a.call("GET", url4)).status, 200, "pemilik tetap bisa melihat");
  assert.equal((await send(a, JPEG, "image/jpeg")).status, 403);
});

test("profil anggota: angka dan id salah", async () => {
  const p = (await client().call("GET", `/api/members/${A.id}`)).body;
  assert.equal(p.name, "Andi"); assert.equal(p.city, "Makassar"); assert.equal(p.bio, "Silent majority");
  assert.equal(p.post_count, 2); assert.equal(p.like_total, 2); assert.equal(p.comment_count, 1);
  assert.equal((await client().call("GET", "/api/members/bukan-id")).status, 404);
  assert.equal((await client().call("GET", "/api/members/000000000000000000000000")).status, 404);
  const byUser = (await client().call("GET", `/api/posts?user=${A.id}`)).body;
  assert.ok(byUser.length === 2 && byUser.every((x) => x.user_id === A.id));
});

test("push: simpan perangkat, kirim terenkripsi, hapus yang sudah mati", async () => {
  const mk = () => { const e = crypto.createECDH("prime256v1"); e.generateKeys(); return { p256dh: b64u(e.getPublicKey()), auth: b64u(crypto.randomBytes(16)) }; };
  assert.equal((await A.call("POST", "/api/push", { endpoint: "http://push.test/a", keys: mk() })).status, 400, "endpoint wajib https");
  assert.equal((await A.call("POST", "/api/push", { endpoint: "https://push.test/a", keys: mk() })).status, 204);
  assert.equal((await A.call("POST", "/api/push", { endpoint: "https://push.test/gone", keys: mk() })).status, 204);
  assert.equal((await A.call("GET", "/api/push?endpoint=" + encodeURIComponent("https://push.test/a"))).body.saved, true);
  assert.equal((await B.call("GET", "/api/push?endpoint=" + encodeURIComponent("https://push.test/a"))).body.saved, false);
  outbound.length = 0;
  await B.call("POST", `/api/posts/${postA.id}/comments`, { body: "Push tes" });
  await tick();
  const sent = outbound.filter((o) => o.url.startsWith("https://push.test/"));
  assert.equal(sent.length, 2);
  assert.equal(sent[0].init.headers["Content-Encoding"], "aes128gcm");
  assert.match(sent[0].init.headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(await s.pushSubs.countDocuments({ _id: "https://push.test/gone" }), 0, "langganan 410 dihapus");
  assert.ok((await s.pushSubs.findOne({ _id: "https://push.test/a" })).last_used_at);
  // perangkat yang sama dipakai B: pindah ke B
  await B.call("POST", "/api/push", { endpoint: "https://push.test/a", keys: mk() });
  assert.equal((await A.call("GET", "/api/push?endpoint=" + encodeURIComponent("https://push.test/a"))).body.saved, false);
  for (let i = 0; i < 12; i++) await B.call("POST", "/api/push", { endpoint: `https://push.test/b${i}`, keys: mk() });
  assert.equal(await s.pushSubs.countDocuments({ user_id: (await s.users.findOne({ phone: "6281211110002" }))._id }), 10, "maksimal 10 perangkat");
});

test("login Google: state wajib cocok, akun dibuat", async () => {
  const c = client();
  const start = await c.call("GET", "/api/auth/google");
  assert.equal(start.status, 302);
  const loc = new URL(start.headers.get("location"));
  assert.equal(loc.searchParams.get("redirect_uri"), "http://localhost/api/auth/google/callback");
  const state = loc.searchParams.get("state");
  const bad = await c.call("GET", `/api/auth/google/callback?code=abc&state=salah`);
  assert.equal(bad.headers.get("location"), "/?masuk=gagal");
  const start2 = await c.call("GET", "/api/auth/google");
  const state2 = new URL(start2.headers.get("location")).searchParams.get("state");
  assert.notEqual(state, state2);
  const ok = await c.call("GET", `/api/auth/google/callback?code=abc&state=${state2}`);
  assert.equal(ok.headers.get("location"), "/");
  const me = (await c.call("GET", "/api/auth/me")).body.user;
  assert.equal(me.name, "Sri Wahyuni"); assert.equal(me.provider, "google"); assert.equal(me.email, "sri@example.com");
  const tokenCall = outbound.find((o) => o.url === "https://google.test/token");
  assert.equal(new URLSearchParams(tokenCall.init.body).get("client_secret"), "gsecret");
});

test("hapus kiriman beserta media, komentar, dan dukungan; keluar", async () => {
  assert.equal((await B.call("DELETE", `/api/posts/${postImg.id}`)).status, 404, "bukan miliknya");
  await B.call("POST", `/api/posts/${postImg.id}/like`);
  assert.equal((await A.call("DELETE", `/api/posts/${postImg.id}`)).status, 204);
  assert.equal((await A.call("GET", postImg.media_url)).status, 404);
  assert.equal(await s.likes.countDocuments({ post_id: postImg.id }), 0);
  assert.equal((await A.call("POST", "/api/auth/logout")).status, 204);
  assert.equal((await A.call("GET", "/api/auth/me")).body.user, null);
});

test("login Google lewat Firebase: token diverifikasi, akun sama dengan login Google lama", async () => {
  const cfgJs = await (await fetch(base + "/config.js")).text();
  assert.match(cfgJs, /"FIREBASE":\{"apiKey":"AIza-tes","authDomain":"termul-tes.firebaseapp.com","projectId":"termul-tes"/);
  assert.match(cfgJs, /"GOOGLE_LOGIN":true/);
  const tryTok = (t) => client().call("POST", "/api/auth/firebase", { id_token: t });
  const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  assert.equal((await tryTok(fbToken({}, { key: other }))).status, 401, "tanda tangan palsu");
  assert.equal((await tryTok(fbToken({ aud: "project-lain" }))).status, 401, "project lain");
  assert.equal((await tryTok(fbToken({ iss: "https://securetoken.google.com/project-lain" }))).status, 401);
  assert.equal((await tryTok(fbToken({ exp: Math.floor(Date.now() / 1000) - 3600 }))).status, 401, "kedaluwarsa");
  assert.equal((await tryTok(fbToken({}, { kid: "tidak-ada" }))).status, 401, "kunci tak dikenal");
  assert.equal((await tryTok("bukan.token")).status, 401);
  assert.equal((await tryTok(fbToken({ firebase: { sign_in_provider: "password", identities: {} } }))).status, 400, "hanya Google");

  const c = client();
  const r = await c.call("POST", "/api/auth/firebase", { id_token: fbToken() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user.name, "Rina Firebase");
  assert.equal(r.body.user.email, "rina@example.com");
  assert.equal(r.body.user.avatar_url, "https://example.com/rina.jpg");
  assert.equal(r.body.user.provider, "google");
  assert.equal((await c.call("GET", "/api/auth/me")).body.user.id, r.body.user.id, "sesi Termul terbentuk");
  const again = await client().call("POST", "/api/auth/firebase", { id_token: fbToken({ name: "Nama Baru" }) });
  assert.equal(again.body.user.id, r.body.user.id, "masuk lagi = akun yang sama");
  assert.equal(again.body.user.name, "Rina Firebase", "nama yang sudah ada tidak ditimpa");
  assert.equal(await s.users.countDocuments({ google_sub: "google-777" }), 1);
  // pengguna login Google lama (sub yang sama) dikenali sebagai akun yang sama
  const legacy = await client().call("POST", "/api/auth/firebase", { id_token: fbToken({ sub: "fb-lain", firebase: { sign_in_provider: "google.com", identities: { "google.com": ["google-123"] } } }) });
  assert.equal(legacy.status, 200);
  assert.equal((await s.users.findOne({ google_sub: "google-123" }))._id.toString(), legacy.body.user.id);
});

test("lewat proxy Vercel: header rahasia menentukan alamat redirect Google dan IP", async () => {
  const c = client();
  const ru = async (h) => new URL((await c.call("GET", "/api/auth/google", undefined, h)).headers.get("location")).searchParams.get("redirect_uri");
  assert.equal(await ru({ "x-origin-secret": "rahasia-tes", "x-termul-origin": "https://termul.vercel.app" }), "https://termul.vercel.app/api/auth/google/callback");
  assert.equal(await ru({ "x-origin-secret": "salah", "x-termul-origin": "https://termul.vercel.app" }), "http://localhost/api/auth/google/callback", "rahasia salah diabaikan");
  assert.equal(await ru({ "x-origin-secret": "rahasia-tes", "x-termul-origin": "https://jahat.example" }), "http://localhost/api/auth/google/callback", "origin di luar daftar diabaikan");
  assert.equal((await c.call("GET", "/api/posts")).headers.get("cache-control"), "no-store");
  // batas OTP per IP dihitung per pengunjung asli, bukan per IP Vercel
  for (let i = 0; i < 21; i++) {
    const r = await c.call("POST", "/api/auth/otp/send", { phone: `0813000${String(i).padStart(4, "0")}` }, { "x-origin-secret": "rahasia-tes", "x-real-ip": "10.0.0.1" });
    assert.equal(r.status, i < 20 ? 200 : 429);
  }
  const other = await c.call("POST", "/api/auth/otp/send", { phone: "081300009999" }, { "x-origin-secret": "rahasia-tes", "x-real-ip": "10.0.0.2" });
  assert.equal(other.status, 200, "pengunjung lain tidak ikut terblokir");
});

test("panel admin: hanya admin, statistik, cari, atur peran", async () => {
  const boss = await login("0812 7000 0001", "Bos Admin");
  const calon = await login("0812 7000 0002", "Calon Moderator");
  assert.equal((await calon.call("GET", "/api/admin/stats")).status, 403);
  assert.equal((await client().call("GET", "/api/admin/stats")).status, 401);
  await s.users.updateOne({ phone: "6281270000001" }, { $set: { role: "admin" } });

  const st = await boss.call("GET", "/api/admin/stats");
  assert.equal(st.status, 200);
  assert.ok(st.body.members >= 2 && st.body.admins >= 1);

  const found = await boss.call("GET", "/api/admin/users?q=" + encodeURIComponent("0812 7000 0002"));
  assert.equal(found.body.length, 1);
  assert.equal(found.body[0].name, "Calon Moderator");
  assert.equal(found.body[0].contact, "+6281270000002");
  assert.equal((await boss.call("GET", "/api/admin/users?q=calon")).body[0].id, calon.id);

  assert.equal((await boss.call("POST", "/api/admin/role", { user: boss.id, role: "anggota" })).status, 400, "tidak bisa menurunkan diri sendiri");
  assert.equal((await boss.call("POST", "/api/admin/role", { user: calon.id, role: "raja" })).status, 400);
  assert.equal((await boss.call("POST", "/api/admin/role", { user: calon.id, role: "moderator" })).status, 200);
  assert.equal((await calon.call("GET", "/api/mod/queue")).status, 200, "moderator baru bisa membuka antrean");
  assert.equal((await calon.call("GET", "/api/admin/stats")).status, 403, "moderator bukan admin");
  assert.equal((await boss.call("GET", "/api/admin/users?role=moderator")).body.some((u) => u.id === calon.id), true);
  assert.equal((await calon.call("POST", "/api/mod/restrict", { user: boss.id, status: "dibisukan", days: 1, reason: "x" })).status, 400, "admin tidak bisa dibatasi");
  const hist = await boss.call("GET", "/api/mod/history");
  assert.ok(hist.body.some((a) => a.decision === "peran"));
  assert.equal((await boss.call("GET", "/api/mod/queue")).status, 200, "admin juga moderator");
});

test("pemilik: otomatis admin saat masuk, perannya terkunci", async () => {
  const owner = await login("0812-7000-0009", "Pemilik");
  assert.equal((await s.users.findOne({ phone: "6281270000009" })).role, "admin");
  assert.equal((await owner.call("GET", "/api/admin/stats")).status, 200);
  const adm = await login("0812 7000 0010", "Admin Lain");
  await s.users.updateOne({ phone: "6281270000010" }, { $set: { role: "admin" } });
  const row = (await adm.call("GET", "/api/admin/users?q=Pemilik")).body.find((u) => u.id === owner.id);
  assert.equal(row.owner, true);
  assert.equal((await adm.call("POST", "/api/admin/role", { user: owner.id, role: "anggota" })).status, 400, "pemilik tidak bisa diturunkan");
});

test("subdomain: api.* (CORS, /v1, dokumentasi), moderator.* dan admin.*, alamat Google per subdomain", async () => {
  // fetch() mengabaikan header Host, jadi pakai http.request
  const at = (host, path, init = {}) => new Promise((resolve, reject) => {
    const u = new URL(base + path);
    const rq = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: init.method || "GET", headers: { host, ...(init.headers || {}) } }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => { const body = Buffer.concat(chunks).toString(); resolve({ status: res.statusCode, headers: { get: (k) => res.headers[k.toLowerCase()] ?? null }, text: async () => body, json: async () => JSON.parse(body) }); });
    });
    rq.on("error", reject); rq.end();
  });
  const posts = await at("api.termul.test", "/v1/posts");
  assert.equal(posts.status, 200);
  assert.equal(posts.headers.get("access-control-allow-origin"), "*");
  assert.ok(Array.isArray(await posts.json()));
  assert.equal((await at("api.termul.test", "/api/posts")).status, 200);
  const doc = await at("api.termul.test", "/");
  assert.match(await doc.text(), /API Termul/);
  const pre = await at("api.termul.test", "/v1/posts", { method: "OPTIONS", headers: { origin: "https://lain.test", "access-control-request-method": "POST" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-methods"), "GET, HEAD");
  assert.equal((await at("member.termul.test", "/api/posts")).headers.get("access-control-allow-origin"), null, "CORS hanya di api.*");
  assert.match(await (await at("moderator.termul.test", "/")).text(), /Panel moderator/);
  assert.match(await (await at("admin.termul.test", "/")).text(), /Panel admin/);
  assert.match(await (await at("termul.test", "/")).text(), /Cerita\./);
  const moved = await at("member.termul.test", "/?u=abc");
  assert.equal(moved.status, 301, "member.* dialihkan ke alamat utama");
  assert.equal(moved.headers.get("location"), "https://termul.test/?u=abc");
  assert.equal((await at("member.termul.test", "/api/posts")).status, 200, "API di member.* tetap jalan");
  assert.match(await (await at("api.termul.test", "/config.js")).text(), /"HOME_URL":"https:\/\/termul.test\/"/);

  const g = await at("member.termul.test", "/api/auth/google");
  assert.match(decodeURIComponent(g.headers.get("location")), /redirect_uri=https:\/\/member\.termul\.test\/api\/auth\/google\/callback/);
  const other = await at("asing.test", "/api/auth/google");
  assert.match(decodeURIComponent(other.headers.get("location")), /redirect_uri=http:\/\/localhost\/api\/auth\/google\/callback/, "host tak dikenal memakai PUBLIC_URL");
});

test("pengalihan domain: /admin/ dan /moderasi/ diarahkan ke alamat tanpa garis miring", async () => {
  const a = await fetch(base + "/admin/?x=1", { redirect: "manual" });
  assert.equal(a.status, 301);
  assert.equal(a.headers.get("location"), "/admin?x=1");
  assert.equal((await fetch(base + "/moderasi/", { redirect: "manual" })).headers.get("location"), "/moderasi");
  const page = await fetch(base + "/admin");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Panel admin/);
});

test("kartu anggota: nomor urut untuk akun WhatsApp, QR bisa dicek siapa saja, kode bisa diganti", async () => {
  const P = await login("0812 7200 0001", "Pardi");
  const Q = await login("0812 7200 0002", "Qori");
  const pc = (await P.call("GET", "/api/auth/me")).body.user.card;
  const qc = (await Q.call("GET", "/api/auth/me")).body.user.card;
  assert.match(pc.code, /^TM-\d{6}$/);
  assert.equal(qc.no, pc.no + 1, "nomor anggota berurutan");
  assert.match(pc.token, /^[A-HJ-NP-Z2-9]{12}$/);
  assert.notEqual(pc.token, qc.token);

  // masuk lagi dengan nomor yang sama: kartunya tetap
  const again = await s.users.findOne({ phone: "6281272000001" });
  assert.equal(again.member_no, pc.no);

  // akun Google tidak dapat kartu
  const G = client();
  assert.equal((await G.call("POST", "/api/auth/firebase", { id_token: fbToken({ sub: "fb-kartu", firebase: { sign_in_provider: "google.com", identities: { "google.com": ["google-kartu"] } } }) })).status, 200);
  assert.equal((await G.call("GET", "/api/auth/me")).body.user.card, null);

  // cek kartu tanpa login; huruf kecil tetap dikenali; nomor WA tidak ikut keluar
  const guest = client();
  const ok = await guest.call("GET", "/api/cards/" + pc.token.toLowerCase());
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.status, ok.body.code, ok.body.name, ok.body.city, ok.body.id], ["aktif", pc.code, "Pardi", "Solo", P.id]);
  assert.ok(!JSON.stringify(ok.body).includes("6281272000001"), "nomor WA tidak bocor");
  assert.equal((await guest.call("GET", "/api/cards/ZZZZZZZZZZZZ")).status, 404);
  assert.equal((await guest.call("GET", "/api/cards/abc")).status, 404);
  assert.equal((await guest.call("GET", "/api/cards/" + encodeURIComponent('{"$gt":""}'))).status, 404);

  // ganti kode: QR lama tidak berlaku, nomor anggota tetap
  assert.equal((await guest.call("POST", "/api/me/card/rotate")).status, 401);
  assert.equal((await G.call("POST", "/api/me/card/rotate")).status, 400, "akun Google tidak punya kartu");
  const rot = await P.call("POST", "/api/me/card/rotate");
  assert.equal(rot.status, 200);
  assert.equal(rot.body.card.no, pc.no);
  assert.notEqual(rot.body.card.token, pc.token);
  assert.equal((await guest.call("GET", "/api/cards/" + pc.token)).status, 404, "QR lama tidak berlaku");
  assert.equal((await guest.call("GET", "/api/cards/" + rot.body.card.token)).body.status, "aktif");

  // akun diblokir: kartu tidak berlaku, nama dan foto tidak ditampilkan
  const qid = (await s.users.findOne({ phone: "6281272000002" }))._id;
  await s.restrictions.insertOne({ _id: qid, status: "diblokir", reason: "tes", created_at: new Date() });
  const banned = await guest.call("GET", "/api/cards/" + qc.token);
  assert.deepEqual(banned.body, { status: "dibatasi", code: qc.code });
  await s.restrictions.deleteOne({ _id: qid });

  // akun WhatsApp lama tanpa kartu: diberi nomor saat server menyala, urut sesuai tanggal daftar
  const older = await s.users.insertOne({ phone: "6281272000098", provider: "whatsapp", name: "Lama", role: "anggota", created_at: new Date(Date.now() - 2 * 864e5) });
  const newer = await s.users.insertOne({ phone: "6281272000099", provider: "whatsapp", name: "Baru", role: "anggota", created_at: new Date(Date.now() - 864e5) });
  assert.ok(await backfillCards(s) >= 2);
  const [o, n] = await Promise.all([s.users.findOne({ _id: older.insertedId }), s.users.findOne({ _id: newer.insertedId })]);
  assert.equal(n.member_no, o.member_no + 1);
  assert.equal(await backfillCards(s), 0, "tidak dobel");

  // admin bisa mencari anggota dengan nomor kartu
  await s.users.updateOne({ phone: "6281272000002" }, { $set: { role: "admin" } });
  const found = (await Q.call("GET", "/api/admin/users?q=" + encodeURIComponent(pc.code))).body;
  assert.deepEqual(found.map((u) => u.member_code), [pc.code]);
  await s.users.updateOne({ phone: "6281272000002" }, { $set: { role: "anggota" } });
});

test("hubungkan WhatsApp ke akun Google: OTP, kartu jadi, nomor milik akun lain ditolak, bisa masuk lewat WA", async () => {
  app.locals.ctx.allow.reset(); // batas 20 kode per jaringan per jam sudah terpakai tes lain dari 127.0.0.1
  const G = client();
  const tok = fbToken({ sub: "fb-link", name: "Gina Google", firebase: { sign_in_provider: "google.com", identities: { "google.com": ["google-link"] } } });
  assert.equal((await G.call("POST", "/api/auth/firebase", { id_token: tok })).status, 200);
  const gid = (await G.call("GET", "/api/auth/me")).body.user.id;
  assert.equal((await client().call("POST", "/api/me/phone/send", { phone: "0812 7300 0001" })).status, 401, "harus masuk");

  // nomor yang sudah dipakai akun WhatsApp lain ditolak
  await login("0812 7300 0002", "Pemilik Nomor");
  assert.equal((await G.call("POST", "/api/me/phone/send", { phone: "0812 7300 0002" })).status, 409);
  assert.equal((await G.call("POST", "/api/me/phone/send", { phone: "123" })).status, 400);

  const sent = await G.call("POST", "/api/me/phone/send", { phone: "0812 7300 0001" });
  assert.equal(sent.status, 200);
  const wrong = sent.body.dev_code === "000000" ? "111111" : "000000";
  assert.equal((await G.call("POST", "/api/me/phone/verify", { phone: "0812 7300 0001", code: wrong })).status, 400);
  const ok = await G.call("POST", "/api/me/phone/verify", { phone: "0812 7300 0001", code: sent.body.dev_code });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.user.id, gid, "akun yang sama");
  assert.match(ok.body.user.card.code, /^TM-\d{6}$/, "kartu langsung jadi");
  assert.equal(ok.body.user.provider, "google");
  assert.equal((await G.call("POST", "/api/me/phone/send", { phone: "0812 7300 0003" })).status, 400, "sudah terhubung");

  // masuk lewat WhatsApp dengan nomor itu = akun Google yang sama, kartu tetap
  await s.otps.deleteOne({ _id: "6281273000001" }); // lewati jeda 1 menit antarkode untuk nomor yang sama
  const W = await login("0812 7300 0001");
  const me = (await W.call("GET", "/api/auth/me")).body.user;
  assert.equal(me.id, gid);
  assert.equal(me.card.code, ok.body.user.card.code);
  assert.equal(me.name, "Gina Google");

  // kartu bisa dicek siapa saja
  const chk = await client().call("GET", "/api/cards/" + me.card.token);
  assert.deepEqual([chk.body.status, chk.body.name], ["aktif", "Gina Google"]);
});

/** Masuk dari "jaringan" lain supaya batas OTP per jaringan dari tes sebelumnya tidak ikut terhitung. */
async function loginFrom(ip, phone, name) {
  const c = client(), h = { "x-origin-secret": "rahasia-tes", "x-real-ip": ip };
  const sent = await c.call("POST", "/api/auth/otp/send", { phone }, h);
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const v = await c.call("POST", "/api/auth/otp/verify", { phone, code: sent.body.dev_code }, h);
  assert.equal(v.status, 200, JSON.stringify(v.body));
  if (name) assert.equal((await c.call("PATCH", "/api/me", { name, city: "Solo" })).status, 200);
  c.id = v.body.user.id;
  return c;
}

test("undian ala arisan: terkunci sebelum 1.000 anggota, 2 pemenang berbeda, nomor disamarkan untuk publik", async () => {
  const admin = await loginFrom("10.9.0.1", "0812 7000 0100", "Admin Undian");
  await s.users.updateOne({ phone: "6281270000100" }, { $set: { role: "admin" } });
  const pub = client();
  const before = await pub.call("GET", "/api/undian");
  assert.equal(before.status, 200);
  assert.equal(before.body.target, 1000);
  assert.equal(before.body.active, before.body.members >= 1000);
  assert.deepEqual(before.body.prizes.map((p) => p.amount), [200000, 100000]);
  assert.equal((await pub.call("POST", "/api/admin/undian", { confirm: "KOCOK" })).status, 401, "tamu tidak bisa mengocok");
  const member = await loginFrom("10.9.0.2", "0812 7000 0101", "Anggota Biasa");
  assert.equal((await member.call("GET", "/api/admin/undian")).status, 403, "anggota tidak bisa membuka panel undian");
  const locked = await admin.call("POST", "/api/admin/undian", { confirm: "KOCOK" });
  assert.equal(locked.status, 400, "belum 1.000 anggota");
  assert.match(locked.body.error, /1\.000 anggota/);

  // isi sampai lewat 1.000: sebagian akun Google tanpa WA (tidak ikut), satu akun diblokir (tidak ikut)
  const now = new Date(), need = 1000 - (await s.users.countDocuments({}));
  const docs = Array.from({ length: need + 5 }, (_, i) => i % 4 === 0
    ? { name: "Google " + i, provider: "google", google_sub: "g-raffle-" + i, created_at: now }
    : { name: "Peserta " + i, city: "Kota " + i, provider: "phone", phone: String(6289900000000 + i), created_at: now });
  await s.users.insertMany(docs);
  const blocked = await s.users.findOne({ phone: String(6289900000001) });
  await s.restrictions.insertOne({ _id: blocked._id, status: "diblokir", reason: "tes", created_at: now });
  const ready = await admin.call("GET", "/api/admin/undian");
  assert.equal(ready.body.active, true);
  const banned = (await s.restrictions.find({ status: "diblokir" }).toArray()).map((x) => x._id);
  const expected = await s.users.countDocuments({ phone: { $type: "string" }, role: { $ne: "admin" }, _id: { $nin: banned } });
  assert.equal(ready.body.eligible, expected, "peserta = akun ber-WA, bukan admin, tidak diblokir");

  assert.equal((await admin.call("POST", "/api/admin/undian", {})).status, 400, "butuh konfirmasi");
  const rounds = [];
  for (let i = 0; i < 3; i++) {
    const r = await admin.call("POST", "/api/admin/undian", { confirm: "KOCOK" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const [w1, w2] = r.body.draw.winners;
    assert.equal(w1.rank, 1); assert.equal(w1.prize, 200000); assert.equal(w2.prize, 100000);
    assert.notEqual(w1.user_id, w2.user_id, "pemenang 1 tidak terpilih lagi");
    assert.notEqual(w1.phone, w2.phone);
    for (const w of [w1, w2]) {
      const u = await s.users.findOne({ phone: w.phone.slice(1) });
      assert.ok(u && u.role !== "admin" && !banned.some((x) => x.equals(u._id)), "pemenang memenuhi syarat");
      assert.equal(w.status, "belum dikirim");
    }
    assert.equal(r.body.draw.pool_size, expected);
    rounds.push(r.body.draw.round);
  }
  assert.deepEqual(rounds, [rounds[0], rounds[0] + 1, rounds[0] + 2], "putaran bernomor urut");

  const open = (await pub.call("GET", "/api/undian")).body;
  const w = open.draws[0].winners[0];
  assert.match(w.phone_masked, /^08\d{2}\*{4}\d{4}$/);
  assert.equal(w.phone, undefined, "nomor lengkap tidak tampil untuk publik");
  assert.equal(w.user_id, undefined);
  assert.equal(JSON.stringify(open).includes("62899"), false, "tidak ada nomor lengkap di jawaban publik");

  const last = rounds[2];
  assert.equal((await member.call("PATCH", `/api/admin/undian/${last}/1`, { status: "terkirim" })).status, 403);
  assert.equal((await admin.call("PATCH", `/api/admin/undian/${last}/1`, { status: "hilang" })).status, 400);
  const sent = await admin.call("PATCH", `/api/admin/undian/${last}/1`, { status: "terkirim", note: "Transfer DANA" });
  assert.equal(sent.status, 200);
  const d = sent.body.draws.find((x) => x.round === last);
  assert.equal(d.winners[0].status, "terkirim"); assert.ok(d.winners[0].sent_at); assert.equal(d.winners[0].note, "Transfer DANA");
  assert.equal(d.winners[1].status, "belum dikirim");
  assert.equal((await pub.call("GET", "/api/undian")).body.draws[0].winners[0].status, "terkirim", "status kiriman ikut tampil di riwayat publik");
  assert.equal((await admin.call("PATCH", `/api/admin/undian/999/1`, { status: "terkirim" })).status, 404);
});

test("acara: hanya admin yang mengisi, tamu bisa melihat, akan datang dan sudah lewat terpisah, gambar publik", async () => {
  const admin = await loginFrom("10.9.1.1", "0812 7000 0200", "Admin Acara");
  await s.users.updateOne({ phone: "6281270000200" }, { $set: { role: "admin" } });
  const member = await loginFrom("10.9.1.2", "0812 7000 0201", "Anggota Acara");
  const pub = client();
  const day = 864e5, soon = new Date(Date.now() + 3 * day).toISOString(), later = new Date(Date.now() + 9 * day).toISOString();
  const good = { kind: "lomba", title: "Lomba foto kampung", body: "Kirim foto terbaik.", place: "Online", starts_at: soon, link_url: "https://wa.me/6281200000000", link_label: "Daftar via WhatsApp" };

  assert.equal((await pub.call("POST", "/api/admin/acara", good)).status, 401);
  assert.equal((await member.call("POST", "/api/admin/acara", good)).status, 403, "anggota tidak bisa menambah acara");
  assert.equal((await admin.call("POST", "/api/admin/acara", { ...good, kind: "pesta" })).status, 400);
  assert.equal((await admin.call("POST", "/api/admin/acara", { ...good, title: "" })).status, 400);
  assert.equal((await admin.call("POST", "/api/admin/acara", { ...good, link_url: "javascript:alert(1)" })).status, 400, "tautan berbahaya ditolak");
  assert.equal((await admin.call("POST", "/api/admin/acara", { ...good, ends_at: new Date(Date.now() + day).toISOString() })).status, 400, "selesai sebelum mulai");

  // gambar milik anggota lain tidak bisa dipakai
  const foreign = await member.call("POST", "/api/media", JPEG, { "content-type": "image/jpeg" });
  assert.equal((await admin.call("POST", "/api/admin/acara", { ...good, image_id: foreign.body.id })).status, 400);
  const img = await admin.call("POST", "/api/media", JPEG, { "content-type": "image/jpeg" });
  const made = await admin.call("POST", "/api/admin/acara", { ...good, image_id: img.body.id });
  assert.equal(made.status, 201);
  assert.equal(made.body.link_url, "https://wa.me/6281200000000");
  assert.ok(made.body.image_url);
  assert.equal((await pub.call("GET", made.body.image_url)).status, 200, "gambar acara terbuka untuk tamu");

  const b = await admin.call("POST", "/api/admin/acara", { kind: "acara", title: "Kopdar akbar", starts_at: later, place: "Solo" });
  const old = await admin.call("POST", "/api/admin/acara", { kind: "bonus", title: "Bonus pulsa lalu", starts_at: new Date(Date.now() - 5 * day).toISOString() });
  const list = (await pub.call("GET", "/api/acara")).body;
  const ids = (a) => a.map((e) => e.id);
  assert.ok(ids(list.upcoming).indexOf(made.body.id) < ids(list.upcoming).indexOf(b.body.id), "akan datang urut dari yang terdekat");
  assert.ok(ids(list.past).includes(old.body.id) && !ids(list.upcoming).includes(old.body.id), "acara lama pindah ke sudah lewat");

  // ubah: ganti gambar -> gambar lama dihapus
  const img2 = await admin.call("POST", "/api/media", JPEG, { "content-type": "image/jpeg" });
  const ed = await admin.call("PATCH", `/api/admin/acara/${made.body.id}`, { ...good, title: "Lomba foto desa", image_id: img2.body.id });
  assert.equal(ed.status, 200);
  assert.equal(ed.body.title, "Lomba foto desa");
  assert.equal((await pub.call("GET", made.body.image_url)).status, 404, "gambar lama terhapus");
  assert.equal((await member.call("PATCH", `/api/admin/acara/${made.body.id}`, good)).status, 403);

  // hapus
  assert.equal((await member.call("DELETE", `/api/admin/acara/${b.body.id}`)).status, 403);
  assert.equal((await admin.call("DELETE", `/api/admin/acara/${made.body.id}`)).status, 204);
  assert.equal((await pub.call("GET", ed.body.image_url)).status, 404, "gambar ikut terhapus");
  assert.equal((await admin.call("DELETE", `/api/admin/acara/${made.body.id}`)).status, 404);
  assert.ok(!ids((await pub.call("GET", "/api/acara")).body.upcoming).includes(made.body.id));
});
