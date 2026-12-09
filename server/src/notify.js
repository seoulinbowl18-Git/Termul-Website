import { sendPush } from "./webpush.js";
import { pushText } from "./pushtext.js";

/** Buat notifikasi (hanya dari server) lalu kirim push ke perangkat penerima. */
export function makeNotifier(s, cfg, { fetchFn = fetch, log = console } = {}) {
  async function push(n) {
    if (!cfg.push) return { sent: 0 };
    const subs = await s.pushSubs.find({ user_id: n.user_id }).toArray();
    if (!subs.length) return { sent: 0 };
    const msg = pushText({ ...n, id: String(n._id), data: n.data });
    const urgency = n.type === "komentar" ? "normal" : "high";
    const results = await Promise.allSettled(subs.map((x) => sendPush({ endpoint: x._id, p256dh: x.p256dh, auth: x.auth }, msg, cfg.vapid, { urgency, fetchFn })));
    const gone = [], ok = [];
    results.forEach((r, i) => {
      if (r.status === "fulfilled" && r.value.status >= 200 && r.value.status < 300) ok.push(subs[i]._id);
      else if (r.status === "fulfilled" && (r.value.status === 404 || r.value.status === 410)) gone.push(subs[i]._id);
      else log.error("push gagal:", r.status === "fulfilled" ? `${r.value.status} ${r.value.text}` : r.reason?.message);
    });
    if (gone.length) await s.pushSubs.deleteMany({ _id: { $in: gone } });
    if (ok.length) await s.pushSubs.updateMany({ _id: { $in: ok } }, { $set: { last_used_at: new Date() } });
    return { sent: ok.length, removed: gone.length };
  }

  return async function notify(userId, type, data, actorId) {
    if (actorId) {
      if (actorId.equals(userId)) return null;
      // penerima menyembunyikan akun pelaku: jangan kabari
      if (await s.hides.findOne({ user_id: userId, hidden_id: actorId })) return null;
    }
    const n = { user_id: userId, type, data, read_at: null, created_at: new Date() };
    const { insertedId } = await s.notifications.insertOne(n);
    n._id = insertedId;
    n.pushed = push(n).catch((e) => log.error("push:", e.message));
    return n;
  };
}
