import { rowTask } from "./rows.mjs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import {
  randomInt,
  randomBytes,
  createHash,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { decision, identify } from "./rules.mjs";
const derive = promisify(scrypt);
const db = new DatabaseSync(process.env.PUBBUG_DB || "community.sqlite");
db.exec(`PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS row_checks(mode TEXT,idx INTEGER,day TEXT,PRIMARY KEY(mode,idx));
CREATE TABLE IF NOT EXISTS assessments(entry INTEGER PRIMARY KEY,state TEXT,lease TEXT,expires INTEGER,report TEXT,posted INTEGER,automatic INTEGER);
CREATE TABLE IF NOT EXISTS reproductions(entry INTEGER, reviewer TEXT, PRIMARY KEY(entry,reviewer));
CREATE TABLE IF NOT EXISTS participation(day TEXT,source TEXT,stage TEXT,n INTEGER,PRIMARY KEY(day,source,stage));
CREATE TABLE IF NOT EXISTS profiles(handle TEXT PRIMARY KEY,orcid TEXT);
CREATE TABLE IF NOT EXISTS members(handle TEXT PRIMARY KEY,salt TEXT,password BLOB);
CREATE TABLE IF NOT EXISTS registrations(handle TEXT PRIMARY KEY, created INTEGER, invited INTEGER);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,handle TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS entries(number INTEGER PRIMARY KEY AUTOINCREMENT, handle TEXT,created INTEGER, status TEXT DEFAULT 'pending', body TEXT, fingerprint TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS unique_entry ON entries(fingerprint) WHERE status!='declined';
CREATE TABLE IF NOT EXISTS reviewers(handle TEXT PRIMARY KEY, qualified INTEGER);
CREATE TABLE IF NOT EXISTS exercises(handle TEXT PRIMARY KEY, a INTEGER,b INTEGER,c INTEGER);
CREATE TABLE IF NOT EXISTS submitted(entry INTEGER PRIMARY KEY,network TEXT);
CREATE TABLE IF NOT EXISTS votes(entry INTEGER,reviewer TEXT,network TEXT,decision INTEGER,reason TEXT,created INTEGER, PRIMARY KEY(entry,reviewer),UNIQUE(entry,network));
CREATE TABLE IF NOT EXISTS attempts(bucket TEXT PRIMARY KEY, count INTEGER, expires INTEGER);
CREATE TABLE IF NOT EXISTS watchlist(handle TEXT, doi TEXT, title TEXT, created INTEGER, PRIMARY KEY(handle, doi));`);
const sql = (q) => db.prepare(q);
const rows = (where, ...args) =>
  sql(
    "SELECT number,handle,created,status,body,CASE WHEN status='published' THEN coalesce((SELECT posted FROM assessments WHERE entry=entries.number),(SELECT max(created) FROM votes WHERE entry=entries.number)) END AS publishedAt FROM entries WHERE " +
      where +
      " ORDER BY number DESC",
  )
    .all(...args)
    .map(({ body, ...row }) => {
      const assessment=sql("SELECT state,report FROM assessments WHERE entry=?").get(row.number);
      const moderation=assessment ? {...JSON.parse(assessment.report),state:assessment.state} : undefined;
      const reviewLabel=row.status!=="published" ? undefined : moderation?.state==="auto" ? "AI reviewed" :
        sql("SELECT count(*) n FROM reproductions WHERE entry=?").get(row.number).n>=2 ? "Independently reproduced by humans" : "Human reviewed";
      return {...row,...JSON.parse(body),moderation,reviewLabel};
    });
