// Teks notifikasi push. Versi yang sama ada di public/push.js (browser) untuk notifikasi tes & mode demo.
// Isi sensitif (alasan pembatasan akun, catatan moderator) sengaja tidak ditampilkan di layar kunci.
const REASON = {
  hoaks: "Hoaks atau informasi palsu", sara: "SARA atau ujaran kebencian", serangan: "Serangan pribadi atau perundungan",
  data_pribadi: "Menyebar data pribadi", spam: "Spam atau penipuan", tidak_pantas: "Kekerasan atau konten tidak pantas",
};
const cut = (s = "", n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const shortDate = (iso) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", timeZone: "Asia/Jakarta" });

export function pushText(n) {
  const d = n.data || {};
  const inbox = "./?notif=1";
  switch (n.type) {
    case "komentar":
      return { title: cut(`${d.actor_name || "Anggota"} mengomentari kirimanmu`, 80), body: cut(d.snippet || ""), url: d.post_id ? `./?post=${encodeURIComponent(d.post_id)}` : inbox, tag: `komentar-${d.post_id || n.id}` };
    case "konten_dihapus":
      return { title: `${d.target_type === "comment" ? "Komentarmu" : "Kirimanmu"} dihapus moderator`, body: `${d.reason ? `Alasan: ${REASON[d.reason] || d.reason}. ` : ""}Buka Termul untuk detailnya.`, url: inbox, tag: `n-${n.id}` };
    case "akun_dibatasi":
      return { title: d.status === "diblokir" ? "Akunmu diblokir moderator" : `Akunmu dibisukan sampai ${shortDate(d.until)}`, body: "Buka Termul untuk melihat alasannya.", url: inbox, tag: "akun" };
    case "akun_dipulihkan":
      return { title: "Akunmu sudah dipulihkan", body: "Kamu bisa posting dan berkomentar lagi.", url: inbox, tag: "akun" };
    default:
      return { title: "Termul", body: "Ada kabar baru untukmu.", url: inbox, tag: `n-${n.id}` };
  }
}
