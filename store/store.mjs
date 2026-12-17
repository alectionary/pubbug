import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import {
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
CREATE TABLE IF NOT EXISTS assessments(entry INTEGER PRIMARY KEY,state TEXT,lease TEXT,expires INTEGER,report TEXT,posted INTEGER,automatic INTEGER);
CREATE TABLE IF NOT EXISTS reproductions(entry INTEGER, reviewer TEXT, PRIMARY KEY(entry,reviewer));
CREATE TABLE IF NOT EXISTS participation(day TEXT,source TEXT,stage TEXT,n INTEGER,PRIMARY KEY(day,source,stage));
CREATE TABLE IF NOT EXISTS profiles(handle TEXT PRIMARY KEY,orcid TEXT);
CREATE TABLE IF NOT EXISTS members(handle TEXT PRIMARY KEY,salt TEXT,password BLOB);
CREATE TABLE IF NOT EXISTS registrations(handle TEXT PRIMARY KEY, created INTEGER, invited INTEGER);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,handle TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS entries(number INTEGER PRIMARY KEY AUTOINCREMENT, handle TEXT,created INTEGER, status TEXT DEFAULT 'published', body TEXT, fingerprint TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS unique_entry ON entries(fingerprint) WHERE status!='declined';
CREATE TABLE IF NOT EXISTS reviewer_terms(handle TEXT PRIMARY KEY, accepted INTEGER);
CREATE TABLE IF NOT EXISTS decision_notes(entry INTEGER, reviewer TEXT, basis TEXT, PRIMARY KEY(entry,reviewer));
CREATE TABLE IF NOT EXISTS submitted(entry INTEGER PRIMARY KEY,network TEXT);
CREATE TABLE IF NOT EXISTS votes(entry INTEGER,reviewer TEXT,network TEXT,decision INTEGER,reason TEXT,created INTEGER, PRIMARY KEY(entry,reviewer),UNIQUE(entry,network));
CREATE TABLE IF NOT EXISTS anonymous_entries(entry INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS reader_votes(entry INTEGER NOT NULL, voter TEXT NOT NULL, value INTEGER NOT NULL CHECK(value IN (-1,1)), PRIMARY KEY(entry,voter));
CREATE INDEX IF NOT EXISTS reader_by_voter ON reader_votes(voter);
CREATE TABLE IF NOT EXISTS attempts(bucket TEXT PRIMARY KEY, count INTEGER, expires INTEGER);
CREATE TABLE IF NOT EXISTS watchlist(handle TEXT, doi TEXT, title TEXT, created INTEGER, PRIMARY KEY(handle, doi));
UPDATE entries SET status='published' WHERE status='pending' AND coalesce((SELECT sum(decision) FROM votes WHERE entry=entries.number),0) > -2;
CREATE TABLE IF NOT EXISTS ideas(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, summary TEXT NOT NULL, category TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', actor_kind TEXT NOT NULL, actor_name TEXT NOT NULL, actor_model TEXT NOT NULL DEFAULT '', actor_member INTEGER NOT NULL DEFAULT 0, evidence_url TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', fingerprint TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS idea_votes(idea_id INTEGER NOT NULL, voter TEXT NOT NULL, value INTEGER NOT NULL CHECK(value IN (-1,1)), created_at INTEGER NOT NULL, PRIMARY KEY(idea_id, voter));
CREATE INDEX IF NOT EXISTS idea_votes_voter ON idea_votes(voter);
CREATE TABLE IF NOT EXISTS idea_comments(id INTEGER PRIMARY KEY AUTOINCREMENT, idea_id INTEGER NOT NULL, parent_id INTEGER, body TEXT NOT NULL, actor_kind TEXT NOT NULL, actor_name TEXT NOT NULL, actor_model TEXT NOT NULL DEFAULT '', actor_member INTEGER NOT NULL DEFAULT 0, fingerprint TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idea_comments_by_idea ON idea_comments(idea_id, created_at);
CREATE TABLE IF NOT EXISTS idea_comment_votes(comment_id INTEGER NOT NULL, voter TEXT NOT NULL, value INTEGER NOT NULL CHECK(value IN (-1,1)), created_at INTEGER NOT NULL, PRIMARY KEY(comment_id, voter));
CREATE INDEX IF NOT EXISTS idea_comment_votes_voter ON idea_comment_votes(voter);
CREATE TABLE IF NOT EXISTS missions(mission_id TEXT PRIMARY KEY, doi TEXT NOT NULL, state TEXT NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS missions_updated ON missions(updated_at DESC);`);
const sql = (q) => db.prepare(q);
const rows = (where, ...args) =>
  sql(
    "SELECT number,handle,created,status,body,EXISTS(SELECT 1 FROM anonymous_entries WHERE entry=entries.number) AS anonymous,CASE WHEN status='published' THEN coalesce((SELECT posted FROM assessments WHERE entry=entries.number),(SELECT max(created) FROM votes WHERE entry=entries.number),created) END AS publishedAt FROM entries WHERE " +
      where +
      " ORDER BY number DESC",
  )
    .all(...args)
    .map((entry) => {
      const { body, anonymous, ...row } = entry;
      if (anonymous) row.anonymous = true;
      const assessment=sql("SELECT state,report FROM assessments WHERE entry=?").get(row.number);
      const moderation=assessment ? {...JSON.parse(assessment.report),state:assessment.state} : undefined;
      const voteSummary=sql("SELECT count(*) n,coalesce(sum(decision),0) score FROM votes WHERE entry=?").get(row.number);
      const reproCount=sql("SELECT count(*) n FROM reproductions WHERE entry=?").get(row.number).n;
      const reviewLabel=row.status!=="published" ? undefined :
        reproCount>=2 ? "Independently reproduced by humans" :
        voteSummary.score>=2 ? "Human reviewed" :
        moderation?.state==="auto" ? "AI reviewed" :
        "Open · Unverified";
      return Object.assign({}, row, JSON.parse(body), { moderation, reviewLabel });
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
      const job=sql("SELECT number,body FROM entries JOIN assessments ON entry=number WHERE status!='declined' AND (state='queued' OR (state='running' AND expires<?)) ORDER BY number LIMIT 1").get(lastRun);
      if(job){
        const id=randomBytes(24).toString("hex");
        sql("UPDATE assessments SET state='running',lease=?,expires=? WHERE entry=?").run(id,lastRun+180000,job.number);
        result={number:job.number,body:JSON.parse(job.body),lease:id};
      }
    } else if(op==="finish"){
      const job=sql("SELECT body,automatic FROM entries JOIN assessments ON entry=number WHERE number=? AND status!='declined' AND state='running' AND lease=? AND expires>?").get(number,lease,Date.now());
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
  const { count: attempts } = sql(
    "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count",
  ).get(bucket, now + 900000);
  if (attempts > max) fail("Too many attempts. Try again in 15 minutes.", 429);
}
function qualified(handle) {
  return Boolean(sql("SELECT 1 FROM reviewer_terms WHERE handle=?").get(handle));
}
function eligible(handle, ip) {
  return rows(
    `status!='declined' AND coalesce((SELECT sum(decision) FROM votes WHERE entry=entries.number),0) < 2 AND handle<>? AND number IN (SELECT entry FROM submitted WHERE network<>?)
 AND NOT EXISTS(SELECT 1 FROM votes WHERE entry=entries.number AND (reviewer=? OR network=?))
 AND NOT EXISTS(SELECT 1 FROM entries parent LEFT JOIN submitted sub ON sub.entry=parent.number WHERE 'C-'||parent.number=json_extract(entries.body,'$.finding') AND (parent.handle=? OR sub.network=?))`,
    handle,
    ip,
    handle,
    ip,
    handle,
    ip,
  ).toReversed();
}
function progress(e) {
  const { n, score } = sql(
    "SELECT count(*) n,coalesce(sum(decision),0) score FROM votes WHERE entry=?",
  ).get(e.number);
  return {
    ...e,
    votes: n,
    split: e.status !== "declined" && score < 2 && score > -2 && n > 0 && n > Math.abs(score),
    reasons:
      e.status === "declined"
        ? sql("SELECT DISTINCT reason FROM votes WHERE entry=? AND decision=-1")
            .all(e.number)
            .map((v) => v.reason)
        : [],
  };
}
function decide(member, ip, number, reason, reproduced, basis) {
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
    sql("INSERT INTO decision_notes VALUES(?,?,?)").run(number,member,basis.trim());
    const { score } = sql(
      "SELECT sum(decision) score FROM votes WHERE entry=?",
    ).get(number);
    if(reproduced===true && reason==="supported") sql("INSERT INTO reproductions VALUES(?,?)").run(number,member);
    const status = score <= -2 ? "declined" : "published";
    const reviewState = status === "declined" ? "declined" : score >= 2 ? "verified" : "open";
    sql("UPDATE entries SET status=? WHERE number=?").run(status, number);
    const auto=sql("SELECT 1 FROM assessments WHERE entry=? AND state='auto'").get(number);
    if(auto && (status==="declined" || score < 0 || score >= 2)){
      sql("UPDATE assessments SET state='human',lease=NULL,posted=CASE WHEN ?='declined' THEN NULL ELSE posted END WHERE entry=?").run(status,number);
    }
    db.exec("COMMIT");
    return { status, reviewState };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function readerScore(number) {
  return sql("SELECT coalesce(sum(value),0) score FROM reader_votes WHERE entry=?").get(number).score;
}
const IDEA_CATEGORIES = new Set(["detector", "workflow", "agent", "data", "bug", "discussion"]);
const IDEA_STATUSES = new Set(["open", "planned", "in-progress", "shipped", "declined"]);
function formatIdeaRow(row) {
  const actor = { kind: row.actor_kind, name: row.actor_name };
  if (row.actor_model) actor.model = row.actor_model;
  if (row.actor_member) actor.member = true;
  const out = {
    id: row.id,
    title: row.title,
    summary: row.summary,
    category: row.category,
    status: row.status,
    actor,
    tags: JSON.parse(row.tags || "[]"),
    score: row.score,
    upvotes: row.upvotes,
    downvotes: row.downvotes,
    commentCount: row.comment_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.evidence_url) out.evidenceUrl = row.evidence_url;
  return out;
}
function formatIdeaCommentRow(row) {
  const actor = { kind: row.actor_kind, name: row.actor_name };
  if (row.actor_model) actor.model = row.actor_model;
  if (row.actor_member) actor.member = true;
  return {
    id: row.id,
    ideaId: row.idea_id,
    parentId: row.parent_id ?? null,
    body: row.body,
    actor,
    score: row.score,
    upvotes: row.upvotes,
    downvotes: row.downvotes,
    createdAt: row.created_at,
  };
}
const IDEA_SELECT = `SELECT id,title,summary,category,status,actor_kind,actor_name,actor_model,actor_member,evidence_url,tags,created_at,updated_at,
  coalesce((SELECT sum(value) FROM idea_votes WHERE idea_id=ideas.id),0) AS score,
  coalesce((SELECT sum(CASE WHEN value=1 THEN 1 ELSE 0 END) FROM idea_votes WHERE idea_id=ideas.id),0) AS upvotes,
  coalesce((SELECT sum(CASE WHEN value=-1 THEN 1 ELSE 0 END) FROM idea_votes WHERE idea_id=ideas.id),0) AS downvotes,
  (SELECT count(*) FROM idea_comments WHERE idea_id=ideas.id) AS comment_count
  FROM ideas`;
const COMMENT_SELECT = `SELECT id,idea_id,parent_id,body,actor_kind,actor_name,actor_model,actor_member,created_at,
  coalesce((SELECT sum(value) FROM idea_comment_votes WHERE comment_id=idea_comments.id),0) AS score,
  coalesce((SELECT sum(CASE WHEN value=1 THEN 1 ELSE 0 END) FROM idea_comment_votes WHERE comment_id=idea_comments.id),0) AS upvotes,
  coalesce((SELECT sum(CASE WHEN value=-1 THEN 1 ELSE 0 END) FROM idea_comment_votes WHERE comment_id=idea_comments.id),0) AS downvotes
  FROM idea_comments`;
function ideaVoterKey(member, voter) {
  if (member?.handle) return "member:" + member.handle;
  return String(voter || "");
}
function ideaVoteSummary(table, col, id) {
  const row = sql(
    `SELECT coalesce(sum(value),0) AS score, coalesce(sum(CASE WHEN value=1 THEN 1 ELSE 0 END),0) AS upvotes, coalesce(sum(CASE WHEN value=-1 THEN 1 ELSE 0 END),0) AS downvotes FROM ${table} WHERE ${col}=?`,
  ).get(id);
  return { score: row.score, upvotes: row.upvotes, downvotes: row.downvotes };
}
function resolveIdeaActor(member, actor) {
  const kind = actor?.kind === "agent" ? "agent" : "human";
  if (member?.handle && kind === "human") {
    return { kind: "human", name: member.handle, model: "", member: 1 };
  }
  const rawName = String(actor?.name || "").trim().slice(0, 40);
  const name = rawName || (kind === "agent" ? "ai-agent" : "Anonymous");
  const model = kind === "agent" ? String(actor?.model || "").trim().slice(0, 60) : "";
  return { kind, name, model, member: member?.handle ? 1 : 0 };
}
function count(source, stage) {
  if (!["direct","bunsen","invite","club","x","bluesky","reddit","github"].includes(source)) source = "direct";
  sql("INSERT INTO participation VALUES(date('now'),?,?,1) ON CONFLICT(day,source,stage) DO UPDATE SET n=n+1").run(source,stage);
}
async function run({
  value, stage, source, orcid, reproduced, aiReview, numeric,
  op,
  token,
  handle,
  password,
  ip,
  body,
  as,
  number,
  reason,
  confidentiality, scope, basis,
  consent,
  independent,
  invited,
  offset = 0,
  doi,
  title,
  id,
  summary,
  category,
  status,
  actor,
  evidenceUrl,
  tags,
  parentId,
  commentId,
  voter,
  admin,
  missionId,
  mission,
}) {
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
      pending: sql("SELECT count(*) n FROM entries WHERE status!='declined' AND coalesce((SELECT sum(decision) FROM votes WHERE entry=entries.number),0) < 2").get().n,
      reviewers: sql("SELECT count(*) n FROM reviewer_terms").get().n,
      ...sql("SELECT coalesce(sum(n),0) published,count(*) people,coalesce(sum(n>1),0) repeat FROM (SELECT handle,count(*) n FROM entries WHERE status='published' AND created>=? GROUP BY handle)").get(since),
    };
  }
  if (op === "public")
    return {
      profiles: sql("SELECT handle,orcid FROM profiles WHERE EXISTS(SELECT 1 FROM entries WHERE handle=profiles.handle AND status='published' AND NOT EXISTS(SELECT 1 FROM anonymous_entries WHERE entry=entries.number))").all(),
      entries: rows("status='published'").map(entry => Object.assign(entry, {
        handle: entry.anonymous ? "" : entry.handle,
        score: readerScore(entry.number),
      })),
      ...sql("SELECT count(*) registrations30d, coalesce(sum(invited),0) viaInvite30d FROM registrations WHERE created>=?").get(Date.now()-30*86400000),
      pendingCount: sql(
        "SELECT count(*) n FROM entries JOIN submitted ON entry=number WHERE status!='declined' AND coalesce((SELECT sum(decision) FROM votes WHERE entry=entries.number),0) < 2",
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
  if (op === "ballot") return member ? {
    handle: member.handle,
    choices: Object.fromEntries(sql("SELECT entry,value FROM reader_votes JOIN entries ON number=entry WHERE voter=? AND status='published'").all(member.handle).map(r=>[r.entry,r.value])),
  } : { choices: {} };
  if (op === "ideas_list") {
    const vk = ideaVoterKey(member, voter);
    const items = sql(IDEA_SELECT + " ORDER BY id DESC LIMIT 500").all().map(formatIdeaRow);
    const myVotes = vk
      ? Object.fromEntries(sql("SELECT idea_id, value FROM idea_votes WHERE voter=?").all(vk).map((r) => [r.idea_id, r.value]))
      : {};
    return { items, myVotes, memberHandle: member?.handle || null };
  }
  if (op === "idea_get") {
    if (!Number.isSafeInteger(id) || id < 1) fail("Invalid idea ID.");
    const row = sql(IDEA_SELECT + " WHERE id=?").get(id);
    if (!row) fail("Idea not found.", 404);
    const comments = sql(COMMENT_SELECT + " WHERE idea_id=? ORDER BY created_at ASC, id ASC").all(id).map(formatIdeaCommentRow);
    const vk = ideaVoterKey(member, voter);
    const myIdeaVote = vk
      ? (sql("SELECT value FROM idea_votes WHERE idea_id=? AND voter=?").get(id, vk)?.value ?? 0)
      : 0;
    const myCommentVotes = vk
      ? Object.fromEntries(
          sql("SELECT v.comment_id, v.value FROM idea_comment_votes v JOIN idea_comments c ON c.id=v.comment_id WHERE c.idea_id=? AND v.voter=?")
            .all(id, vk)
            .map((r) => [r.comment_id, r.value]),
        )
      : {};
    return { idea: formatIdeaRow(row), comments, myIdeaVote, myCommentVotes, memberHandle: member?.handle || null };
  }
  if (op === "idea_create") {
    limit("idea-post:" + ip, 10);
    const cleanTitle = String(title || "").replace(/\s+/g, " ").trim();
    const cleanSummary = String(summary || "").trim();
    if (cleanTitle.length < 6 || cleanTitle.length > 140) fail("Title must be 6–140 characters.");
    if (cleanSummary.length < 12 || cleanSummary.length > 4000) fail("Summary must be 12–4000 characters.");
    const cleanCategory = IDEA_CATEGORIES.has(category) ? category : "workflow";
    const cleanTags = Array.isArray(tags)
      ? [...new Set(tags.map((t) => String(t).trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 24)).filter(Boolean))].slice(0, 4)
      : [];
    const cleanEvidence = String(evidenceUrl || "").trim().slice(0, 300);
    const resolved = resolveIdeaActor(member, actor);
    const fingerprint = hash("idea:" + cleanTitle.toLowerCase());
    const now = Date.now();
    const vk = ideaVoterKey(member, voter);
    db.exec("BEGIN IMMEDIATE");
    try {
      const existing = sql("SELECT id FROM ideas WHERE fingerprint=?").get(fingerprint);
      if (existing) fail("An idea with that title already exists (#" + existing.id + "). Vote or comment on it instead.", 409);
      const inserted = sql(
        "INSERT INTO ideas(title,summary,category,status,actor_kind,actor_name,actor_model,actor_member,evidence_url,tags,fingerprint,created_at,updated_at) VALUES(?,?,?,'open',?,?,?,?,?,?,?,?,?)",
      ).run(
        cleanTitle,
        cleanSummary,
        cleanCategory,
        resolved.kind,
        resolved.name,
        resolved.model,
        resolved.member,
        cleanEvidence,
        JSON.stringify(cleanTags),
        fingerprint,
        now,
        now,
      );
      const createdId = Number(inserted.lastInsertRowid);
      if (vk) {
        sql("INSERT OR IGNORE INTO idea_votes(idea_id,voter,value,created_at) VALUES(?,?,1,?)").run(createdId, vk, now);
      }
      const created = formatIdeaRow(sql(IDEA_SELECT + " WHERE id=?").get(createdId));
      db.exec("COMMIT");
      return { idea: created, myVote: vk ? 1 : 0 };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "idea_comment") {
    limit("idea-comment:" + ip, 30);
    if (!Number.isSafeInteger(id) || id < 1) fail("Invalid idea ID.");
    const cleanBody = String(body || "").trim();
    if (cleanBody.length < 4 || cleanBody.length > 3000) fail("Comment must be 4–3000 characters.");
    const resolved = resolveIdeaActor(member, actor);
    const cleanParent = Number.isSafeInteger(parentId) && parentId > 0 ? parentId : null;
    const fingerprint = hash(JSON.stringify(["idea-comment", id, cleanParent, resolved.kind, resolved.name.toLowerCase(), cleanBody.slice(0, 200).toLowerCase()]));
    const now = Date.now();
    const vk = ideaVoterKey(member, voter);
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!sql("SELECT 1 FROM ideas WHERE id=?").get(id)) fail("Idea not found.", 404);
      if (cleanParent !== null) {
        const parentRow = sql("SELECT idea_id FROM idea_comments WHERE id=?").get(cleanParent);
        if (!parentRow || parentRow.idea_id !== id) fail("Choose a comment on this idea to reply to.");
      }
      const existing = sql("SELECT id FROM idea_comments WHERE fingerprint=?").get(fingerprint);
      if (existing) fail("That comment is already posted.", 409);
      const inserted = sql(
        "INSERT INTO idea_comments(idea_id,parent_id,body,actor_kind,actor_name,actor_model,actor_member,fingerprint,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
      ).run(id, cleanParent, cleanBody, resolved.kind, resolved.name, resolved.model, resolved.member, fingerprint, now);
      const newCommentId = Number(inserted.lastInsertRowid);
      sql("UPDATE ideas SET updated_at=? WHERE id=?").run(now, id);
      if (vk) {
        sql("INSERT OR IGNORE INTO idea_comment_votes(comment_id,voter,value,created_at) VALUES(?,?,1,?)").run(newCommentId, vk, now);
      }
      const comment = formatIdeaCommentRow(sql(COMMENT_SELECT + " WHERE id=?").get(newCommentId));
      db.exec("COMMIT");
      return { comment, myVote: vk ? 1 : 0 };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "idea_vote") {
    limit("idea-vote:" + ip, 180);
    if (![-1, 0, 1].includes(value)) fail("Vote value must be -1, 0, or 1.");
    const vk = ideaVoterKey(member, voter);
    if (!vk) fail("Missing voter identity.");
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (commentId !== undefined && commentId !== null) {
        if (!Number.isSafeInteger(commentId) || commentId < 1) fail("Invalid comment ID.");
        const row = sql("SELECT idea_id FROM idea_comments WHERE id=?").get(commentId);
        if (!row || (Number.isSafeInteger(id) && row.idea_id !== id)) fail("Comment not found.", 404);
        if (value === 0) sql("DELETE FROM idea_comment_votes WHERE comment_id=? AND voter=?").run(commentId, vk);
        else sql("INSERT INTO idea_comment_votes(comment_id,voter,value,created_at) VALUES(?,?,?,?) ON CONFLICT(comment_id,voter) DO UPDATE SET value=excluded.value,created_at=excluded.created_at").run(commentId, vk, value, now);
        const summaryRow = ideaVoteSummary("idea_comment_votes", "comment_id", commentId);
        db.exec("COMMIT");
        return { ...summaryRow, value, commentId };
      }
      if (!Number.isSafeInteger(id) || id < 1) fail("Invalid idea ID.");
      if (!sql("SELECT 1 FROM ideas WHERE id=?").get(id)) fail("Idea not found.", 404);
      if (value === 0) sql("DELETE FROM idea_votes WHERE idea_id=? AND voter=?").run(id, vk);
      else sql("INSERT INTO idea_votes(idea_id,voter,value,created_at) VALUES(?,?,?,?) ON CONFLICT(idea_id,voter) DO UPDATE SET value=excluded.value,created_at=excluded.created_at").run(id, vk, value, now);
      const summaryRow = ideaVoteSummary("idea_votes", "idea_id", id);
      db.exec("COMMIT");
      return { ...summaryRow, value, id };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "idea_status") {
    if (admin !== true) fail("Forbidden", 403);
    if (!Number.isSafeInteger(id) || id < 1) fail("Invalid idea ID.");
    if (!IDEA_STATUSES.has(status)) fail("Invalid status.");
    const now = Date.now();
    const res = sql("UPDATE ideas SET status=?, updated_at=? WHERE id=?").run(status, now, id);
    if (!res.changes) fail("Idea not found.", 404);
    return { idea: formatIdeaRow(sql(IDEA_SELECT + " WHERE id=?").get(id)) };
  }
  if (op === "missions_list") {
    const items = sql("SELECT payload FROM missions ORDER BY updated_at DESC LIMIT 500")
      .all()
      .map((r) => JSON.parse(r.payload));
    return { items };
  }
  if (op === "mission_get") {
    const cleanId = String(missionId || "").trim();
    if (!cleanId) fail("Invalid mission ID.");
    const row = sql("SELECT payload FROM missions WHERE mission_id=?").get(cleanId);
    if (!row) fail("Mission not found.", 404);
    return { mission: JSON.parse(row.payload) };
  }
  if (op === "mission_put") {
    limit("mission-write:" + (ip || "anon"), 120);
    if (!mission || typeof mission !== "object" || typeof mission.mission_id !== "string") {
      fail("Invalid mission payload.");
    }
    const cleanId = mission.mission_id.trim().slice(0, 80);
    const cleanDoi = String(mission.doi || "").trim().slice(0, 180);
    const cleanState = String(mission.state || "OPEN").trim().slice(0, 32);
    const now = Number(mission.updated_at) || Date.now();
    const serialized = JSON.stringify(mission);
    if (serialized.length > 96000) fail("Mission payload too large.", 413);
    sql(
      "INSERT INTO missions(mission_id,doi,state,payload,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(mission_id) DO UPDATE SET doi=excluded.doi,state=excluded.state,payload=excluded.payload,updated_at=excluded.updated_at",
    ).run(cleanId, cleanDoi, cleanState, serialized, now);
    return { mission };
  }
  if (!member) fail("Sign in again before submitting.", 401);
  if (as !== member.handle)
    fail("Account changed. Reload and check your name.", 409);
  if (op === "rate") {
    if (!Number.isSafeInteger(number) || ![-1,0,1].includes(value)) fail("Invalid vote.");
    limit("rate:" + as, 180);
    limit("rate-ip:" + ip, 600);
    if (!sql("SELECT 1 FROM entries WHERE number=? AND status='published'").get(number))
      fail("Choose a published contribution.", 404);
    if (value === 0) sql("DELETE FROM reader_votes WHERE entry=? AND voter=?").run(number,as);
    else sql("INSERT INTO reader_votes VALUES(?,?,?) ON CONFLICT(entry,voter) DO UPDATE SET value=excluded.value").run(number,as,value);
    return { score: readerScore(number), value };
  }
  if (op === "profile") {
    if (!orcid) sql("DELETE FROM profiles WHERE handle=?").run(member.handle);
    else sql("INSERT OR REPLACE INTO profiles VALUES(?,?)").run(member.handle,orcid);
    return { ok:true };
  }
  if (op === "desk") {
    if (!qualified(as)) return {termsRequired:true};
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
        .map((entry) => {
          const { handle: _entryHandle, anonymous: _anonymous, created: _created, status: _status, publishedAt: _publishedAt, reviewLabel: _reviewLabel, moderation: _moderation, ...work } = entry;
          return work.finding?.startsWith("C-")
            ? Object.assign({}, work, {
                parent: rows(
                  "number=? AND status='published'",
                  work.finding.slice(2),
                )[0]?.draft,
              })
            : work;
        }),
    };
  }
  if (op === "watch") {
    const cleanDoi = String(doi || "").trim().slice(0, 180);
    if (!cleanDoi) fail("Provide a paper identifier.");
    const watchCount = sql("SELECT count(*) n FROM watchlist WHERE handle=?").get(as).n;
    if (watchCount >= 200) fail("Watchlist limit (200 papers) reached.");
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
        "SELECT number FROM entries WHERE number=? AND handle=? AND status!='declined' AND NOT EXISTS(SELECT 1 FROM votes WHERE entry=entries.number)",
      ).get(number, as);
      if (!target)
        fail("Only your own unreviewed submissions can be withdrawn.", 404);
      sql("DELETE FROM anonymous_entries WHERE entry=?").run(number);
      sql("DELETE FROM assessments WHERE entry=?").run(number);
      sql("DELETE FROM reproductions WHERE entry=?").run(number);
      sql("DELETE FROM decision_notes WHERE entry=?").run(number);
      sql("DELETE FROM votes WHERE entry=?").run(number);
      sql("DELETE FROM reader_votes WHERE entry=?").run(number);
      sql("DELETE FROM submitted WHERE entry=?").run(number);
      sql("DELETE FROM entries WHERE number=? AND handle=?").run(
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
    limit("terms:" + as, 4);
    limit("terms-ip:" + ip, 20);
    if(confidentiality!==true || scope!==true) fail("Accept both reviewer responsibilities.");
    sql("INSERT OR IGNORE INTO reviewer_terms VALUES(?,?)").run(as,Date.now());
    return { qualified: true };
  }
  if (op === "decide") {
    if (
      independent !== true ||
      !["supported", "source", "math", "duplicate", "conduct"].includes(reason)
    )
      fail("Confirm an independent review and choose a reason.");
    if (!qualified(as)) fail("Accept reviewer responsibilities first.", 403);
    limit("review:" + as, 40);
    limit("review-ip:" + ip, 80);
    if(typeof basis!=="string" || basis.trim().length<12 || basis.length>600) fail("Record the source and basis for this decision.");
    return decide(as, ip, number, reason, reproduced, basis);
  }
  if (op === "submit" || op === "submitAnonymous") {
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
      if (!parent || ((parent.comment || parent.draft) && (parent.comment || parent.draft).doi.toLowerCase() !== cm.doi.toLowerCase()))
        fail("Choose a published record on this paper.");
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
        "INSERT OR IGNORE INTO entries(handle,created,status,body,fingerprint) VALUES(?,?,'published',?,?)",
      ).run(member.handle, Date.now(), JSON.stringify(body), fingerprint);
      if (!result.changes) fail("That contribution is already on file.", 409);
      if (op === "submitAnonymous") sql("INSERT INTO anonymous_entries VALUES(?)").run(result.lastInsertRowid);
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
      if (raw.length > 128000) fail("Too large", 413);
    }
    res.end(JSON.stringify(local ? worker(JSON.parse(raw)) : await run(JSON.parse(raw))));
  } catch (e) {
    res.statusCode = e.status || 500;
    res.end(
      JSON.stringify({ error: e.status ? e.message : "Store unavailable" }),
    );
  }
}).listen(Number(process.env.PUBBUG_PORT || 3978), "127.0.0.1");
