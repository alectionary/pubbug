import { evidenceJob, verifyReport, policy } from "./validation.mjs";
import { createHash, randomBytes } from "node:crypto";

const sample = {
  title: "Correcting a percentage in a reading study",
  authors: "PubBug · Worked example",
  abstract: "This fictional study follows two groups of readers. The first group’s reported percentage changes between versions. The counts stay the same.",
  source: "",
  text: "Methods\nWe use two invented groups of eight readers to illustrate the arithmetic. Each reader can return once. We use unweighted counts.\n\nResults\nIn the first group, 3 of 8 (37.5%) returned. In the second group, 2 of 8 (25.0%) returned. Together, 5 of 16 (31.25%) returned.\n\nLimitations\nThese are illustrative counts. They provide no evidence about the effect of a reading programme."
};

export function preprints(db, fail, limit) {
  const sql = query => db.prepare(query);
  db.exec(`CREATE TABLE IF NOT EXISTS preprints (
    id TEXT NOT NULL, version INTEGER NOT NULL, owner TEXT NOT NULL, created INTEGER NOT NULL,
    manuscript TEXT NOT NULL, attachment BLOB, withdrawn INTEGER, state TEXT NOT NULL,
    lease TEXT, expires INTEGER, attempts INTEGER DEFAULT 0, review TEXT,
    PRIMARY KEY(id, version)
  );
  CREATE INDEX IF NOT EXISTS preprint_jobs ON preprints(state, created)`);
  if (!sql("PRAGMA table_info(preprints)").all().some(column=>column.name==="receipt")) {
    db.exec("ALTER TABLE preprints ADD COLUMN receipt TEXT");
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS preprint_receipts ON preprints(owner,receipt) WHERE withdrawn IS NULL");
  const insert = sql("INSERT INTO preprints(id,version,owner,created,manuscript,attachment,state,receipt) VALUES(?,?,?,?,?,?,?,?)");
  if (!sql("SELECT 1 FROM preprints WHERE id='example'").get()) {
    for (const version of [1,2]) {
      const first = version === 1;
      const paper = {...sample, text:first ? sample.text.replace("37.5%", "75.0%") : sample.text,
        changes:first ? "" : "Corrected the first group’s percentage. The counts are unchanged."};
      insert.run("example",version,"",Date.now(),JSON.stringify(paper),null,first ? "off" : "queued",null);
    }
  }
  function queue({op,lease,report}) {
    const now = Date.now();
    if (op === "preprint_claim") {
      const job = sql("SELECT id,version,manuscript,attachment FROM preprints WHERE withdrawn IS NULL AND (state='queued' OR (state='running' AND expires<?)) ORDER BY created LIMIT 1").get(now);
      if (!job) return {};
      const key = randomBytes(24).toString("hex");
      sql("UPDATE preprints SET state='running',lease=?,expires=?,attempts=attempts+1 WHERE id=? AND version=?").run(key,now+180000,job.id,job.version);
      const manuscript=JSON.parse(job.manuscript);
      if (manuscript.validation===policy) return {lease:key,...evidenceJob(manuscript,job.attachment)};
      const {abstract,text}=manuscript;
      return {lease:key,abstract,text:text.slice(0,32000)};
    }
    const job = sql("SELECT manuscript,attempts,attachment FROM preprints WHERE state='running' AND lease=? AND expires>? AND withdrawn IS NULL").get(lease,now);
    if (!job) fail("Review expired",409);
    const manuscript=JSON.parse(job.manuscript);
    const {abstract,text}=manuscript;
    const full=manuscript.validation===policy;
    const verified=full?verifyReport(evidenceJob(manuscript,job.attachment),report):null;
    const valid = full?!!verified:Array.isArray(report?.notes) && report.notes.length <= 4 && report.notes.every(n =>
      typeof n?.quote === "string" && n.quote.length >= 8 && n.quote.length <= 400 &&
      (abstract.includes(n.quote) || text.slice(0,32000).includes(n.quote)) &&
      typeof n.question === "string" && n.question.length >= 8 && n.question.length <= 480);
    const state = valid ? "reviewed" : job.attempts < 2 ? "queued" : "unavailable";
    sql("UPDATE preprints SET state=?,review=?,lease=NULL,expires=NULL WHERE lease=?").run(state,valid ? JSON.stringify({...verified||{notes:report.notes,model:report.model},at:now}) : null,lease);
    return {state};
  }
  function handle({op,id,number,body,member,as,consent,ip,offset,summary}) {
    const fields = "id,version,owner,created,state,withdrawn,attachment IS NOT NULL AS pdf";
    if (op === "preprint_maths") {
      return sql(`SELECT ${fields},json_extract(manuscript,'$.title') title,json_extract(manuscript,'$.authors') authors,
        json_extract(manuscript,'$.abstract') abstract,json_extract(manuscript,'$.maths.subject') subject,
        json_extract(manuscript,'$.maths.kind') kind FROM preprints p
        WHERE withdrawn IS NULL AND version=(SELECT max(version) FROM preprints WHERE id=p.id)
        AND subject IS NOT NULL AND (?='' OR subject=?) AND (?='' OR kind=?)
        AND instr(lower(title||' '||authors||' '||abstract||' '||id||' '||owner),lower(?))>0
        ORDER BY created DESC,id LIMIT 21 OFFSET ?`).all(body.subject,body.subject,body.kind,body.kind,summary,offset);
    }
    if (op === "preprint_list") {
      return sql(`SELECT ${fields},json_extract(manuscript,'$.title') title,json_extract(manuscript,'$.authors') authors
        FROM preprints p WHERE id!='example' AND withdrawn IS NULL AND version=(SELECT max(version) FROM preprints WHERE id=p.id)
        AND instr(lower(json_extract(manuscript,'$.title')||' '||json_extract(manuscript,'$.authors')),lower(?))>0
        ORDER BY created DESC LIMIT 21 OFFSET ?`).all(summary || "",offset);
    }
    const latest = id && sql("SELECT version,owner,withdrawn FROM preprints WHERE id=? ORDER BY version DESC LIMIT 1").get(id);
    if (id && !latest) fail("Preprint not found",404);
    if (op === "preprint_get" || op === "preprint_file") {
      if (!latest) fail("Preprint not found",404);
      const v = number || latest.version;
      if (latest.withdrawn) return {id,withdrawn:latest.withdrawn};
      if (op === "preprint_file") {
        const file = sql("SELECT attachment FROM preprints WHERE id=? AND version=?").get(id,v);
        if (!file?.attachment) fail("No PDF",404);
        return {file:Buffer.from(file.attachment).toString("base64")};
      }
      const row = sql(`SELECT ${fields},manuscript,review FROM preprints WHERE id=? AND version=?`).get(id,v);
      if (!row) fail("Preprint not found",404);
      const manuscript=JSON.parse(row.manuscript);
      const review=JSON.parse(row.review);
      if (id==="example" && !row.owner && manuscript.title==="How a revised count changes a reported percentage") {
        if (review) review.originalAbstract=manuscript.abstract;
        manuscript.title=sample.title;
        manuscript.abstract=sample.abstract;
      }
      return {...row,latest:latest.version,manuscript,review};
    }
    if (!member || member.handle !== as) fail("Sign in again before publishing.",401);
    if (!consent || (latest && latest.owner !== member.handle)) fail("Only the publishing account can change this preprint.",403);
    let receipt;
    if (op === "preprint_publish" && !latest?.withdrawn) {
      const {title,authors,abstract,text,changes,source,ai,pdf}=body;
      const values=[id||null,number,title,authors,abstract,text,changes,source,ai,pdf];
      if (body.validation || body.replay) values.push(body.validation,body.replay);
      if (body.maths) values.push(body.maths);
      receipt=createHash("sha256").update(JSON.stringify(values)).digest("hex");
      const prior=sql("SELECT id,version FROM preprints WHERE owner=? AND receipt=? AND withdrawn IS NULL").get(member.handle,receipt);
      if (prior) return {id:prior.id,version:prior.version};
    }
    if (latest?.withdrawn || (latest?.version ?? 0) !== number) fail("This preprint changed. Check its latest version.",409);
    if (op === "preprint_withdraw" && latest) {
      sql("UPDATE preprints SET withdrawn=?,lease=NULL,state='off' WHERE id=?").run(Date.now(),id);
      return {id};
    }
    if (op !== "preprint_publish") fail("Unknown action");
    limit("preprint:"+member.handle,8);
    limit("preprint-ip:"+ip,20);
    const key = id || randomBytes(10).toString("hex");
    const {pdf,ai,...paper} = body;
    insert.run(key,number+1,member.handle,Date.now(),JSON.stringify(paper),pdf ? Buffer.from(pdf,"base64") : null,ai ? "queued" : "off",receipt);
    return {id:key,version:number+1};
  }
  return {handle,queue};
}
