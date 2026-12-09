// Pengirim kode OTP WhatsApp. Kode tidak pernah disimpan mentah (hanya hash), kecuali di Twilio Verify yang menyimpannya sendiri.
import crypto from "node:crypto";
import { sha256, safeEqual, fail } from "./util.js";

const CODE_TTL = 5 * 60e3;

export function makeOtp(s, cfg, { fetchFn = fetch, log = console } = {}) {
  const p = cfg.otp;

  async function deliver(phone, code) {
    const message = `Kode masuk Termul: ${code}\nBerlaku 5 menit. Jangan berikan kode ini ke siapa pun, termasuk yang mengaku admin.`;
    if (p.provider === "console") { log.info(`[OTP] ${phone}: ${code}`); return; }
    if (p.provider === "fonnte") {
      const r = await fetchFn("https://api.fonnte.com/send", {
        method: "POST", headers: { Authorization: p.fonnteToken },
        body: new URLSearchParams({ target: phone, message, countryCode: "62" }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.status === false) { log.error("fonnte:", r.status, j.reason || j.detail); fail(502, "Kode belum bisa dikirim ke WhatsApp. Coba lagi sebentar."); }
    }
  }

  const twilioAuth = () => "Basic " + Buffer.from(`${p.twilio.sid}:${p.twilio.token}`).toString("base64");
  const twilioUrl = (path) => `https://verify.twilio.com/v2/Services/${p.twilio.verifySid}/${path}`;

  return {
    async send(phone) {
      if (!p.enabled) fail(503, "Login WhatsApp belum diaktifkan di server.");
      const now = Date.now();
      const doc = await s.otps.findOne({ _id: phone });
      const sends = (doc?.sends || []).filter((t) => now - t < 3600e3);
      if (sends.length && now - sends[sends.length - 1] < 60e3) fail(429, "Tunggu satu menit sebelum minta kode baru.");
      if (sends.length >= 5) fail(429, "Terlalu sering meminta kode. Coba lagi dalam satu jam.");

      let code = null;
      if (p.provider === "twilio") {
        const r = await fetchFn(twilioUrl("Verifications"), { method: "POST", headers: { Authorization: twilioAuth() }, body: new URLSearchParams({ To: "+" + phone, Channel: "whatsapp", Locale: "id" }) });
        if (!r.ok) { log.error("twilio:", r.status, await r.text().catch(() => "")); fail(502, "Kode belum bisa dikirim ke WhatsApp. Coba lagi sebentar."); }
      } else {
        code = String(crypto.randomInt(100000, 1000000));
        await deliver(phone, code);
      }
      await s.otps.updateOne({ _id: phone }, {
        $set: { code_hash: code ? sha256(`${phone}:${code}`) : null, attempts: 0, code_expires: new Date(now + CODE_TTL), sends: [...sends, now], expires_at: new Date(now + 3600e3) },
      }, { upsert: true });
      return p.provider === "console" ? { dev_code: code } : {};
    },

    async verify(phone, code) {
      if (!p.enabled) fail(503, "Login WhatsApp belum diaktifkan di server.");
      if (!/^\d{6}$/.test(code || "")) fail(400, "Kode terdiri dari 6 angka.");
      const doc = await s.otps.findOne({ _id: phone });
      if (!doc || !doc.code_expires || doc.code_expires < new Date()) fail(400, "Kode sudah kedaluwarsa. Minta kode baru.");
      if (doc.attempts >= 5) fail(429, "Terlalu banyak percobaan. Minta kode baru.");
      await s.otps.updateOne({ _id: phone }, { $inc: { attempts: 1 } });
      let ok;
      if (p.provider === "twilio") {
        const r = await fetchFn(twilioUrl("VerificationCheck"), { method: "POST", headers: { Authorization: twilioAuth() }, body: new URLSearchParams({ To: "+" + phone, Code: code }) });
        ok = r.ok && (await r.json().catch(() => ({}))).status === "approved";
      } else ok = doc.code_hash && safeEqual(doc.code_hash, sha256(`${phone}:${code}`));
      if (!ok) fail(400, "Kode tidak cocok. Periksa lagi pesan WhatsApp-mu.");
      await s.otps.updateOne({ _id: phone }, { $set: { code_hash: null, code_expires: null } });
    },
  };
}

/** "0812…", "812…", "62812…", "+62 812-…" -> "62812…" atau null */
export function normPhone(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.startsWith("62")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return /^8\d{7,12}$/.test(d) ? "62" + d : null;
}
