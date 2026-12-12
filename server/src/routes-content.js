import { once } from "node:events";
import { finished } from "node:stream/promises";
import { oid, text, fail, sid, REASONS, HttpError, restrictionMsg } from "./util.js";
import { bannedIds, visibleFilter, canSee, guard, authorsOf, postOut, commentOut, setHidden, isMod, meOut } from "./model.js";

// Konten otomatis disembunyikan untuk semua orang setelah dilaporkan sekian orang berbeda.
const AUTO_HIDE_AT = 5;
const IMAGE = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO = new Set(["video/mp4", "video/webm", "video/quicktime"]);
/** Cocokkan beberapa byte pertama dengan jenis file yang diklaim (tolak HTML/skrip yang menyamar). */
function sniff(type, b) {
  const at = (i, ...xs) => xs.every((x, j) => b[i + j] === x);
  const ascii = (i, s) => b.length >= i + s.length && b.toString("latin1", i, i + s.length) === s;
  switch (type) {
    case "image/jpeg": return at(0, 0xff, 0xd8, 0xff);
    case "image/png": return at(0, 0x89, 0x50, 0x4e, 0x47);
    case "image/gif": return ascii(0, "GIF8");
    case "image/webp": return ascii(0, "RIFF") && ascii(8, "WEBP");
    case "video/webm": return at(0, 0x1a, 0x45, 0xdf, 0xa3);
    case "video/mp4": case "video/quicktime": return ascii(4, "ftyp") || ascii(4, "moov") || ascii(4, "mdat") || ascii(4, "wide");
    default: return false;
  }
}

