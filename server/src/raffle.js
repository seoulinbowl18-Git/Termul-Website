// Undian komunitas ala arisan: aktif saat anggota terdaftar mencapai target (bawaan 1.000).
// Peserta: akun dengan nomor WhatsApp terverifikasi, 1 nomor = 1 tiket. Admin (yang mengocok) tidak ikut.
// Setiap kocokan tersimpan permanen dan tampil di riwayat publik, jadi tidak bisa diam-diam diulang.
import { randomInt, createHash } from "node:crypto";
import { fail, sid } from "./util.js";
import { isAdmin, memberCode } from "./model.js";

export const STATUSES = ["belum dikirim", "terkirim"];

/** 6281234567890 → 0812****7890 */
export function maskPhone(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (!d) return "";
  const local = d.startsWith("62") ? "0" + d.slice(2) : d;
  if (local.length < 9) return local.slice(0, 2) + "****";
  return local.slice(0, 4) + "****" + local.slice(-4);
}

async function bannedIds(s) {
  return (await s.restrictions.find({ status: "diblokir" }, { projection: { _id: 1 } }).toArray()).map((x) => x._id);
}

async function eligibleQuery(s) {
  return { phone: { $type: "string" }, role: { $ne: "admin" }, _id: { $nin: await bannedIds(s) } };
}

export async function raffleState(s, cfg, { full = false } = {}) {
  const [members, eligible, draws] = await Promise.all([
    s.users.countDocuments({}),
    s.users.countDocuments(await eligibleQuery(s)),
    s.draws.find({}).sort({ round: -1 }).limit(20).toArray(),
  ]);
  const target = cfg.raffle.target;
  return {
    members, target, active: members >= target, eligible,
    prizes: cfg.raffle.prizes.map((amount, i) => ({ rank: i + 1, amount })),
    draws: draws.map((d) => ({
      round: d.round, drawn_at: d.drawn_at, pool_size: d.pool_size,
      ...(full ? { pool_hash: d.pool_hash, drawn_by: d.drawn_by_name || "" } : {}),
      winners: d.winners.map((w) => ({
        rank: w.rank, prize: w.prize, name: w.name, city: w.city, phone_masked: maskPhone(w.phone),
        status: w.status, sent_at: w.sent_at || null,
        ...(full ? { phone: "+" + w.phone, user_id: sid(w.user_id), member_code: w.member_no ? memberCode(w.member_no) : null, note: w.note || "" } : {}),
      })),
    })),
  };
}

export function raffleRoutes(r, { s, cfg }) {
  r.get("/undian", async (_req, res) => res.json(await raffleState(s, cfg)));

  const adminOnly = (req) => {
    if (!req.user) fail(401, "Masuk dulu untuk membuka panel admin.");
    if (!isAdmin(req.user)) fail(403, "Hanya admin yang bisa mengelola undian.");
  };

  r.get("/admin/undian", async (req, res) => { adminOnly(req); res.json(await raffleState(s, cfg, { full: true })); });

  r.post("/admin/undian", async (req, res) => {
    adminOnly(req);
    if (req.body?.confirm !== "KOCOK") fail(400, "Konfirmasi pengundian belum diberikan.");
    const members = await s.users.countDocuments({});
    if (members < cfg.raffle.target) fail(400, `Undian baru bisa dikocok setelah ${cfg.raffle.target.toLocaleString("id-ID")} anggota. Sekarang ${members.toLocaleString("id-ID")}.`);
    // urutan tetap (nomor anggota, lalu id) supaya sidik jari daftar peserta bisa dicocokkan ulang
    const pool = await s.users.find(await eligibleQuery(s), { projection: { name: 1, city: 1, phone: 1, member_no: 1 } })
      .sort({ member_no: 1, _id: 1 }).toArray();
    const seen = new Set();
    const tickets = pool.filter((u) => !seen.has(u.phone) && seen.add(u.phone)); // 1 nomor WA = 1 tiket
    const n = cfg.raffle.prizes.length;
    if (tickets.length < n) fail(400, `Peserta yang memenuhi syarat baru ${tickets.length}. Butuh minimal ${n}.`);
    // kocok tanpa pengembalian: pemenang ke-1 tidak bisa terpilih lagi di putaran yang sama
    const bag = tickets.slice(), picked = [];
    for (let i = 0; i < n; i++) picked.push(bag.splice(randomInt(bag.length), 1)[0]);
    const last = await s.draws.find({}).sort({ round: -1 }).limit(1).next();
    const doc = {
      round: (last?.round || 0) + 1, drawn_at: new Date(), drawn_by: req.user._id, drawn_by_name: req.user.name || "",
      pool_size: tickets.length,
      pool_hash: createHash("sha256").update(tickets.map((u) => String(u._id)).join(",")).digest("hex"),
      winners: picked.map((u, i) => ({
        rank: i + 1, prize: cfg.raffle.prizes[i], user_id: u._id, name: u.name || "Anggota", city: u.city || "",
        phone: u.phone, member_no: u.member_no || null, status: "belum dikirim", sent_at: null, note: "",
      })),
    };
    try { await s.draws.insertOne(doc); }
    catch (e) { if (e?.code === 11000) fail(409, "Ada pengundian lain yang baru saja berjalan. Muat ulang halaman."); throw e; }
    const st = await raffleState(s, cfg, { full: true });
    res.json({ draw: st.draws.find((d) => d.round === doc.round), state: st });
  });

  r.patch("/admin/undian/:round/:rank", async (req, res) => {
    adminOnly(req);
    const round = Number(req.params.round), rank = Number(req.params.rank);
    const status = String(req.body?.status || "");
    if (!STATUSES.includes(status)) fail(400, "Status harus 'belum dikirim' atau 'terkirim'.");
    const note = String(req.body?.note ?? "").trim().slice(0, 200);
    const set = { "winners.$.status": status, "winners.$.sent_at": status === "terkirim" ? new Date() : null };
    if (req.body?.note !== undefined) set["winners.$.note"] = note;
    const r2 = await s.draws.updateOne({ round, "winners.rank": rank }, { $set: set });
    if (!r2.matchedCount) fail(404, "Hasil undian tidak ditemukan.");
    res.json(await raffleState(s, cfg, { full: true }));
  });
}
