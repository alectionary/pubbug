import { createHash, randomUUID } from "node:crypto";

const day = 86400000;
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const idPattern = /^(10\.\d{4,9}\/[-._;()/:a-z0-9]+|pmid:\d{5,9})$/i;

async function request(path, data) {
  const response = await fetch(path, {
    method: data ? "POST" : "GET",
    headers: {"content-type":"application/json","user-agent":"PubBug/1 (https://pubbug.org/monitoring)"},
    ...(data ? {body:JSON.stringify(data)} : {}),
    redirect:"error", signal:AbortSignal.timeout(25000)
  });
  if (!response.ok) throw Error("Source unavailable");
  return response.json();
}

export function referenceChanges(previous, rows) {
  const states = {...previous};
  const updates = [];
  let incomplete = 0;
  for (const row of rows) {
    const id = row.query.toLowerCase();
    const before = previous[id] || {};
    const after = {...before};
    const changes = [];
    if (!row.communityChecked || !row.retractionChecked) incomplete++;
    if (row.communityChecked) {
      after.reports = Object.fromEntries(row.findings.map(f => [f.id, f.update]));
      after.replies = row.authorResponsesCount;
      after.comments = row.commentsCount;
      if (before.reports) {
        if (!row.retractionChecked) after.reports = {...before.reports,...after.reports};
        for (const [key, hash] of Object.entries(after.reports)) {
          if (before.reports[key] !== hash)
            changes.push((before.reports[key] ? "Updated finding · " : "New finding · ") + key);
        }
        if (row.retractionChecked && Object.keys(before.reports).some(key=>!after.reports[key])) changes.push("A previous finding was not returned");
        if (after.replies !== before.replies) changes.push("Author responses changed");
        else if (after.comments !== before.comments) changes.push("Discussion changed");
      } else if (row.findings.length) changes.push("Existing findings to check");
    }
    if (row.retractionChecked || row.retracted) {
      after.retracted = row.retracted;
      if (row.retracted && !before.retracted) changes.push("Check a retraction notice");
      if (!row.retracted && before.retracted) changes.push("Retraction status changed");
    }
    states[id] = after;
    if (changes.length) updates.push({id,changes});
  }
  return {states,updates,incomplete};
}

