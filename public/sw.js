/* Termul service worker: hanya untuk notifikasi push (tidak menyimpan cache halaman). */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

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
