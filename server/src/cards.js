import crypto from "node:crypto";
import { fail } from "./util.js";
import { loadRestriction, memberCode, cardOut } from "./model.js";
export { memberCode, cardOut };

// Kartu anggota Ternak Mulyono: hanya untuk akun yang nomor WhatsApp-nya sudah terbukti lewat kode OTP.
// Nomor anggota berurutan (TM-000001). QR di kartu berisi kode acak (card_token), bukan nomor anggota,
// jadi kartu tidak bisa dipalsukan hanya dengan menebak nomor urut.

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // tanpa 0/O dan 1/I supaya mudah dibaca
export function newCardToken() {
  const b = crypto.randomBytes(12);
  let t = "";
  for (let i = 0; i < 12; i++) t += ALPHABET[b[i] & 31];
  return t; // 60 bit acak
}
const TOKEN_RE = /^[A-HJ-NP-Z2-9]{12}$/;

async function nextNo(s) {
  const c = await s.db.collection("counters").findOneAndUpdate({ _id: "member_no" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return c.seq;
}

/** Beri nomor anggota dan kode kartu bila akun WhatsApp ini belum punya. Mengembalikan dokumen terbaru. */
export async function ensureCard(s, u) {
  if (!u?.phone || u.member_no) return u;
  const no = await nextNo(s);
  const r = await s.users.findOneAndUpdate(
    { _id: u._id, member_no: { $exists: false } },
    { $set: { member_no: no, card_token: newCardToken(), member_since: u.created_at || new Date() } },
    { returnDocument: "after" },
  );
  return r || await s.users.findOne({ _id: u._id }); // sudah diberi nomor oleh permintaan lain
}

/** Saat server menyala: akun WhatsApp lama yang belum punya kartu diberi nomor sesuai urutan daftar. */
export async function backfillCards(s) {
  const todo = await s.users.find({ phone: { $type: "string" }, member_no: { $exists: false } }).sort({ created_at: 1, _id: 1 }).toArray();
  for (const u of todo) await ensureCard(s, u);
  return todo.length;
}

export function cardRoutes(r, { s, allow }) {

  // Cek kartu dari QR: siapa saja boleh, tanpa login. Nomor WA tidak pernah ikut keluar.
  r.get("/cards/:token", async (req, res) => {
    if (!allow(`card-ip:${req.clientIp}`, 120, 600e3)) fail(429, "Terlalu banyak pengecekan dari jaringan ini. Coba lagi sebentar.");
    const token = String(req.params.token || "").toUpperCase();
    if (!TOKEN_RE.test(token)) fail(404, "Kartu tidak dikenali.");
    const u = await s.users.findOne({ card_token: token });
    if (!u?.member_no) fail(404, "Kartu tidak dikenali.");
    if ((await loadRestriction(s, u._id))?.status === "diblokir") return res.json({ status: "dibatasi", code: memberCode(u.member_no) });
    res.json({
      status: "aktif", code: memberCode(u.member_no), id: String(u._id),
      name: u.name || "", city: u.city || "", avatar_url: u.avatar_url || null, since: u.member_since || u.created_at,
    });
  });

  // Kartu hilang atau fotonya tersebar: buat kode baru, QR lama langsung tidak berlaku.
  r.post("/me/card/rotate", async (req, res) => {
    if (!req.user) fail(401, "Masuk dulu.");
    if (!req.user.member_no) fail(400, "Kartu anggota hanya untuk akun yang masuk lewat WhatsApp.");
    if (!allow(`card-rot:${req.user._id}`, 5, 864e5)) fail(429, "Kode kartu sudah sering diganti hari ini. Coba lagi besok.");
    const u = await s.users.findOneAndUpdate({ _id: req.user._id }, { $set: { card_token: newCardToken() } }, { returnDocument: "after" });
    res.json({ card: cardOut(u) });
  });
}
