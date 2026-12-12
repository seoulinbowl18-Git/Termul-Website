import { oid, text, fail, sid, effRestriction } from "./util.js";
import { isMod, setHidden } from "./model.js";

export default function modRoutes(r, { s, notify }) {
  r.use("/mod", (req, _res, next) => {
    if (!req.user) fail(401, "Masuk dulu untuk membuka panel moderator.");
    if (!isMod(req.user)) fail(403, "Hanya moderator yang bisa membuka panel ini.");
    next();
  });

  r.get("/mod/queue", async (req, res) => {
    const groups = await s.reports.aggregate([
      { $match: { status: "baru" } },
      { $sort: { created_at: 1 } },
      { $group: { _id: { t: "$target_type", i: "$target_id" }, n: { $sum: 1 }, first: { $min: "$created_at" }, reasons: { $push: "$reason" }, notes: { $push: "$note" } } },
    ]).toArray();
    const ids = (t) => groups.filter((g) => g._id.t === t).map((g) => g._id.i);
    const [posts, comments] = await Promise.all([s.posts.find({ _id: { $in: ids("post") } }).toArray(), s.comments.find({ _id: { $in: ids("comment") } }).toArray()]);
    const byId = new Map([...posts, ...comments].map((x) => [String(x._id), x]));
    const authorIds = [...posts, ...comments].map((x) => x.user_id);
    const [users, restr, removals] = await Promise.all([
      s.users.find({ _id: { $in: authorIds } }, { projection: { name: 1, city: 1 } }).toArray(),
      s.restrictions.find({ _id: { $in: authorIds } }).toArray(),
      s.modActions.aggregate([{ $match: { author_id: { $in: authorIds }, decision: "hapus" } }, { $group: { _id: "$author_id", n: { $sum: 1 } } }]).toArray(),
    ]);
    const U = new Map(users.map((u) => [String(u._id), u])), R = new Map(restr.map((x) => [String(x._id), x])), N = new Map(removals.map((x) => [String(x._id), x.n]));
    const items = groups.filter((g) => byId.has(String(g._id.i))).map((g) => {
      const x = byId.get(String(g._id.i)), au = U.get(String(x.user_id));
      const reasons = {}; g.reasons.forEach((k) => { reasons[k] = (reasons[k] || 0) + 1; });
      return {
        type: g._id.t, id: sid(x._id), post_id: sid(g._id.t === "post" ? x._id : x.post_id),
        body: x.body || "", media_url: x.media_id ? `/api/media/${x.media_id}` : null, media_type: x.media_type || null,
        author_id: sid(x.user_id), author: { name: au?.name || "Anggota", city: au?.city || "" },
        author_restriction: effRestriction(R.get(String(x.user_id))),
        hidden: Boolean(x.hidden), created_at: x.created_at, report_count: g.n, reasons,
        notes: g.notes.map((n) => (n || "").trim()).filter(Boolean), first_report: g.first, prior_removals: N.get(String(x.user_id)) || 0,
      };
    });
    items.sort((a, b) => (b.hidden - a.hidden) || (b.report_count - a.report_count) || (a.first_report - b.first_report));
    res.json(items);
  });

  r.post("/mod/decide", async (req, res) => {
    const { type, decision } = req.body || {};
    if (type !== "post" && type !== "comment") fail(400, "Jenis konten tidak dikenal.");
    if (decision !== "hapus" && decision !== "tolak") fail(400, "Keputusan tidak dikenal.");
    const id = oid(String(req.body?.id), "Konten");
    const note = text(req.body?.note, { max: 500, field: "Catatan" }) || null;
    const open = await s.reports.find({ target_type: type, target_id: id, status: "baru" }).toArray();
    const count = {}; open.forEach((x) => { count[x.reason] = (count[x.reason] || 0) + 1; });
    const topReason = Object.entries(count).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null;
    const before = await setHidden(s, type, id, decision === "hapus");
    if (!before) fail(404, "Konten sudah tidak ada.");
    await s.reports.updateMany({ target_type: type, target_id: id, status: "baru" }, { $set: { status: decision === "hapus" ? "dihapus" : "ditolak" } });
    await s.modActions.insertOne({ moderator_id: req.user._id, target_type: type, target_id: id, author_id: before.user_id, decision, note, report_count: open.length, snapshot: (before.body || "").slice(0, 280), created_at: new Date() });
    if (decision === "hapus") {
      await notify(before.user_id, "konten_dihapus", { target_type: type, post_id: sid(type === "post" ? id : before.post_id), reason: topReason, note, snippet: (before.body || "").slice(0, 120) });
    }
    res.status(204).end();
  });

  r.get("/mod/history", async (req, res) => {
    const list = await s.modActions.find({}).sort({ created_at: -1 }).limit(100).toArray();
    const U = new Map((await s.users.find({ _id: { $in: list.flatMap((a) => [a.author_id, a.moderator_id]).filter(Boolean) } }, { projection: { name: 1 } }).toArray()).map((u) => [String(u._id), u.name]));
    res.json(list.map((a) => ({
      id: sid(a._id), type: a.target_type, target_id: sid(a.target_id), author_name: U.get(String(a.author_id)) || null,
      decision: a.decision, note: a.note, report_count: a.report_count || 0, snapshot: a.snapshot || null,
      moderator_name: U.get(String(a.moderator_id)) || null, created_at: a.created_at,
    })));
  });

  // hapus foto profil yang tidak pantas
  r.post("/mod/avatar-reset", async (req, res) => {
    const target = oid(String(req.body?.user), "Akun");
    const u = await s.users.findOne({ _id: target });
    if (!u) fail(404, "Akun tidak ditemukan.");
    if (!u.avatar_media) fail(400, "Akun ini tidak memakai foto profil unggahan.");
    await s.media.delete(u.avatar_media).catch(() => {});
    await s.users.updateOne({ _id: target }, { $set: { avatar_media: null, avatar_url: null } });
    await s.modActions.insertOne({
      moderator_id: req.user._id, target_type: "account", target_id: target, author_id: target,
      decision: "hapus_foto", note: null, report_count: 0, snapshot: null, created_at: new Date(),
    });
    res.status(204).end();
  });

  r.post("/mod/restrict", async (req, res) => {
    const { status } = req.body || {};
    const target = oid(String(req.body?.user), "Akun");
    if (target.equals(req.user._id)) fail(400, "Kamu tidak bisa membatasi akunmu sendiri.");
    const u = await s.users.findOne({ _id: target });
    if (!u) fail(404, "Akun tidak ditemukan.");
    if (u.role === "moderator" || u.role === "admin") fail(400, "Akun moderator atau admin tidak bisa dibatasi dari panel. Turunkan perannya dulu lewat panel admin.");
    const reason = text(req.body?.reason, { max: 500, field: "Alasan" }) || null;
    let until = null, days = null;
    if (status === "aktif") {
      const { deletedCount } = await s.restrictions.deleteOne({ _id: target });
      if (!deletedCount) fail(400, "Akun ini tidak sedang dibatasi.");
    } else if (status === "dibisukan" || status === "diblokir") {
      if (!reason || reason.length < 3) fail(400, "Tulis alasan pembatasan. Alasan ini dikirim ke pemilik akun.");
      if (status === "dibisukan") {
        days = Number(req.body?.days);
        if (!Number.isInteger(days) || days < 1 || days > 90) fail(400, "Lama bisukan harus 1 sampai 90 hari.");
        until = new Date(Date.now() + days * 864e5);
      }
      await s.restrictions.updateOne({ _id: target }, { $set: { status, until, reason, restricted_by: req.user._id, created_at: new Date() } }, { upsert: true });
    } else fail(400, "Status tidak dikenal.");
    await s.modActions.insertOne({
      moderator_id: req.user._id, target_type: "account", target_id: target, author_id: target,
      decision: { aktif: "pulihkan", dibisukan: "bisukan", diblokir: "blokir" }[status], note: reason, report_count: 0,
      snapshot: status === "dibisukan" ? `Dibisukan ${days} hari` : null, created_at: new Date(),
    });
    await notify(target, status === "aktif" ? "akun_dipulihkan" : "akun_dibatasi", { status, until, reason });
    res.status(204).end();
  });

  r.get("/mod/restricted", async (req, res) => {
    const list = await s.restrictions.find({ $or: [{ status: "diblokir" }, { until: { $gt: new Date() } }] }).sort({ created_at: -1 }).toArray();
    const U = new Map((await s.users.find({ _id: { $in: list.flatMap((x) => [x._id, x.restricted_by]).filter(Boolean) } }, { projection: { name: 1, city: 1 } }).toArray()).map((u) => [String(u._id), u]));
    res.json(list.map((x) => ({ id: sid(x._id), name: U.get(String(x._id))?.name || "Anggota", city: U.get(String(x._id))?.city || "", status: x.status, until: x.until, reason: x.reason, by: U.get(String(x.restricted_by))?.name || null, at: x.created_at })));
  });
}
