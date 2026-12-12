// Acara, kegiatan, bonus, dan lomba Termul. Hanya admin yang mengisi; semua orang (termasuk tamu) bisa melihat.
import { fail, sid, oid } from "./util.js";
import { isAdmin } from "./model.js";

export const KINDS = ["acara", "kegiatan", "bonus", "lomba"];

const str = (v, max, what, { required = false } = {}) => {
  const t = typeof v === "string" ? v.trim() : "";
  if (required && !t) fail(400, `${what} wajib diisi.`);
  if (t.length > max) fail(400, `${what} maksimal ${max} huruf.`);
  return t;
};
const date = (v, what, { required = false } = {}) => {
  if (v == null || v === "") { if (required) fail(400, `${what} wajib diisi.`); return null; }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) fail(400, `${what} tidak valid.`);
  return d;
};
function link(v) {
  const t = str(v, 300, "Tautan");
  if (!t) return "";
  let u;
  try { u = new URL(t); } catch { fail(400, "Tautan harus diawali https://"); }
  if (u.protocol !== "https:" && u.protocol !== "http:") fail(400, "Tautan harus diawali https://");
  return u.href;
}

export function eventOut(e) {
  return {
    id: sid(e._id), kind: e.kind, title: e.title, body: e.body || "", place: e.place || "",
    starts_at: e.starts_at, ends_at: e.ends_at || null,
    link_url: e.link_url || null, link_label: e.link_label || "",
    image_url: e.image_id ? `/api/media/${sid(e.image_id)}` : null,
    created_at: e.created_at, updated_at: e.updated_at || null,
  };
}

export function eventRoutes(r, { s }) {
  const adminOnly = (req) => {
    if (!req.user) fail(401, "Masuk dulu.");
    if (!isAdmin(req.user)) fail(403, "Hanya admin yang bisa mengelola acara.");
  };

  r.get("/acara", async (_req, res) => {
    const now = new Date();
    const pastQ = { $or: [{ ends_at: { $lt: now } }, { ends_at: null, starts_at: { $lt: new Date(now - 6 * 3600e3) } }] };
    const [upcoming, past] = await Promise.all([
      s.events.find({ $nor: [pastQ] }).sort({ starts_at: 1 }).limit(50).toArray(),
      s.events.find(pastQ).sort({ starts_at: -1 }).limit(12).toArray(),
    ]);
    res.set("Cache-Control", "no-store");
    res.json({ upcoming: upcoming.map(eventOut), past: past.map(eventOut) });
  });

  async function read(req, prev) {
    const b = req.body || {};
    const kind = String(b.kind || "");
    if (!KINDS.includes(kind)) fail(400, "Pilih jenis: Acara, Kegiatan, Bonus, atau Lomba.");
    const starts = date(b.starts_at, "Tanggal mulai", { required: true });
    const ends = date(b.ends_at, "Tanggal selesai");
    if (ends && ends < starts) fail(400, "Tanggal selesai tidak boleh sebelum tanggal mulai.");
    const url = link(b.link_url);
    const doc = {
      kind, title: str(b.title, 90, "Judul", { required: true }), body: str(b.body, 600, "Keterangan"),
      place: str(b.place, 80, "Tempat"), starts_at: starts, ends_at: ends,
      link_url: url, link_label: url ? (str(b.link_label, 30, "Tulisan tombol") || "Buka tautan") : "",
    };
    // gambar: id baru dari /media (foto milik admin ini yang belum dipakai), null = hapus, undefined = biarkan
    if (b.image_id === null) doc.image_id = null;
    else if (b.image_id !== undefined && b.image_id !== (prev?.image_id ? sid(prev.image_id) : undefined)) {
      const mid = oid(b.image_id, "Gambar");
      const f = await s.mediaFiles.findOneAndUpdate(
        { _id: mid, "metadata.user_id": req.user._id, "metadata.attached": false, "metadata.kind": "image" },
        { $set: { "metadata.attached": true, "metadata.kind": "event" } });
      if (!f) fail(400, "Gambar tidak ditemukan. Unggah ulang.");
      doc.image_id = mid;
    }
    return doc;
  }
  const dropImage = async (id) => { if (id) await s.media.delete(id).catch(() => {}); };

  r.post("/admin/acara", async (req, res) => {
    adminOnly(req);
    const doc = await read(req);
    const e = { ...doc, image_id: doc.image_id || null, created_by: req.user._id, created_at: new Date() };
    const { insertedId } = await s.events.insertOne(e);
    res.status(201).json(eventOut({ ...e, _id: insertedId }));
  });

  r.patch("/admin/acara/:id", async (req, res) => {
    adminOnly(req);
    const id = oid(req.params.id, "Acara");
    const prev = await s.events.findOne({ _id: id });
    if (!prev) fail(404, "Acara tidak ditemukan.");
    const doc = await read(req, prev);
    const e = await s.events.findOneAndUpdate({ _id: id }, { $set: { ...doc, updated_at: new Date() } }, { returnDocument: "after" });
    if ("image_id" in doc && prev.image_id && !prev.image_id.equals?.(doc.image_id)) await dropImage(prev.image_id);
    res.json(eventOut(e));
  });

  r.delete("/admin/acara/:id", async (req, res) => {
    adminOnly(req);
    const id = oid(req.params.id, "Acara");
    const prev = await s.events.findOneAndDelete({ _id: id });
    if (!prev) fail(404, "Acara tidak ditemukan.");
    await dropImage(prev.image_id);
    res.status(204).end();
  });
}
