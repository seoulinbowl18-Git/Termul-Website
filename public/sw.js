/* Termul service worker: aplikasi yang bisa dipasang (PWA), halaman offline, dan notifikasi push.
   Halaman, kode (HTML/JS/CSS), dan data /api selalu diambil dari jaringan supaya tidak pernah basi.
   Yang disimpan hanya halaman offline, ikon, gambar statis, dan huruf. */
const CACHE = "termul-v2";
// Ganti nomor CACHE setiap kali gambar di icons/ atau images/ diganti.
const SHELL = ["offline.html", "icons/mark.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/badge-96.png"];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // satu file gagal tidak boleh menggagalkan pemasangan
    await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: "reload" })).catch(() => {})));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith("termul-") && k !== CACHE).map((k) => caches.delete(k)));
  await self.clients.claim();
})()));

const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

async function cacheFirst(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") c.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (FONT_HOSTS.includes(url.hostname)) return e.respondWith(cacheFirst(req));
  if (url.origin !== location.origin) return;
  const path = url.pathname;
  // data, foto/video, dan konfigurasi server selalu langsung ke jaringan
  if (path.startsWith("/api/") || path.endsWith("/config.js") || path.endsWith("/healthz")) return;
  if (req.mode === "navigate") {
    // situs butuh server untuk berjalan, jadi saat sinyal hilang tampilkan halaman offline
    return e.respondWith(fetch(req).catch(async () => (await caches.match("offline.html")) || Response.error()));
  }
  if (/\.(png|jpe?g|webp|svg|ico|woff2?)$/.test(path)) return e.respondWith(cacheFirst(req));
});

const ICON = "icons/icon-192.png";
const BADGE = "icons/badge-96.png";

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || "Termul", {
      body: d.body || "", icon: ICON, badge: BADGE, lang: "id",
      tag: d.tag || undefined, renotify: Boolean(d.tag),
      data: { url: d.url || "./?notif=1" },
    });
    // tab Termul yang sedang terbuka langsung memperbarui lonceng
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    tabs.forEach((c) => c.postMessage({ type: "termul:notif" }));
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil((async () => {
    const scope = new URL(self.registration.scope).pathname;
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const tab = tabs.find((c) => { const p = new URL(c.url).pathname; return p === scope || p === scope + "index.html"; });
    if (tab) { await tab.focus(); tab.postMessage({ type: "termul:open", url }); return; }
    await self.clients.openWindow(url);
  })());
});
