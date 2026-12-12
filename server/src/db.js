import { MongoClient, GridFSBucket } from "mongodb";

export async function connect(cfg) {
  const client = new MongoClient(cfg.mongoUrl, { appName: "termul" });
  await client.connect();
  const db = client.db(cfg.dbName);
  const c = (n) => db.collection(n);
  const store = {
    client, db,
    users: c("users"), sessions: c("sessions"), otps: c("otps"),
    posts: c("posts"), likes: c("likes"), comments: c("comments"), reports: c("reports"),
    restrictions: c("restrictions"), modActions: c("mod_actions"), notifications: c("notifications"),
    hides: c("hides"), pushSubs: c("push_subscriptions"), draws: c("draws"), events: c("events"),
    media: new GridFSBucket(db, { bucketName: "media" }), mediaFiles: c("media.files"),
  };
  await ensureIndexes(store);
  return store;
}

async function ensureIndexes(s) {
  const str = { $type: "string" };
  await Promise.all([
    s.users.createIndex({ google_sub: 1 }, { unique: true, partialFilterExpression: { google_sub: str } }),
    s.users.createIndex({ phone: 1 }, { unique: true, partialFilterExpression: { phone: str } }),
    s.sessions.createIndex({ token_hash: 1 }, { unique: true }),
    s.sessions.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    s.sessions.createIndex({ user_id: 1 }),
    s.otps.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    s.posts.createIndex({ created_at: -1 }),
    s.events.createIndex({ starts_at: 1 }),
    s.posts.createIndex({ user_id: 1, created_at: -1 }),
    s.posts.createIndex({ media_id: 1 }, { sparse: true }),
    s.likes.createIndex({ post_id: 1, user_id: 1 }, { unique: true }),
    s.likes.createIndex({ user_id: 1 }),
    s.comments.createIndex({ post_id: 1, created_at: 1 }),
    s.comments.createIndex({ user_id: 1 }),
    s.reports.createIndex({ reporter_id: 1, target_type: 1, target_id: 1 }, { unique: true }),
    s.reports.createIndex({ target_type: 1, target_id: 1, status: 1 }),
    s.reports.createIndex({ status: 1, created_at: 1 }),
    s.restrictions.createIndex({ status: 1 }),
    s.modActions.createIndex({ created_at: -1 }),
    s.draws.createIndex({ round: 1 }, { unique: true }),
    s.modActions.createIndex({ author_id: 1, decision: 1 }),
    s.notifications.createIndex({ user_id: 1, created_at: -1 }),
    s.hides.createIndex({ user_id: 1, hidden_id: 1 }, { unique: true }),
    s.hides.createIndex({ hidden_id: 1 }),
    s.pushSubs.createIndex({ user_id: 1, created_at: -1 }),
    s.mediaFiles.createIndex({ "metadata.attached": 1, uploadDate: 1 }),
  ]);
}
