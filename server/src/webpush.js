// Web Push minimal (RFC 8291 aes128gcm + VAPID RFC 8292), hanya memakai WebCrypto.
// Jalan di Node 20+ (dan browser). Tanpa dependensi.

const te = new TextEncoder();
const subtle = globalThis.crypto.subtle;

export function b64uToBytes(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export function bytesToB64u(bytes) {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
async function hkdf(salt, ikm, info, length) {
  const key = await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** Enkripsi payload untuk satu langganan (Content-Encoding: aes128gcm). */
export async function encryptPayload({ p256dh, auth }, plaintext) {
  const uaPublic = b64uToBytes(p256dh);
  const authSecret = b64uToBytes(auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("p256dh tidak valid");
  if (authSecret.length !== 16) throw new Error("auth tidak valid");

  const local = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await subtle.exportKey("raw", local.publicKey));
  const uaKey = await subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256));

  const ikm = await hkdf(authSecret, ecdhSecret, concat(te.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);

  const record = concat(typeof plaintext === "string" ? te.encode(plaintext) : plaintext, new Uint8Array([2])); // 0x02 = rekaman terakhir
  const aes = await subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, record));

  const rs = 4096;
  const header = concat(salt, new Uint8Array([rs >>> 24, (rs >>> 16) & 255, (rs >>> 8) & 255, rs & 255]), new Uint8Array([asPublic.length]), asPublic);
  if (record.length + 16 > rs - header.length) throw new Error("payload terlalu besar");
  return concat(header, cipher);
}

/** Header Authorization VAPID untuk endpoint tertentu. */
export async function vapidAuth(endpoint, { publicKey, privateKey, subject }, ttlSec = 12 * 3600) {
  const pub = b64uToBytes(publicKey);
  if (pub.length !== 65) throw new Error("VAPID_PUBLIC_KEY tidak valid");
  const jwk = { kty: "EC", crv: "P-256", d: privateKey, x: bytesToB64u(pub.slice(1, 33)), y: bytesToB64u(pub.slice(33, 65)), ext: true };
  const key = await subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const enc = (o) => bytesToB64u(te.encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + ttlSec, sub: subject })}`;
  const sig = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(unsigned)); // r||s 64 byte = format JOSE
  return `vapid t=${unsigned}.${bytesToB64u(sig)}, k=${publicKey}`;
}

/** Kirim satu push. Mengembalikan status HTTP dari layanan push (201 = diterima, 404/410 = langganan sudah mati). */
export async function sendPush(sub, payload, vapid, { ttl = 86400, urgency = "normal", topic, fetchFn = fetch } = {}) {
  const body = await encryptPayload(sub, typeof payload === "string" ? payload : JSON.stringify(payload));
  const headers = {
    Authorization: await vapidAuth(sub.endpoint, vapid),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(ttl),
    Urgency: urgency,
  };
  if (topic) headers.Topic = topic; // maks 32 karakter base64url: push lama dengan topik sama diganti
  const res = await fetchFn(sub.endpoint, { method: "POST", headers, body });
  return { status: res.status, text: res.ok ? "" : await res.text().catch(() => "") };
}
