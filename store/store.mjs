import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
const db = new DatabaseSync(process.env.PUBBUG_DB || "community.sqlite");
db.exec(`PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS members(handle TEXT PRIMARY KEY,salt TEXT,password BLOB);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,handle TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS entries(number INTEGER PRIMARY KEY AUTOINCREMENT, handle TEXT,created INTEGER, status TEXT DEFAULT 'pending', body TEXT, fingerprint TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS unique_entry ON entries(fingerprint) WHERE status!='declined';
CREATE TABLE IF NOT EXISTS attempts(bucket TEXT PRIMARY KEY, count INTEGER, expires INTEGER);`);
const sql = (q) => db.prepare(q);
const rows = (where, ...args) =>
  sql(
    "SELECT number,handle,created,status,body FROM entries WHERE " +
      where +
      " ORDER BY number DESC",
  )
    .all(...args)
    .map(({ body, ...row }) => ({ ...row, ...JSON.parse(body) }));
const [cmd, id] = process.argv.slice(2);
if (cmd) {
  if (cmd === "pending")
    console.log(JSON.stringify(rows("status='pending'"), null, 2));
  else if (["publish", "decline"].includes(cmd) && /^\d+$/.test(id)) {
    const status = cmd === "publish" ? "published" : "declined";
    const entry = rows("number=?", id)[0];
    if (!entry || entry.status !== "pending")
      throw Error("Expected a pending entry");
    if (
      !sql(
        "UPDATE entries SET status=? WHERE number=? AND status='pending'",
      ).run(status, id).changes
    )
      throw Error("Decision failed");
    console.log(id, status);
  } else throw Error("Use pending, publish N or decline N");
  process.exit();
}
const secret = process.env.PUBBUG_STORE_KEY;
if (!secret) throw Error("Missing store key");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const fail = (error, status = 400) => {
  throw Object.assign(Error(error), { status });
};
function limit(bucket, max) {
  const now = Date.now();
  sql("DELETE FROM attempts WHERE expires<?").run(now);
  const { count } = sql(
    "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count",
  ).get(bucket, now + 900000);
  if (count > max) fail("Too many attempts. Try again in 15 minutes.", 429);
}
async function run({ op, token, handle, password, ip, body, as }) {
  if (op === "public") return { entries: rows("status='published'") };
  const session = hash(token || "");
  const member = sql(
    "SELECT handle FROM sessions WHERE hash=? AND expires>?",
  ).get(session, Date.now());
  if (op === "me")
    return member
      ? { ...member, entries: rows("handle=?", member.handle) }
      : { handle: null, entries: [] };
  if (op === "logout") {
    sql("DELETE FROM sessions WHERE hash=?").run(session);
    return { handle: null };
  }
  if (op === "register" || op === "login") {
    limit("auth:" + ip, 25);
    const user = sql("SELECT * FROM members WHERE handle=?").get(handle);
    const salt = user?.salt || randomBytes(16).toString("hex");
    const key = await derive(password, salt, 64, {
      N: 32768,
      maxmem: 64 * 1024 * 1024,
    });
    if (op === "register") {
      limit("join:" + ip, 6);
      if (
        !sql("INSERT OR IGNORE INTO members VALUES(?,?,?)").run(
          handle,
          salt,
          key,
        ).changes
      )
        fail("That name is taken. Sign in or choose another.", 409);
    } else if (!user || !timingSafeEqual(user.password, key))
      fail("Check your name and password.", 401);
    const fresh = randomBytes(32).toString("hex");
    sql("DELETE FROM sessions WHERE hash=? OR expires<=?").run(
      session,
      Date.now(),
    );
    sql("INSERT INTO sessions VALUES(?,?,?)").run(
      hash(fresh),
      handle,
      Date.now() + 2592000000,
    );
    return { handle, token: fresh };
  }
  if (!member) fail("Sign in again before submitting.", 401);
  if (op === "submit") {
    if (as !== member.handle)
      fail("Account changed. Reload and check your name before sending.", 409);
    limit("post:" + ip, 40);
    limit("post:" + member.handle, 12);
    if (body.finding?.startsWith("C-")) {
      const target = rows(
        "number=? AND status='published'",
        body.finding.slice(2),
      )[0];
      if (!target?.draft || target.handle === member.handle)
        fail("Choose another contributor’s published report.");
    }
    const d = body.draft;
    const fingerprint = hash(
      JSON.stringify(
        d
          ? [d.doi.toLowerCase(), d.location.trim().toLowerCase(), d.proof]
          : [body.finding, member.handle, body.action],
      ),
    );
    const result = sql(
      "INSERT OR IGNORE INTO entries(handle,created,body,fingerprint) VALUES(?,?,?,?)",
    ).run(member.handle, Date.now(), JSON.stringify(body), fingerprint);
    if (!result.changes) fail("That contribution is already on file.", 409);
    return { number: result.lastInsertRowid };
  }
  fail("Unknown action");
}
createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.url === "/health") return res.end('{"ok":true}');
    if (
      req.method !== "POST" ||
      req.url !== "/" ||
      req.headers.authorization !== "Bearer " + secret
    )
      fail("Forbidden", 403);
    let raw = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      raw += part;
      if (raw.length > 32000) fail("Too large", 413);
    }
    res.end(JSON.stringify(await run(JSON.parse(raw))));
  } catch (e) {
    res.statusCode = e.status || 500;
    res.end(
      JSON.stringify({ error: e.status ? e.message : "Store unavailable" }),
    );
  }
}).listen(Number(process.env.PUBBUG_PORT || 3978), "127.0.0.1");
