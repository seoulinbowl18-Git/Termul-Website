import { ObjectId } from "mongodb";
import crypto from "node:crypto";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

/** String id dari URL/body -> ObjectId, atau 404 kalau formatnya salah. */
export function oid(v, what = "Data") {
  if (typeof v === "string" && ObjectId.isValid(v) && String(new ObjectId(v)) === v) return new ObjectId(v);
  throw new HttpError(404, `${what} tidak ditemukan.`);
}
export const sid = (v) => (v == null ? null : String(v));

/** Teks dari klien: wajib string, dirapikan, dibatasi panjangnya. */
export function text(v, { max, min = 0, field = "Teks", oneLine = false } = {}) {
  if (v == null) v = "";
  if (typeof v !== "string") fail(400, `${field} tidak valid.`);
  let s = v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (oneLine) s = s.replace(/\s+/g, " ");
  if (s.length < min) fail(400, min <= 1 ? `${field} tidak boleh kosong.` : `${field} minimal ${min} huruf.`);
  if (s.length > max) fail(400, `${field} maksimal ${max} huruf.`);
  return s;
}

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Pembatas laju sederhana di memori (cukup untuk satu instance server). */
export function rateLimiter() {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.every((t) => now - t > 3600e3)) hits.delete(k); }, 600e3).unref();
  function allow(key, max, windowMs) {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) { hits.set(key, list); return false; }
    list.push(now); hits.set(key, list);
    return true;
  }
  allow.reset = () => hits.clear(); // dipakai tes
  return allow;
}

export const REASONS = ["hoaks", "sara", "serangan", "data_pribadi", "spam", "tidak_pantas"];

/** Pembatasan yang masih berlaku (bisukan yang sudah lewat = tidak ada). */
export function effRestriction(r, now = new Date()) {
  if (!r) return null;
  if (r.status === "dibisukan" && (!r.until || r.until <= now)) return null;
  return { status: r.status, until: r.until || null, reason: r.reason };
}
const fmtDate = (d) => new Date(d).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
export function restrictionMsg(r, action) {
  if (r.status === "diblokir") return `Akunmu diblokir moderator, jadi kamu tidak bisa ${action}.`;
  return `Akunmu dibisukan sampai ${fmtDate(r.until)}, jadi kamu belum bisa ${action}.`;
}