export function monitoring(db, load = request) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS monitor_cases(id TEXT PRIMARY KEY, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS monitor_events(seq INTEGER PRIMARY KEY, id TEXT, stamp INTEGER, revision TEXT, kind TEXT, before TEXT, after TEXT);
    CREATE TABLE IF NOT EXISTS monitor_runs(stamp INTEGER PRIMARY KEY, count INTEGER, scans INTEGER, replayed INTEGER, issues INTEGER);
    CREATE TABLE IF NOT EXISTS monitor_metadata(doi TEXT PRIMARY KEY, checked INTEGER, attempted INTEGER, signature TEXT, notices TEXT, pending INTEGER);
    CREATE TABLE IF NOT EXISTS monitor_changes(seq INTEGER PRIMARY KEY, doi TEXT, stamp INTEGER, deposited INTEGER, signature TEXT, notices TEXT, reviewed INTEGER, evidence TEXT);
    CREATE TABLE IF NOT EXISTS monitor_libraries(owner TEXT PRIMARY KEY, generation TEXT, ids TEXT, states TEXT, alerts TEXT, checked INTEGER, attempted INTEGER, missing INTEGER, due INTEGER);
  `);
  const query = sql => db.prepare(sql);
  function library(owner) {
    const row = query("SELECT ids,alerts,attempted,checked,missing,due,generation FROM monitor_libraries WHERE owner=?").get(owner);
    return row ? {...row,ids:JSON.parse(row.ids),alerts:JSON.parse(row.alerts)} : null;
  }
  function change(owner, command, ids, generation) {
    if (command === "monitor_start") {
      if (!Array.isArray(ids) || !ids.length || ids.length>100 || ids.some(id=>typeof id!=="string" || id.length>200 || !idPattern.test(id)))
        throw Object.assign(Error("Use up to 100 DOIs or PubMed IDs."),{status:400});
      const list = [...new Set(ids.map(id=>id.toLowerCase()))];
      const saved = query("INSERT OR IGNORE INTO monitor_libraries VALUES(?,?,?,'{}','[]',0,0,?,0)").run(owner,randomUUID(),JSON.stringify(list),list.length);
      if (!saved.changes) throw Object.assign(Error("You already have a list. Stop it first to change lists."),{status:409});
    } else if (command === "monitor_stop") {
      query("DELETE FROM monitor_libraries WHERE owner=? AND generation=?").run(owner,generation);
    } else if (command === "monitor_read") {
      query("UPDATE monitor_libraries SET alerts='[]' WHERE owner=? AND generation=? AND checked=?").run(owner,generation,ids);
    }
    return {library:library(owner)};
  }
  async function checkLibraries(now) {
    for (const row of query("SELECT * FROM monitor_libraries WHERE due<=? ORDER BY due LIMIT 20").all(now)) {
      const ids = JSON.parse(row.ids);
      try {
        const {results} = await load("https://pubbug.org/api/lookup",{identifiers:ids,checkRetractions:true});
        if (results.length !== ids.length || results.some((r,i)=>r.query.toLowerCase()!==ids[i])) throw Error("Incomplete lookup");
        const delta = referenceChanges(JSON.parse(row.states),results);
        const live = library(row.owner);
        if (!live || live.generation!==row.generation) continue;
        const alerts = [...delta.updates.map(item=>({...item,time:now})), ...live.alerts].slice(0,200);
        query("UPDATE monitor_libraries SET states=?,alerts=?,checked=?,attempted=?,missing=?,due=? WHERE owner=? AND generation=?")
          .run(JSON.stringify(delta.states),JSON.stringify(alerts),now,now,delta.incomplete,now+(delta.incomplete?day/4:day),row.owner,row.generation);
      } catch {
        query("UPDATE monitor_libraries SET attempted=?,missing=?,due=? WHERE owner=? AND generation=?")
          .run(now,ids.length,now+3600000,row.owner,row.generation);
      }
    }
  }
  function record(snapshot, now) {
    if (!snapshot.available || !snapshot.cases.length) throw Error("No case data");
    let issues=snapshot.cases.length-snapshot.scans;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const item of snapshot.cases) {
        const prior = query("SELECT state FROM monitor_cases WHERE id=?").get(item.id);
        const old = prior && JSON.parse(prior.state);
        const state = {...item.state};
        if (state.passages===null && old && state.revision===old.revision) state.passages=old.passages;
        if (state.replay==="Run failed") issues++;
        for (const key of old ? Object.keys(state) : ["baseline"]) {
          if (old && (old[key]===state[key] || (key==="passages" && state[key]===null))) continue;
          query("INSERT INTO monitor_events(id,stamp,revision,kind,before,after) VALUES(?,?,?,?,?,?)")
            .run(item.id,now,state.revision,key,old?.[key]??null,state[key]??state.revision);
        }
        query("INSERT OR REPLACE INTO monitor_cases VALUES(?,?)").run(item.id,JSON.stringify(state));
        if (/^10\.\d{4,9}\//.test(item.doi)) query("INSERT OR IGNORE INTO monitor_metadata VALUES(?,0,0,NULL,NULL,0)").run(item.doi.toLowerCase());
      }
      query("INSERT INTO monitor_runs VALUES(?,?,?,?,?)").run(now,snapshot.cases.length,snapshot.scans,snapshot.replayed,issues);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  async function checkSources(now) {
    for (const {doi, signature} of query("SELECT doi,signature FROM monitor_metadata WHERE checked<? AND attempted<? ORDER BY attempted LIMIT 30").all(now-day,now-3600000)) {
      query("UPDATE monitor_metadata SET attempted=? WHERE doi=?").run(now,doi);
      try {
        const {message} = await load("https://api.crossref.org/works/"+encodeURIComponent(doi));
        if (message.DOI.toLowerCase()!==doi) continue;
        const notices = [...(message["updated-by"] || []),...(message.relation?.["is-corrected-by"] || [])];
        const deposited = message.deposited?.timestamp ?? null;
        const hash = digest([deposited, notices]);
        const pending = signature ? signature!==hash : notices.length>0;
        db.exec("BEGIN IMMEDIATE");
        try {
          if (pending) query("INSERT INTO monitor_changes(doi,stamp,deposited,signature,notices) VALUES(?,?,?,?,?)")
            .run(doi,now,deposited,hash,JSON.stringify(notices));
          query("UPDATE monitor_metadata SET checked=?,signature=?,notices=?,pending=max(pending,?) WHERE doi=?")
            .run(now,hash,JSON.stringify(notices),Number(pending),doi);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      } catch {
        continue;
      }
    }
  }
  function report(id) {
    return {
      runs:query("SELECT * FROM monitor_runs ORDER BY stamp DESC LIMIT 48").all(),
      events:id ? query("SELECT * FROM monitor_events WHERE id=? ORDER BY seq DESC").all(id)
        :query("SELECT * FROM monitor_events WHERE kind!='baseline' ORDER BY seq DESC LIMIT 100").all(),
      timing:query(`SELECT count(*) observed, round(avg((stamp-deposited)/3600000.0),1) hours FROM monitor_changes
        WHERE deposited>0 AND deposited<=stamp`).get(),
      decisions:query(`SELECT count(*) resolved,round(avg((a.stamp-b.stamp)/86400000.0),1) days FROM monitor_events a
        JOIN monitor_events b ON b.id=a.id AND b.kind='baseline'
        WHERE a.kind='decision' AND a.after IN ('withdrawn','overturned','corrected','retracted')`).get(),
      sources:query("SELECT count(*) total,count(*) FILTER(WHERE checked>?) recent,count(*) FILTER(WHERE attempted>checked) failed,count(*) FILTER(WHERE pending=1) pending FROM monitor_metadata").get(Date.now()-day-3600000)
    };
  }
  let busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    const now = Date.now();
    try {
      const last = query("SELECT max(stamp) stamp FROM monitor_runs").get().stamp;
      if (!last || now-last>=(last && !query("SELECT count FROM monitor_runs WHERE stamp=?").get(last)?.count?5:30)*60000) {
        try {
          record(await load("https://pubbug.org/api/monitoring?catalogue=1"),now);
        } catch {
          query("INSERT INTO monitor_runs VALUES(?,0,0,0,1)").run(now);
        }
        await checkSources(now);
      }
      await checkLibraries(Date.now());
    } finally { busy = false; }
  }
  const tick = () => { void run().catch(() => console.error("Monitoring run failed")); };
  function start() {
    setTimeout(tick,5000).unref();
    setInterval(tick,60000).unref();
  }
  return {library,change,record,report,checkSources,checkLibraries,start,run};
}
