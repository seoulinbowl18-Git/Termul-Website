// Aturan bersama: siapa boleh melihat apa (pengganti RLS di versi Supabase), bentuk data ke browser.
import { effRestriction, restrictionMsg, fail, sid } from "./util.js";

export const ROLES = ["anggota", "moderator", "admin"];
/** Admin juga moderator: bisa membuka panel moderasi. */
export const isMod = (user) => user?.role === "moderator" || user?.role === "admin";
export const isAdmin = (user) => user?.role === "admin";

/** id akun yang sedang diblokir (kontennya hilang dari feed). Daftar ini kecil. */
export async function bannedIds(s) {
  return (await s.restrictions.find({ status: "diblokir" }, { projection: { _id: 1 } }).toArray()).map((r) => r._id);
}

/** Filter MongoDB untuk kiriman/komentar yang boleh dilihat penonton ini. */
export function visibleFilter(viewer, banned) {
  if (isMod(viewer)) return {};
  const pub = { hidden: false, user_id: { $nin: banned } };
  return viewer ? { $or: [pub, { user_id: viewer._id }] } : pub;
}

export function canSee(doc, viewer, banned) {
  if (!doc) return false;
  if (isMod(viewer) || (viewer && doc.user_id.equals(viewer._id))) return true;
  return !doc.hidden && !banned.some((b) => b.equals(doc.user_id));
}

/** Posting & berkomentar butuh akun aktif; dukung & lapor hanya terhalang blokir. */
export function guard(viewer, kind) {
  if (!viewer) fail(401, "Masuk dulu untuk melanjutkan.");
  const r = viewer.restriction;
  if (!r) return;
  if (kind === "post") fail(403, restrictionMsg(r, "posting atau berkomentar"));
  if (r.status === "diblokir") fail(403, restrictionMsg(r, kind === "report" ? "melapor" : "memberi dukungan"));
}

export async function authorsOf(s, ids) {
  const uniq = [...new Map(ids.filter(Boolean).map((i) => [String(i), i])).values()];
  const users = await s.users.find({ _id: { $in: uniq } }, { projection: { name: 1, city: 1, avatar_url: 1 } }).toArray();
  return new Map(users.map((u) => [String(u._id), { name: u.name || "Anggota", city: u.city || "", avatar_url: u.avatar_url || null }]));
}
const anon = { name: "Anggota", city: "", avatar_url: null };

export function postOut(p, authors, liked = new Set()) {
  return {
    id: sid(p._id), user_id: sid(p.user_id), body: p.body || "",
    media_url: p.media_id ? `/api/media/${p.media_id}` : null, media_type: p.media_type || null,
    like_count: p.like_count || 0, share_count: p.share_count || 0, comment_count: p.comment_count || 0,
    created_at: p.created_at, author: authors.get(String(p.user_id)) || anon, liked: liked.has(String(p._id)),
  };
}
export function commentOut(c, authors) {
  return { id: sid(c._id), post_id: sid(c.post_id), user_id: sid(c.user_id), body: c.body, created_at: c.created_at, author: authors.get(String(c.user_id)) || anon };
}
export const memberCode = (no) => "TM-" + String(no).padStart(6, "0");
/** Kartu anggota (hanya akun WhatsApp). token = isi QR, hanya untuk pemilik kartu. */
export function cardOut(u) {
  return u?.member_no ? { no: u.member_no, code: memberCode(u.member_no), token: u.card_token, since: u.member_since || u.created_at } : null;
}

export function meOut(u) {
  return {
    id: sid(u._id), name: u.name || "", city: u.city || "", bio: u.bio || "", avatar_url: u.avatar_url || null, avatar_custom: Boolean(u.avatar_media),
    role: u.role || "anggota", created_at: u.created_at, provider: u.provider,
    phone: u.phone || null, email: u.email || null, card: cardOut(u),
    restriction: u.restriction ? { status: u.restriction.status, until: u.restriction.until, reason: u.restriction.reason } : null,
  };
}

/** Sembunyikan/tampilkan konten sambil menjaga comment_count tetap benar. */
export async function setHidden(s, type, id, hidden) {
  if (type === "post") {
    const before = await s.posts.findOneAndUpdate({ _id: id }, { $set: { hidden } });
    return before;
  }
  const before = await s.comments.findOneAndUpdate({ _id: id }, { $set: { hidden } });
  if (before && before.hidden !== hidden) await s.posts.updateOne({ _id: before.post_id }, { $inc: { comment_count: hidden ? -1 : 1 } });
  return before;
}

export async function loadRestriction(s, userId) {
  return effRestriction(await s.restrictions.findOne({ _id: userId }));
}
