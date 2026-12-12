import { oid, text, fail, sid } from "./util.js";
import { isMod, meOut } from "./model.js";

export default function socialRoutes(r, { s }) {
  const need = (req) => { if (!req.user) fail(401, "Masuk dulu untuk melanjutkan."); return req.user; };

  /* ---------- profil ---------- */
  r.get("/members/:id", async (req, res) => {
    const id = oid(req.params.id, "Anggota");
    const u = await s.users.findOne({ _id: id });
    if (!u) fail(404, "Anggota tidak ditemukan.");
    const self = req.user?._id.equals(id);
    const banned = await s.restrictions.findOne({ _id: id, status: "diblokir" });
    // akun diblokir tampil "tidak tersedia" (alasannya privat), kecuali untuk pemilik & moderator
    if (banned && !self && !isMod(req.user)) return res.json({ id: sid(id), name: u.name || "Anggota", unavailable: true });
    const [agg] = await s.posts.aggregate([{ $match: { user_id: id, hidden: false } }, { $group: { _id: null, n: { $sum: 1 }, likes: { $sum: "$like_count" } } }]).toArray();
    res.json({
      id: sid(id), name: u.name || "", city: u.city || "", bio: u.bio || "", avatar_url: u.avatar_url || null, avatar_custom: Boolean(u.avatar_media),
      role: u.role || "anggota", created_at: u.created_at, unavailable: false,
      post_count: agg?.n || 0, like_total: agg?.likes || 0,
      comment_count: await s.comments.countDocuments({ user_id: id, hidden: false }),
    });
  });

  r.patch("/me", async (req, res) => {
    const u = need(req);
    const set = {
      name: text(req.body?.name, { max: 40, min: 2, field: "Nama", oneLine: true }),
      city: text(req.body?.city, { max: 40, field: "Kota", oneLine: true }),
    };
    if (req.body?.bio !== undefined) set.bio = text(req.body.bio, { max: 160, field: "Perkenalan", oneLine: true });
    await s.users.updateOne({ _id: u._id }, { $set: set });
    res.json({ user: meOut({ ...u, ...set }) });
  });

  /* ---------- sembunyikan akun (pilihan pribadi) ---------- */
  r.get("/hides", async (req, res) => {
    if (!req.user) return res.json([]);
    const list = await s.hides.find({ user_id: req.user._id }).sort({ created_at: -1 }).toArray();
    const users = new Map((await s.users.find({ _id: { $in: list.map((h) => h.hidden_id) } }, { projection: { name: 1, city: 1, avatar_url: 1 } }).toArray()).map((u) => [String(u._id), u]));
    res.json(list.map((h) => { const u = users.get(String(h.hidden_id)); return { id: sid(h.hidden_id), name: u?.name || "Anggota", city: u?.city || "", avatar_url: u?.avatar_url || null, at: h.created_at }; }));
  });
  r.post("/hides", async (req, res) => {
    const me = need(req);
    const id = oid(String(req.body?.id), "Akun");
    if (id.equals(me._id)) fail(400, "Kamu tidak bisa menyembunyikan akunmu sendiri.");
    if (!(await s.users.findOne({ _id: id }, { projection: { _id: 1 } }))) fail(404, "Akun tidak ditemukan.");
    if ((await s.hides.countDocuments({ user_id: me._id })) >= 500) fail(400, "Batas 500 akun tersembunyi tercapai. Tampilkan lagi beberapa akun dulu.");
    await s.hides.updateOne({ user_id: me._id, hidden_id: id }, { $setOnInsert: { created_at: new Date() } }, { upsert: true });
    res.status(204).end();
  });
  r.delete("/hides/:id", async (req, res) => {
    const me = need(req);
    await s.hides.deleteOne({ user_id: me._id, hidden_id: oid(req.params.id, "Akun") });
    res.status(204).end();
  });

  /* ---------- notifikasi ---------- */
  r.get("/notifications", async (req, res) => {
    if (!req.user) return res.json([]);
    const list = await s.notifications.find({ user_id: req.user._id }).sort({ created_at: -1 }).limit(50).toArray();
    res.json(list.map((n) => ({ id: sid(n._id), type: n.type, data: n.data, read_at: n.read_at, created_at: n.created_at })));
  });
  r.post("/notifications/read", async (req, res) => {
    const me = need(req);
    await s.notifications.updateMany({ user_id: me._id, read_at: null }, { $set: { read_at: new Date() } });
    res.status(204).end();
  });

  /* ---------- langganan push per perangkat ---------- */
  r.get("/push", async (req, res) => {
    if (!req.user || !req.query.endpoint) return res.json({ saved: false });
    res.json({ saved: Boolean(await s.pushSubs.findOne({ _id: String(req.query.endpoint), user_id: req.user._id }, { projection: { _id: 1 } })) });
  });
  r.post("/push", async (req, res) => {
    const me = need(req);
    const { endpoint, keys } = req.body || {};
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://") || endpoint.length > 1000) fail(400, "Langganan push tidak valid.");
    if (typeof keys?.p256dh !== "string" || !/^[\w-]{80,100}=*$/.test(keys.p256dh) || typeof keys?.auth !== "string" || !/^[\w-]{16,32}=*$/.test(keys.auth)) fail(400, "Langganan push tidak valid.");
    // perangkat yang sama dipakai akun lain: langganan pindah ke akun yang sedang masuk
    await s.pushSubs.updateOne({ _id: endpoint }, { $set: { user_id: me._id, p256dh: keys.p256dh, auth: keys.auth, user_agent: String(req.get("user-agent") || "").slice(0, 200), created_at: new Date() } }, { upsert: true });
    const keep = (await s.pushSubs.find({ user_id: me._id }, { projection: { _id: 1 } }).sort({ created_at: -1 }).limit(10).toArray()).map((x) => x._id);
    await s.pushSubs.deleteMany({ user_id: me._id, _id: { $nin: keep } }); // maksimal 10 perangkat
    res.status(204).end();
  });
  r.delete("/push", async (req, res) => {
    const me = need(req);
    await s.pushSubs.deleteOne({ _id: String(req.body?.endpoint || ""), user_id: me._id });
    res.status(204).end();
  });
}
