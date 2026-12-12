import { cardRoutes, ensureCard } from "./cards.js";
import { raffleRoutes } from "./raffle.js";
import { eventRoutes } from "./events.js";
import express from "express";
import { fileURLToPath } from "node:url";
import { HttpError, rateLimiter, sha256, safeEqual } from "./util.js";
import { loadRestriction } from "./model.js";
import { makeNotifier } from "./notify.js";
import { makeOtp } from "./otp.js";
import authRoutes, { readCookies } from "./routes-auth.js";
import contentRoutes from "./routes-content.js";
import socialRoutes from "./routes-social.js";
import modRoutes from "./routes-mod.js";
import adminRoutes from "./routes-admin.js";

const PUBLIC_DIR = fileURLToPath(new URL("../../public", import.meta.url));

export function createApp(s, cfg, { fetchFn = fetch, log = console } = {}) {
  const app = express();
  app.disable("x-powered-by");
  if (cfg.trustProxy) app.set("trust proxy", 1);
  const ctx = { s, cfg, fetchFn, log, allow: rateLimiter(), notify: makeNotifier(s, cfg, { fetchFn, log }), otp: makeOtp(s, cfg, { fetchFn, log }) };
  app.locals.ctx = ctx;

  // Lewat proxy Vercel: ambil IP asli pengunjung dan alamat situs yang dipakai, hanya jika header rahasianya cocok
  // Alamat situs per permintaan: subdomain yang terdaftar (PUBLIC_URL / EXTRA_PUBLIC_URLS) memakai alamatnya sendiri,
  // supaya login Google kembali ke subdomain yang sama.
  const knownHosts = new Map([cfg.publicUrl, ...cfg.extraOrigins].map((u) => { try { return [new URL(u).host, u]; } catch { return [null, null]; } }));
  app.use((req, _res, next) => {
    req.clientIp = req.ip;
    req.publicUrl = knownHosts.get(req.get("host")) || cfg.publicUrl;
    const secret = req.get("x-origin-secret");
    if (cfg.originSecret && secret && safeEqual(secret, cfg.originSecret)) {
      const ip = (req.get("x-real-ip") || req.get("x-vercel-forwarded-for") || req.get("x-forwarded-for") || "").split(",")[0].trim();
      if (ip) req.clientIp = ip;
      const origin = (req.get("x-termul-origin") || "").replace(/\/+$/, "");
      if (cfg.extraOrigins.includes(origin)) req.publicUrl = origin;
    }
    next();
  });
  app.use((req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "X-Frame-Options": "DENY" });
    if (cfg.secureCookies) res.set("Strict-Transport-Security", "max-age=15552000");
    next();
  });

  // Konfigurasi untuk browser dibuat dari .env (menggantikan public/config.js mode demo)
  app.get("/healthz", async (req, res) => {
    try { await s.db.command({ ping: 1 }); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
  });
  // versi kode yang sedang jalan: browser yang masih memuat versi lama diajak memuat ulang
  const version = (process.env.RAILWAY_GIT_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())).slice(0, 12);
  app.get("/config.js", (req, res) => {
    const c = { VERSION: version, HOME_URL: cfg.canonicalUrl ? cfg.canonicalUrl + "/" : "", API_URL: "/api", MAX_CHARS: cfg.maxChars, MAX_VIDEO_MB: cfg.maxVideoMb, VAPID_PUBLIC_KEY: cfg.push ? cfg.vapid.publicKey : "", GOOGLE_LOGIN: cfg.google.enabled || cfg.firebase.enabled,
      FIREBASE: cfg.firebase.enabled ? { apiKey: cfg.firebase.apiKey, authDomain: cfg.firebase.authDomain, projectId: cfg.firebase.projectId, appId: cfg.firebase.appId } : null, WHATSAPP_LOGIN: cfg.otp.enabled, OTP_DEV: cfg.otp.provider === "console" && cfg.otp.enabled };
    res.type("application/javascript").set("Cache-Control", "no-cache").send(`window.TERMUL_CONFIG = ${JSON.stringify(c)};\n`);
  });

  // member.* -> alamat utama (CANONICAL_URL). /api tetap dilayani supaya tab yang masih terbuka tidak putus.
  const canonHost = cfg.canonicalUrl ? new URL(cfg.canonicalUrl).host : "";
  app.use((req, res, next) => {
    if (canonHost && /^member\./.test(req.hostname || "") && (req.method === "GET" || req.method === "HEAD") && !/^\/(api\/|healthz$|config\.js$)/.test(req.path)) {
      return res.redirect(301, cfg.canonicalUrl + req.originalUrl);
    }
    next();
  });

  // Subdomain: api.* = API publik + dokumentasi, moderator.* dan admin.* = panelnya langsung di "/"
  const sub = (req) => String(req.hostname || "").split(".")[0];
  app.use((req, res, next) => {
    const k = sub(req);
    if (k === "api") {
      res.set("Access-Control-Allow-Origin", "*"); // tanpa cookie: situs lain hanya bisa membaca data publik
      res.set("Vary", "Origin");
      if (req.method === "OPTIONS") return res.set({ "Access-Control-Allow-Methods": "GET, HEAD", "Access-Control-Max-Age": "86400" }).status(204).end();
      if (req.path === "/") req.url = "/api.html";
      else if (req.path.startsWith("/v1/") || req.path === "/v1") req.url = "/api" + req.url.slice(3);
    } else if ((k === "moderator" || k === "admin") && req.path === "/") {
      req.url = k === "moderator" ? "/moderasi.html" : "/admin.html";
    }
    next();
  });

  // Pengalihan domain DNSCloud membawa jalur: admin.x/ -> member.x/admin/. Buang garis miring di akhir.
  app.get(/^\/(admin|moderasi)\/+$/, (req, res) => {
    const q = req.originalUrl.indexOf("?");
    res.redirect(301, "/" + req.params[0] + (q >= 0 ? req.originalUrl.slice(q) : ""));
  });

  const api = express.Router();
  api.get("/version", (_req, res) => res.set("Cache-Control", "no-store").json({ version }));
  api.use(express.json({ limit: "32kb", type: "application/json" }));
  api.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); }); // jangan sampai di-cache CDN
  // sesi dari cookie httpOnly
  api.use(async (req, _res, next) => {
    req.user = null;
    const token = readCookies(req).termul_sid;
    if (token) {
      const sess = await s.sessions.findOne({ token_hash: sha256(token), expires_at: { $gt: new Date() } });
      const u = sess && await s.users.findOne({ _id: sess.user_id });
      if (u) {
        if (u.phone && !u.member_no) Object.assign(u, await ensureCard(s, u)); // akun WA lama tanpa kartu
        u.restriction = await loadRestriction(s, u._id); req.user = u; req.session = sess;
      }
    }
    next();
  });
  // CSRF: setiap perubahan wajib membawa header khusus yang tidak bisa dikirim form/situs lain tanpa izin CORS
  api.use((req, _res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.get("x-termul") !== "1") throw new HttpError(403, "Permintaan ditolak.");
    next();
  });
  authRoutes(api, ctx);
  contentRoutes(api, ctx);
  socialRoutes(api, ctx);
  modRoutes(api, ctx);
  adminRoutes(api, ctx);
  cardRoutes(api, ctx);
  raffleRoutes(api, ctx);
  eventRoutes(api, ctx);
  api.use((req) => { throw new HttpError(404, "Alamat API tidak dikenal."); });
  api.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Data tidak valid." });
    if (err.type === "entity.too.large") return res.status(413).json({ error: "Data terlalu besar." });
    log.error(err);
    res.status(500).json({ error: "Server sedang bermasalah. Coba lagi sebentar." });
  });
  app.use("/api", api);

  app.use(express.static(PUBLIC_DIR, { index: "index.html", extensions: ["html"], setHeaders: (res, path) => { if (/\.(js|css|html|webmanifest)$/.test(path)) res.set("Cache-Control", "no-cache"); } }));
  return app;
}
