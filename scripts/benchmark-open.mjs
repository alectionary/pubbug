import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { require } from "./load-engine.mjs";

const { inspect } = require("@/app/notebook/check");
const { runStatCheckSummary } = require("@/lib/forensics/statcheck");
const load = name => JSON.parse(readFileSync(new URL("../data/" + name + ".json", import.meta.url)));
const digest = value => createHash("sha256").update(value).digest("hex");
export const candidates = load("benchmark-candidates").candidates;

export function corpus(records = load("benchmark-regressions")) {
  const rows = [];
  function add(track, family, source, text, error) {
    const id = digest(text);
    const split = parseInt(digest(source)[0],16) < 4 ? "reserve" : "development";
    rows.push({id, text, track, family, source, split, error});
  }
  for (const r of records) {
    const ref = candidates.find(c => c.notice === r.notice);
    if (!ref || ![r.location,r.basis,r.before,r.after].every(x => typeof x === "string" && x.trim()))
      throw Error("Missing correction provenance or control");
    const source = "PMID:" + ref.pmid;
    add("reconstructed", "percentage or count", source, r.before, true);
    add("reconstructed", "percentage or count", source, r.after, false);
  }
  for (const c of load("cases")) {
    if (c.id === "PB-001") {
      add("reconstructed", "product", c.doi, "7000 × 60 = 42000", true);
      add("reconstructed", "product", c.doi, "7000 × 60 = 420000", false);
    }
    add(c.corrected ? "historical" : "conditional", c.proof.method, c.doi, c.excerpt, true);
  }
  for (let i=1;i<=125;i++) {
    const n = 200 + 10*i;
    const count = 11 + 3*i;
    const pct = Math.round(1000*count/n);
    const rate = 500 + i;
    const templates = {
      percentage: error => count + [" of ","/"," out of "][i%3] + n + " (" + ((pct + (error ? 10 : 0))/10).toFixed(1) + "%)",
      product: error => (100+i) + (i%2 ? " × " : " * ") + (7+i) + " = " + ((100+i)*(7+i) + (error ? 10 : 0)),
      interval: error => ["RR","OR","HR"][i%3] + " = " + ((rate + (error ? 200 : 0))/1000).toFixed(3) + " (95% CI: " + ((rate-100)/1000).toFixed(3) + " to " + ((rate+100)/1000).toFixed(3) + ")",
      test: error => "F(1, " + (100+i) + ") = 1.00, p " + (error ? "<" : ">") + " 0.05",
    };
    for (const [family,render] of Object.entries(templates)) {
      for (const error of [true,false]) add("synthetic", family, family + "-" + i, render(error), error);
    }
  }
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw Error("Duplicate benchmark input");
  return rows.toSorted((a,b) => a.id.localeCompare(b.id));
}

export function blinded(rows) {
  return rows.map(({id,text}) => ({id,text}));
}

export function scan({id,text}) {
  const {flags,matches} = inspect([text],false);
  const hits = flags.filter(f => f.label !== "Wording");
  if (hits.length) return {id, verdict:"flag", evidence:hits};
  const checked = matches.length + runStatCheckSummary(text).consistent;
  return {id, verdict:checked ? "clear" : "abstain"};
}

const ratio = (x,y) => y ? x/y : null;
const print = data => console.log(JSON.stringify(data,null,2));
function metrics(rows) {
  const count = (error, verdict) => rows.filter(r => r.error === error && r.verdict === verdict).length;
  const tp = count(true,"flag"), fp = count(false,"flag");
  const tn = count(false,"clear"), fn = count(true,"clear");
  const missed = count(true,"abstain"), unassessed = count(false,"abstain");
  const missingErrors = count(true,"missing"), missingControls = count(false,"missing");
  return {
    items: rows.length, tp, fp, tn, fn,
    abstainedErrors:missed, abstainedControls:unassessed, missingErrors, missingControls,
    precision:ratio(tp,tp+fp),
    detection:ratio(tp,tp+fn+missed+missingErrors),
    clearedControls:ratio(tn,tn+fp+unassessed+missingControls),
    coverage:ratio(tp+fp+tn+fn,rows.length),
  };
}

export function score(rows, answers) {
  const known = new Set(rows.map(r => r.id));
  const results = new Map();
  for (const a of answers) {
    if (!known.has(a.id) || results.has(a.id) || !["flag","clear","abstain"].includes(a.verdict))
      throw Error("Unknown, duplicated or invalid response");
    results.set(a.id,a);
  }
  const audit = rows.map(r => ({...r,verdict:results.get(r.id)?.verdict ?? "missing", evidence:results.get(r.id)?.evidence}));
  const groups = field => Object.fromEntries([...new Set(audit.map(r=>r[field]))].map(k=>[k,metrics(audit.filter(r=>r[field]===k))]));
  return {inputDigest:digest(JSON.stringify(blinded(rows))), byTrack:groups("track"), byFamily:groups("family"), audit};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode = "summary", split = "development", file] = process.argv.slice(2);
  if (!["development","reserve","all"].includes(split) || !["summary","blind","run","score","audit"].includes(mode))
    throw Error("Use summary|blind|run|score|audit development|reserve|all [responses.json]");
  const rows = corpus().filter(r=>split==="all" || r.split===split);
  const input = blinded(rows);
  if (mode === "blind") print(input);
  else {
    const answers = mode === "score" ? JSON.parse(readFileSync(file,"utf8")) : input.map(scan);
    if (mode === "run") print(answers);
    else {
      const result = score(rows,answers);
      if (mode === "summary") delete result.audit;
      print(result);
    }
  }
}