let lastRun=0;
function activity(){
  const active=sql("SELECT count(DISTINCT reviewer) n FROM votes WHERE created>?").get(Date.now()-14*86400000).n;
  return {active,enabled:process.env.PUBBUG_AUTO==="1" && active<3,lastRun};
}
function worker({op,number,lease,report}){
  db.exec("BEGIN IMMEDIATE");
  try {
    let result={};
    if(op==="claim"){
      lastRun=Date.now();
      const job=sql("SELECT number,body FROM entries JOIN assessments ON entry=number WHERE status='pending' AND (state='queued' OR (state='running' AND expires<?)) ORDER BY number LIMIT 1").get(lastRun);
      if(job){
        const id=randomBytes(24).toString("hex");
        sql("UPDATE assessments SET state='running',lease=?,expires=? WHERE entry=?").run(id,lastRun+180000,job.number);
        result={number:job.number,body:JSON.parse(job.body),lease:id};
      }
    } else if(op==="finish"){
      const job=sql("SELECT body,automatic FROM entries JOIN assessments ON entry=number WHERE number=? AND status='pending' AND state='running' AND lease=? AND expires>?").get(number,lease,Date.now());
      if(!job) fail("Review expired",409);
      const hold=!job.automatic || !activity().enabled || !!sql("SELECT 1 FROM votes WHERE entry=?").get(number);
      const review=decision(JSON.parse(job.body),report,hold);
      const state=review?.state || "human";
      if(state==="auto") sql("UPDATE entries SET status='published' WHERE number=?").run(number);
      sql("UPDATE assessments SET state=?,report=?,posted=?,lease=NULL,expires=NULL WHERE entry=?").run(state,JSON.stringify(review),state==="auto"?Date.now():null,number);
      result={state};
    } else fail("Unknown job");
    db.exec("COMMIT");
    return result;
  } catch(e){ db.exec("ROLLBACK"); throw e; }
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
function qualified(handle) {
  return (
    Boolean(sql("SELECT 1 FROM reviewers WHERE handle=?").get(handle)) ||
    sql(
      "SELECT count(DISTINCT coalesce(json_extract(body,'$.finding'), json_extract(body,'$.comment.doi'), 'C-'||number)) AS n FROM entries WHERE handle=? AND status='published' AND number NOT IN (SELECT entry FROM assessments WHERE state='auto')",
    ).get(handle).n >= 3
  );
}
function eligible(handle, ip) {
  return rows(
    `(status='pending' OR number IN (SELECT entry FROM assessments WHERE state='auto')) AND handle<>? AND number IN (SELECT entry FROM submitted WHERE network<>?)
 AND NOT EXISTS(SELECT 1 FROM votes WHERE entry=entries.number AND (reviewer=? OR network=?))
 AND NOT EXISTS(SELECT 1 FROM entries parent LEFT JOIN submitted sub ON sub.entry=parent.number WHERE 'C-'||parent.number=json_extract(entries.body,'$.finding') AND (parent.handle=? OR sub.network=?))`,
    handle,
    ip,
    handle,
    ip,
    handle,
    ip,
  ).reverse();
}
function progress(e) {
  const { n, score } = sql(
    "SELECT count(*) n,coalesce(sum(decision),0) score FROM votes WHERE entry=?",
  ).get(e.number);
  return {
    ...e,
    votes: n,
    split: e.status === "pending" && n > 0 && n > Math.abs(score),
    reasons:
      e.status === "declined"
        ? sql("SELECT DISTINCT reason FROM votes WHERE entry=? AND decision=-1")
            .all(e.number)
            .map((v) => v.reason)
        : [],
  };
}
function decide(member, ip, number, reason, reproduced) {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!eligible(member, ip).some((e) => e.number === number))
      fail("Already reviewed or no longer available.", 409);
    sql("INSERT INTO votes VALUES(?,?,?,?,?,?)").run(
      number,
      member,
      ip,
      reason === "supported" ? 1 : -1,
      reason,
      Date.now(),
    );
    const { score } = sql(
      "SELECT sum(decision) score FROM votes WHERE entry=?",
    ).get(number);
    if(reproduced===true && reason==="supported") sql("INSERT INTO reproductions VALUES(?,?)").run(number,member);
    const auto=sql("SELECT 1 FROM assessments WHERE entry=? AND state='auto'").get(number);
    const status = auto && score===1 && reason==="supported" ? "published" :
      score >= 2 ? "published" : score <= -2 ? "declined" : "pending";
    if(!auto || score!==1){
      sql("UPDATE entries SET status=? WHERE number=?").run(status,number);
      if(auto || status!=="pending") sql("UPDATE assessments SET state='human',lease=NULL,posted=CASE WHEN ?='pending' THEN NULL ELSE posted END WHERE entry=?").run(status,number);
    }
    db.exec("COMMIT");
    return { status };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function count(source, stage) {
  if (!["direct","bunsen","invite","club","x","bluesky","reddit","github"].includes(source)) source = "direct";
  sql("INSERT INTO participation VALUES(date('now'),?,?,1) ON CONFLICT(day,source,stage) DO UPDATE SET n=n+1").run(source,stage);
}
async function run({
  index, mode, answer, stage, source, orcid, reproduced, aiReview, numeric,
  op,
  token,
  handle,
  password,
  ip,
  body,
  as,
  number,
  reason,
  answers,
  consent,
  independent,
  invited,
  offset = 0,
  doi,
  title,
}) {
  if(op==="nextRow" || op==="answerRow") return rowTask(sql,limit,fail,count,{op,mode,index,answer,source,ip});
  if(op==="moderation") return activity();
  if (op === "count") {
    if (!["visit","club","start","finish","draft","signup","share","weekly","review"].includes(stage)) fail("Unknown step");
    count(source, stage);
    return { ok: true };
  }
  if (op === "participation") {
    const since = Date.parse(new Date().toISOString().slice(0,10)) - 29 * 86400000;
    return {
      totals: sql("SELECT source,stage,sum(n) n FROM participation WHERE day>=date('now','-29 days') GROUP BY source,stage").all(),
      registrations: sql("SELECT count(*) n FROM registrations WHERE created>=?").get(since).n,
      submissions: sql("SELECT count(*) n FROM entries WHERE created>=?").get(since).n,
      pending: sql("SELECT count(*) n FROM entries WHERE status='pending'").get().n,
      reviewers: sql("SELECT count(*) n FROM reviewers").get().n,
      ...sql("SELECT coalesce(sum(n),0) published,count(*) people,coalesce(sum(n>1),0) repeat FROM (SELECT handle,count(*) n FROM entries WHERE status='published' AND (SELECT max(created) FROM votes WHERE entry=entries.number)>=? GROUP BY handle)").get(since),
    };
  }
  if (op === "public")
    return {
      profiles: sql("SELECT handle,orcid FROM profiles WHERE EXISTS(SELECT 1 FROM entries WHERE handle=profiles.handle AND status='published')").all(),
      entries: rows("status='published'"),
      ...sql("SELECT count(*) registrations30d, coalesce(sum(invited),0) viaInvite30d FROM registrations WHERE created>=?").get(Date.now()-30*86400000),
      pendingCount: sql(
        "SELECT count(*) n FROM entries JOIN submitted ON entry=number WHERE status='pending'",
      ).get().n,
    };
  const session = hash(token || "");
  const member = sql(
    "SELECT handle FROM sessions WHERE hash=? AND expires>?",
  ).get(session, Date.now());
  if (op === "me")
    return member
      ? {
          ...member,
          orcid: sql("SELECT orcid FROM profiles WHERE handle=?").get(member.handle)?.orcid || "",
          qualified: qualified(member.handle),
          entries: rows("handle=?", member.handle).map(progress),
          watchlist: sql(
            "SELECT doi,title,created FROM watchlist WHERE handle=? ORDER BY created DESC LIMIT 200",
          ).all(member.handle),
        }
      : { handle: null, entries: [], watchlist: [] };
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
      count(source, "registered");
      sql("INSERT INTO registrations VALUES(?,?,?)").run(handle,Date.now(),invited===true?1:0);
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
  if (as !== member.handle)
    fail("Account changed. Reload and check your name.", 409);
  if (op === "profile") {
    if (!orcid) sql("DELETE FROM profiles WHERE handle=?").run(member.handle);
    else sql("INSERT OR REPLACE INTO profiles VALUES(?,?)").run(member.handle,orcid);
    return { ok:true };
  }
  if (op === "desk") {
    if (!qualified(as)) {
      sql("INSERT OR IGNORE INTO exercises VALUES(?,?,?,?)").run(
        as,
        randomInt(11, 60),
        randomInt(10, 40),
        randomInt(2, 18),
      );
      return {
        exercise: sql("SELECT a,b,c FROM exercises WHERE handle=?").get(as),
      };
    }
    const available = eligible(as, ip);
    const start =
      Number.isInteger(offset) && offset > 0 && offset < available.length
        ? offset
        : 0;
    return {
      available: available.length,
      offset: start,
      work: available
        .slice(start, start + 12)
        .map(({ handle, created, status, publishedAt, reviewLabel, moderation, ...work }) =>
          work.finding?.startsWith("C-")
            ? {
                ...work,
                parent: rows(
                  "number=? AND status='published'",
                  work.finding.slice(2),
                )[0]?.draft,
              }
            : work,
        ),
    };
  }
  if (op === "watch") {
    const cleanDoi = String(doi || "").trim().slice(0, 180);
    if (!cleanDoi) fail("Provide a paper identifier.");
    const count = sql("SELECT count(*) n FROM watchlist WHERE handle=?").get(as).n;
    if (count >= 200) fail("Watchlist limit (200 papers) reached.");
    sql(
      "INSERT INTO watchlist(handle,doi,title,created) VALUES(?,?,?,?) ON CONFLICT(handle,doi) DO UPDATE SET title=excluded.title,created=excluded.created",
    ).run(as, cleanDoi, String(title || cleanDoi).trim().slice(0, 240), Date.now());
    return {
      watched: cleanDoi,
      watchlist: sql(
        "SELECT doi,title,created FROM watchlist WHERE handle=? ORDER BY created DESC LIMIT 200",
      ).all(as),
    };
  }
  if (op === "unwatch") {
    const cleanDoi = String(doi || "").trim().slice(0, 180);
    sql("DELETE FROM watchlist WHERE handle=? AND lower(doi)=lower(?)").run(
      as,
      cleanDoi,
    );
    return {
      unwatched: cleanDoi,
      watchlist: sql(
        "SELECT doi,title,created FROM watchlist WHERE handle=? ORDER BY created DESC LIMIT 200",
      ).all(as),
    };
  }
  if (op === "withdraw") {
    db.exec("BEGIN IMMEDIATE");
    try {
      const target = sql(
        "SELECT number FROM entries WHERE number=? AND handle=? AND status='pending'",
      ).get(number, as);
      if (!target)
        fail("Only your own pending submissions can be withdrawn.", 404);
      sql("DELETE FROM assessments WHERE entry=?").run(number);
      sql("DELETE FROM reproductions WHERE entry=?").run(number);
      sql("DELETE FROM votes WHERE entry=?").run(number);
      sql("DELETE FROM submitted WHERE entry=?").run(number);
      sql("DELETE FROM entries WHERE number=? AND handle=? AND status='pending'").run(
        number,
        as,
      );
      db.exec("COMMIT");
      return { withdrawn: number };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "qualify") {
    limit("quiz:" + as, 4);
    limit("quiz-ip:" + ip, 20);
    const test = sql("SELECT * FROM exercises WHERE handle=?").get(as);
    if (!test) fail("Reload your reviewer check.");
    const { a, b, c } = test;
    if (answers[0] !== a + b || answers[1] !== c * 5 || answers[2] !== "check")
      fail("Check the sum, percentage and interpretation, then try again.");
    sql("INSERT OR IGNORE INTO reviewers VALUES(?,?)").run(as, Date.now());
    sql("DELETE FROM exercises WHERE handle=?").run(as);
    return { qualified: true };
  }
  if (op === "decide") {
    if (
      independent !== true ||
      !["supported", "source", "math", "duplicate", "conduct"].includes(reason)
    )
      fail("Confirm an independent review and choose a reason.");
    if (!qualified(as)) fail("Complete the reviewer check first.", 403);
    limit("review:" + as, 40);
    limit("review-ip:" + ip, 80);
    return decide(as, ip, number, reason, reproduced);
  }
  if (op === "submit") {
    if (consent !== true)
      fail("Reload to read the community review terms before submitting.");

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
    const cm = body.comment;
    if (cm?.replyTo) {
      const parent = rows("number=? AND status='published'", cm.replyTo)[0];
      if (!parent?.comment || parent.comment.doi.toLowerCase() !== cm.doi.toLowerCase())
        fail("Choose a published comment on this paper.");
    }
    const fingerprint = hash(
      JSON.stringify(
        d
          ? [d.doi.toLowerCase(), d.location.trim().toLowerCase(), d.proof]
          : cm
            ? [
                "comment",
                cm.doi.toLowerCase(),
                member.handle,
                cm.location.trim().toLowerCase(),
                cm.body.trim().slice(0, 160).toLowerCase(),
              ]
            : [body.finding, member.handle, body.action],
      ),
    );
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = sql(
        "INSERT OR IGNORE INTO entries(handle,created,body,fingerprint) VALUES(?,?,?,?)",
      ).run(member.handle, Date.now(), JSON.stringify(body), fingerprint);
      if (!result.changes) fail("That contribution is already on file.", 409);
      if(aiReview===true){
        limit("ai:"+ip,6);
        limit("ai-user:"+as,4);
        sql("INSERT INTO assessments(entry,state,automatic) VALUES(?,'queued',?)").run(result.lastInsertRowid,numeric===true && identify(body)?1:0);
      }
      count(source, "submitted");
      sql("INSERT INTO submitted VALUES(?,?)").run(result.lastInsertRowid, ip);
      db.exec("COMMIT");
      return { number: result.lastInsertRowid };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  fail("Unknown action");
}
createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.url === "/health") return res.end('{"ok":true}');
    const local=req.url==="/review-worker" && !req.headers["x-forwarded-for"] && req.headers.host==="127.0.0.1:"+req.socket.localPort;
    const key=local?process.env.PUBBUG_WORKER_KEY:secret;
    if (req.method!=="POST" || (!local && req.url!=="/") || !key || req.headers.authorization!=="Bearer "+key)
      fail("Forbidden", 403);
    let raw = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      raw += part;
      if (raw.length > 32000) fail("Too large", 413);
    }
    res.end(JSON.stringify(local ? worker(JSON.parse(raw)) : await run(JSON.parse(raw))));
  } catch (e) {
    res.statusCode = e.status || 500;
    res.end(
      JSON.stringify({ error: e.status ? e.message : "Store unavailable" }),
    );
  }
}).listen(Number(process.env.PUBBUG_PORT || 3978), "127.0.0.1");