export default function contentRoutes(r, { s, cfg, notify, allow }) {
  const likedSet = async (viewer, posts) => {
    if (!viewer || !posts.length) return new Set();
    const l = await s.likes.find({ user_id: viewer._id, post_id: { $in: posts.map((p) => p._id) } }, { projection: { post_id: 1 } }).toArray();
    return new Set(l.map((x) => String(x.post_id)));
  };
  async function visiblePost(req, id) {
    const p = await s.posts.findOne({ _id: oid(id, "Kiriman") });
    if (!canSee(p, req.user, await bannedIds(s))) fail(404, "Kiriman ini sudah tidak tersedia.");
    return p;
  }
  const limited = (req, kind, max, ms) => { if (!allow(`${kind}:${req.user?._id || req.clientIp}`, max, ms)) fail(429, "Pelan-pelan dulu. Coba lagi beberapa menit lagi."); };

  /* ---------- kiriman ---------- */
  r.get("/posts", async (req, res) => {
    const banned = await bannedIds(s);
    let f = visibleFilter(req.user, banned);
    const byUser = req.query.user ? oid(String(req.query.user), "Anggota") : null;
    if (byUser) f = { $and: [f, { user_id: byUser }] };
    const posts = await s.posts.find(f).sort({ created_at: -1 }).limit(byUser ? 50 : 100).toArray();
    const [authors, liked] = await Promise.all([authorsOf(s, posts.map((p) => p.user_id)), likedSet(req.user, posts)]);
    res.json(posts.map((p) => postOut(p, authors, liked)));
  });

  // unggah media mentah (body = isi file). Dipasang ke kiriman lewat POST /posts {media_id}
  r.post("/media", async (req, res) => {
    guard(req.user, "post");
    limited(req, "media", 20, 600e3);
    const type = String(req.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const kind = IMAGE.has(type) ? "image" : VIDEO.has(type) ? "video" : null;
    if (!kind) fail(415, "Format file tidak didukung. Pakai JPG, PNG, WEBP, GIF, MP4, WEBM, atau MOV.");
    const limit = (kind === "image" ? cfg.maxImageMb : cfg.maxVideoMb) * 1024 * 1024;
    if (Number(req.get("content-length") || 0) > limit) fail(413, `Ukuran file maksimal ${kind === "image" ? cfg.maxImageMb : cfg.maxVideoMb} MB.`);
    const up = s.media.openUploadStream(`${req.user._id}-${Date.now()}`, { metadata: { user_id: req.user._id, kind, content_type: type, attached: false } });
    let size = 0, head = Buffer.alloc(0), checked = false;
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) throw new HttpError(413, `Ukuran file maksimal ${limit / 1048576} MB.`);
        if (!checked) {
          head = Buffer.concat([head, chunk]);
          if (head.length >= 16) { if (!sniff(type, head)) throw new HttpError(415, "Isi file tidak sesuai jenisnya."); checked = true; }
        }
        if (!up.write(chunk)) await once(up, "drain");
      }
      if (!size) throw new HttpError(400, "File kosong.");
      if (!checked && !sniff(type, head)) throw new HttpError(415, "Isi file tidak sesuai jenisnya.");
      up.end();
      await finished(up);
    } catch (err) {
      await up.abort().catch(() => {});
      throw err;
    }
    res.status(201).json({ id: sid(up.id), type: kind });
  });

  /* ---------- foto profil ---------- */
  const AVATAR = new Set(["image/jpeg", "image/png", "image/webp"]);
  const AVATAR_MAX = 2 * 1024 * 1024;
  const dropAvatar = async (u) => { if (u.avatar_media) await s.media.delete(u.avatar_media).catch(() => {}); };
  r.post("/me/avatar", async (req, res) => {
    if (!req.user) fail(401, "Masuk dulu untuk melanjutkan.");
    if (req.user.restriction) fail(403, restrictionMsg(req.user.restriction, "mengganti foto profil"));
    limited(req, "avatar", 10, 3600e3);
    const type = String(req.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!AVATAR.has(type)) fail(415, "Foto profil harus JPG, PNG, atau WEBP.");
    if (Number(req.get("content-length") || 0) > AVATAR_MAX) fail(413, "Ukuran foto profil maksimal 2 MB.");
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > AVATAR_MAX) fail(413, "Ukuran foto profil maksimal 2 MB."); chunks.push(c); }
    const buf = Buffer.concat(chunks);
    if (!buf.length) fail(400, "File kosong.");
    if (!sniff(type, buf.subarray(0, 16))) fail(415, "Isi file tidak sesuai jenisnya.");
    const up = s.media.openUploadStream(`avatar-${req.user._id}-${Date.now()}`, { metadata: { user_id: req.user._id, kind: "avatar", content_type: type, attached: true } });
    up.end(buf);
    await finished(up);
    await dropAvatar(req.user);
    const set = { avatar_media: up.id, avatar_url: `/api/media/${up.id}` };
    await s.users.updateOne({ _id: req.user._id }, { $set: set });
    res.status(201).json({ user: meOut({ ...req.user, ...set }) });
  });
  r.delete("/me/avatar", async (req, res) => {
    if (!req.user) fail(401, "Masuk dulu.");
    await dropAvatar(req.user);
    const set = { avatar_media: null, avatar_url: req.user.google_picture || null };
    await s.users.updateOne({ _id: req.user._id }, { $set: set });
    res.json({ user: meOut({ ...req.user, ...set }) });
  });

  r.get("/media/:id", async (req, res) => {
    const id = oid(req.params.id, "File");
    const file = await s.mediaFiles.findOne({ _id: id });
    if (!file) fail(404, "File tidak ditemukan.");
    const owner = req.user && file.metadata?.user_id?.equals(req.user._id);
    if (file.metadata?.kind === "event") {
      // gambar acara dari admin: terbuka untuk semua selama acaranya masih ada
      if (!(await s.events.findOne({ image_id: id }, { projection: { _id: 1 } })) && !owner) fail(404, "File tidak ditemukan.");
    } else if (file.metadata?.kind === "avatar") {
      // foto profil: terbuka untuk semua, kecuali akun pemiliknya diblokir (pemilik dan moderator tetap bisa melihat)
      if (!owner && !isMod(req.user) && (await bannedIds(s)).some((b) => b.equals(file.metadata.user_id))) fail(404, "File tidak ditemukan.");
    } else {
      const post = await s.posts.findOne({ media_id: id }, { projection: { hidden: 1, user_id: 1 } });
      if (post ? !canSee(post, req.user, await bannedIds(s)) : !owner) fail(404, "File tidak ditemukan.");
    }
    const total = file.length;
    let start = 0, end = total - 1;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.get("range") || "");
    res.set({
      "Content-Type": file.metadata.content_type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", ETag: `"${id}"`,
    });
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), total - 1); }
      else { start = Math.max(0, total - Number(m[2])); }
      if (start > end || start >= total) { res.status(416).set("Content-Range", `bytes */${total}`).end(); return; }
      res.status(206).set("Content-Range", `bytes ${start}-${end}/${total}`);
    }
    res.set("Content-Length", String(end - start + 1));
    if (req.method === "HEAD" || !total) return res.end();
    const stream = s.media.openDownloadStream(id, { start, end: end + 1 });
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  });

  r.post("/posts", async (req, res) => {
    guard(req.user, "post");
    const body = text(req.body?.body, { max: cfg.maxChars, field: "Kiriman" });
    let media = null;
    if (req.body?.media_id) {
      const mid = oid(String(req.body.media_id), "File");
      media = await s.mediaFiles.findOneAndUpdate({ _id: mid, "metadata.user_id": req.user._id, "metadata.attached": false }, { $set: { "metadata.attached": true } });
      if (!media) fail(400, "File unggahan tidak ditemukan. Unggah ulang.");
    }
    if (!body && !media) fail(400, "Tulis sesuatu atau lampirkan foto/video.");
    limited(req, "post", 10, 600e3);
    const p = { user_id: req.user._id, body, media_id: media?._id || null, media_type: media?.metadata.kind || null, like_count: 0, share_count: 0, comment_count: 0, hidden: false, created_at: new Date() };
    p._id = (await s.posts.insertOne(p)).insertedId;
    res.status(201).json(postOut(p, await authorsOf(s, [p.user_id])));
  });

  r.delete("/posts/:id", async (req, res) => {
    if (!req.user) fail(401, "Masuk dulu.");
    const p = await s.posts.findOne({ _id: oid(req.params.id, "Kiriman") });
    if (!p || !p.user_id.equals(req.user._id)) fail(404, "Kiriman tidak ditemukan.");
    const cids = (await s.comments.find({ post_id: p._id }, { projection: { _id: 1 } }).toArray()).map((c) => c._id);
    await Promise.all([
      s.posts.deleteOne({ _id: p._id }), s.likes.deleteMany({ post_id: p._id }), s.comments.deleteMany({ post_id: p._id }),
      s.reports.deleteMany({ $or: [{ target_type: "post", target_id: p._id }, { target_type: "comment", target_id: { $in: cids } }] }),
      p.media_id ? s.media.delete(p.media_id).catch(() => {}) : null,
    ]);
    res.status(204).end();
  });

  r.post("/posts/:id/like", async (req, res) => {
    guard(req.user, "like");
    const p = await visiblePost(req, req.params.id);
    try {
      await s.likes.insertOne({ post_id: p._id, user_id: req.user._id, created_at: new Date() });
      await s.posts.updateOne({ _id: p._id }, { $inc: { like_count: 1 } });
    } catch (e) { if (e.code !== 11000) throw e; }
    res.status(204).end();
  });
  r.delete("/posts/:id/like", async (req, res) => {
    if (!req.user) fail(401, "Masuk dulu.");
    const id = oid(req.params.id, "Kiriman");
    const { deletedCount } = await s.likes.deleteOne({ post_id: id, user_id: req.user._id });
    if (deletedCount) await s.posts.updateOne({ _id: id }, { $inc: { like_count: -1 } });
    res.status(204).end();
  });
  r.post("/posts/:id/share", async (req, res) => {
    const p = await visiblePost(req, req.params.id);
    if (allow(`share:${req.clientIp}:${p._id}`, 3, 3600e3)) await s.posts.updateOne({ _id: p._id }, { $inc: { share_count: 1 } });
    res.status(204).end();
  });

  /* ---------- komentar ---------- */
  r.get("/posts/:id/comments", async (req, res) => {
    const p = await visiblePost(req, req.params.id);
    const banned = await bannedIds(s);
    const list = await s.comments.find({ $and: [{ post_id: p._id }, visibleFilter(req.user, banned)] }).sort({ created_at: 1 }).limit(200).toArray();
    const authors = await authorsOf(s, list.map((c) => c.user_id));
    res.json(list.map((c) => commentOut(c, authors)));
  });
  r.post("/posts/:id/comments", async (req, res) => {
    guard(req.user, "post");
    const p = await visiblePost(req, req.params.id);
    const body = text(req.body?.body, { max: cfg.maxCommentChars, min: 1, field: "Komentar" });
    limited(req, "comment", 30, 600e3);
    const c = { post_id: p._id, user_id: req.user._id, body, hidden: false, created_at: new Date() };
    c._id = (await s.comments.insertOne(c)).insertedId;
    await s.posts.updateOne({ _id: p._id }, { $inc: { comment_count: 1 } });
    await notify(p.user_id, "komentar", { post_id: sid(p._id), actor_name: req.user.name || "Anggota", snippet: body.slice(0, 120) }, req.user._id);
    res.status(201).json(commentOut(c, await authorsOf(s, [c.user_id])));
  });
  r.delete("/comments/:id", async (req, res) => {
    if (!req.user) fail(401, "Masuk dulu.");
    const c = await s.comments.findOneAndDelete({ _id: oid(req.params.id, "Komentar"), user_id: req.user._id });
    if (!c) fail(404, "Komentar tidak ditemukan.");
    if (!c.hidden) await s.posts.updateOne({ _id: c.post_id }, { $inc: { comment_count: -1 } });
    await s.reports.deleteMany({ target_type: "comment", target_id: c._id });
    res.status(204).end();
  });

  /* ---------- laporan ---------- */
  r.post("/reports", async (req, res) => {
    guard(req.user, "report");
    const { type, reason } = req.body || {};
    if (type !== "post" && type !== "comment") fail(400, "Jenis laporan tidak dikenal.");
    if (!REASONS.includes(reason)) fail(400, "Pilih alasan laporan.");
    const note = text(req.body?.note, { max: 300, field: "Catatan" }) || null;
    const id = oid(String(req.body?.id), type === "post" ? "Kiriman" : "Komentar");
    const target = await (type === "post" ? s.posts : s.comments).findOne({ _id: id });
    if (!canSee(target, req.user, await bannedIds(s))) fail(404, "Konten ini sudah tidak tersedia.");
    if (target.user_id.equals(req.user._id)) fail(400, "Kamu tidak bisa melaporkan kontenmu sendiri.");
    limited(req, "report", 20, 3600e3);
    try {
      await s.reports.insertOne({ reporter_id: req.user._id, target_type: type, target_id: id, reason, note, status: "baru", created_at: new Date() });
    } catch (e) { if (e.code === 11000) fail(409, "Kamu sudah melaporkan ini. Moderator sedang meninjau."); throw e; }
    // 5 laporan baru: sembunyikan otomatis sambil menunggu moderator
    if ((await s.reports.countDocuments({ target_type: type, target_id: id, status: "baru" })) >= AUTO_HIDE_AT && !target.hidden) await setHidden(s, type, id, true);
    res.status(201).json({ ok: true });
  });
  r.get("/reports/mine", async (req, res) => {
    if (!req.user) return res.json([]);
    const list = await s.reports.find({ reporter_id: req.user._id }, { projection: { target_type: 1, target_id: 1 } }).toArray();
    res.json(list.map((x) => ({ type: x.target_type, id: sid(x.target_id) })));
  });
}
