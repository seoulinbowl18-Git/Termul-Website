import { fileURLToPath } from "node:url";
import { normPhone } from "./otp.js";

// .env di folder server/ (opsional; di hosting biasanya diisi lewat dashboard)
try { process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url))); } catch {}

export function loadConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  const production = env.NODE_ENV === "production";
  const publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, "");
  const otpProvider = (env.OTP_PROVIDER || (production ? "" : "console")).toLowerCase();
  const cfg = {
    port, production, publicUrl,
    secureCookies: publicUrl.startsWith("https://"),
    trustProxy: env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true",
    mongoUrl: env.MONGODB_URI || "mongodb://127.0.0.1:27017",
    dbName: env.MONGODB_DB || "termul",
    maxChars: 500, maxCommentChars: 300, maxVideoMb: 50, maxImageMb: 8,
    google: {
      clientId: env.GOOGLE_CLIENT_ID || "", clientSecret: env.GOOGLE_CLIENT_SECRET || "",
      authUrl: env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token",
    },
    otp: {
      provider: otpProvider,
      fonnteToken: env.FONNTE_TOKEN || "",
      twilio: { sid: env.TWILIO_ACCOUNT_SID || "", token: env.TWILIO_AUTH_TOKEN || "", verifySid: env.TWILIO_VERIFY_SID || "" },
    },
    // Undian ala arisan: aktif saat jumlah anggota mencapai target; hadiah per peringkat (rupiah)
    raffle: {
      target: Math.max(1, Number(env.RAFFLE_TARGET) || 1000),
      prizes: (env.RAFFLE_PRIZES || "200000,100000").split(",").map((x) => Math.round(Number(x))).filter((x) => x > 0),
    },
    // Pemilik Termul: nomor WA yang selalu admin dan tidak bisa diturunkan perannya
    owners: (env.OWNER_PHONES || "").split(",").map(normPhone).filter(Boolean),
    // Alamat utama situs (mis. https://ternakmulyono.my.id). Bila diisi, halaman di member.* dialihkan ke sini.
    canonicalUrl: (env.CANONICAL_URL || "").replace(/\/+$/, ""),
    // Vercel (atau CDN lain) di depan server: header rahasia membuktikan permintaan datang lewat proxy itu
    originSecret: env.ORIGIN_SECRET || "",
    // alamat utama (CANONICAL_URL) otomatis ikut dikenali, tidak perlu ditulis lagi di EXTRA_PUBLIC_URLS
    extraOrigins: [...new Set([...(env.EXTRA_PUBLIC_URLS || "").split(","), env.CANONICAL_URL || ""]
      .map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean))],
    // Login Google lewat Firebase Authentication (konfigurasi web Firebase, bukan rahasia)
    firebase: {
      apiKey: env.FIREBASE_API_KEY || "", authDomain: env.FIREBASE_AUTH_DOMAIN || "",
      projectId: env.FIREBASE_PROJECT_ID || "", appId: env.FIREBASE_APP_ID || "",
      certUrl: env.FIREBASE_CERT_URL || "",
    },
    vapid: { publicKey: env.VAPID_PUBLIC_KEY || "", privateKey: env.VAPID_PRIVATE_KEY || "", subject: env.VAPID_SUBJECT || "mailto:admin@example.com" },
  };
  cfg.google.enabled = Boolean(cfg.google.clientId && cfg.google.clientSecret);
  cfg.firebase.enabled = Boolean(cfg.firebase.apiKey && cfg.firebase.projectId);
  if (cfg.firebase.enabled && !cfg.firebase.authDomain) cfg.firebase.authDomain = `${cfg.firebase.projectId}.firebaseapp.com`;
  cfg.otp.enabled = { console: !production, fonnte: Boolean(cfg.otp.fonnteToken), twilio: Boolean(cfg.otp.twilio.sid && cfg.otp.twilio.token && cfg.otp.twilio.verifySid) }[otpProvider] || false;
  cfg.push = Boolean(cfg.vapid.publicKey && cfg.vapid.privateKey);
  return cfg;
}

export function configProblems(cfg) {
  const out = [];
  if (cfg.production && cfg.otp.provider === "console") out.push("OTP_PROVIDER=console tidak berlaku di produksi: login WhatsApp dimatikan sampai Fonnte/Twilio diisi.");
  else if (cfg.otp.provider && !cfg.otp.enabled) out.push(["fonnte", "twilio"].includes(cfg.otp.provider)
    ? `OTP_PROVIDER=${cfg.otp.provider} belum lengkap (token/kredensial kosong): login WhatsApp dimatikan.`
    : "OTP_PROVIDER harus berisi fonnte atau twilio (token disimpan di FONNTE_TOKEN): login WhatsApp dimatikan.");
  else if (!cfg.otp.provider) out.push("OTP_PROVIDER kosong: login WhatsApp dimatikan.");
  if (!cfg.google.enabled && !cfg.firebase.enabled) out.push("FIREBASE_API_KEY/FIREBASE_PROJECT_ID (atau GOOGLE_CLIENT_ID/SECRET) kosong: login Google dimatikan.");
  if (!cfg.push) out.push("VAPID_* kosong: notifikasi push browser dimatikan.");
  if (cfg.production && !cfg.secureCookies) out.push("PUBLIC_URL sebaiknya https di produksi.");
  return out;
}
