import { loadConfig, configProblems } from "./config.js";
import { connect } from "./db.js";
import { createApp } from "./app.js";
import { backfillCards } from "./cards.js";

const cfg = loadConfig();
configProblems(cfg).forEach((m) => console.warn("⚠ " + m));

const s = await connect(cfg);
if (cfg.owners.length) await s.users.updateMany({ phone: { $in: cfg.owners } }, { $set: { role: "admin", owner: true } });
const given = await backfillCards(s);
if (given) console.log(`Kartu anggota dibuat untuk ${given} akun WhatsApp lama`);
const app = createApp(s, cfg);

// bersihkan unggahan yang tidak jadi dipakai (lebih dari 1 hari tanpa kiriman)
setInterval(async () => {
  const old = await s.mediaFiles.find({ "metadata.attached": false, uploadDate: { $lt: new Date(Date.now() - 864e5) } }, { projection: { _id: 1 } }).toArray();
  for (const f of old) await s.media.delete(f._id).catch(() => {});
}, 3600e3).unref();

const server = app.listen(cfg.port, () => console.log(`Termul jalan di ${cfg.publicUrl} (port ${cfg.port})`));
const stop = () => server.close(() => s.client.close().then(() => process.exit(0)));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
