import { ensureCard } from "./cards.js";
import { randomToken, sha256, safeEqual, fail } from "./util.js";
import { meOut } from "./model.js";
import { normPhone } from "./otp.js";
import { makeFirebaseVerifier } from "./firebase.js";

const SESSION_DAYS = 60;

export function cookieHeader(cfg, name, value, { maxAge, path = "/" } = {}) {
  return [`${name}=${value}`, `Path=${path}`, "HttpOnly", "SameSite=Lax", maxAge != null ? `Max-Age=${maxAge}` : "", cfg.secureCookies ? "Secure" : ""].filter(Boolean).join("; ");
}
export function readCookies(req) {
  const out = {};
  for (const part of String(req.get("cookie") || "").split(";")) {
    const i = part.indexOf("="); if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export default function authRoutes(r, { s, cfg, otp, allow, fetchFn }) {
  async function startSession(req, res, userId) {
    const token = randomToken();
    await s.sessions.insertOne({ token_hash: sha256(token), user_id: userId, created_at: new Date(), expires_at: new Date(Date.now() + SESSION_DAYS * 864e5), user_agent: String(req.get("user-agent") || "").slice(0, 200) });
    res.append("Set-Cookie", cookieHeader(cfg, "termul_sid", token, { maxAge: SESSION_DAYS * 86400 }));
  }

  r.get("/auth/me", (req, res) => res.json({ user: req.user ? meOut(req.user) : null }));

  r.post("/auth/logout", async (req, res) => {
    if (req.session) await s.sessions.deleteOne({ _id: req.session._id });
    res.append("Set-Cookie", cookieHeader(cfg, "termul_sid", "", { maxAge: 0 }));
    res.status(204).end();
  });

  /* ---------- OTP WhatsApp ---------- */
  r.post("/auth/otp/send", async (req, res) => {
    const phone = normPhone(req.body?.phone);
    if (!phone) fail(400, "Nomor WhatsApp tidak valid. Contoh: 0812 3456 7890.");
    if (!allow(`otp-ip:${req.clientIp}`, 20, 3600e3)) fail(429, "Terlalu banyak permintaan kode dari jaringan ini. Coba lagi nanti.");
    res.json(await otp.send(phone));
  });
  r.post("/auth/otp/verify", async (req, res) => {
    const phone = normPhone(req.body?.phone);
    if (!phone) fail(400, "Nomor WhatsApp tidak valid.");
    if (!allow(`otpv-ip:${req.clientIp}`, 60, 3600e3)) fail(429, "Terlalu banyak percobaan. Coba lagi nanti.");
    await otp.verify(phone, String(req.body?.code || ""));
    const owner = cfg.owners.includes(phone);
    const u = await s.users.findOneAndUpdate(
      { phone },
      owner
        ? { $set: { role: "admin", owner: true }, $setOnInsert: { phone, provider: "whatsapp", name: "", city: "", bio: "", avatar_url: null, created_at: new Date() } }
        : { $setOnInsert: { phone, provider: "whatsapp", name: "", city: "", bio: "", avatar_url: null, role: "anggota", created_at: new Date() } },
      { upsert: true, returnDocument: "after" },
    ).then((x) => ensureCard(s, x));
    await startSession(req, res, u._id);
    res.json({ user: meOut(u) });
  });

  /* ---------- Hubungkan nomor WhatsApp ke akun yang sudah ada (mis. akun Google) ---------- */
  // Setelah nomornya terbukti lewat kode, akun ini mendapat kartu anggota, dan bisa juga masuk lewat WhatsApp.
  async function phoneFree(phone, me) {
    const other = await s.users.findOne({ phone, _id: { $ne: me._id } }, { projection: { _id: 1 } });
    if (other) fail(409, "Nomor ini sudah dipakai akun Termul lain. Keluar, lalu masuk lewat WhatsApp dengan nomor itu, atau pakai nomor lain.");
  }
  function linkGuard(req) {
    if (!req.user) fail(401, "Masuk dulu.");
    if (req.user.phone) fail(400, "Akunmu sudah terhubung dengan nomor WhatsApp.");
  }
  r.post("/me/phone/send", async (req, res) => {
    linkGuard(req);
    const phone = normPhone(req.body?.phone);
    if (!phone) fail(400, "Nomor WhatsApp tidak valid. Contoh: 0812 3456 7890.");
    if (!allow(`link-user:${req.user._id}`, 10, 3600e3)) fail(429, "Terlalu sering meminta kode. Coba lagi dalam satu jam.");
    if (!allow(`otp-ip:${req.clientIp}`, 20, 3600e3)) fail(429, "Terlalu banyak permintaan kode dari jaringan ini. Coba lagi nanti.");
    await phoneFree(phone, req.user);
    res.json(await otp.send(phone));
  });
  r.post("/me/phone/verify", async (req, res) => {
    linkGuard(req);
    const phone = normPhone(req.body?.phone);
    if (!phone) fail(400, "Nomor WhatsApp tidak valid.");
    if (!allow(`otpv-ip:${req.clientIp}`, 60, 3600e3)) fail(429, "Terlalu banyak percobaan. Coba lagi nanti.");
    await otp.verify(phone, String(req.body?.code || ""));
    await phoneFree(phone, req.user);
    const set = { phone, phone_linked_at: new Date(), ...(cfg.owners.includes(phone) ? { role: "admin", owner: true } : {}) };
    let u;
    try {
      u = await s.users.findOneAndUpdate({ _id: req.user._id, phone: { $exists: false } }, { $set: set }, { returnDocument: "after" });
    } catch (e) {
      if (e?.code === 11000) fail(409, "Nomor ini baru saja dipakai akun lain.");
      throw e;
    }
    if (!u) fail(400, "Akunmu sudah terhubung dengan nomor WhatsApp.");
    u = await ensureCard(s, u);
    u.restriction = req.user.restriction;
    res.json({ user: meOut(u) });
  });

  /** Akun Google dikenali dari "sub" Google: sama untuk login OAuth langsung maupun lewat Firebase. */
  async function upsertGoogleUser(sub, claims) {
    const u = await s.users.findOneAndUpdate(
      { google_sub: sub },
      {
        $setOnInsert: { google_sub: sub, provider: "google", name: String(claims.name || "").slice(0, 40), city: "", bio: "", role: "anggota", created_at: new Date() },
        $set: { email: claims.email_verified ? String(claims.email).toLowerCase() : null, google_picture: claims.picture || null },
      },
      { upsert: true, returnDocument: "after" },
    );
    // foto Google dipakai selama anggota belum mengunggah foto profil sendiri
    if (!u.avatar_media && u.avatar_url !== (claims.picture || null)) {
      await s.users.updateOne({ _id: u._id }, { $set: { avatar_url: claims.picture || null } });
      u.avatar_url = claims.picture || null;
    }
    return u;
  }

  /* ---------- Google lewat Firebase Authentication ---------- */
  const verifyFirebase = cfg.firebase.enabled ? makeFirebaseVerifier(cfg.firebase.projectId, { fetchFn, ...(cfg.firebase.certUrl ? { certUrl: cfg.firebase.certUrl } : {}) }) : null;
  r.post("/auth/firebase", async (req, res) => {
    if (!verifyFirebase) fail(404, "Login Google belum dibuka.");
    if (!allow(`fb-ip:${req.clientIp}`, 30, 600e3)) fail(429, "Terlalu banyak percobaan. Coba lagi nanti.");
    let claims;
    try { claims = await verifyFirebase(req.body?.id_token); }
    catch (err) { console.error("login firebase ditolak:", err.message); fail(401, "Login Google gagal diverifikasi. Coba lagi."); }
    const fb = claims.firebase || {};
    const googleSub = fb.identities?.["google.com"]?.[0];
    if (fb.sign_in_provider !== "google.com" || !googleSub) fail(400, "Hanya login Google yang diterima.");
    const u = await upsertGoogleUser(String(googleSub), claims);
    await startSession(req, res, u._id);
    res.json({ user: meOut(u) });
  });

  /* ---------- Google (OAuth 2.0 authorization code) ---------- */
  const redirectUri = (req) => `${req.publicUrl}/api/auth/google/callback`;
  r.get("/auth/google", (req, res) => {
    if (!cfg.google.enabled) return res.redirect(302, "/?masuk=gagal");
    const state = randomToken(18);
    res.append("Set-Cookie", cookieHeader(cfg, "termul_gstate", state, { maxAge: 600, path: "/api/auth/google" }));
    const q = new URLSearchParams({ client_id: cfg.google.clientId, redirect_uri: redirectUri(req), response_type: "code", scope: "openid email profile", state, prompt: "select_account" });
    res.redirect(302, `${cfg.google.authUrl}?${q}`);
  });
  r.get("/auth/google/callback", async (req, res) => {
    const back = (ok) => res.redirect(302, ok ? "/" : "/?masuk=gagal");
    res.append("Set-Cookie", cookieHeader(cfg, "termul_gstate", "", { maxAge: 0, path: "/api/auth/google" }));
    const state = readCookies(req).termul_gstate;
    if (!cfg.google.enabled || !req.query.code || !state || !safeEqual(state, String(req.query.state || ""))) return back(false);
    try {
      const tr = await fetchFn(cfg.google.tokenUrl, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: String(req.query.code), client_id: cfg.google.clientId, client_secret: cfg.google.clientSecret, redirect_uri: redirectUri(req), grant_type: "authorization_code" }),
      });
      const tok = await tr.json();
      if (!tr.ok || !tok.id_token) throw new Error("token: " + (tok.error || tr.status));
      // id_token diterima langsung dari Google lewat TLS, jadi isinya bisa dipercaya (OpenID Connect Core 3.1.3.7)
      const claims = JSON.parse(Buffer.from(tok.id_token.split(".")[1], "base64url").toString());
      if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) || claims.aud !== cfg.google.clientId || claims.exp * 1000 < Date.now() || !claims.sub) throw new Error("klaim tidak valid");
      const u = await upsertGoogleUser(claims.sub, claims);
      await startSession(req, res, u._id);
      back(true);
    } catch (err) {
      console.error("login google gagal:", err.message);
      back(false);
    }
  });
}
