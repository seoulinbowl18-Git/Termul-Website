// Perintah admin:
//   npm run moderator -- 081234567890     (atau email Google, atau id akun)  -> jadikan moderator
//   npm run moderator -- 081234567890 --cabut                              -> kembalikan jadi anggota
//   npm run admin -- 081234567890         -> jadikan admin (bisa mengatur peran lewat panel admin)
//   npm run vapid                                                          -> buat kunci VAPID untuk push
import crypto from "node:crypto";
import { ObjectId } from "mongodb";
import { loadConfig } from "./config.js";
import { connect } from "./db.js";
import { normPhone } from "./otp.js";
import { bytesToB64u } from "./webpush.js";

const [cmd, who, flag] = process.argv.slice(2);

if (cmd === "vapid") {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pub = publicKey.export({ format: "jwk" }), priv = privateKey.export({ format: "jwk" });
  const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, "base64url"), Buffer.from(pub.y, "base64url")]);
  console.log(`VAPID_PUBLIC_KEY=${bytesToB64u(raw)}\nVAPID_PRIVATE_KEY=${priv.d}`);
  process.exit(0);
}

if ((cmd === "moderator" || cmd === "admin") && who) {
  const s = await connect(loadConfig());
  const q = ObjectId.isValid(who) ? { _id: new ObjectId(who) } : who.includes("@") ? { email: who.toLowerCase() } : { phone: normPhone(who) };
  const role = flag === "--cabut" ? "anggota" : cmd;
  const r = await s.users.findOneAndUpdate(q, { $set: { role } }, { returnDocument: "after" });
  console.log(r ? `${r.name || "(tanpa nama)"} sekarang: ${role}` : "Akun tidak ditemukan. Pastikan orangnya sudah pernah masuk ke Termul.");
  await s.client.close();
  process.exit(r ? 0 : 1);
}

console.log("Pakai: npm run moderator|admin -- <nomor WA | email | id> [--cabut]   atau   npm run vapid");
process.exit(1);
