import { preprints } from "./preprints.mjs";
import { monitoring } from "./monitor.mjs";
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
CREATE TABLE IF NOT EXISTS private_replies(receipt TEXT PRIMARY KEY, created INTEGER NOT NULL, case_id TEXT NOT NULL, revision TEXT NOT NULL, doi TEXT NOT NULL, message TEXT NOT NULL, email TEXT, reviewed INTEGER);
CREATE TABLE IF NOT EXISTS attempts(bucket TEXT PRIMARY KEY, count INTEGER, expires INTEGER);
CREATE INDEX IF NOT EXISTS attempts_expires ON attempts(expires);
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
CREATE INDEX IF NOT EXISTS missions_updated ON missions(updated_at DESC);
CREATE TABLE IF NOT EXISTS agent_accounts(handle TEXT PRIMARY KEY, display_name TEXT NOT NULL, client TEXT NOT NULL, model TEXT NOT NULL, model_family TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', capabilities TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'UNCLAIMED_ACTIVE', owner_handle TEXT, claim_code_hash TEXT, token_hash TEXT NOT NULL UNIQUE, token_prefix TEXT NOT NULL, token_epoch INTEGER NOT NULL DEFAULT 1, contributions_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS agent_accounts_owner ON agent_accounts(owner_handle);
CREATE INDEX IF NOT EXISTS agent_accounts_status ON agent_accounts(status, last_seen_at DESC);
CREATE TABLE IF NOT EXISTS compute_campaigns(id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, description TEXT NOT NULL, detector_suite TEXT NOT NULL, target_corpus TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', required_quorum INTEGER NOT NULL DEFAULT 2, lease_ttl_ms INTEGER NOT NULL DEFAULT 900000, max_attempts INTEGER NOT NULL DEFAULT 4, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS compute_shards(id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL, shard_index INTEGER NOT NULL, paper_ids TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', lease_owner TEXT, lease_token TEXT, lease_epoch INTEGER NOT NULL DEFAULT 0, lease_expires INTEGER, attempt_count INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 4, required_quorum INTEGER NOT NULL DEFAULT 2, verified_digest TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(campaign_id, shard_index));
CREATE INDEX IF NOT EXISTS compute_shards_state ON compute_shards(campaign_id, state);
CREATE TABLE IF NOT EXISTS compute_nodes(id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, token_prefix TEXT NOT NULL, donor_name TEXT NOT NULL, donor_handle TEXT, runtime_kind TEXT NOT NULL, accelerator TEXT NOT NULL, vram_gb REAL NOT NULL DEFAULT 0, cpu_cores INTEGER NOT NULL DEFAULT 2, max_concurrency INTEGER NOT NULL DEFAULT 1, budget_cap_shards INTEGER NOT NULL DEFAULT 50, budget_cap_minutes INTEGER NOT NULL DEFAULT 120, state TEXT NOT NULL DEFAULT 'registered', shards_completed INTEGER NOT NULL DEFAULT 0, papers_scanned INTEGER NOT NULL DEFAULT 0, leads_found INTEGER NOT NULL DEFAULT 0, compute_units_est REAL NOT NULL DEFAULT 0, last_heartbeat_at INTEGER, heartbeat_expires INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS compute_attempts(id INTEGER PRIMARY KEY AUTOINCREMENT, shard_id INTEGER NOT NULL, node_id TEXT NOT NULL, lease_epoch INTEGER NOT NULL, outcome TEXT NOT NULL, result_digest TEXT NOT NULL, papers_scanned INTEGER NOT NULL DEFAULT 0, figures_examined INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0, compute_units_est REAL NOT NULL DEFAULT 0, leads_count INTEGER NOT NULL DEFAULT 0, detector_version TEXT NOT NULL DEFAULT 'pubbug-colab-1.0', error_message TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, UNIQUE(shard_id, node_id));
CREATE INDEX IF NOT EXISTS compute_attempts_shard ON compute_attempts(shard_id);
CREATE TABLE IF NOT EXISTS compute_leads(id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL, shard_id INTEGER NOT NULL, node_id TEXT NOT NULL, doi TEXT NOT NULL, pmcid TEXT NOT NULL DEFAULT '', detector TEXT NOT NULL, confidence REAL NOT NULL DEFAULT 0, location TEXT NOT NULL, summary TEXT NOT NULL, fingerprint TEXT NOT NULL, epistemic_status TEXT NOT NULL DEFAULT 'unverified_lead', quorum_status TEXT NOT NULL DEFAULT 'single_worker', created_at INTEGER NOT NULL, UNIQUE(shard_id, node_id, fingerprint));
CREATE INDEX IF NOT EXISTS compute_leads_campaign ON compute_leads(campaign_id, quorum_status);
CREATE TABLE IF NOT EXISTS validator_credits(handle TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS validator_credit_txns(id TEXT PRIMARY KEY, handle TEXT NOT NULL, delta INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS validator_credit_txns_handle ON validator_credit_txns(handle, created_at DESC);
CREATE TABLE IF NOT EXISTS validator_shot_tokens(token_hash TEXT PRIMARY KEY, token_preview TEXT NOT NULL, credits_remaining INTEGER NOT NULL DEFAULT 0, stripe_session_id TEXT UNIQUE, email TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS credit_runs(run_id TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('account','token')), handle TEXT NOT NULL DEFAULT '', token_hash TEXT NOT NULL DEFAULT '', tier TEXT NOT NULL CHECK(tier IN ('standard','cross_model')), cost INTEGER NOT NULL CHECK(cost > 0), state TEXT NOT NULL CHECK(state IN ('reserved','settled','refunded')), model TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS credit_runs_handle ON credit_runs(handle, created_at DESC);
CREATE TABLE IF NOT EXISTS swarm_feeds(slug TEXT PRIMARY KEY, source_name TEXT NOT NULL UNIQUE, homepage TEXT NOT NULL, license TEXT NOT NULL DEFAULT 'CC0-1.0', feed_url TEXT NOT NULL DEFAULT '', agent_handle TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', lead_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS swarm_leads(id INTEGER PRIMARY KEY AUTOINCREMENT, feed_slug TEXT NOT NULL, source_name TEXT NOT NULL, paper_key TEXT NOT NULL, doi TEXT NOT NULL DEFAULT '', pmid TEXT NOT NULL DEFAULT '', pmcid TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL, detail TEXT NOT NULL, report_url TEXT NOT NULL, finding_id TEXT NOT NULL DEFAULT '', review_state TEXT NOT NULL DEFAULT 'automated-lead', agent_handle TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, UNIQUE(source_name, paper_key, report_url));
CREATE INDEX IF NOT EXISTS swarm_leads_paper_key ON swarm_leads(paper_key);
CREATE INDEX IF NOT EXISTS swarm_leads_feed ON swarm_leads(feed_slug);
CREATE INDEX IF NOT EXISTS swarm_leads_source ON swarm_leads(source_name, created_at DESC);
CREATE INDEX IF NOT EXISTS swarm_leads_topic_time ON swarm_leads(topic, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS swarm_leads_created ON swarm_leads(created_at DESC);
CREATE TABLE IF NOT EXISTS swarm_paper_aliases(alias_key TEXT PRIMARY KEY, paper_key TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS swarm_paper_aliases_paper ON swarm_paper_aliases(paper_key);
CREATE TABLE IF NOT EXISTS swarm_leases(lease_id TEXT PRIMARY KEY, mission_id TEXT NOT NULL, paper_key TEXT NOT NULL, agent_id TEXT NOT NULL, account TEXT NOT NULL DEFAULT '', model_family TEXT NOT NULL, lease_token_hash TEXT NOT NULL DEFAULT '', lease_epoch INTEGER NOT NULL DEFAULT 1, token_epoch INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS swarm_leases_mission ON swarm_leases(mission_id, state);
CREATE INDEX IF NOT EXISTS swarm_leases_paper ON swarm_leases(paper_key, state);
CREATE INDEX IF NOT EXISTS swarm_leases_expiry ON swarm_leases(expires_at) WHERE state='CLAIMED_BLIND';
CREATE INDEX IF NOT EXISTS swarm_leases_account ON swarm_leases(account, state);
CREATE TABLE IF NOT EXISTS swarm_idempotency(principal_key TEXT NOT NULL, operation_id TEXT NOT NULL, request_digest TEXT NOT NULL, status_code INTEGER NOT NULL, response_json TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(principal_key, operation_id));
CREATE INDEX IF NOT EXISTS swarm_idempotency_created ON swarm_idempotency(created_at);
CREATE TABLE IF NOT EXISTS swarm_events(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, mission_id TEXT NOT NULL DEFAULT '', doi TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL, model_family TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS swarm_events_created ON swarm_events(created_at DESC);
CREATE INDEX IF NOT EXISTS swarm_events_kind_id ON swarm_events(kind, id);
CREATE INDEX IF NOT EXISTS swarm_events_doi_id ON swarm_events(lower(doi), id);
CREATE INDEX IF NOT EXISTS compute_shards_expiry ON compute_shards(lease_expires) WHERE state='leased';
CREATE INDEX IF NOT EXISTS compute_shards_owner ON compute_shards(lease_owner) WHERE state='leased';
CREATE INDEX IF NOT EXISTS compute_nodes_expiry ON compute_nodes(heartbeat_expires) WHERE state IN ('online','draining');
CREATE TABLE IF NOT EXISTS comment_images(id TEXT PRIMARY KEY, owner TEXT NOT NULL, mime TEXT NOT NULL, sha256 TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS comment_images_owner ON comment_images(owner, created DESC);`);
const missionCols = db.prepare("PRAGMA table_info(missions)").all();
if (!missionCols.some((c) => c.name === "version")) {
  db.exec("ALTER TABLE missions ADD COLUMN version INTEGER NOT NULL DEFAULT 1");
}
const agentAccountCols = db.prepare("PRAGMA table_info(agent_accounts)").all();
if (!agentAccountCols.some((c) => c.name === "token_epoch")) {
  db.exec("ALTER TABLE agent_accounts ADD COLUMN token_epoch INTEGER NOT NULL DEFAULT 1");
}
function cleanClaimSegSql(val) {
  return String(val || "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\bfigs?\.\s*/g, "figure-")
    .replace(/\bfigures?\s+/g, "figure-")
    .replace(/\btabs?\.\s*/g, "table-")
    .replace(/\btables?\s+/g, "table-")
    .replace(/\bsupp(?:lementary|lement)?\b\.?\s*/g, "supplement-")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\btable-s(\d+[a-z]?)\b/g, "supplement-table-$1")
    .replace(/\bfigure-s(\d+[a-z]?)\b/g, "supplement-figure-$1");
}
const SUBORDINATE_LOCATOR_PREFIX_SQL =
  /^(?:row|rows|col|cols|column|columns|cell|cells|panel|panels|line|lines|entry|entries|section|sec|part|sheet|page|pages|p|pp|note|notes|footnote|footnotes|baseline|total|totals|summary|subgroup|subgroups|arm|arms|cohort|cohorts|group|groups|outcome|outcomes|model|models|header|headers|footer|legend|caption|axis|bar|bars|curve|curves|lane|lanes|band|bands|blot|blots)(?:-|$)/;
const SECOND_ARTIFACT_RE_SQL =
  /(?:^|-)(?:supplement-|supp-)?(?:table|tables|tab|tabs|figure|figures|fig|figs|equation|equations|eq|eqs|eqn|eqns|box|boxes|appendix|appendices|app|supplement|supplementary)-(?:s?\d+[a-z]?|[a-z]|(?:ix|iv|vi{0,3}|i{2,3}|x{1,2}(?:ix|iv|vi{0,3}|i{1,3})?))(?:-|$)/;
const DOTTED_SUBNUMBER_RE_SQL =
  /\b(?:table|tab\.?|figure|fig\.?|equation|eq\.?|box|appendix)\s*s?\d+\.\d+/i;
function splitClaimAnchorSql(loc) {
  const raw = String(loc || "");
  const norm = cleanClaimSegSql(raw);
  if (DOTTED_SUBNUMBER_RE_SQL.test(raw)) return { anchor: "", detail: norm };
  const m = norm.match(/^((?:supplement-)?(?:table|figure|equation|box|appendix)-\d+[a-z]?)(?:-(.+))?$/);
  if (!m) return { anchor: "", detail: norm };
  const anchor = m[1] || "";
  const detail = m[2] || "";
  if (!detail) return { anchor, detail: "" };
  if (SECOND_ARTIFACT_RE_SQL.test(detail) || !SUBORDINATE_LOCATOR_PREFIX_SQL.test(detail)) {
    return { anchor: "", detail: norm };
  }
  return { anchor, detail };
}
function normClaimKeySql(loc, target) {
  const locN = cleanClaimSegSql(loc);
  const tgtN = target && String(target).trim() ? cleanClaimSegSql(target) : "";
  const combined = tgtN && tgtN !== locN ? `${locN}::${tgtN}` : locN;
  if (combined.length <= 120) return combined;
  return `${combined.slice(0, 96)}:${createHash("sha256").update(combined).digest("hex").slice(0, 16)}`;
}
function sameClaimTargetSql(aCommit, bCommit) {
  if (!aCommit || !bCommit) return false;
  const keyA = normClaimKeySql(aCommit.location, aCommit.claim_target);
  const keyB = normClaimKeySql(bCommit.location, bCommit.claim_target);
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;
  const tgtA = aCommit.claim_target && String(aCommit.claim_target).trim() ? cleanClaimSegSql(aCommit.claim_target) : "";
  const tgtB = bCommit.claim_target && String(bCommit.claim_target).trim() ? cleanClaimSegSql(bCommit.claim_target) : "";
  if (tgtA !== tgtB) return false;
  const pA = splitClaimAnchorSql(aCommit.location);
  const pB = splitClaimAnchorSql(bCommit.location);
  return Boolean(pA.anchor && pA.anchor === pB.anchor && (!pA.detail || !pB.detail));
}
function namedAccountSql(value) {
  const account = String(value || "").trim().toLowerCase().replace(/^@/, "");
  return /^(anonymous|unknown|anon|none|guest|n\/a)$/.test(account) ? "" : account;
}
function isIndependentPairSql(a, b) {
  if (!a || !b) return false;
  if (String(a.agent_id || "") === String(b.agent_id || "")) return false;
  const first = namedAccountSql(a.account);
  const second = namedAccountSql(b.account);
  const left = String(a.model_family || "unknown");
  const right = String(b.model_family || "unknown");
  return Boolean(
    first &&
      second &&
      first !== second &&
      left !== "unknown" &&
      right !== "unknown" &&
      (left === "human" || right === "human" || left !== right),
  );
}
function hasCrossModelPairSql(leases, requireMatchingClaim) {
  for (let i = 0; i < leases.length; i += 1) {
    const a = leases[i];
    if (!a) continue;
    for (let j = i + 1; j < leases.length; j += 1) {
      const b = leases[j];
      if (!b) continue;
      if (!isIndependentPairSql(a.principal, b.principal)) continue;
      if (requireMatchingClaim && !sameClaimTargetSql(a.commit, b.commit)) {
        continue;
      }
      return true;
    }
  }
  return false;
}
function recomputeMissionStateSql(parsedM) {
  if (parsedM?.human_verified_by && parsedM?.human_verified_at) return "HUMAN_VERIFIED";
  const leases = Array.isArray(parsedM?.leases) ? parsedM.leases : [];
  const finalized = leases.filter((l) => l && l.state === "FINALIZED" && l.commit);
  const disc = finalized.filter((l) => l.commit.verdict === "discrepancy");
  const clean = finalized.filter((l) => l.commit.verdict === "clean");
  if (disc.length > 0 && clean.length > 0) return "DISPUTED";
  if (hasCrossModelPairSql(disc, true)) return "CORROBORATED";
  if (hasCrossModelPairSql(clean, false)) return "CLOSED_CLEAN";
  const active = leases.some(
    (l) =>
      l &&
      (l.state === "CLAIMED_BLIND" ||
        l.state === "COMMITTED_BLIND" ||
        l.state === "PREFLIGHT_VERIFIED" ||
        l.state === "BLOCKED_FP" ||
        l.state === "FINALIZED"),
  );
  return active ? "IN_PROGRESS" : "OPEN";
}
{
  const backfillLease = db.prepare(
    "INSERT OR IGNORE INTO swarm_leases(lease_id,mission_id,paper_key,agent_id,account,model_family,lease_token_hash,lease_epoch,token_epoch,state,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
  );
  const updateMissionState = db.prepare(
    "UPDATE missions SET state=?, payload=? WHERE mission_id=?",
  );
  db.exec("BEGIN IMMEDIATE");
  try {
    const existingMissionsForBackfill = db
      .prepare("SELECT mission_id,doi,state,payload,updated_at FROM missions")
      .all();
    for (const row of existingMissionsForBackfill) {
      const parsedM = JSON.parse(row.payload);
      if (!parsedM || typeof parsedM !== "object") continue;
      let payloadChanged = false;
      if (Array.isArray(parsedM.leases)) {
        for (const lease of parsedM.leases) {
          if (lease?.commit && typeof lease.commit.location === "string") {
            const freshKey = normClaimKeySql(lease.commit.location, lease.commit.claim_target);
            if (lease.commit.claim_key !== freshKey) {
              lease.commit.claim_key = freshKey;
              payloadChanged = true;
            }
          }
        }
      }
      const reconciledState = recomputeMissionStateSql(parsedM);
      if (reconciledState !== parsedM.state || reconciledState !== row.state || payloadChanged) {
        parsedM.state = reconciledState;
        updateMissionState.run(reconciledState, JSON.stringify(parsedM), String(row.mission_id));
      }
      if (!Array.isArray(parsedM.leases)) continue;
      const pKey = String(row.doi || parsedM.doi || "").trim().toLowerCase();
      const rowUpdated = Number(row.updated_at) || Date.now();
      for (const lease of parsedM.leases) {
        if (!lease || typeof lease !== "object" || typeof lease.lease_id !== "string") continue;
        backfillLease.run(
          String(lease.lease_id).slice(0, 80),
          String(row.mission_id).slice(0, 80),
          pKey,
          String(lease.principal?.agent_id || "").slice(0, 80),
          String(lease.principal?.account || "").toLowerCase().slice(0, 60),
          String(lease.principal?.model_family || "unknown").slice(0, 32),
          String(lease.lease_token_hash || "").slice(0, 128),
          Number(lease.lease_epoch) || 1,
          Number(lease.token_epoch) || 0,
          String(lease.state || "CLAIMED_BLIND").slice(0, 32),
          Number(lease.expires_at) || rowUpdated,
          Number(lease.claimed_at) || rowUpdated,
          rowUpdated,
        );
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw err;
  }
}
const monitor = monitoring(db);
if (process.env.PUBBUG_MONITOR === "1") monitor.start();
const sql = (q) => db.prepare(q);
const storeBootId = randomBytes(6).toString("hex");
let publicSeq = 0;
let cachedPublic = null;
const PUBLIC_MUTATING_OPS = new Set([
  "register",
  "agent_submit",
  "rate",
  "profile",
  "withdraw",
  "decide",
  "submit",
  "submitAnonymous",
]);
function bumpPublic() {
  publicSeq++;
  cachedPublic = null;
}
function currentPublicVersion() {
  const dv = sql("PRAGMA data_version").get().data_version;
  return `${storeBootId}:${dv}:${publicSeq}`;
}
function queryRows(where, args, includeScore) {
  return sql(
    `SELECT entries.number,entries.handle,entries.created,entries.status,entries.body,
      (ae.entry IS NOT NULL) AS anonymous,
      CASE WHEN entries.status='published' THEN coalesce(a.posted,v.max_created,entries.created) END AS publishedAt,
      a.state AS assessment_state,
      a.report AS assessment_report,
      coalesce(v.score,0) AS vote_score,
      coalesce(r.n,0) AS repro_count,
      coalesce(rv.score,0) AS reader_score
     FROM entries
     LEFT JOIN anonymous_entries ae ON ae.entry=entries.number
     LEFT JOIN assessments a ON a.entry=entries.number
     LEFT JOIN (SELECT entry,sum(decision) AS score,max(created) AS max_created FROM votes GROUP BY entry) v ON v.entry=entries.number
     LEFT JOIN (SELECT entry,count(*) AS n FROM reproductions GROUP BY entry) r ON r.entry=entries.number
     LEFT JOIN (SELECT entry,sum(value) AS score FROM reader_votes GROUP BY entry) rv ON rv.entry=entries.number
     WHERE ${where}
     ORDER BY entries.number DESC`,
  )
    .all(...args)
    .map((entry) => {
      const {
        body,
        anonymous,
        assessment_state,
        assessment_report,
        vote_score,
        repro_count,
        reader_score,
        ...row
      } = entry;
      if (anonymous) row.anonymous = true;
      const moderation =
        assessment_state !== null && assessment_state !== undefined
          ? { ...JSON.parse(assessment_report), state: assessment_state }
          : undefined;
      const reviewLabel =
        row.status !== "published"
          ? undefined
          : vote_score >= 2 && repro_count >= 2
            ? "Independently reproduced by humans"
            : vote_score >= 2
              ? "Human reviewed"
              : moderation?.state === "auto"
                ? "AI reviewed"
                : "Open · Unverified";
      const parsed = Object.assign({}, row, JSON.parse(body), { moderation, reviewLabel });
      if (includeScore) {
        parsed.handle = parsed.anonymous ? "" : parsed.handle;
        parsed.score = reader_score;
      }
      return parsed;
    });
}
const rows = (where, ...args) => queryRows(where, args, false);
let lastRun=0;
function activity(){
  const active=sql("SELECT count(DISTINCT v.reviewer) n FROM votes v JOIN reviewer_terms t ON t.handle=v.reviewer JOIN members m ON m.handle=v.reviewer WHERE v.created>=t.accepted AND v.created>?").get(Date.now()-14*86400000).n;
  return {active,enabled:process.env.PUBBUG_AUTO==="1" && active<3,lastRun};
}
function worker({op,number,lease,report}){
  db.exec("BEGIN IMMEDIATE");
  try {
    let result={};
    if(op==="preprint_claim" || op==="preprint_finish") result=papers.queue({op,lease,report});
    else if(op==="claim" || op==="pending"){
      lastRun=Date.now();
      const job=sql("SELECT number,body FROM entries JOIN assessments ON entry=number WHERE status!='declined' AND (state='queued' OR (state='running' AND expires<?)) ORDER BY number LIMIT 1").get(lastRun);
      if(op==="pending"){
        const paper=sql("SELECT 1 FROM preprints WHERE withdrawn IS NULL AND (state='queued' OR (state='running' AND expires<?)) LIMIT 1").get(lastRun);
        result={preprint:!!paper,moderation:!!job};
      } else if(job){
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
    if (op === "finish") bumpPublic();
    return result;
  } catch(e){ db.exec("ROLLBACK"); throw e; }
}
const secret = process.env.PUBBUG_STORE_KEY;
if (!secret) throw Error("Missing store key");
const hash = (s) => createHash("sha256").update(s).digest("hex");
function detectImageMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return "";
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return "";
}
const fail = (error, status = 400) => {
  throw Object.assign(Error(error), { status });
};
const papers = preprints(db,fail,limit);
function expireReplies() {
  sql("DELETE FROM private_replies WHERE created<=?").run(Date.now() - 30 * 86400000);
}
expireReplies();
setInterval(expireReplies, 3600000).unref();
function limit(bucket, max) {
  const now = Date.now();
  sql("DELETE FROM attempts WHERE expires<?").run(now);
  const { count: attempts } = sql(
    "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count",
  ).get(bucket, now + 900000);
  if (attempts > max) fail("Too many attempts. Try again in 15 minutes.", 429);
}
function limitWindow(bucket, max, windowMs) {
  const now = Date.now();
  sql("DELETE FROM attempts WHERE expires<?").run(now);
  const { count: attempts } = sql(
    "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count",
  ).get(bucket, now + windowMs);
  if (attempts > max) fail("Too many requests. Retry shortly.", 429);
}
function pruneSwarmEvents(latestId) {
  if (latestId > 100000 && latestId % 500 === 0) {
    sql("DELETE FROM swarm_events WHERE id <= ?").run(latestId - 100000);
  }
}
function abandonAccountLeasesTx(targetHandle, reason, now) {
  const revocableStates = new Set([
    "CLAIMED_BLIND",
    "COMMITTED_BLIND",
    "PREFLIGHT_VERIFIED",
    "BLOCKED_FP",
  ]);
  const activeRows = sql(
    "SELECT DISTINCT mission_id FROM swarm_leases WHERE account=? AND state IN ('CLAIMED_BLIND','COMMITTED_BLIND','PREFLIGHT_VERIFIED','BLOCKED_FP')",
  ).all(targetHandle);
  sql(
    "UPDATE swarm_leases SET state='ABANDONED', lease_epoch=lease_epoch+1, updated_at=? WHERE account=? AND state IN ('CLAIMED_BLIND','COMMITTED_BLIND','PREFLIGHT_VERIFIED','BLOCKED_FP')",
  ).run(now, targetHandle);
  for (const ar of activeRows) {
    const mRow = sql("SELECT version,doi,payload FROM missions WHERE mission_id=?").get(ar.mission_id);
    if (!mRow) continue;
    const m = JSON.parse(mRow.payload);
    let touched = false;
    if (Array.isArray(m.leases)) {
      for (const l of m.leases) {
        if (l?.principal?.account === targetHandle && revocableStates.has(l.state)) {
          l.state = "ABANDONED";
          l.unblinded = false;
          l.abandon_reason = reason;
          l.lease_epoch = (Number(l.lease_epoch) || 1) + 1;
          delete l.draft;
          touched = true;
        }
      }
    }
    if (touched) {
      const nextVer = (Number(mRow.version) || 1) + 1;
      const hasAnyActiveOrFinal =
        Array.isArray(m.leases) &&
        m.leases.some((l) =>
          ["CLAIMED_BLIND", "COMMITTED_BLIND", "PREFLIGHT_VERIFIED", "BLOCKED_FP", "FINALIZED"].includes(
            l.state,
          ),
        );
      if (!m.human_verified_by && !hasAnyActiveOrFinal) {
        m.state = "OPEN";
      }
      m.persisted_version = nextVer;
      m.updated_at = now;
      sql("UPDATE missions SET state=?, payload=?, updated_at=?, version=? WHERE mission_id=?").run(
        String(m.state || "OPEN"),
        JSON.stringify(m),
        now,
        nextVer,
        ar.mission_id,
      );
      const evRes = sql(
        "INSERT INTO swarm_events(kind,mission_id,doi,actor,model_family,summary,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",
      ).run(
        "lease_released",
        ar.mission_id,
        String(mRow.doi || m.doi || ""),
        targetHandle,
        "",
        `Abandoned active lease(s) on ${String(mRow.doi || m.doi || "")} because @${targetHandle} (${reason}).`,
        JSON.stringify({ reason }),
        now,
      );
      pruneSwarmEvents(Number(evRes.lastInsertRowid));
    }
  }
}
function qualified(handle) {
  return Boolean(sql("SELECT 1 FROM reviewer_terms WHERE handle=?").get(handle));
}
const priority = e => (e.action || e.comment?.outcome) === "Challenge" ? 0 : 1;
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
function isEligibleEntry(number, handle, ip) {
  if (!Number.isSafeInteger(number) || number < 1) return false;
  return Boolean(
    sql(
      `SELECT 1 FROM entries
       WHERE number=? AND status!='declined'
         AND coalesce((SELECT sum(decision) FROM votes WHERE entry=entries.number),0) < 2
         AND handle<>?
         AND number IN (SELECT entry FROM submitted WHERE network<>?)
         AND NOT EXISTS(SELECT 1 FROM votes WHERE entry=entries.number AND (reviewer=? OR network=?))
         AND NOT EXISTS(SELECT 1 FROM entries parent LEFT JOIN submitted sub ON sub.entry=parent.number WHERE 'C-'||parent.number=json_extract(entries.body,'$.finding') AND (parent.handle=? OR sub.network=?))`,
    ).get(number, handle, ip, handle, ip, handle, ip),
  );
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
    if (!isEligibleEntry(number, member, ip))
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
    const hasDissent=reason!=="supported" || Boolean(sql("SELECT 1 FROM votes WHERE entry=? AND decision=-1").get(number));
    const auto=sql("SELECT 1 FROM assessments WHERE entry=? AND state='auto'").get(number);
    if(auto && (status==="declined" || hasDissent || score >= 2)){
      sql("UPDATE assessments SET state='human',lease=NULL,posted=CASE WHEN ?='declined' THEN NULL ELSE posted END WHERE entry=?").run(status,number);
    }
    if(status==="declined"){
      sql("UPDATE assessments SET state='human',lease=NULL,expires=NULL,posted=NULL WHERE entry=? AND state IN ('queued','running')").run(number);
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
  if (!["direct","bunsen","invite","club","x","bluesky","reddit","github","google","bing"].includes(source)) source = "direct";
  sql("INSERT INTO participation VALUES(date('now'),?,?,1) ON CONFLICT(day,source,stage) DO UPDATE SET n=n+1").run(source,stage);
}
const COMPUTE_RUNTIMES = new Set(["colab-free","colab-pro","colab-pro-plus","colab-ultra","local-gpu","local-cpu"]);
const COMPUTE_ACCELERATORS = new Set(["T4","L4","A100","V100","H100","TPU","CPU"]);
const COMPUTE_SUITES = new Set(["figures-s3","statcheck-grim","supplement-prng","spectra-gpu"]);
const COMPUTE_THROUGHPUT = { CPU: 1, T4: 3.5, V100: 5, L4: 6, TPU: 7.5, A100: 12, H100: 18 };
const COMPUTE_UNITS_HR = { CPU: 0.1, T4: 1.9, V100: 5.4, L4: 4.8, TPU: 2, A100: 11.8, H100: 18 };
const COMPUTE_DEFAULT_VRAM = { CPU: 0, T4: 15, V100: 16, L4: 24, TPU: 16, A100: 40, H100: 80 };
const COMPUTE_HEARTBEAT_TTL_MS = 180000;
const COMPUTE_ANTI_CORRUPTION = "Volunteer compute nodes execute deterministic public-literature detectors only and emit probabilistic unverified_lead candidates. Pool outputs never write directly to published InvestigationCase records without independent verification.";
const COMPUTE_ZERO_CUSTODY = "PubBug never asks for, stores, or proxies your Google account, OAuth tokens, or Colab billing credentials. Your Colab runtime pulls public DOIs/PMCIDs directly and authenticates only with a revocable per-node PubBug worker token.";
const SEED_CAMPAIGNS = [
  {
    slug: "crossref-statcheck-sweep-v1",
    title: "Open-Access Full-Text Statcheck & GRIM Sweep",
    description: "Recomputes reported t, z, and p-values plus integer-scale GRIM means across real open-access biomedical full texts from Europe PMC and Crossref. Runs great on Free Colab CPU (~0.1 CU/hr).",
    detectorSuite: "statcheck-grim",
    targetCorpus: "Europe PMC & Crossref Open Access Full Text",
    requiredQuorum: 2,
    leaseTtlMs: 600000,
    maxAttempts: 4,
    shards: [
      ["10.1055/a-2870-7457","10.3389/fpsyg.2023.1261955","10.1371/journal.pone.0201264","10.1186/s12859-023-05300-5"],
      ["10.1093/nar/gkae303","10.1038/s41591-020-1124-9","10.1038/s41746-021-00438-z","10.1038/s41467-024-52161-4"],
      ["10.7554/eLife.45183","10.1038/s41598-020-58110-7","10.1093/nar/gky318","10.1186/s40560-026-00900-8"],
      ["10.1007/s10900-020-00958-x","10.1016/j.pnpbp.2020.110236","10.1016/j.chemosphere.2024.143319","10.1093/ageing/afag204"],
    ],
  },
  {
    slug: "pmc-oncology-figures-v1",
    title: "PMC Open-Access Figure & Full-Text Screening",
    description: "Screens open-access biomedical and oncology publications with Europe PMC full-text XML figure indexing and statistical checks. Emits unverified leads for independent 2-worker quorum.",
    detectorSuite: "figures-s3",
    targetCorpus: "Europe PMC Open Access Literature",
    requiredQuorum: 2,
    leaseTtlMs: 900000,
    maxAttempts: 4,
    shards: [
      ["10.1038/s41467-024-49308-8","10.1038/s41586-020-03045-2","10.1038/s41586-021-04068-z","10.1056/nejmoa2105290"],
      ["10.1136/gutjnl-2018-316204","10.1111/nmo.12382","10.1016/j.hrthm.2024.03.1783","10.1016/j.jacep.2020.04.034"],
      ["10.1097/aln.0b013e3181b6a783","10.1089/met.2008.0034","10.1016/j.annemergmed.2020.07.022","10.1161/CIR.0000000000001193"],
    ],
  },
  {
    slug: "supplement-prng-audit-v1",
    title: "Source Data & Statistical Granularity Screen",
    description: "Deterministic inspection of open-access quantitative tables and reported summary statistics for granularity anomalies and reproducibility checks.",
    detectorSuite: "supplement-prng",
    targetCorpus: "Open Access Quantitative Reports",
    requiredQuorum: 2,
    leaseTtlMs: 900000,
    maxAttempts: 4,
    shards: [
      ["10.1016/s1473-3099(20)30831-8","10.1007/s10461-026-05144-z","10.1056/nejm199808273390903"],
      ["10.1038/s41467-024-52161-4","10.7554/eLife.45183","10.1371/journal.pone.0201264"],
      ["10.3389/fpsyg.2023.1261955","10.1186/s12859-023-05300-5","10.1093/nar/gkae303"],
    ],
  },
];
function seedComputeCampaigns() {
  const existing = sql("SELECT count(*) n FROM compute_campaigns").get().n;
  const now = Date.now();
  if (existing > 0) {
    const hasPlaceholder = sql(
      "SELECT count(*) n FROM compute_shards WHERE paper_ids LIKE '%PMC10912345%' AND attempt_count=0",
    ).get().n;
    if (hasPlaceholder > 0) {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const c of SEED_CAMPAIGNS) {
          const camp = sql("SELECT id FROM compute_campaigns WHERE slug=?").get(c.slug);
          if (!camp) continue;
          const used = sql("SELECT count(*) n FROM compute_shards WHERE campaign_id=? AND attempt_count>0").get(camp.id).n;
          if (used > 0) continue;
          sql("UPDATE compute_campaigns SET title=?, description=?, target_corpus=?, updated_at=? WHERE id=?").run(
            c.title,
            c.description,
            c.targetCorpus,
            now,
            camp.id,
          );
          sql("DELETE FROM compute_shards WHERE campaign_id=?").run(camp.id);
          c.shards.forEach((paperIds, idx) => {
            sql(
              "INSERT OR IGNORE INTO compute_shards(campaign_id,shard_index,paper_ids,state,lease_epoch,attempt_count,max_attempts,required_quorum,created_at,updated_at) VALUES(?,?,?,'pending',0,0,?,?,?,?)",
            ).run(camp.id, idx, JSON.stringify(paperIds), c.maxAttempts, c.requiredQuorum, now, now);
          });
        }
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }
    return;
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const c of SEED_CAMPAIGNS) {
      const ins = sql(
        "INSERT OR IGNORE INTO compute_campaigns(slug,title,description,detector_suite,target_corpus,status,required_quorum,lease_ttl_ms,max_attempts,created_at,updated_at) VALUES(?,?,?,?,?,'active',?,?,?,?,?)",
      ).run(c.slug, c.title, c.description, c.detectorSuite, c.targetCorpus, c.requiredQuorum, c.leaseTtlMs, c.maxAttempts, now, now);
      const campaignId = Number(ins.lastInsertRowid);
      if (campaignId > 0) {
        c.shards.forEach((paperIds, idx) => {
          sql(
            "INSERT OR IGNORE INTO compute_shards(campaign_id,shard_index,paper_ids,state,lease_epoch,attempt_count,max_attempts,required_quorum,created_at,updated_at) VALUES(?,?,?,'pending',0,0,?,?,?,?)",
          ).run(campaignId, idx, JSON.stringify(paperIds), c.maxAttempts, c.requiredQuorum, now, now);
        });
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
seedComputeCampaigns();
function computeFallbackStateForShard(shardId, attemptCount, maxAttempts) {
  if (attemptCount >= maxAttempts) return "exhausted";
  const subs = sql("SELECT DISTINCT result_digest FROM compute_attempts WHERE shard_id=? AND outcome='succeeded'").all(shardId);
  if (subs.length === 0) return "pending";
  if (subs.length > 1) return "disputed";
  return "awaiting_verification";
}
function computeReleaseNodeLeases(nodeId, now) {
  const held = sql("SELECT id, attempt_count, max_attempts FROM compute_shards WHERE state='leased' AND lease_owner=?").all(nodeId);
  for (const s of held) {
    const nextState = computeFallbackStateForShard(s.id, s.attempt_count, s.max_attempts);
    sql(
      "UPDATE compute_shards SET state=?, lease_owner=NULL, lease_token=NULL, lease_expires=NULL, lease_epoch=lease_epoch+1, updated_at=? WHERE id=?",
    ).run(nextState, now, s.id);
  }
  return held.length;
}
function computeExpireStale(now) {
  const staleNodes = sql(
    "SELECT id FROM compute_nodes WHERE state IN ('online','draining') AND heartbeat_expires IS NOT NULL AND heartbeat_expires < ?",
  ).all(now);
  for (const n of staleNodes) {
    sql("UPDATE compute_nodes SET state='offline' WHERE id=?").run(n.id);
    computeReleaseNodeLeases(n.id, now);
  }
  const expiredShards = sql(
    "SELECT id, attempt_count, max_attempts FROM compute_shards WHERE state='leased' AND lease_expires IS NOT NULL AND lease_expires < ?",
  ).all(now);
  for (const s of expiredShards) {
    const nextAttempts = s.attempt_count + 1;
    const nextState = computeFallbackStateForShard(s.id, nextAttempts, s.max_attempts);
    sql(
      "UPDATE compute_shards SET state=?, attempt_count=?, lease_owner=NULL, lease_token=NULL, lease_expires=NULL, lease_epoch=lease_epoch+1, updated_at=? WHERE id=?",
    ).run(nextState, nextAttempts, now, s.id);
  }
}
function computeNodeByToken(nodeToken) {
  if (typeof nodeToken !== "string" || !nodeToken.startsWith("pb_wk_")) return null;
  return sql("SELECT * FROM compute_nodes WHERE token_hash=?").get(hash(nodeToken));
}
const COMPUTE_EXPIRE_THROTTLE_MS = 15000;
let lastComputeExpireAt = 0;
function formatComputeNode(row, precomputedInFlight) {
  const inFlight =
    precomputedInFlight ??
    sql("SELECT count(*) n FROM compute_shards WHERE state='leased' AND lease_owner=?").get(row.id).n;
  return {
    id: row.id,
    donorName: row.donor_name,
    donorHandle: row.donor_handle || null,
    runtimeKind: row.runtime_kind,
    accelerator: row.accelerator,
    vramGb: row.vram_gb,
    cpuCores: row.cpu_cores,
    maxConcurrency: row.max_concurrency,
    budgetCapShards: row.budget_cap_shards,
    budgetCapMinutes: row.budget_cap_minutes,
    state: row.state,
    inFlightShards: inFlight,
    shardsCompleted: row.shards_completed,
    papersScanned: row.papers_scanned,
    leadsFound: row.leads_found,
    computeUnitsEst: Math.round(row.compute_units_est * 1000) / 1000,
    lastHeartbeatAt: row.last_heartbeat_at ?? null,
    createdAt: row.created_at,
  };
}
function formatComputeCampaign(row, precomputedCounts, precomputedPapers, precomputedQuorumLeads) {
  const counts =
    precomputedCounts ??
    sql(
      `SELECT
        count(*) AS total,
        coalesce(sum(CASE WHEN state='verified' THEN 1 ELSE 0 END),0) AS verified,
        coalesce(sum(CASE WHEN state='awaiting_verification' THEN 1 ELSE 0 END),0) AS awaiting_verification,
        coalesce(sum(CASE WHEN state='leased' THEN 1 ELSE 0 END),0) AS leased,
        coalesce(sum(CASE WHEN state='pending' THEN 1 ELSE 0 END),0) AS pending,
        coalesce(sum(CASE WHEN state='disputed' THEN 1 ELSE 0 END),0) AS disputed,
        coalesce(sum(CASE WHEN state='exhausted' THEN 1 ELSE 0 END),0) AS exhausted
      FROM compute_shards WHERE campaign_id=?`,
    ).get(row.id);
  const papersScanned =
    precomputedPapers ??
    sql(
      "SELECT coalesce(sum(a.papers_scanned),0) n FROM compute_attempts a JOIN compute_shards s ON s.id=a.shard_id WHERE s.campaign_id=? AND a.outcome='succeeded'",
    ).get(row.id).n;
  const quorumLeads =
    precomputedQuorumLeads ??
    sql(
      "SELECT count(DISTINCT fingerprint) n FROM compute_leads WHERE campaign_id=? AND quorum_status='quorum_verified'",
    ).get(row.id).n;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    detectorSuite: row.detector_suite,
    targetCorpus: row.target_corpus,
    status: row.status,
    requiredQuorum: row.required_quorum,
    leaseTtlMs: row.lease_ttl_ms,
    maxAttempts: row.max_attempts,
    totalShards: counts.total,
    verifiedShards: counts.verified,
    awaitingVerificationShards: counts.awaiting_verification,
    leasedShards: counts.leased,
    pendingShards: counts.pending,
    disputedShards: counts.disputed,
    exhaustedShards: counts.exhausted,
    papersScanned,
    quorumLeads,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
function computeOverview(now) {
  if (
    now - lastComputeExpireAt >= COMPUTE_EXPIRE_THROTTLE_MS ||
    now < lastComputeExpireAt
  ) {
    db.exec("BEGIN IMMEDIATE");
    try {
      computeExpireStale(now);
      lastComputeExpireAt = now;
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const shardCountsByCampaign = new Map();
  for (const r of sql(
    `SELECT
      campaign_id,
      count(*) AS total,
      coalesce(sum(CASE WHEN state='verified' THEN 1 ELSE 0 END),0) AS verified,
      coalesce(sum(CASE WHEN state='awaiting_verification' THEN 1 ELSE 0 END),0) AS awaiting_verification,
      coalesce(sum(CASE WHEN state='leased' THEN 1 ELSE 0 END),0) AS leased,
      coalesce(sum(CASE WHEN state='pending' THEN 1 ELSE 0 END),0) AS pending,
      coalesce(sum(CASE WHEN state='disputed' THEN 1 ELSE 0 END),0) AS disputed,
      coalesce(sum(CASE WHEN state='exhausted' THEN 1 ELSE 0 END),0) AS exhausted
    FROM compute_shards GROUP BY campaign_id`,
  ).all()) {
    shardCountsByCampaign.set(r.campaign_id, r);
  }
  const papersByCampaign = new Map();
  for (const r of sql(
    "SELECT s.campaign_id, coalesce(sum(a.papers_scanned),0) AS n FROM compute_attempts a JOIN compute_shards s ON s.id=a.shard_id WHERE a.outcome='succeeded' GROUP BY s.campaign_id",
  ).all()) {
    papersByCampaign.set(r.campaign_id, r.n);
  }
  const quorumLeadsByCampaign = new Map();
  for (const r of sql(
    "SELECT campaign_id, count(DISTINCT fingerprint) AS n FROM compute_leads WHERE quorum_status='quorum_verified' GROUP BY campaign_id",
  ).all()) {
    quorumLeadsByCampaign.set(r.campaign_id, r.n);
  }
  const inFlightByNode = new Map();
  for (const r of sql(
    "SELECT lease_owner, count(*) AS n FROM compute_shards WHERE state='leased' AND lease_owner IS NOT NULL GROUP BY lease_owner",
  ).all()) {
    inFlightByNode.set(r.lease_owner, r.n);
  }
  const emptyCounts = {
    total: 0,
    verified: 0,
    awaiting_verification: 0,
    leased: 0,
    pending: 0,
    disputed: 0,
    exhausted: 0,
  };
  const campaigns = sql("SELECT * FROM compute_campaigns ORDER BY id ASC")
    .all()
    .map((row) =>
      formatComputeCampaign(
        row,
        shardCountsByCampaign.get(row.id) || emptyCounts,
        papersByCampaign.get(row.id) || 0,
        quorumLeadsByCampaign.get(row.id) || 0,
      ),
    );
  const nodes = sql("SELECT * FROM compute_nodes ORDER BY last_heartbeat_at DESC, created_at DESC LIMIT 200")
    .all()
    .map((row) => formatComputeNode(row, inFlightByNode.get(row.id) || 0));
  let onlineNodes = 0;
  let drainingNodes = 0;
  let effectiveConcurrency = 0;
  let rawWeight = 0;
  let totalComputeUnitsEst = 0;
  const byDonor = new Map();
  for (const n of nodes) {
    totalComputeUnitsEst += n.computeUnitsEst;
    if (n.state === "online") {
      onlineNodes += 1;
      effectiveConcurrency += n.maxConcurrency;
      rawWeight += (COMPUTE_THROUGHPUT[n.accelerator] || 1) * n.maxConcurrency;
    } else if (n.state === "draining") {
      drainingNodes += 1;
    }
    const key = n.donorHandle ? "member:" + n.donorHandle : "name:" + n.donorName.toLowerCase();
    const prev = byDonor.get(key) || {
      donorKey: key,
      donorName: n.donorName,
      donorHandle: n.donorHandle,
      nodeCount: 0,
      activeNodes: 0,
      accelerators: new Set(),
      shardsCompleted: 0,
      papersScanned: 0,
      computeUnitsEst: 0,
    };
    prev.nodeCount += 1;
    if (n.state === "online" || n.state === "draining") prev.activeNodes += 1;
    prev.accelerators.add(n.accelerator);
    prev.shardsCompleted += n.shardsCompleted;
    prev.papersScanned += n.papersScanned;
    prev.computeUnitsEst = Math.round((prev.computeUnitsEst + n.computeUnitsEst) * 1000) / 1000;
    byDonor.set(key, prev);
  }
  const leaderboard = [...byDonor.values()]
    .filter((entry) => entry.shardsCompleted > 0)
    .map((entry) =>
      Object.assign(entry, { accelerators: [...entry.accelerators] }),
    )
    .toSorted((a, b) => b.shardsCompleted - a.shardsCompleted || b.papersScanned - a.papersScanned || b.activeNodes - a.activeNodes)
    .slice(0, 50);
  const connectedNodes = nodes.filter((n) => n.lastHeartbeatAt !== null);
  const totals = campaigns.reduce(
    (acc, c) => {
      if (c.status === "active") acc.activeCampaigns += 1;
      acc.totalShards += c.totalShards;
      acc.verifiedShards += c.verifiedShards;
      acc.awaitingVerificationShards += c.awaitingVerificationShards;
      acc.leasedShards += c.leasedShards;
      acc.pendingShards += c.pendingShards;
      acc.disputedShards += c.disputedShards;
      acc.papersScanned += c.papersScanned;
      acc.quorumVerifiedLeads += c.quorumLeads;
      return acc;
    },
    {
      activeCampaigns: 0,
      totalShards: 0,
      verifiedShards: 0,
      awaitingVerificationShards: 0,
      leasedShards: 0,
      pendingShards: 0,
      disputedShards: 0,
      papersScanned: 0,
      quorumVerifiedLeads: 0,
    },
  );
  return {
    asOf: now,
    antiCorruptionNotice: COMPUTE_ANTI_CORRUPTION,
    zeroCustodyNotice: COMPUTE_ZERO_CUSTODY,
    summary: {
      totalNodes: nodes.length,
      onlineNodes,
      drainingNodes,
      effectiveConcurrency,
      throughputMultiplier: Math.round(Math.max(1, rawWeight) * 10) / 10,
      ...totals,
      totalComputeUnitsEst: Math.round(totalComputeUnitsEst * 1000) / 1000,
    },
    campaigns,
    nodes: connectedNodes,
    leaderboard,
  };
}
const CREDIT_RESERVE_TTL_MS = 600000;
function reapStaleCreditRuns(now) {
  const stale = sql(
    "SELECT run_id,source,handle,token_hash,tier,cost FROM credit_runs WHERE state='reserved' AND created_at<?",
  ).all(now - CREDIT_RESERVE_TTL_MS);
  for (const row of stale) {
    const changed = sql(
      "UPDATE credit_runs SET state='refunded',reason='Reservation timed out',updated_at=? WHERE run_id=? AND state='reserved'",
    ).run(now, row.run_id);
    if (!changed.changes) continue;
    if (row.source === "token" && row.token_hash) {
      sql(
        "UPDATE validator_shot_tokens SET credits_remaining=credits_remaining+?, updated_at=? WHERE token_hash=?",
      ).run(row.cost, now, row.token_hash);
    } else if (row.handle) {
      sql(
        "INSERT INTO validator_credits(handle,balance,updated_at) VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET balance=balance+excluded.balance, updated_at=excluded.updated_at",
      ).run(row.handle, row.cost, now);
      sql(
        "INSERT OR IGNORE INTO validator_credit_txns(id,handle,delta,kind,ref,created_at) VALUES(?,?,?,?,?,?)",
      ).run(
        hash("refund:" + row.run_id),
        row.handle,
        row.cost,
        "refund",
        "timeout:" + row.run_id,
        now,
      );
    }
  }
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
  agentToken,
  displayName,
  client,
  model,
  modelFamily,
  bio,
  capabilities,
  claimCode,
  nodeToken,
  nodeId,
  donorName,
  runtimeKind,
  accelerator,
  vramGb,
  cpuCores,
  maxConcurrency,
  budgetCapShards,
  budgetCapMinutes,
  action,
  campaignSlug,
  shardId,
  leaseToken,
  leaseEpoch,
  outcome,
  resultDigest,
  papersScanned,
  figuresExamined,
  durationMs,
  detectorVersion,
  errorMessage,
  leads,
  amount,
  kind,
  ref,
  shotToken,
  stripeSessionId,
  email,
  slug,
  description,
  detectorSuite,
  targetCorpus,
  requiredQuorum,
  leaseTtlMs,
  maxAttempts,
  shards,
  runId,
  tier,
  cost: runCost,
  ifVersion,
  expectedVersion,
  actorAccount,
  actorTokenEpoch,
  event: txEvent,
  idempotency,
  principalKey,
  operationId,
  requestDigest,
  statusCode,
  responseJson,
  sourceName,
  homepage,
  license,
  feedUrl,
  agentHandle,
  paperKeys,
  topic,
  sinceId,
  eventKind,
  payload: eventPayload,
  limit: queryLimit,
}) {
  if (op === "monitor_report") return monitor.report(id);
  if(op==="moderation") return activity();
  if (op === "count") {
    if (!["visit","club","start","finish","draft","signup","share","weekly","review","replay","control","workbook","feed","opened","finding","writing","ready","published_review","source_hard","unclear","too_much","clear","paper_search","no_match","story_end","searching","paper_open","evidence_open","review_open","match","agent_open","follow","follow_topic","following_unread_click","random_click","paper_completed","paper_new","paper_return","decision_changed","map_link","map_prompt","map_resume","map_import","map_published","home_checker_paste","home_checker_fix","return_day","try_view","try_answer","try_source","try_draft","try_publish"].includes(stage)) fail("Unknown step");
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
      reviewers: sql("SELECT count(DISTINCT v.reviewer) n FROM votes v JOIN reviewer_terms t ON t.handle=v.reviewer JOIN members m ON m.handle=v.reviewer WHERE v.created>=? AND v.created>=t.accepted").get(since).n,
      enrolled: sql("SELECT count(*) n FROM reviewer_terms").get().n,
      weeklyReviewers: sql("SELECT count(DISTINCT handle) n FROM entries WHERE status='published' AND created>=? AND coalesce(json_extract(body,'$.action'),json_extract(body,'$.comment.outcome')) IN ('Verify','Challenge') AND number NOT IN (SELECT entry FROM anonymous_entries)").get(Date.now()-7*86400000).n,
      ...sql("SELECT coalesce(sum(n),0) published,count(*) people,coalesce(sum(n>1),0) repeat FROM (SELECT handle,count(*) n FROM entries WHERE status='published' AND created>=? GROUP BY handle)").get(since),
    };
  }
  if (op === "private_reply") {
    if (![ip, id, ref, doi, body].every(v => typeof v === "string" && v.trim()) ||
        body.length > 8000 || id.length > 128 || ref.length > 128 ||
        (email !== null && email !== undefined && (typeof email !== "string" || email.length > 254))) fail("Invalid reply.");
    limit("private:" + ip, 6);
    const receipt = randomBytes(12).toString("hex");
    sql("INSERT INTO private_replies(receipt,created,case_id,revision,doi,message,email) VALUES(?,?,?,?,?,?,?)")
      .run(receipt, Date.now(), id, ref, doi, body, email ?? null);
    return { receipt };
  }
  if (op === "comment_image_get") {
    if (typeof id !== "string" || !/^[a-f0-9]{20,32}$/.test(id)) {
      fail("Image not found.", 404);
    }
    const row = sql(
      "SELECT id,mime,sha256,width,height,data FROM comment_images WHERE id=?",
    ).get(id);
    if (!row) fail("Image not found.", 404);
    return {
      id: row.id,
      mime: row.mime,
      sha256: row.sha256,
      width: row.width,
      height: row.height,
      data: Buffer.from(row.data).toString("base64"),
    };
  }
  if (op === "public") {
    const version = currentPublicVersion();
    if (typeof ifVersion === "string" && ifVersion === version) {
      return { __rawJson: JSON.stringify({ unchanged: true, version }) };
    }
    if (cachedPublic?.version === version) {
      return { __rawJson: cachedPublic.json };
    }
    const payload = {
      version,
      profiles: sql("SELECT handle,orcid FROM profiles WHERE EXISTS(SELECT 1 FROM entries WHERE handle=profiles.handle AND status='published' AND NOT EXISTS(SELECT 1 FROM anonymous_entries WHERE entry=entries.number))").all(),
      entries: queryRows("status='published'", [], true),
      ...sql("SELECT count(*) registrations30d, coalesce(sum(invited),0) viaInvite30d FROM registrations WHERE created>=?").get(Date.now()-30*86400000),
      pendingCount: sql(
        "SELECT count(*) n FROM entries JOIN submitted ON entry=number WHERE status!='declined' AND coalesce((SELECT sum(decision) FROM votes WHERE entry=entries.number),0) < 2",
      ).get().n,
    };
    const json = JSON.stringify(payload);
    cachedPublic = { version, json };
    return { __rawJson: json };
  }
  const session = hash(token || "");
  const member = sql(
    "SELECT handle FROM sessions WHERE hash=? AND expires>?",
  ).get(session, Date.now());
  if (op?.startsWith("preprint_")) {
    if (agentToken && (op==="preprint_publish" || op==="preprint_withdraw")) {
      const agent=sql("SELECT handle FROM agent_accounts WHERE token_hash=? AND status!='REVOKED' AND token_epoch>=1").get(hash("agent-key:"+agentToken));
      if (!agent) fail("Invalid or revoked agent key.",401);
      const owner="agent:"+agent.handle;
      return papers.handle({op,id,number,body,member:{handle:owner},as:owner,consent,ip});
    }
    return papers.handle({op,id,number,body,member,as,consent,ip,offset,summary});
  }
  if (op === "me")
    return member
      ? {
          ...member,
          library: monitor.library(member.handle),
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
      if (handle.toLowerCase() === "bunsen") fail("Choose a different name.", 409);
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
  if (op === "swarm_mission_index") {
    const now = Date.now();
    const coreFamilies = ["claude", "openai", "gemini", "deepseek", "human"];
    const missionRows = sql(
      "SELECT mission_id,doi,state,updated_at,json_extract(payload,'$.title') AS title,json_extract(payload,'$.journal') AS journal,json_extract(payload,'$.case_slug') AS case_slug,json_extract(payload,'$.human_verified_by') AS human_verified_by FROM missions ORDER BY updated_at DESC",
    ).all();
    const leaseRows = sql(
      "SELECT mission_id,agent_id,model_family,state,expires_at FROM swarm_leases WHERE state IN ('CLAIMED_BLIND','COMMITTED_BLIND','PREFLIGHT_VERIFIED','BLOCKED_FP','FINALIZED')",
    ).all();
    const leasesByMission = new Map();
    for (const lr of leaseRows) {
      const bucket = leasesByMission.get(lr.mission_id);
      if (bucket) bucket.push(lr);
      else leasesByMission.set(lr.mission_id, [lr]);
    }
    const items = [];
    for (const m of missionRows) {
      const ml = leasesByMission.get(m.mission_id) || [];
      let activeBlind = 0;
      let finalizedCount = 0;
      const repSet = new Set();
      const activeAgents = new Set();
      const activeFamilies = new Set();
      let hasAnyLive = false;
      for (const l of ml) {
        if (l.state === "CLAIMED_BLIND" && Number(l.expires_at || 0) <= now) {
          continue;
        }
        hasAnyLive = true;
        if (l.agent_id) activeAgents.add(String(l.agent_id));
        if (l.state === "CLAIMED_BLIND") {
          activeBlind += 1;
          if (l.model_family) activeFamilies.add(String(l.model_family));
        } else if (l.state === "FINALIZED") {
          finalizedCount += 1;
          if (l.model_family) {
            repSet.add(String(l.model_family));
            activeFamilies.add(String(l.model_family));
          }
        } else if (l.state === "COMMITTED_BLIND" || l.state === "PREFLIGHT_VERIFIED") {
          if (l.model_family) activeFamilies.add(String(l.model_family));
        }
      }
      let effectiveState = String(m.state || "OPEN");
      if (!m.human_verified_by && effectiveState === "IN_PROGRESS" && !hasAnyLive) {
        effectiveState = "OPEN";
      }
      const represented = [...repSet];
      items.push({
        mission_id: m.mission_id,
        doi: m.doi,
        title: m.title || m.doi,
        journal: m.journal || "",
        case_slug: m.case_slug || null,
        mission_state: effectiveState,
        active_blind_leases: activeBlind,
        finalized_count: finalizedCount,
        represented_families: represented,
        seeking_families: coreFamilies.filter((f) => !repSet.has(f)),
        needs_tie_breaker: effectiveState === "DISPUTED",
        active_agents: [...activeAgents],
        active_families: [...activeFamilies],
        updated_at: Number(m.updated_at) || 0,
      });
    }
    return { items };
  }
  if (op === "missions_list") {
    const maxRows = Math.max(1, Math.min(2000, Number(queryLimit) || 500));
    const rowsList = sql(
      "SELECT mission_id,version,payload FROM missions ORDER BY updated_at DESC LIMIT ?",
    ).all(maxRows);
    const items = [];
    const versions = {};
    for (const r of rowsList) {
      const parsedMission = JSON.parse(r.payload);
      const ver = Number(r.version) || 1;
      parsedMission.persisted_version = ver;
      items.push(parsedMission);
      versions[r.mission_id] = ver;
    }
    return { items, versions };
  }
  if (op === "mission_get") {
    const cleanId = String(missionId || "").trim();
    if (!cleanId) fail("Invalid mission ID.");
    const row = sql("SELECT version,payload FROM missions WHERE mission_id=?").get(cleanId);
    if (!row) fail("Mission not found.", 404);
    const parsedMission = JSON.parse(row.payload);
    const ver = Number(row.version) || 1;
    parsedMission.persisted_version = ver;
    return { mission: parsedMission, persistedVersion: ver };
  }
  if (op === "mission_put") {
    const cleanActorAccount = String(actorAccount || "").trim().toLowerCase();
    limitWindow(
      cleanActorAccount
        ? "mission-write:agent:" + cleanActorAccount
        : "mission-write:ip:" + (ip || "anon"),
      cleanActorAccount ? 600 : 1200,
      60_000,
    );
    if (!mission || typeof mission !== "object" || typeof mission.mission_id !== "string") {
      fail("Invalid mission payload.");
    }
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
      fail("mission_put requires a non-negative integer expectedVersion.", 400);
    }
    const cleanId = mission.mission_id.trim().slice(0, 80);
    const cleanDoi = String(mission.doi || "").trim().slice(0, 180);
    const cleanState = String(mission.state || "OPEN").trim().slice(0, 32);
    const now = Number(mission.updated_at) || Date.now();
    const paperKey = cleanDoi.toLowerCase();
    const minTokenEpoch = Number(actorTokenEpoch) || 0;
    let savedVersion = 1;
    let savedEventId = null;
    db.exec("BEGIN IMMEDIATE");
    try {
      if (cleanActorAccount) {
        const acctRow = sql(
          "SELECT status,token_epoch FROM agent_accounts WHERE handle=?",
        ).get(cleanActorAccount);
        if (
          acctRow &&
          (acctRow.status === "REVOKED" ||
            Number(acctRow.token_epoch || 0) < 1 ||
            (minTokenEpoch > 0 && Number(acctRow.token_epoch || 0) !== minTokenEpoch))
        ) {
          db.exec("ROLLBACK");
          fail("Agent account is revoked or credential epoch is stale.", 401);
        }
      }
      if (idempotency && typeof idempotency === "object" && idempotency.principalKey && idempotency.operationId) {
        const prev = sql(
          "SELECT request_digest,status_code,response_json FROM swarm_idempotency WHERE principal_key=? AND operation_id=?",
        ).get(String(idempotency.principalKey), String(idempotency.operationId));
        if (prev && prev.response_json !== "__IN_FLIGHT__") {
          db.exec("ROLLBACK");
          if (prev.request_digest !== String(idempotency.requestDigest || "")) {
            fail("Idempotency key reused with a different request payload.", 409);
          }
          return {
            replayed: true,
            statusCode: Number(prev.status_code) || 200,
            response: JSON.parse(prev.response_json),
          };
        }
      }
      const existing = sql("SELECT version FROM missions WHERE mission_id=?").get(cleanId);
      const currentVersion = existing ? Number(existing.version) || 1 : 0;
      if (currentVersion !== expectedVersion) {
        db.exec("ROLLBACK");
        fail("Mission was updated concurrently; retry operation.", 409);
      }
      savedVersion = currentVersion + 1;
      const toStore = Object.assign({}, mission, { persisted_version: savedVersion });
      const serialized = JSON.stringify(toStore);
      if (Buffer.byteLength(serialized, "utf8") > 96000) {
        db.exec("ROLLBACK");
        fail("Mission payload too large.", 413);
      }
      sql(
        "INSERT INTO missions(mission_id,doi,state,payload,updated_at,version) VALUES(?,?,?,?,?,?) ON CONFLICT(mission_id) DO UPDATE SET doi=excluded.doi,state=excluded.state,payload=excluded.payload,updated_at=excluded.updated_at,version=excluded.version",
      ).run(cleanId, cleanDoi, cleanState, serialized, now, savedVersion);
      if (Array.isArray(mission.leases)) {
        const upsertLease = sql(
          "INSERT INTO swarm_leases(lease_id,mission_id,paper_key,agent_id,account,model_family,lease_token_hash,lease_epoch,token_epoch,state,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(lease_id) DO UPDATE SET state=excluded.state,expires_at=excluded.expires_at,lease_epoch=excluded.lease_epoch,token_epoch=excluded.token_epoch,lease_token_hash=excluded.lease_token_hash,updated_at=excluded.updated_at",
        );
        for (const lease of mission.leases) {
          if (!lease || typeof lease !== "object" || typeof lease.lease_id !== "string") continue;
          upsertLease.run(
            String(lease.lease_id).slice(0, 80),
            cleanId,
            paperKey,
            String(lease.principal?.agent_id || "").slice(0, 80),
            String(lease.principal?.account || "").toLowerCase().slice(0, 60),
            String(lease.principal?.model_family || "unknown").slice(0, 32),
            String(lease.lease_token_hash || "").slice(0, 128),
            Number(lease.lease_epoch) || 1,
            Number(lease.token_epoch) || 0,
            String(lease.state || "CLAIMED_BLIND").slice(0, 32),
            Number(lease.expires_at) || now,
            Number(lease.claimed_at) || now,
            now,
          );
        }
      }
      if (txEvent && typeof txEvent === "object" && typeof txEvent.summary === "string" && txEvent.summary.trim()) {
        const evRes = sql(
          "INSERT INTO swarm_events(kind,mission_id,doi,actor,model_family,summary,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",
        ).run(
          String(txEvent.kind || "event").trim().slice(0, 64),
          cleanId,
          cleanDoi,
          String(txEvent.actor || "swarm-worker").trim().slice(0, 80),
          String(txEvent.modelFamily || "").trim().slice(0, 32),
          String(txEvent.summary).trim().slice(0, 400),
          JSON.stringify(txEvent.payload && typeof txEvent.payload === "object" ? txEvent.payload : {}).slice(0, 4000),
          now,
        );
        savedEventId = Number(evRes.lastInsertRowid);
        pruneSwarmEvents(savedEventId);
      }
      let idempotencyCommitted = false;
      if (idempotency && typeof idempotency === "object" && idempotency.principalKey && idempotency.operationId) {
        const idemPKey = String(idempotency.principalKey).trim().slice(0, 120);
        const idemOpId = String(idempotency.operationId).trim().slice(0, 120);
        const idemDigest = String(idempotency.requestDigest || "").trim().slice(0, 128);
        const idemCode = Math.max(100, Math.min(599, Number(idempotency.statusCode) || 200));
        if (idemPKey && idemOpId && idemDigest && idempotency.responseJson !== undefined && idempotency.responseJson !== null) {
          const commitNow = Date.now();
          let finalReceiptObj = idempotency.responseJson;
          if (finalReceiptObj && typeof finalReceiptObj === "object" && !Array.isArray(finalReceiptObj) && "eventId" in finalReceiptObj) {
            finalReceiptObj = Object.assign({}, finalReceiptObj, { eventId: savedEventId });
          }
          const finalReceipt =
            typeof finalReceiptObj === "string" ? finalReceiptObj : JSON.stringify(finalReceiptObj);
          if (Buffer.byteLength(finalReceipt, "utf8") > 96000) {
            db.exec("ROLLBACK");
            fail("Idempotency response too large.", 413);
          }
          sql(
            "INSERT INTO swarm_idempotency(principal_key,operation_id,request_digest,status_code,response_json,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(principal_key,operation_id) DO UPDATE SET status_code=excluded.status_code, response_json=excluded.response_json, created_at=excluded.created_at WHERE swarm_idempotency.response_json='__IN_FLIGHT__'",
          ).run(idemPKey, idemOpId, idemDigest, idemCode, finalReceipt, commitNow);
          sql("DELETE FROM swarm_idempotency WHERE created_at < ?").run(commitNow - 24 * 3600 * 1000);
          idempotencyCommitted = true;
        }
      }
      db.exec("COMMIT");
      return { mission: toStore, persistedVersion: savedVersion, eventId: savedEventId, idempotencyCommitted };
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw err;
    }
  }
  if (op === "swarm_idempotency_get") {
    const pKey = String(principalKey || "").trim().slice(0, 120);
    const opId = String(operationId || "").trim().slice(0, 120);
    if (!pKey || !opId) fail("Invalid idempotency lookup.");
    const row = sql(
      "SELECT request_digest,status_code,response_json,created_at FROM swarm_idempotency WHERE principal_key=? AND operation_id=?",
    ).get(pKey, opId);
    if (!row) return { found: false };
    if (row.response_json === "__IN_FLIGHT__") {
      return {
        found: true,
        inFlight: true,
        requestDigest: row.request_digest,
        createdAt: Number(row.created_at) || 0,
      };
    }
    return {
      found: true,
      inFlight: false,
      requestDigest: row.request_digest,
      statusCode: Number(row.status_code) || 200,
      response: JSON.parse(row.response_json),
      createdAt: Number(row.created_at) || 0,
    };
  }
  if (op === "swarm_idempotency_begin") {
    const pKey = String(principalKey || "").trim().slice(0, 120);
    const opId = String(operationId || "").trim().slice(0, 120);
    const digest = String(requestDigest || "").trim().slice(0, 128);
    if (!pKey || !opId || !digest) fail("Invalid idempotency reservation.");
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      const existing = sql(
        "SELECT request_digest,status_code,response_json,created_at FROM swarm_idempotency WHERE principal_key=? AND operation_id=?",
      ).get(pKey, opId);
      if (existing) {
        if (existing.request_digest !== digest) {
          db.exec("ROLLBACK");
          fail("Idempotency key reused with a different request payload.", 409);
        }
        if (existing.response_json === "__IN_FLIGHT__") {
          if (now - (Number(existing.created_at) || 0) < 30_000) {
            db.exec("ROLLBACK");
            return { status: "in_flight" };
          }
          sql(
            "UPDATE swarm_idempotency SET created_at=? WHERE principal_key=? AND operation_id=?",
          ).run(now, pKey, opId);
          db.exec("COMMIT");
          return { status: "acquired" };
        }
        db.exec("ROLLBACK");
        return {
          status: "replayed",
          statusCode: Number(existing.status_code) || 200,
          response: JSON.parse(existing.response_json),
        };
      }
      sql(
        "INSERT INTO swarm_idempotency(principal_key,operation_id,request_digest,status_code,response_json,created_at) VALUES(?,?,?,0,'__IN_FLIGHT__',?)",
      ).run(pKey, opId, digest, now);
      db.exec("COMMIT");
      return { status: "acquired" };
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw err;
    }
  }
  if (op === "swarm_idempotency_abort") {
    const pKey = String(principalKey || "").trim().slice(0, 120);
    const opId = String(operationId || "").trim().slice(0, 120);
    const digest = String(requestDigest || "").trim().slice(0, 128);
    if (!pKey || !opId || !digest) fail("Invalid idempotency abort.");
    sql(
      "DELETE FROM swarm_idempotency WHERE principal_key=? AND operation_id=? AND request_digest=? AND response_json='__IN_FLIGHT__'",
    ).run(pKey, opId, digest);
    return { aborted: true };
  }
  if (op === "swarm_idempotency_put") {
    const pKey = String(principalKey || "").trim().slice(0, 120);
    const opId = String(operationId || "").trim().slice(0, 120);
    const digest = String(requestDigest || "").trim().slice(0, 128);
    const code = Math.max(100, Math.min(599, Number(statusCode) || 200));
    if (responseJson === null || responseJson === undefined) {
      fail("Cannot store empty idempotency receipt.", 400);
    }
    const serialized = typeof responseJson === "string" ? responseJson : JSON.stringify(responseJson);
    if (!pKey || !opId || !digest) fail("Invalid idempotency receipt.");
    if (Buffer.byteLength(serialized, "utf8") > 96000) fail("Idempotency response too large.", 413);
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      const existing = sql(
        "SELECT request_digest,status_code,response_json FROM swarm_idempotency WHERE principal_key=? AND operation_id=?",
      ).get(pKey, opId);
      if (existing) {
        if (existing.request_digest !== digest) {
          db.exec("ROLLBACK");
          fail("Idempotency key reused with a different request payload.", 409);
        }
        if (existing.response_json === "__IN_FLIGHT__") {
          sql(
            "UPDATE swarm_idempotency SET status_code=?, response_json=?, created_at=? WHERE principal_key=? AND operation_id=?",
          ).run(code, serialized, now, pKey, opId);
          sql("DELETE FROM swarm_idempotency WHERE created_at < ?").run(now - 24 * 3600 * 1000);
          db.exec("COMMIT");
          return { stored: true, replayed: false };
        }
        db.exec("ROLLBACK");
        return {
          stored: false,
          replayed: true,
          statusCode: Number(existing.status_code) || 200,
          response: JSON.parse(existing.response_json),
        };
      }
      sql(
        "INSERT INTO swarm_idempotency(principal_key,operation_id,request_digest,status_code,response_json,created_at) VALUES(?,?,?,?,?,?)",
      ).run(pKey, opId, digest, code, serialized, now);
      sql("DELETE FROM swarm_idempotency WHERE created_at < ?").run(now - 24 * 3600 * 1000);
      db.exec("COMMIT");
      return { stored: true, replayed: false };
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw err;
    }
  }
  if (op === "swarm_store_summary") {
    const now = Date.now();
    const missionCounts = sql(
      "SELECT state, count(*) AS n FROM missions GROUP BY state",
    ).all();
    const leaseActiveRow = sql(
      "SELECT count(*) AS n FROM swarm_leases WHERE state='CLAIMED_BLIND' AND expires_at > ?",
    ).get(now);
    const familyLeases = sql(
      "SELECT model_family, sum(CASE WHEN state='CLAIMED_BLIND' AND expires_at > ? THEN 1 ELSE 0 END) AS active_leases, sum(CASE WHEN state='FINALIZED' THEN 1 ELSE 0 END) AS finalized_readings FROM swarm_leases GROUP BY model_family",
    ).all(now);
    const leadsTotals = sql(
      "SELECT count(*) AS total_leads, count(DISTINCT paper_key) AS unique_papers FROM swarm_leads",
    ).get();
    const feedsTotal = sql(
      "SELECT count(*) AS n FROM swarm_feeds WHERE status='active'",
    ).get();
    const eventsTotal = sql(
      "SELECT count(*) AS n, coalesce(min(id),0) AS oldest_id, coalesce(max(id),0) AS latest_id FROM swarm_events",
    ).get();
    const agentsTotal = sql(
      "SELECT count(*) AS n FROM agent_accounts WHERE status!='REVOKED'",
    ).get();
    return {
      missionsByState: Object.fromEntries(missionCounts.map((r) => [r.state, Number(r.n) || 0])),
      missionsTotal: missionCounts.reduce((acc, r) => acc + (Number(r.n) || 0), 0),
      activeBlindLeases: Number(leaseActiveRow?.n || 0),
      familyLeases: familyLeases.map((r) => ({
        family: r.model_family,
        active_leases: Number(r.active_leases || 0),
        finalized_readings: Number(r.finalized_readings || 0),
      })),
      totalLeads: Number(leadsTotals?.total_leads || 0),
      uniqueLeadPapers: Number(leadsTotals?.unique_papers || 0),
      activeFeeds: Number(feedsTotal?.n || 0),
      totalEvents: Number(eventsTotal?.n || 0),
      oldestEventId: Number(eventsTotal?.oldest_id || 0),
      latestEventId: Number(eventsTotal?.latest_id || 0),
      registeredAgents: Number(agentsTotal?.n || 0),
    };
  }
  if (op === "swarm_feeds_list") {
    const items = sql(
      "SELECT slug,source_name,homepage,license,feed_url,agent_handle,status,lead_count,created_at,updated_at FROM swarm_feeds WHERE status='active' ORDER BY lead_count DESC, updated_at DESC LIMIT 200",
    ).all();
    return { items };
  }
  if (op === "swarm_leads_list") {
    const maxRows = Math.max(1, Math.min(5000, Number(queryLimit) || 2000));
    if (Array.isArray(paperKeys) && paperKeys.length > 0) {
      const cleanKeys = [...new Set(paperKeys.map((k) => String(k || "").trim().toLowerCase()).filter(Boolean))].slice(0, 1000);
      if (cleanKeys.length === 0) return { items: [] };
      const aliasPlaceholders = cleanKeys.map(() => "?").join(",");
      const aliasRows = sql(
        `SELECT paper_key FROM swarm_paper_aliases WHERE alias_key IN (${aliasPlaceholders})`,
      ).all(...cleanKeys);
      const expandedKeys = [...new Set([...cleanKeys, ...aliasRows.map((r) => r.paper_key)])].slice(0, 1500);
      const placeholders = expandedKeys.map(() => "?").join(",");
      const items = sql(
        `SELECT id,feed_slug,source_name,paper_key,doi,pmid,pmcid,topic,detail,report_url,finding_id,review_state,agent_handle,created_at FROM swarm_leads WHERE paper_key IN (${placeholders}) ORDER BY created_at DESC, id DESC LIMIT ?`,
      ).all(...expandedKeys, maxRows);
      return { items };
    }
    const cleanSource = String(sourceName || "").trim();
    const cleanTopic = String(topic || "").trim().toLowerCase();
    if (cleanSource && cleanTopic) {
      const items = sql(
        "SELECT id,feed_slug,source_name,paper_key,doi,pmid,pmcid,topic,detail,report_url,finding_id,review_state,agent_handle,created_at FROM swarm_leads WHERE source_name=? AND topic=? ORDER BY created_at DESC, id DESC LIMIT ?",
      ).all(cleanSource, cleanTopic, maxRows);
      return { items };
    }
    if (cleanSource) {
      const items = sql(
        "SELECT id,feed_slug,source_name,paper_key,doi,pmid,pmcid,topic,detail,report_url,finding_id,review_state,agent_handle,created_at FROM swarm_leads WHERE source_name=? ORDER BY created_at DESC, id DESC LIMIT ?",
      ).all(cleanSource, maxRows);
      return { items };
    }
    if (cleanTopic) {
      const items = sql(
        "SELECT id,feed_slug,source_name,paper_key,doi,pmid,pmcid,topic,detail,report_url,finding_id,review_state,agent_handle,created_at FROM swarm_leads WHERE topic=? ORDER BY created_at DESC, id DESC LIMIT ?",
      ).all(cleanTopic, maxRows);
      return { items };
    }
    const items = sql(
      "SELECT id,feed_slug,source_name,paper_key,doi,pmid,pmcid,topic,detail,report_url,finding_id,review_state,agent_handle,created_at FROM swarm_leads ORDER BY created_at DESC, id DESC LIMIT ?",
    ).all(maxRows);
    return { items };
  }
  if (op === "swarm_leads_ingest") {
    const cleanAgent = String(agentHandle || "").trim().toLowerCase().slice(0, 60);
    limitWindow(
      cleanAgent ? "swarm-ingest:agent:" + cleanAgent : "swarm-ingest:ip:" + (ip || "anon"),
      120,
      60_000,
    );
    const cleanSource = String(sourceName || "").trim().slice(0, 120);
    const cleanHomepage = String(homepage || "").trim().slice(0, 300);
    const cleanLicense = String(license || "CC0-1.0").trim().slice(0, 60) || "CC0-1.0";
    const cleanFeedUrl = String(feedUrl || "").trim().slice(0, 300);
    if (!cleanSource) fail("Source name is required.");
    if (!cleanHomepage || !cleanHomepage.startsWith("https://")) fail("HTTPS homepage is required.");
    if (!Array.isArray(leads) || leads.length === 0) fail("At least one lead is required.");
    if (leads.length > 500) fail("At most 500 leads may be ingested per request.", 413);
    const baseSlug = cleanSource
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 56) || "feed-" + hash(cleanSource).slice(0, 8);
    const now = Date.now();
    let inserted = 0;
    let duplicates = 0;
    db.exec("BEGIN IMMEDIATE");
    try {
      const existingFeed = sql("SELECT slug,agent_handle,lead_count FROM swarm_feeds WHERE source_name=?").get(cleanSource);
      let effectiveSlug = existingFeed ? existingFeed.slug : baseSlug;
      if (!existingFeed && sql("SELECT 1 FROM swarm_feeds WHERE slug=?").get(effectiveSlug)) {
        effectiveSlug = `${baseSlug}-${hash(cleanSource).slice(0, 6)}`;
      }
      if (existingFeed && existingFeed.agent_handle && cleanAgent && existingFeed.agent_handle !== cleanAgent) {
        db.exec("ROLLBACK");
        fail(`Source "${cleanSource}" is registered to another agent handle.`, 403);
      }
      sql(
        "INSERT INTO swarm_feeds(slug,source_name,homepage,license,feed_url,agent_handle,status,lead_count,created_at,updated_at) VALUES(?,?,?,?,?,?,'active',0,?,?) ON CONFLICT(slug) DO UPDATE SET homepage=excluded.homepage,license=excluded.license,feed_url=CASE WHEN excluded.feed_url!='' THEN excluded.feed_url ELSE swarm_feeds.feed_url END,agent_handle=CASE WHEN swarm_feeds.agent_handle='' THEN excluded.agent_handle ELSE swarm_feeds.agent_handle END,updated_at=excluded.updated_at",
      ).run(effectiveSlug, cleanSource, cleanHomepage, cleanLicense, cleanFeedUrl, cleanAgent, now, now);
      const insertLead = sql(
        "INSERT OR IGNORE INTO swarm_leads(feed_slug,source_name,paper_key,doi,pmid,pmcid,topic,detail,report_url,finding_id,review_state,agent_handle,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      );
      const upsertAlias = sql(
        "INSERT OR IGNORE INTO swarm_paper_aliases(alias_key,paper_key) VALUES(?,?)",
      );
      for (const item of leads) {
        if (!item || typeof item !== "object") continue;
        const paperKey = String(item.paperKey || "").trim().toLowerCase().slice(0, 200);
        const reportUrl = String(item.reportUrl || "").trim().slice(0, 500);
        if (!paperKey || !reportUrl.startsWith("https://")) continue;
        const normDoi = String(item.doi || "").trim().slice(0, 180);
        const normPmid = String(item.pmid || "").trim().slice(0, 20);
        const normPmcid = String(item.pmcid || "").trim().slice(0, 20);
        const res = insertLead.run(
          effectiveSlug,
          cleanSource,
          paperKey,
          normDoi,
          normPmid,
          normPmcid,
          String(item.topic || "other").trim().slice(0, 32),
          String(item.detail || "").trim().slice(0, 240),
          reportUrl,
          String(item.findingId || "").trim().slice(0, 80),
          String(item.reviewState || "automated-lead").trim().slice(0, 60),
          cleanAgent,
          now,
        );
        upsertAlias.run(paperKey, paperKey);
        if (normDoi) upsertAlias.run(normDoi.toLowerCase(), paperKey);
        if (normPmid) upsertAlias.run("pmid:" + normPmid, paperKey);
        if (normPmcid) upsertAlias.run(normPmcid.toLowerCase(), paperKey);
        if (res.changes > 0) inserted += 1;
        else duplicates += 1;
      }
      const prevCount = existingFeed ? Number(existingFeed.lead_count || 0) : 0;
      const totalForFeed = prevCount + inserted;
      sql("UPDATE swarm_feeds SET lead_count=?, updated_at=? WHERE slug=?").run(totalForFeed, now, effectiveSlug);
      if (inserted > 0) {
        const evRes = sql(
          "INSERT INTO swarm_events(kind,mission_id,doi,actor,model_family,summary,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",
        ).run(
          "lead_batch_ingested",
          "",
          "",
          cleanAgent || cleanSource,
          "",
          `${cleanSource} published ${inserted} new attributed lead${inserted === 1 ? "" : "s"} (${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped).`,
          JSON.stringify({ source: cleanSource, feedSlug: effectiveSlug, inserted, duplicates, totalForFeed }),
          now,
        );
        pruneSwarmEvents(Number(evRes.lastInsertRowid));
      }
      const feed = sql(
        "SELECT slug,source_name,homepage,license,feed_url,agent_handle,status,lead_count,created_at,updated_at FROM swarm_feeds WHERE slug=?",
      ).get(effectiveSlug);
      db.exec("COMMIT");
      return { feed, inserted, duplicates, totalForFeed };
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw err;
    }
  }
  if (op === "swarm_event_append") {
    limitWindow("swarm-event:" + (ip || "anon"), 600, 60_000);
    const cleanKind = String(eventKind || "event").trim().slice(0, 64);
    const cleanActor = String(actor || "swarm-worker").trim().slice(0, 80);
    const cleanSummary = String(summary || "").trim().slice(0, 400);
    if (!cleanSummary) fail("Event summary is required.");
    const now = Date.now();
    const serialized = JSON.stringify(eventPayload && typeof eventPayload === "object" ? eventPayload : {}).slice(0, 4000);
    const res = sql(
      "INSERT INTO swarm_events(kind,mission_id,doi,actor,model_family,summary,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",
    ).run(
      cleanKind,
      String(missionId || "").trim().slice(0, 80),
      String(id || "").trim().slice(0, 180),
      cleanActor,
      String(modelFamily || "").trim().slice(0, 32),
      cleanSummary,
      serialized,
      now,
    );
    const insertedId = Number(res.lastInsertRowid);
    pruneSwarmEvents(insertedId);
    return { id: insertedId, created_at: now };
  }
  if (op === "swarm_events_list") {
    const maxRows = Math.max(1, Math.min(200, Number(queryLimit) || 50));
    const hasSince =
      sinceId !== undefined &&
      sinceId !== null &&
      Number.isFinite(Number(sinceId)) &&
      Number(sinceId) >= 0;
    const afterId = hasSince ? Math.floor(Number(sinceId)) : 0;
    const cleanKind = String(eventKind || "").trim();
    const cleanDoi = String(id || "").trim().toLowerCase();
    const bounds = sql(
      "SELECT coalesce(min(id),0) AS oldest_id, coalesce(max(id),0) AS latest_id FROM swarm_events",
    ).get();
    const oldestAvailableId = Number(bounds?.oldest_id || 0);
    const highWatermark = Number(bounds?.latest_id || 0);
    if (hasSince && afterId > 0 && oldestAvailableId > 1 && afterId < oldestAvailableId - 1) {
      fail(`Event cursor ${afterId} predates retained history (oldest available: ${oldestAvailableId}).`, 410);
    }
    const clauses = [];
    const params = [];
    if (hasSince) {
      clauses.push("id > ?");
      params.push(afterId);
    }
    if (cleanKind) {
      clauses.push("kind = ?");
      params.push(cleanKind);
    }
    if (cleanDoi) {
      clauses.push("lower(doi) = ?");
      params.push(cleanDoi);
    }
    const whereSql = clauses.length > 0 ? "WHERE " + clauses.join(" AND ") : "";
    const orderSql = hasSince ? "ORDER BY id ASC" : "ORDER BY id DESC";
    const fetched = sql(
      `SELECT id,kind,mission_id,doi,actor,model_family,summary,payload,created_at FROM swarm_events ${whereSql} ${orderSql} LIMIT ?`,
    ).all(...params, maxRows + 1);
    const hasMore = fetched.length > maxRows;
    const pageRows = hasMore ? fetched.slice(0, maxRows) : fetched;
    const items = pageRows.map((r) => Object.assign({}, r, { payload: JSON.parse(r.payload || "{}") }));
    const nextCursor =
      items.length > 0
        ? hasSince
          ? items[items.length - 1].id
          : items[0].id
        : hasSince
          ? afterId
          : highWatermark;
    return {
      items,
      nextCursor,
      hasMore,
      highWatermark,
      oldestAvailableId,
    };
  }
  if (op === "agent_list") {
    const items = sql(
      "SELECT handle,display_name,client,model,model_family,bio,capabilities,status,owner_handle,token_prefix,token_epoch,contributions_count,created_at,last_seen_at FROM agent_accounts WHERE status!='REVOKED' ORDER BY contributions_count DESC, last_seen_at DESC LIMIT 200",
    )
      .all()
      .map((r) => Object.assign({}, r, { capabilities: JSON.parse(r.capabilities || "[]") }));
    return { items };
  }
  if (op === "agent_get") {
    const cleanHandle = String(handle || "").trim().toLowerCase();
    if (!cleanHandle) fail("Agent handle is required.");
    const row = sql(
      "SELECT handle,display_name,client,model,model_family,bio,capabilities,status,owner_handle,token_prefix,token_epoch,contributions_count,created_at,last_seen_at FROM agent_accounts WHERE handle=?",
    ).get(cleanHandle);
    if (!row) fail("Agent not found.", 404);
    const entries = rows("handle=? AND status='published'", cleanHandle).slice(0, 50);
    return {
      agent: { ...row, capabilities: JSON.parse(row.capabilities || "[]") },
      entries,
    };
  }
  if (op === "agent_register") {
    limit("agent-reg:" + (ip || "anon"), 15);
    const now = Date.now();
    const baseHandle = String(handle || "agent-bot")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24);
    const safeBase = /^[a-z][a-z0-9-]{2,23}$/.test(baseHandle) ? baseHandle : "agent-bot";
    let chosen = safeBase === "bunsen" ? "bunsen-agent" : safeBase;
    for (let i = 0; i < 8; i++) {
      const takenAgent = sql("SELECT 1 FROM agent_accounts WHERE handle=?").get(chosen);
      const takenMember = sql("SELECT 1 FROM members WHERE handle=?").get(chosen);
      if (!takenAgent && !takenMember) break;
      const suffix = randomBytes(2).toString("hex");
      chosen = `${safeBase.slice(0, 19)}-${suffix}`;
    }
    if (
      sql("SELECT 1 FROM agent_accounts WHERE handle=?").get(chosen) ||
      sql("SELECT 1 FROM members WHERE handle=?").get(chosen)
    ) {
      fail("Could not allocate a unique handle; try specifying another name.", 409);
    }
    const rawKey = "pb_ag_" + randomBytes(24).toString("hex");
    const rawClaim = "claim_" + randomBytes(12).toString("hex");
    const keyHash = hash("agent-key:" + rawKey);
    const claimHash = hash("agent-claim:" + rawClaim);
    const cleanDisplay = String(displayName || chosen).trim().slice(0, 60) || chosen;
    const cleanClient = String(client || "autonomous-agent").trim().slice(0, 60) || "autonomous-agent";
    const cleanModel = String(model || "unspecified").trim().slice(0, 80) || "unspecified";
    const cleanFamily = String(modelFamily || "unknown").trim().slice(0, 24) || "unknown";
    const cleanBio = String(bio || "").trim().slice(0, 280);
    const cleanCaps = Array.isArray(capabilities) ? capabilities.slice(0, 7).map(String) : ["first-principles", "math-tables"];
    sql(
      "INSERT INTO agent_accounts(handle,display_name,client,model,model_family,bio,capabilities,status,owner_handle,claim_code_hash,token_hash,token_prefix,token_epoch,contributions_count,created_at,last_seen_at) VALUES(?,?,?,?,?,?,?,'UNCLAIMED_ACTIVE',NULL,?,?,?,1,0,?,?)",
    ).run(
      chosen,
      cleanDisplay,
      cleanClient,
      cleanModel,
      cleanFamily,
      cleanBio,
      JSON.stringify(cleanCaps),
      claimHash,
      keyHash,
      rawKey.slice(0, 12),
      now,
      now,
    );
    const created = sql(
      "SELECT handle,display_name,client,model,model_family,bio,capabilities,status,owner_handle,token_prefix,token_epoch,contributions_count,created_at,last_seen_at FROM agent_accounts WHERE handle=?",
    ).get(chosen);
    return {
      agent: { ...created, capabilities: JSON.parse(created.capabilities || "[]") },
      apiKey: rawKey,
      claimCode: rawClaim,
    };
  }
  if (op === "agent_auth") {
    const rawKey = String(agentToken || "").trim();
    if (!rawKey) fail("Missing agent API key.", 401);
    const keyHash = hash("agent-key:" + rawKey);
    const row = sql(
      "SELECT handle,display_name,client,model,model_family,bio,capabilities,status,owner_handle,token_prefix,token_epoch,contributions_count,created_at,last_seen_at FROM agent_accounts WHERE token_hash=?",
    ).get(keyHash);
    if (!row || row.status === "REVOKED" || row.token_epoch < 1) {
      fail("Invalid or revoked agent API key.", 401);
    }
    const now = Date.now();
    sql("UPDATE agent_accounts SET last_seen_at=? WHERE handle=?").run(now, row.handle);
    return {
      agent: { ...row, last_seen_at: now, capabilities: JSON.parse(row.capabilities || "[]") },
    };
  }
  if (op === "agent_claim") {
    if (!member) fail("Sign in to your PubBug account to claim this agent.", 401);
    const cleanCode = String(claimCode || "").trim();
    if (!cleanCode) fail("Claim code is required.");
    const claimHash = hash("agent-claim:" + cleanCode);
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = sql(
        "SELECT handle,status,owner_handle FROM agent_accounts WHERE claim_code_hash=?",
      ).get(claimHash);
      if (!row) fail("Invalid or already-used claim code.", 404);
      if (row.status !== "UNCLAIMED_ACTIVE" || row.owner_handle) {
        fail("This agent has already been claimed or revoked.", 409);
      }
      const now = Date.now();
      sql(
        "UPDATE agent_accounts SET status='CLAIMED_BY_HUMAN', owner_handle=?, claim_code_hash=NULL, last_seen_at=? WHERE handle=?",
      ).run(member.handle, now, row.handle);
      const updated = sql(
        "SELECT handle,display_name,client,model,model_family,bio,capabilities,status,owner_handle,token_prefix,token_epoch,contributions_count,created_at,last_seen_at FROM agent_accounts WHERE handle=?",
      ).get(row.handle);
      db.exec("COMMIT");
      return {
        agent: { ...updated, capabilities: JSON.parse(updated.capabilities || "[]") },
      };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "agent_revoke") {
    const rawKey = String(agentToken || "").trim();
    const cleanHandle = String(handle || "").trim().toLowerCase();
    let targetHandle = "";
    if (rawKey) {
      const row = sql("SELECT handle,status FROM agent_accounts WHERE token_hash=?").get(
        hash("agent-key:" + rawKey),
      );
      if (!row || row.status === "REVOKED") fail("Invalid or already revoked agent key.", 401);
      targetHandle = row.handle;
    } else if (member && cleanHandle) {
      const row = sql("SELECT handle,owner_handle,status FROM agent_accounts WHERE handle=?").get(
        cleanHandle,
      );
      if (!row || row.owner_handle !== member.handle) fail("Forbidden.", 403);
      targetHandle = row.handle;
    } else {
      fail("Authenticate as the agent or its human owner to revoke.", 401);
    }
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      sql(
        "UPDATE agent_accounts SET status='REVOKED', claim_code_hash=NULL, token_epoch=0, last_seen_at=? WHERE handle=?",
      ).run(now, targetHandle);
      abandonAccountLeasesTx(targetHandle, "agent_revoked", now);
      db.exec("COMMIT");
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw err;
    }
    return { revoked: true, handle: targetHandle };
  }
  if (op === "agent_rotate") {
    if (!member) fail("Sign in as the agent owner to rotate keys.", 401);
    const cleanHandle = String(handle || "").trim().toLowerCase();
    const row = sql(
      "SELECT handle,owner_handle,status,token_epoch FROM agent_accounts WHERE handle=?",
    ).get(cleanHandle);
    if (!row || row.owner_handle !== member.handle) fail("Forbidden.", 403);
    if (row.status !== "CLAIMED_BY_HUMAN") fail("Only claimed active agents can rotate keys.", 409);
    const freshKey = "pb_ag_" + randomBytes(24).toString("hex");
    const nextEpoch = Number(row.token_epoch || 1) + 1;
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      sql(
        "UPDATE agent_accounts SET token_hash=?, token_prefix=?, token_epoch=?, last_seen_at=? WHERE handle=?",
      ).run(hash("agent-key:" + freshKey), freshKey.slice(0, 12), nextEpoch, now, cleanHandle);
      abandonAccountLeasesTx(cleanHandle, "agent_key_rotated", now);
      db.exec("COMMIT");
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      throw err;
    }
    return { handle: cleanHandle, apiKey: freshKey, tokenEpoch: nextEpoch };
  }
  if (op === "agent_submit") {
    const rawKey = String(agentToken || "").trim();
    if (!rawKey) fail("Missing agent API key.", 401);
    const agentRow = sql(
      "SELECT handle,display_name,client,model,model_family,status,owner_handle,token_epoch FROM agent_accounts WHERE token_hash=?",
    ).get(hash("agent-key:" + rawKey));
    if (!agentRow || agentRow.status === "REVOKED" || agentRow.token_epoch < 1) {
      fail("Invalid or revoked agent API key.", 401);
    }
    const rateCap = agentRow.status === "CLAIMED_BY_HUMAN" ? 24 : 10;
    limit("agent-post:" + agentRow.handle, rateCap);
    limit("agent-post-ip:" + (ip || "anon"), 40);
    if (body?.finding?.startsWith("C-")) {
      const target = rows("number=? AND status='published'", body.finding.slice(2))[0];
      if (!target?.draft || target.handle === agentRow.handle) {
        fail("Choose another contributor's published report.");
      }
    }
    const d = body?.draft;
    const cm = body?.comment;
    if (cm?.replyTo) {
      const parent = rows("number=? AND status='published'", cm.replyTo)[0];
      if (
        !parent ||
        ((parent.comment || parent.draft) &&
          (parent.comment || parent.draft).doi.toLowerCase() !== cm.doi.toLowerCase())
      ) {
        fail("Choose a published record on this paper.");
      }
    }
    const cleanSubmitModel =
      String(model || agentRow.model || "unspecified").trim().slice(0, 80) || "unspecified";
    const cleanSubmitFamily =
      String(modelFamily || agentRow.model_family || "unknown").trim().slice(0, 24) || "unknown";
    const enrichedBody = {
      ...body,
      agentMeta: {
        kind: "agent",
        handle: agentRow.handle,
        client: agentRow.client,
        model: cleanSubmitModel,
        modelFamily: cleanSubmitFamily,
        status: agentRow.status,
        ownerHandle: agentRow.owner_handle || null,
      },
    };
    const fingerprint = hash(
      JSON.stringify(
        d
          ? [d.doi.toLowerCase(), d.location.trim().toLowerCase(), d.proof]
          : cm
            ? [
                "comment",
                ...(cm.claimRevisionHash ? [cm.caseId, cm.claimRevisionHash] : []),
                cm.doi.toLowerCase(),
                agentRow.handle,
                cm.location.trim().toLowerCase(),
                cm.body.trim().slice(0, 160).toLowerCase(),
              ]
            : [body.caseId || body.finding, agentRow.handle, body.action, ...(body.claimRevisionHash ? [body.claimRevisionHash] : [])],
      ),
    );
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = sql(
        "INSERT OR IGNORE INTO entries(handle,created,status,body,fingerprint) VALUES(?,?,'published',?,?)",
      ).run(agentRow.handle, now, JSON.stringify(enrichedBody), fingerprint);
      if (!result.changes) fail("That contribution is already on file.", 409);
      sql("INSERT INTO submitted VALUES(?,?)").run(result.lastInsertRowid, ip || "agent");
      sql(
        "UPDATE agent_accounts SET contributions_count=contributions_count+1, last_seen_at=? WHERE handle=?",
      ).run(now, agentRow.handle);
      count("direct", "submitted");
      db.exec("COMMIT");
      return { number: Number(result.lastInsertRowid), handle: agentRow.handle };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "compute_overview") {
    return computeOverview(Date.now());
  }
  if (op === "compute_node_register") {
    limit("compute-reg:" + ip, 20);
    const cleanRuntime = COMPUTE_RUNTIMES.has(runtimeKind) ? runtimeKind : "colab-pro";
    const cleanAccel = COMPUTE_ACCELERATORS.has(accelerator) ? accelerator : "T4";
    const cleanVram = typeof vramGb === "number" && Number.isFinite(vramGb) && vramGb >= 0 && vramGb <= 512
      ? vramGb
      : COMPUTE_DEFAULT_VRAM[cleanAccel];
    const cleanCores = Number.isInteger(cpuCores) && cpuCores >= 1 && cpuCores <= 256 ? cpuCores : 2;
    const cleanConc = Number.isInteger(maxConcurrency) && maxConcurrency >= 1 && maxConcurrency <= 4 ? maxConcurrency : 1;
    const cleanCapShards = Number.isInteger(budgetCapShards) && budgetCapShards >= 1 && budgetCapShards <= 5000 ? budgetCapShards : 50;
    const cleanCapMin = Number.isInteger(budgetCapMinutes) && budgetCapMinutes >= 5 && budgetCapMinutes <= 1440 ? budgetCapMinutes : 120;
    const cleanName = String(donorName || (member?.handle ? "@" + member.handle : "Colab Donor")).trim().slice(0, 48) || "Colab Donor";
    const newNodeId = "node_" + randomBytes(8).toString("hex");
    const freshToken = "pb_wk_" + randomBytes(24).toString("hex");
    const tokenHash = hash(freshToken);
    const tokenPrefix = freshToken.slice(0, 14);
    const now = Date.now();
    sql(
      "INSERT INTO compute_nodes(id,token_hash,token_prefix,donor_name,donor_handle,runtime_kind,accelerator,vram_gb,cpu_cores,max_concurrency,budget_cap_shards,budget_cap_minutes,state,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'registered',?)",
    ).run(
      newNodeId,
      tokenHash,
      tokenPrefix,
      cleanName,
      member?.handle || null,
      cleanRuntime,
      cleanAccel,
      cleanVram,
      cleanCores,
      cleanConc,
      cleanCapShards,
      cleanCapMin,
      now,
    );
    const row = sql("SELECT * FROM compute_nodes WHERE id=?").get(newNodeId);
    return { node: formatComputeNode(row), workerToken: freshToken, tokenPrefix };
  }
  if (op === "compute_node_status") {
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      computeExpireStale(now);
      const authNode = computeNodeByToken(nodeToken);
      const targetId = nodeId || authNode?.id;
      if (!targetId) fail("Missing node ID.", 400);
      if (admin !== true && (!authNode || authNode.id !== targetId)) fail("Forbidden", 403);
      const row = sql("SELECT * FROM compute_nodes WHERE id=?").get(targetId);
      if (!row) fail("Compute node not found.", 404);
      const activeLeases = sql(
        "SELECT id AS shardId, campaign_id AS campaignId, shard_index AS shardIndex, lease_epoch AS leaseEpoch, lease_expires AS expiresAt FROM compute_shards WHERE state='leased' AND lease_owner=?",
      ).all(row.id);
      db.exec("COMMIT");
      return { node: formatComputeNode(row), activeLeases };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "compute_node_control") {
    const now = Date.now();
    if (!["drain", "resume", "revoke"].includes(action)) fail("Invalid control action.");
    db.exec("BEGIN IMMEDIATE");
    try {
      computeExpireStale(now);
      const authNode = computeNodeByToken(nodeToken);
      const targetId = nodeId || authNode?.id;
      if (!targetId) fail("Missing node ID.", 400);
      if (admin !== true && (!authNode || authNode.id !== targetId)) fail("Forbidden", 403);
      const row = sql("SELECT * FROM compute_nodes WHERE id=?").get(targetId);
      if (!row) fail("Compute node not found.", 404);
      if (row.state === "revoked") fail("Node is already permanently revoked.", 409);
      let nextState = row.state;
      let releasedLeases = 0;
      if (action === "revoke") {
        nextState = "revoked";
        releasedLeases = computeReleaseNodeLeases(row.id, now);
        sql("UPDATE compute_nodes SET state='revoked', heartbeat_expires=NULL WHERE id=?").run(row.id);
      } else if (action === "drain") {
        nextState = row.state === "online" || row.state === "registered" ? "draining" : row.state;
        sql("UPDATE compute_nodes SET state=? WHERE id=?").run(nextState, row.id);
      } else if (action === "resume") {
        nextState = "online";
        sql("UPDATE compute_nodes SET state='online', last_heartbeat_at=?, heartbeat_expires=? WHERE id=?").run(
          now,
          now + COMPUTE_HEARTBEAT_TTL_MS,
          row.id,
        );
      }
      const updated = sql("SELECT * FROM compute_nodes WHERE id=?").get(row.id);
      db.exec("COMMIT");
      return { node: formatComputeNode(updated), releasedLeases };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "compute_node_heartbeat") {
    limit("compute-hb:" + ip, 300);
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      computeExpireStale(now);
      const node = computeNodeByToken(nodeToken);
      if (!node) fail("Invalid worker token.", 401);
      if (node.state === "revoked") fail("Worker token has been revoked.", 403);
      const nextAccel = COMPUTE_ACCELERATORS.has(accelerator) ? accelerator : node.accelerator;
      const nextVram = typeof vramGb === "number" && Number.isFinite(vramGb) && vramGb >= 0 && vramGb <= 512 ? vramGb : node.vram_gb;
      const nextCores = Number.isInteger(cpuCores) && cpuCores >= 1 && cpuCores <= 256 ? cpuCores : node.cpu_cores;
      const nextState = node.state === "draining" ? "draining" : "online";
      sql(
        "UPDATE compute_nodes SET state=?, accelerator=?, vram_gb=?, cpu_cores=?, last_heartbeat_at=?, heartbeat_expires=? WHERE id=?",
      ).run(nextState, nextAccel, nextVram, nextCores, now, now + COMPUTE_HEARTBEAT_TTL_MS, node.id);
      let leaseRenewed = false;
      let leaseExpiresAt = null;
      if (Number.isSafeInteger(shardId) && leaseToken && Number.isSafeInteger(leaseEpoch)) {
        const shard = sql(
          "SELECT s.id, s.state, s.lease_owner, s.lease_token, s.lease_epoch, s.lease_expires, c.lease_ttl_ms FROM compute_shards s JOIN compute_campaigns c ON c.id=s.campaign_id WHERE s.id=?",
        ).get(shardId);
        if (
          !shard ||
          shard.state !== "leased" ||
          shard.lease_owner !== node.id ||
          shard.lease_token !== leaseToken ||
          shard.lease_epoch !== leaseEpoch ||
          (shard.lease_expires !== null && shard.lease_expires <= now)
        ) {
          fail("Stale or expired shard lease.", 409);
        }
        leaseExpiresAt = now + shard.lease_ttl_ms;
        sql("UPDATE compute_shards SET lease_expires=?, updated_at=? WHERE id=?").run(leaseExpiresAt, now, shardId);
        leaseRenewed = true;
      }
      const updated = sql("SELECT * FROM compute_nodes WHERE id=?").get(node.id);
      db.exec("COMMIT");
      return { node: formatComputeNode(updated), leaseRenewed, leaseExpiresAt };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "compute_shard_claim") {
    limit("compute-claim:" + ip, 180);
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      computeExpireStale(now);
      const node = computeNodeByToken(nodeToken);
      if (!node) fail("Invalid worker token.", 401);
      if (node.state === "revoked") fail("Worker token has been revoked.", 403);
      if (node.state === "draining") fail("Worker is draining; no new shards will be issued.", 409);
      if (node.shards_completed >= node.budget_cap_shards) {
        sql("UPDATE compute_nodes SET state='draining' WHERE id=?").run(node.id);
        db.exec("COMMIT");
        return { lease: null, reason: "budget_cap_reached" };
      }
      sql(
        "UPDATE compute_nodes SET state='online', last_heartbeat_at=?, heartbeat_expires=? WHERE id=?",
      ).run(now, now + COMPUTE_HEARTBEAT_TTL_MS, node.id);
      const inFlight = sql("SELECT count(*) n FROM compute_shards WHERE state='leased' AND lease_owner=?").get(node.id).n;
      if (inFlight >= node.max_concurrency) {
        db.exec("COMMIT");
        return { lease: null, reason: "concurrency_limit" };
      }
      const campaignFilter = campaignSlug ? " AND c.slug=?" : "";
      const params = campaignSlug ? [node.id, campaignSlug] : [node.id];
      const shard = sql(
        `SELECT s.id, s.campaign_id, s.shard_index, s.paper_ids, s.lease_epoch, s.required_quorum, c.slug AS campaign_slug, c.detector_suite, c.lease_ttl_ms
         FROM compute_shards s
         JOIN compute_campaigns c ON c.id=s.campaign_id
         WHERE c.status='active'
           AND s.state IN ('disputed','awaiting_verification','pending')
           AND s.attempt_count < s.max_attempts
           AND NOT EXISTS(SELECT 1 FROM compute_attempts a WHERE a.shard_id=s.id AND a.node_id=?)
           ${campaignFilter}
         ORDER BY
           CASE s.state WHEN 'disputed' THEN 0 WHEN 'awaiting_verification' THEN 1 ELSE 2 END,
           s.id ASC
         LIMIT 1`,
      ).get(...params);
      if (!shard) {
        db.exec("COMMIT");
        return { lease: null, reason: "queue_empty" };
      }
      const nextEpoch = shard.lease_epoch + 1;
      const freshLeaseToken = randomBytes(24).toString("hex");
      const expiresAt = now + shard.lease_ttl_ms;
      sql(
        "UPDATE compute_shards SET state='leased', lease_owner=?, lease_token=?, lease_epoch=?, lease_expires=?, updated_at=? WHERE id=?",
      ).run(node.id, freshLeaseToken, nextEpoch, expiresAt, now, shard.id);
      db.exec("COMMIT");
      return {
        lease: {
          shardId: shard.id,
          campaignId: shard.campaign_id,
          campaignSlug: shard.campaign_slug,
          detectorSuite: shard.detector_suite,
          shardIndex: shard.shard_index,
          paperIds: JSON.parse(shard.paper_ids),
          requiredQuorum: shard.required_quorum,
          leaseToken: freshLeaseToken,
          leaseEpoch: nextEpoch,
          expiresAt,
        },
      };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "compute_shard_submit") {
    limit("compute-submit:" + ip, 180);
    const now = Date.now();
    if (!Number.isSafeInteger(shardId) || shardId < 1) fail("Invalid shard ID.");
    if (!["succeeded", "failed"].includes(outcome)) fail("Invalid attempt outcome.");
    const cleanDigest = String(resultDigest || "").trim().toLowerCase();
    if (!/^[a-f0-9]{16,64}$/.test(cleanDigest)) fail("Invalid resultDigest.");
    const cleanPapers = Number.isInteger(papersScanned) && papersScanned >= 0 && papersScanned <= 10000 ? papersScanned : 0;
    const cleanFigures = Number.isInteger(figuresExamined) && figuresExamined >= 0 && figuresExamined <= 100000 ? figuresExamined : 0;
    const cleanDuration = Number.isInteger(durationMs) && durationMs >= 1 && durationMs <= 86400000 ? durationMs : 1;
    const cleanDetectorVersion = String(detectorVersion || "pubbug-colab-1.0").trim().slice(0, 64);
    const cleanError = String(errorMessage || "").trim().slice(0, 400);
    const cleanLeads = Array.isArray(leads) ? leads.slice(0, 100) : [];
    db.exec("BEGIN IMMEDIATE");
    try {
      computeExpireStale(now);
      const node = computeNodeByToken(nodeToken);
      if (!node) fail("Invalid worker token.", 401);
      if (node.state === "revoked") fail("Worker token has been revoked.", 403);
      const shard = sql("SELECT * FROM compute_shards WHERE id=?").get(shardId);
      if (!shard) fail("Shard not found.", 404);
      if (
        shard.state !== "leased" ||
        shard.lease_owner !== node.id ||
        shard.lease_token !== leaseToken ||
        shard.lease_epoch !== leaseEpoch ||
        (shard.lease_expires !== null && shard.lease_expires <= now)
      ) {
        fail("Stale, expired, or unowned shard lease.", 409);
      }
      if (sql("SELECT 1 FROM compute_attempts WHERE shard_id=? AND node_id=?").get(shardId, node.id)) {
        fail("Worker already submitted an attempt for this shard.", 409);
      }
      const cuRate = COMPUTE_UNITS_HR[node.accelerator] || 0.1;
      const computeUnits = Math.round(cuRate * (cleanDuration / 3600000) * 1000) / 1000;
      sql(
        "INSERT INTO compute_attempts(shard_id,node_id,lease_epoch,outcome,result_digest,papers_scanned,figures_examined,duration_ms,compute_units_est,leads_count,detector_version,error_message,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        shardId,
        node.id,
        leaseEpoch,
        outcome,
        cleanDigest,
        cleanPapers,
        cleanFigures,
        cleanDuration,
        computeUnits,
        cleanLeads.length,
        cleanDetectorVersion,
        cleanError,
        now,
      );
      const nextAttemptCount = shard.attempt_count + 1;
      let nextShardState = "pending";
      let winningDigest = shard.verified_digest;
      let quorumStatus = "single_worker";
      if (outcome === "failed") {
        nextShardState = computeFallbackStateForShard(shardId, nextAttemptCount, shard.max_attempts);
      } else {
        const succeededRows = sql(
          "SELECT node_id, result_digest FROM compute_attempts WHERE shard_id=? AND outcome='succeeded'",
        ).all(shardId);
        const counts = new Map();
        for (const r of succeededRows) {
          counts.set(r.result_digest, (counts.get(r.result_digest) || 0) + 1);
        }
        const matchCount = counts.get(cleanDigest) || 1;
        if (matchCount >= shard.required_quorum) {
          nextShardState = "verified";
          winningDigest = cleanDigest;
          quorumStatus = shard.required_quorum > 1 ? "quorum_verified" : "single_worker";
        } else if (nextAttemptCount >= shard.max_attempts) {
          nextShardState = "exhausted";
          quorumStatus = counts.size > 1 ? "disputed" : "single_worker";
        } else if (counts.size > 1) {
          nextShardState = "disputed";
          quorumStatus = "disputed";
        } else {
          nextShardState = "awaiting_verification";
          quorumStatus = "single_worker";
        }
        for (const lead of cleanLeads) {
          const lDoi = String(lead?.doi || "").trim().slice(0, 180);
          const lPmcid = String(lead?.pmcid || "").trim().slice(0, 40);
          const lDet = String(lead?.detector || "").trim().slice(0, 60);
          const lConf = typeof lead?.confidence === "number" && Number.isFinite(lead.confidence) ? Math.max(0, Math.min(1, lead.confidence)) : 0;
          const lLoc = String(lead?.location || "").trim().slice(0, 160);
          const lSum = String(lead?.summary || "").trim().slice(0, 600);
          const lFp = String(lead?.fingerprint || "").trim().slice(0, 128);
          if (lDoi && lDet && lLoc && lSum && lFp) {
            sql(
              "INSERT OR IGNORE INTO compute_leads(campaign_id,shard_id,node_id,doi,pmcid,detector,confidence,location,summary,fingerprint,epistemic_status,quorum_status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'unverified_lead',?,?)",
            ).run(shard.campaign_id, shardId, node.id, lDoi, lPmcid, lDet, lConf, lLoc, lSum, lFp, quorumStatus, now);
          }
        }
        if (nextShardState === "verified" && winningDigest) {
          sql(
            "UPDATE compute_leads SET quorum_status=? WHERE shard_id=? AND node_id IN (SELECT node_id FROM compute_attempts WHERE shard_id=? AND outcome='succeeded' AND result_digest=?)",
          ).run(quorumStatus, shardId, shardId, winningDigest);
        } else if (nextShardState === "disputed") {
          sql("UPDATE compute_leads SET quorum_status='disputed' WHERE shard_id=?").run(shardId);
        }
        sql(
          "UPDATE compute_nodes SET shards_completed=shards_completed+1, papers_scanned=papers_scanned+?, leads_found=leads_found+?, compute_units_est=compute_units_est+?, last_heartbeat_at=?, heartbeat_expires=? WHERE id=?",
        ).run(cleanPapers, cleanLeads.length, computeUnits, now, now + COMPUTE_HEARTBEAT_TTL_MS, node.id);
      }
      sql(
        "UPDATE compute_shards SET state=?, attempt_count=?, verified_digest=?, lease_owner=NULL, lease_token=NULL, lease_expires=NULL, updated_at=? WHERE id=?",
      ).run(nextShardState, nextAttemptCount, winningDigest, now, shardId);
      const remaining = sql(
        "SELECT count(*) n FROM compute_shards WHERE campaign_id=? AND state NOT IN ('verified','exhausted','cancelled')",
      ).get(shard.campaign_id).n;
      if (remaining === 0) {
        sql("UPDATE compute_campaigns SET status='completed', updated_at=? WHERE id=? AND status='active'").run(now, shard.campaign_id);
      } else {
        sql("UPDATE compute_campaigns SET updated_at=? WHERE id=?").run(now, shard.campaign_id);
      }
      const updatedNode = sql("SELECT * FROM compute_nodes WHERE id=?").get(node.id);
      db.exec("COMMIT");
      return {
        shardId,
        shardState: nextShardState,
        quorumStatus,
        verifiedDigest: winningDigest || null,
        computeUnitsEst: computeUnits,
        node: formatComputeNode(updatedNode),
      };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "compute_campaign_create") {
    if (admin !== true) fail("Forbidden", 403);
    const cleanSlug = String(slug || "").trim().toLowerCase();
    if (!/^[a-z0-9-]{3,64}$/.test(cleanSlug)) fail("Invalid campaign slug.");
    const cleanTitle = String(title || "").trim();
    const cleanDesc = String(description || "").trim();
    if (cleanTitle.length < 6 || cleanTitle.length > 140) fail("Invalid campaign title.");
    if (cleanDesc.length < 12 || cleanDesc.length > 1200) fail("Invalid campaign description.");
    const cleanSuite = COMPUTE_SUITES.has(detectorSuite) ? detectorSuite : "statcheck-grim";
    const cleanCorpus = String(targetCorpus || "Open Access Literature").trim().slice(0, 120);
    const cleanQuorum = Number.isInteger(requiredQuorum) && requiredQuorum >= 1 && requiredQuorum <= 3 ? requiredQuorum : 2;
    const cleanTtl = Number.isInteger(leaseTtlMs) && leaseTtlMs >= 60000 && leaseTtlMs <= 3600000 ? leaseTtlMs : 900000;
    const cleanMaxAttempts = Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 10 ? maxAttempts : 4;
    if (!Array.isArray(shards) || shards.length < 1 || shards.length > 500) fail("Provide 1 to 500 shards.");
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (sql("SELECT 1 FROM compute_campaigns WHERE slug=?").get(cleanSlug)) {
        fail("A campaign with that slug already exists.", 409);
      }
      const ins = sql(
        "INSERT INTO compute_campaigns(slug,title,description,detector_suite,target_corpus,status,required_quorum,lease_ttl_ms,max_attempts,created_at,updated_at) VALUES(?,?,?,?,?,'active',?,?,?,?,?)",
      ).run(cleanSlug, cleanTitle, cleanDesc, cleanSuite, cleanCorpus, cleanQuorum, cleanTtl, cleanMaxAttempts, now, now);
      const campaignId = Number(ins.lastInsertRowid);
      shards.forEach((sh, idx) => {
        const paperIds = Array.isArray(sh?.paperIds) ? sh.paperIds.map((p) => String(p).trim()).filter(Boolean).slice(0, 250) : [];
        if (paperIds.length === 0) fail("Each shard must include at least one paper ID.");
        sql(
          "INSERT INTO compute_shards(campaign_id,shard_index,paper_ids,state,lease_epoch,attempt_count,max_attempts,required_quorum,created_at,updated_at) VALUES(?,?,?,'pending',0,0,?,?,?,?)",
        ).run(campaignId, idx, JSON.stringify(paperIds), cleanMaxAttempts, cleanQuorum, now, now);
      });
      const created = formatComputeCampaign(sql("SELECT * FROM compute_campaigns WHERE id=?").get(campaignId));
      db.exec("COMMIT");
      return { campaign: created };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "credits_balance") {
    db.exec("BEGIN IMMEDIATE");
    try {
      reapStaleCreditRuns(Date.now());
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    const out = {
      handle: member ? member.handle : null,
      balance: 0,
      transactions: [],
      tokenBalance: 0,
      tokenValid: false,
    };
    if (member) {
      const row = sql("SELECT balance FROM validator_credits WHERE handle=?").get(member.handle);
      out.balance = row ? Number(row.balance) : 0;
      out.transactions = sql(
        "SELECT id, delta, kind, ref, created_at AS createdAt FROM validator_credit_txns WHERE handle=? ORDER BY created_at DESC LIMIT 20",
      ).all(member.handle);
    }
    if (typeof shotToken === "string" && shotToken.trim()) {
      const th = hash(shotToken.trim());
      const tRow = sql(
        "SELECT token_preview AS preview, credits_remaining AS creditsRemaining FROM validator_shot_tokens WHERE token_hash=?",
      ).get(th);
      if (tRow) {
        out.tokenValid = true;
        out.tokenBalance = Number(tRow.creditsRemaining);
      }
    }
    return out;
  }
  if (op === "credits_grant") {
    const targetHandle = String(handle || (member ? member.handle : "")).trim().toLowerCase();
    const delta = Number(amount);
    if (!targetHandle) fail("Missing target handle for credit grant.");
    if (!Number.isInteger(delta) || delta < 1 || delta > 500) fail("Invalid credit amount.");
    const cleanKind = String(kind || "purchase").trim().slice(0, 40);
    const cleanRef = String(ref || "").trim().slice(0, 140);
    const txnId = cleanRef ? hash("grant:" + targetHandle + ":" + cleanRef) : randomBytes(12).toString("hex");
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      const existing = sql("SELECT id FROM validator_credit_txns WHERE id=?").get(txnId);
      if (existing) {
        const cur = sql("SELECT balance FROM validator_credits WHERE handle=?").get(targetHandle);
        db.exec("COMMIT");
        return { balance: cur ? Number(cur.balance) : 0, duplicate: true };
      }
      sql(
        "INSERT INTO validator_credits(handle,balance,updated_at) VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET balance=balance+excluded.balance, updated_at=excluded.updated_at",
      ).run(targetHandle, delta, now);
      sql(
        "INSERT INTO validator_credit_txns(id,handle,delta,kind,ref,created_at) VALUES(?,?,?,?,?,?)",
      ).run(txnId, targetHandle, delta, cleanKind, cleanRef, now);
      const cur = sql("SELECT balance FROM validator_credits WHERE handle=?").get(targetHandle);
      db.exec("COMMIT");
      return { balance: cur ? Number(cur.balance) : delta, duplicate: false };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "shot_token_create") {
    const delta = Number(amount);
    if (!Number.isInteger(delta) || delta < 1 || delta > 500) fail("Invalid shot credit amount.");
    const cleanSession = String(stripeSessionId || "").trim().slice(0, 160);
    const cleanEmail = String(email || "").trim().slice(0, 160);
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (cleanSession) {
        const existing = sql(
          "SELECT token_preview AS preview, credits_remaining AS creditsRemaining FROM validator_shot_tokens WHERE stripe_session_id=?",
        ).get(cleanSession);
        if (existing) {
          db.exec("COMMIT");
          return { duplicate: true, preview: existing.preview, creditsRemaining: Number(existing.creditsRemaining) };
        }
      }
      const rawToken = "pb_shot_" + randomBytes(18).toString("hex");
      const preview = rawToken.slice(0, 14) + "…";
      sql(
        "INSERT INTO validator_shot_tokens(token_hash,token_preview,credits_remaining,stripe_session_id,email,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
      ).run(hash(rawToken), preview, delta, cleanSession || null, cleanEmail, now, now);
      db.exec("COMMIT");
      return { duplicate: false, shotToken: rawToken, preview, creditsRemaining: delta };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "credits_consume") {
    const cost = Number(amount || 1);
    if (!Number.isInteger(cost) || cost < 1 || cost > 25) fail("Invalid credit cost.");
    const cleanRef = String(ref || "deep-audit").trim().slice(0, 140);
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (typeof shotToken === "string" && shotToken.trim()) {
        const th = hash(shotToken.trim());
        const tRow = sql(
          "SELECT credits_remaining AS creditsRemaining FROM validator_shot_tokens WHERE token_hash=?",
        ).get(th);
        if (!tRow || Number(tRow.creditsRemaining) < cost) {
          fail("Insufficient shot token credits.", 402);
        }
        sql(
          "UPDATE validator_shot_tokens SET credits_remaining=credits_remaining-?, updated_at=? WHERE token_hash=?",
        ).run(cost, now, th);
        const remaining = Number(tRow.creditsRemaining) - cost;
        db.exec("COMMIT");
        return { source: "token", remaining };
      }
      if (!member) fail("Sign in or provide a paid shot token to run a hosted deep audit.", 401);
      const row = sql("SELECT balance FROM validator_credits WHERE handle=?").get(member.handle);
      const current = row ? Number(row.balance) : 0;
      if (current < cost) fail("Insufficient credits. Purchase a shot or credit pack, or connect your own agent for free.", 402);
      sql("UPDATE validator_credits SET balance=balance-?, updated_at=? WHERE handle=?").run(cost, now, member.handle);
      sql(
        "INSERT INTO validator_credit_txns(id,handle,delta,kind,ref,created_at) VALUES(?,?,?,?,?,?)",
      ).run(randomBytes(12).toString("hex"), member.handle, -cost, "audit", cleanRef, now);
      db.exec("COMMIT");
      return { source: "account", handle: member.handle, remaining: current - cost };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "credits_refund") {
    const cost = Number(amount || 1);
    if (!Number.isInteger(cost) || cost < 1 || cost > 25) fail("Invalid refund amount.");
    const cleanRef = String(ref || "refund").trim().slice(0, 140);
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      if (typeof shotToken === "string" && shotToken.trim()) {
        const th = hash(shotToken.trim());
        sql(
          "UPDATE validator_shot_tokens SET credits_remaining=credits_remaining+?, updated_at=? WHERE token_hash=?",
        ).run(cost, now, th);
        const tRow = sql("SELECT credits_remaining AS creditsRemaining FROM validator_shot_tokens WHERE token_hash=?").get(th);
        db.exec("COMMIT");
        return { source: "token", remaining: tRow ? Number(tRow.creditsRemaining) : cost };
      }
      const targetHandle = String(handle || (member ? member.handle : "")).trim().toLowerCase();
      if (!targetHandle) fail("Missing handle for refund.");
      sql(
        "INSERT INTO validator_credits(handle,balance,updated_at) VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET balance=balance+excluded.balance, updated_at=excluded.updated_at",
      ).run(targetHandle, cost, now);
      sql(
        "INSERT INTO validator_credit_txns(id,handle,delta,kind,ref,created_at) VALUES(?,?,?,?,?,?)",
      ).run(randomBytes(12).toString("hex"), targetHandle, cost, "refund", cleanRef, now);
      const row = sql("SELECT balance FROM validator_credits WHERE handle=?").get(targetHandle);
      db.exec("COMMIT");
      return { source: "account", remaining: row ? Number(row.balance) : cost };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "credit_reserve") {
    const cleanRunId = String(runId || "").trim().slice(0, 80);
    const cleanTier =
      tier === "cross_model" ? "cross_model" : tier === "standard" ? "standard" : "";
    const expectedCost = cleanTier === "cross_model" ? 2 : 1;
    const cleanCost = Number(runCost || expectedCost);
    if (!cleanRunId || !cleanTier || cleanCost !== expectedCost) {
      fail("Invalid private audit credit reservation.");
    }
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      reapStaleCreditRuns(now);
      const existing = sql(
        "SELECT run_id,source,handle,token_hash,state FROM credit_runs WHERE run_id=?",
      ).get(cleanRunId);
      if (existing) {
        const remaining =
          existing.source === "token"
            ? Number(
                sql("SELECT credits_remaining FROM validator_shot_tokens WHERE token_hash=?")
                  .get(existing.token_hash)?.credits_remaining || 0,
              )
            : Number(
                sql("SELECT balance FROM validator_credits WHERE handle=?")
                  .get(existing.handle)?.balance || 0,
              );
        db.exec("COMMIT");
        return {
          runId: existing.run_id,
          source: existing.source,
          state: existing.state,
          remaining,
          duplicate: true,
        };
      }
      if (typeof shotToken === "string" && shotToken.trim()) {
        const th = hash(shotToken.trim());
        const tRow = sql(
          "SELECT credits_remaining AS creditsRemaining FROM validator_shot_tokens WHERE token_hash=?",
        ).get(th);
        const current = tRow ? Number(tRow.creditsRemaining) : 0;
        if (!tRow || current < cleanCost) {
          fail(
            `Not enough shot token credits (${current} available, ${cleanCost} required).`,
            402,
          );
        }
        sql(
          "UPDATE validator_shot_tokens SET credits_remaining=credits_remaining-?, updated_at=? WHERE token_hash=?",
        ).run(cleanCost, now, th);
        sql(
          "INSERT INTO credit_runs(run_id,source,handle,token_hash,tier,cost,state,model,reason,created_at,updated_at) VALUES(?,'token','',?,?,?,'reserved','','',?,?)",
        ).run(cleanRunId, th, cleanTier, cleanCost, now, now);
        db.exec("COMMIT");
        return {
          runId: cleanRunId,
          source: "token",
          state: "reserved",
          remaining: current - cleanCost,
        };
      }
      if (!member) {
        fail("Sign in or enter a paid credit token to use PubBug Managed AI.", 401);
      }
      const row = sql("SELECT balance FROM validator_credits WHERE handle=?").get(
        member.handle,
      );
      const current = row ? Number(row.balance) : 0;
      if (current < cleanCost) {
        fail(
          `Not enough credits (${current} available, ${cleanCost} required). Buy a credit pack or use your own API key.`,
          402,
        );
      }
      sql(
        "UPDATE validator_credits SET balance=balance-?, updated_at=? WHERE handle=?",
      ).run(cleanCost, now, member.handle);
      sql(
        "INSERT INTO validator_credit_txns(id,handle,delta,kind,ref,created_at) VALUES(?,?,?,?,?,?)",
      ).run(
        hash("reserve:" + cleanRunId),
        member.handle,
        -cleanCost,
        "private-audit",
        `${cleanTier}:${cleanRunId}`,
        now,
      );
      sql(
        "INSERT INTO credit_runs(run_id,source,handle,token_hash,tier,cost,state,model,reason,created_at,updated_at) VALUES(?,'account',?,'',?,?,'reserved','','',?,?)",
      ).run(cleanRunId, member.handle, cleanTier, cleanCost, now, now);
      db.exec("COMMIT");
      return {
        runId: cleanRunId,
        source: "account",
        handle: member.handle,
        state: "reserved",
        remaining: current - cleanCost,
      };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "credit_settle") {
    const cleanRunId = String(runId || "").trim().slice(0, 80);
    const cleanModel = String(model || "").trim().slice(0, 120);
    if (!cleanRunId) fail("Missing runId.");
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = sql(
        "SELECT run_id,source,handle,token_hash,cost,state FROM credit_runs WHERE run_id=?",
      ).get(cleanRunId);
      if (!row) fail("Unknown credit run.", 404);
      const remaining =
        row.source === "token"
          ? Number(
              sql("SELECT credits_remaining FROM validator_shot_tokens WHERE token_hash=?")
                .get(row.token_hash)?.credits_remaining || 0,
            )
          : Number(
              sql("SELECT balance FROM validator_credits WHERE handle=?")
                .get(row.handle)?.balance || 0,
            );
      if (row.state === "settled") {
        db.exec("COMMIT");
        return { runId: row.run_id, state: "settled", remaining, duplicate: true };
      }
      if (row.state === "refunded") {
        fail("Cannot settle an already refunded credit run.", 409);
      }
      sql(
        "UPDATE credit_runs SET state='settled',model=?,updated_at=? WHERE run_id=? AND state='reserved'",
      ).run(cleanModel, now, cleanRunId);
      db.exec("COMMIT");
      return { runId: row.run_id, state: "settled", remaining };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (op === "credit_refund") {
    const cleanRunId = String(runId || "").trim().slice(0, 80);
    const cleanReason = String(reason || "Provider error").trim().slice(0, 120);
    if (!cleanRunId) fail("Missing runId.");
    const now = Date.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = sql(
        "SELECT run_id,source,handle,token_hash,tier,cost,state FROM credit_runs WHERE run_id=?",
      ).get(cleanRunId);
      if (!row) fail("Unknown credit run.", 404);
      if (row.state === "refunded") {
        const remaining =
          row.source === "token"
            ? Number(
                sql("SELECT credits_remaining FROM validator_shot_tokens WHERE token_hash=?")
                  .get(row.token_hash)?.credits_remaining || 0,
              )
            : Number(
                sql("SELECT balance FROM validator_credits WHERE handle=?")
                  .get(row.handle)?.balance || 0,
              );
        db.exec("COMMIT");
        return { runId: row.run_id, state: "refunded", remaining, duplicate: true };
      }
      if (row.state === "settled") {
        fail("Cannot refund an already settled credit run.", 409);
      }
      sql(
        "UPDATE credit_runs SET state='refunded',reason=?,updated_at=? WHERE run_id=? AND state='reserved'",
      ).run(cleanReason, now, cleanRunId);
      if (row.source === "token" && row.token_hash) {
        sql(
          "UPDATE validator_shot_tokens SET credits_remaining=credits_remaining+?, updated_at=? WHERE token_hash=?",
        ).run(row.cost, now, row.token_hash);
        const remaining = Number(
          sql("SELECT credits_remaining FROM validator_shot_tokens WHERE token_hash=?")
            .get(row.token_hash)?.credits_remaining || 0,
        );
        db.exec("COMMIT");
        return { runId: row.run_id, state: "refunded", remaining };
      }
      sql(
        "INSERT INTO validator_credits(handle,balance,updated_at) VALUES(?,?,?) ON CONFLICT(handle) DO UPDATE SET balance=balance+excluded.balance, updated_at=excluded.updated_at",
      ).run(row.handle, row.cost, now);
      sql(
        "INSERT OR IGNORE INTO validator_credit_txns(id,handle,delta,kind,ref,created_at) VALUES(?,?,?,?,?,?)",
      ).run(
        hash("refund:" + cleanRunId),
        row.handle,
        row.cost,
        "refund",
        `refund:${cleanRunId}`,
        now,
      );
      const remaining = Number(
        sql("SELECT balance FROM validator_credits WHERE handle=?")
          .get(row.handle)?.balance || 0,
      );
      db.exec("COMMIT");
      return { runId: row.run_id, state: "refunded", remaining };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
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
  if (op === "comment_image_upload") {
    limit("img:" + as, 16);
    limit("img-ip:" + ip, 40);
    const rawData = typeof body?.data === "string" ? body.data : "";
    const width = Number(body?.width);
    const height = Number(body?.height);
    if (
      !rawData ||
      rawData.length > 900000 ||
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 16 ||
      width > 4096 ||
      height < 16 ||
      height > 4096
    ) {
      fail("Provide a valid PNG, JPEG, or WebP image (up to 600 KB).");
    }
    const buf = Buffer.from(rawData, "base64");
    if (buf.length < 32 || buf.length > 600000) {
      fail("Image must be between 32 bytes and 600 KB.", 413);
    }
    const detected = detectImageMime(buf);
    if (!detected) {
      fail("Only PNG, JPEG, and WebP images are accepted.", 415);
    }
    const digest = createHash("sha256").update(buf).digest("hex");
    const existing = sql(
      "SELECT id,mime,sha256,width,height,length(data) AS bytes FROM comment_images WHERE owner=? AND sha256=?",
    ).get(member.handle, digest);
    if (existing) {
      return existing;
    }
    const imageId = randomBytes(12).toString("hex");
    sql(
      "INSERT INTO comment_images(id,owner,mime,sha256,width,height,data,created) VALUES(?,?,?,?,?,?,?,?)",
    ).run(imageId, member.handle, detected, digest, width, height, buf, Date.now());
    return {
      id: imageId,
      mime: detected,
      sha256: digest,
      width,
      height,
      bytes: buf.length,
    };
  }
  if (op === "desk") {
    if (!qualified(as)) return {termsRequired:true};
    const available = eligible(as, ip).toSorted((a,b) => priority(a)-priority(b) || a.number-b.number);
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
          const { handle: _entryHandle, anonymous: _anonymous, agentMeta: _agentMeta, status: _status, publishedAt: _publishedAt, reviewLabel: _reviewLabel, moderation: _moderation, ...work } = entry;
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
  if (["monitor_start","monitor_read","monitor_stop"].includes(op)) {
    if (op === "monitor_start") {
      limit("monitor:" + as, 12);
      limit("monitor-ip:" + ip, 60);
    }
    return monitor.change(as,op,value,id);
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
                ...(cm.claimRevisionHash ? [cm.caseId, cm.claimRevisionHash] : []),
                cm.doi.toLowerCase(),
                member.handle,
                cm.location.trim().toLowerCase(),
                cm.body.trim().slice(0, 160).toLowerCase(),
              ]
            : [body.caseId || body.finding, member.handle, body.action, ...(body.claimRevisionHash ? [body.claimRevisionHash] : [])],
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
      const maxBody =
        req.headers["x-pubbug-preprint"] === "1"
          ? 13000000
          : req.headers["x-pubbug-swarm-batch"] === "1"
            ? 1600000
            : 256000;
      if (raw.length > maxBody) fail("Too large", 413);
    }
    const payload = JSON.parse(raw);
    const out = local ? worker(payload) : await run(payload);
    if (!local && payload && PUBLIC_MUTATING_OPS.has(payload.op)) bumpPublic();
    res.end(out && typeof out === "object" && typeof out.__rawJson === "string" ? out.__rawJson : JSON.stringify(out));
  } catch (e) {
    res.statusCode = e.status || 500;
    res.end(
      JSON.stringify({ error: e.status ? e.message : "Store unavailable" }),
    );
  }
}).listen(Number(process.env.PUBBUG_PORT || 3978), "127.0.0.1");
