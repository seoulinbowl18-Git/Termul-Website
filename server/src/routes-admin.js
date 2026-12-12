// Panel admin: angka ringkas, cari anggota, atur peran (anggota / moderator / admin).
import { oid, fail, sid, effRestriction } from "./util.js";
import { isAdmin, ROLES, memberCode } from "./model.js";

const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default function adminRoutes(r, { s, cfg }) {
  const isOwner = (u) => Boolean(u?.owner || (u?.phone && cfg.owners.includes(u.phone)));
  r.use("/admin", (req, _res, next) => {
    if (!req.user) fail(401, "Masuk dulu untuk membuka panel admin.");
    if (!isAdmin(req.user)) fail(403, "Hanya admin yang bisa membuka panel ini.");
    next();
  });

  r.get("/admin/stats", async (_req, res) => {
    const week = new Date(Date.now() - 7 * 864e5);
    const [members, newMembers, posts, newPosts, comments, openReports, restricted, actions, roles] = await Promise.all([
      s.users.countDocuments({}),
      s.users.countDocuments({ created_at: { $gte: week } }),
      s.posts.countDocuments({}),
      s.posts.countDocuments({ created_at: { $gte: week } }),
      s.comments.countDocuments({}),
      s.reports.countDocuments({ status: "baru" }),
      s.restrictions.countDocuments({ $or: [{ status: "diblokir" }, { status: "dibisukan", until: { $gt: new Date() } }] }),
      s.modActions.countDocuments({ created_at: { $gte: week } }),
      s.users.aggregate([{ $match: { role: { $in: ["moderator", "admin"] } } }, { $group: { _id: "$role", n: { $sum: 1 } } }]).toArray(),
    ]);
    const R = Object.fromEntries(roles.map((x) => [x._id, x.n]));
    res.json({
      members, new_members_7d: newMembers, posts, new_posts_7d: newPosts, comments,
      open_reports: openReports, restricted, mod_actions_7d: actions,
      moderators: R.moderator || 0, admins: R.admin || 0,
    });
  });

  // q: nama, nomor WA, atau email. Tanpa q: moderator & admin dulu, lalu anggota terbaru.
  r.get("/admin/users", async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 60);
    const role = ROLES.includes(req.query.role) ? req.query.role : null;
    const and = [];
    if (role) and.push(role === "anggota" ? { role: { $nin: ["moderator", "admin"] } } : { role });
    if (q) {
      const digits = q.replace(/\D/g, "");
      const or = [{ name: { $regex: esc(q), $options: "i" } }, { email: { $regex: esc(q.toLowerCase()) } }];
      if (digits.length >= 4) or.push({ phone: { $regex: esc(digits.replace(/^0/, "")) } });
      const tm = q.match(/^tm[-\s]?0*(\d{1,9})$/i); // nomor anggota, mis. TM-000012
      if (tm) or.push({ member_no: Number(tm[1]) });
      and.push({ $or: or });
    }
    const list = await s.users.find(and.length ? { $and: and } : {}).sort({ created_at: -1 }).limit(50).toArray();
    const restr = new Map((await s.restrictions.find({ _id: { $in: list.map((u) => u._id) } }).toArray()).map((x) => [String(x._id), x]));
    const posts = new Map((await s.posts.aggregate([{ $match: { user_id: { $in: list.map((u) => u._id) } } }, { $group: { _id: "$user_id", n: { $sum: 1 } } }]).toArray()).map((x) => [String(x._id), x.n]));
    const rank = { admin: 0, moderator: 1 };
    if (!q && !role) list.sort((a, b) => (rank[a.role] ?? 2) - (rank[b.role] ?? 2));
    res.json(list.map((u) => ({
      id: sid(u._id), name: u.name || "", city: u.city || "", role: u.role || "anggota", owner: isOwner(u),
      provider: u.provider, member_code: u.member_no ? memberCode(u.member_no) : null, contact: u.phone ? "+" + u.phone.replace(/^\+/, "") : u.email || "",
      created_at: u.created_at, post_count: posts.get(String(u._id)) || 0,
      restriction: effRestriction(restr.get(String(u._id))),
    })));
  });

  r.post("/admin/role", async (req, res) => {
    const target = oid(String(req.body?.user), "Akun");
    const role = String(req.body?.role || "");
    if (!ROLES.includes(role)) fail(400, "Peran harus anggota, moderator, atau admin.");
    if (target.equals(req.user._id)) fail(400, "Kamu tidak bisa mengubah peranmu sendiri. Minta admin lain.");
    const before = await s.users.findOne({ _id: target });
    if (!before) fail(404, "Akun tidak ditemukan.");
    if (isOwner(before)) fail(400, "Pemilik posko selalu admin. Perannya tidak bisa diubah.");
    if ((before.role || "anggota") === role) return res.json({ id: sid(target), role });
    await s.users.updateOne({ _id: target }, { $set: { role } });
    await s.modActions.insertOne({
      moderator_id: req.user._id, target_type: "account", target_id: target, author_id: target,
      decision: "peran", note: `${before.role || "anggota"} → ${role}`, report_count: 0, snapshot: null, created_at: new Date(),
    });
    res.json({ id: sid(target), role });
  });
}
