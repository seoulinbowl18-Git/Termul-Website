// Verifikasi ID token Firebase Authentication tanpa firebase-admin.
// Aturannya mengikuti dokumentasi Firebase "Verify ID tokens using a third-party JWT library":
// alg RS256, kid ada di sertifikat Google, aud = project ID, iss = securetoken, exp/iat/auth_time masuk akal, sub tidak kosong.
import crypto from "node:crypto";

export const FIREBASE_CERTS = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

export function makeFirebaseVerifier(projectId, { fetchFn = fetch, certUrl = FIREBASE_CERTS } = {}) {
  let cache = { keys: null, until: 0 };
  async function keys(force = false) {
    if (!force && cache.keys && Date.now() < cache.until) return cache.keys;
    const r = await fetchFn(certUrl);
    if (!r.ok) throw new Error("sertifikat Firebase tidak bisa diambil: " + r.status);
    const json = await r.json();
    const maxAge = Number(/max-age=(\d+)/.exec(r.headers?.get?.("cache-control") || "")?.[1] || 3600);
    cache = { keys: json, until: Date.now() + Math.min(maxAge, 6 * 3600) * 1000 };
    return json;
  }

  return async function verify(token) {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) throw new Error("format token salah");
    const [h, p, sig] = parts;
    const header = JSON.parse(Buffer.from(h, "base64url").toString());
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    if (header.alg !== "RS256" || !header.kid) throw new Error("algoritma token salah");
    let pem = (await keys())[header.kid];
    if (!pem) pem = (await keys(true))[header.kid]; // Google memutar kunci: ambil ulang sekali
    if (!pem) throw new Error("kunci token tidak dikenal");
    const ok = crypto.verify("RSA-SHA256", Buffer.from(`${h}.${p}`), crypto.createPublicKey(pem), Buffer.from(sig, "base64url"));
    if (!ok) throw new Error("tanda tangan token salah");
    const now = Math.floor(Date.now() / 1000), skew = 300;
    if (claims.aud !== projectId) throw new Error("token untuk project lain");
    if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new Error("penerbit token salah");
    if (!(claims.exp > now - skew)) throw new Error("token kedaluwarsa");
    if (!(claims.iat <= now + skew)) throw new Error("token dari masa depan");
    if (claims.auth_time && !(claims.auth_time <= now + skew)) throw new Error("waktu masuk tidak masuk akal");
    if (!claims.sub || typeof claims.sub !== "string") throw new Error("token tanpa pengguna");
    return claims;
  };
}
