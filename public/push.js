/* Termul — notifikasi push browser (sisi halaman).
   Produksi: langganan Web Push disimpan di MongoDB lewat server Termul, yang juga mengirim push-nya.
   Demo: tanpa server push; notifikasi ditampilkan dari tab ini saat tab sedang tidak dilihat. */
import { CFG, IS_LIVE } from "./core.js";

const ICON = "icons/icon-192.png";
const BADGE = "icons/badge-96.png";
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let regP = null;

export function registerSW() {
  if (regP) return regP;
  if (!("serviceWorker" in navigator) || !isSecureContext) return (regP = Promise.resolve(null));
  regP = navigator.serviceWorker.register("sw.js").catch((err) => { console.warn("Service worker gagal dipasang:", err); return null; });
  return regP;
}
async function ready() { return (await registerSW()) ? navigator.serviceWorker.ready : null; }

/** Kenapa push tidak bisa dipakai di sini, atau "ok". */
export function pushSupport() {
  if (IS_LIVE && !CFG.VAPID_PUBLIC_KEY) return "off-config";
  if (isIOS && !isStandalone()) return "ios-install";
  if (!isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || !("Notification" in window) || (IS_LIVE && !("PushManager" in window))) return "unsupported";
  return "ok";
}

/** "on" | "off" | "denied" | salah satu nilai pushSupport() selain "ok" */
export async function pushStatus(api) {
  const s = pushSupport(); if (s !== "ok") return s;
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  try {
    if (!IS_LIVE) return (await api.hasPushSubscription()) ? "on" : "off";
    const sub = await (await ready())?.pushManager.getSubscription();
    return sub && (await api.hasPushSubscription(sub.endpoint)) ? "on" : "off";
  } catch { return "off"; }
}

const b64uToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const sameKey = (buf, bytes) => { if (!buf) return false; const a = new Uint8Array(buf); return a.length === bytes.length && a.every((v, i) => v === bytes[i]); };

/** Harus dipanggil dari klik pengguna (browser menolak permintaan izin tanpa interaksi). */
export async function enablePush(api) {
  const perm = await Notification.requestPermission();
  if (perm === "denied") return "denied";
  if (perm !== "granted") return "off";
  if (IS_LIVE) {
    const reg = await ready();
    if (!reg) throw new Error("Browser ini tidak bisa memasang service worker.");
    const key = b64uToBytes(CFG.VAPID_PUBLIC_KEY);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options?.applicationServerKey, key)) { await sub.unsubscribe(); sub = null; } // kunci VAPID diganti admin
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await api.savePushSubscription(sub);
  } else {
    await registerSW();
    await api.savePushSubscription();
  }
  return "on";
}

/** Matikan push di perangkat ini (juga dipanggil saat keluar, supaya akun berikutnya tidak menerima kabar akun ini). */
export async function disablePush(api) {
  if (!IS_LIVE) return api.deletePushSubscription();
  const sub = await (await ready())?.pushManager.getSubscription().catch(() => null);
  if (!sub) return;
  await api.deletePushSubscription(sub.endpoint).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/** Tampilkan notifikasi dari tab ini (tes, dan mode demo). */
export async function showLocal(n) {
  if (!("Notification" in window) || Notification.permission !== "granted") return false;
  const reg = await ready(); if (!reg) return false;
  const t = pushText(n);
  await reg.showNotification(t.title, { body: t.body, icon: ICON, badge: BADGE, lang: "id", tag: t.tag, renotify: true, data: { url: t.url } });
  return true;
}

// Sama dengan server/src/pushtext.js (versi server). Ubah keduanya bersamaan.
const REASON = {
  hoaks: "Hoaks atau informasi palsu", sara: "SARA atau ujaran kebencian", serangan: "Serangan pribadi atau perundungan",
  data_pribadi: "Menyebar data pribadi", spam: "Spam atau penipuan", tidak_pantas: "Kekerasan atau konten tidak pantas",
};
const cut = (s = "", n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const shortDate = (iso) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", timeZone: "Asia/Jakarta" });
export function pushText(n) {
  const d = n.data || {};
  const inbox = "./?notif=1";
  switch (n.type) {
    case "tes":
      return { title: "Notifikasi Termul sudah menyala", body: "Begini tampilannya saat ada yang mengomentari kirimanmu.", url: inbox, tag: "tes" };
    case "komentar":
      return { title: cut(`${d.actor_name || "Anggota"} mengomentari kirimanmu`, 80), body: cut(d.snippet || ""), url: d.post_id ? `./?post=${encodeURIComponent(d.post_id)}` : inbox, tag: `komentar-${d.post_id || n.id}` };
    case "konten_dihapus":
      return { title: `${d.target_type === "comment" ? "Komentarmu" : "Kirimanmu"} dihapus moderator`, body: `${d.reason ? `Alasan: ${REASON[d.reason] || d.reason}. ` : ""}Buka Termul untuk detailnya.`, url: inbox, tag: `n-${n.id}` };
    case "akun_dibatasi":
      return { title: d.status === "diblokir" ? "Akunmu diblokir moderator" : `Akunmu dibisukan sampai ${shortDate(d.until)}`, body: "Buka Termul untuk melihat alasannya.", url: inbox, tag: "akun" };
    case "akun_dipulihkan":
      return { title: "Akunmu sudah dipulihkan", body: "Kamu bisa posting dan berkomentar lagi.", url: inbox, tag: "akun" };
    default:
      return { title: "Termul", body: "Ada kabar baru untukmu.", url: inbox, tag: `n-${n.id}` };
  }
}
