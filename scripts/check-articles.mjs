import { checkLanguage } from "./evidence-language.mjs";
import { existsSync, readFileSync } from "node:fs";

const dataUrl = name => new URL("../data/" + name + ".json", import.meta.url);
const read = name => JSON.parse(readFileSync(dataUrl(name), "utf8"));
const openings = read("article-openings");
const bodies = read("article-bodies");
const ledger = process.argv.includes("--incoming") ? JSON.parse(readFileSync(0, "utf8")) : read("ledger");
const cases = Array.isArray(ledger) ? ledger : ledger.cases;
for (const detector of ledger.calibrations || []) {
  checkLanguage([detector.method, detector.caveats], "calibrations." + detector.detectorId);
}
const normalize = text => typeof text === "string" ? text.trim().replace(/\s+/g," ").toLowerCase() : "";
for (const name of ["claim-context", "films", "blot-stages", "checks", "finding-comparisons", "replays", "cases"]) {
  if (name === "blot-stages" && !existsSync(dataUrl(name))) continue;
  for (const [id, record] of Object.entries(read(name))) {
    const {paperTitle, excerpt, ...copy} = record;
    checkLanguage(copy, name + "." + id);
  }
}
const calculators = read("cases");
for (const item of read("editorial-answers")) {
  const source = cases.find(c => c.caseId === item.caseId);
  if (!source && Array.isArray(ledger) && process.argv.includes("--incoming")) continue;
  if (!source || source.claimRevisionHash !== item.revision || source.doi !== item.doi ||
      !source.aliases.includes("/pcve/" + item.retiredCalculator))
    throw Error("data/editorial-answers.json: revisit the answer for " + item.caseId + " before changing the claim");
  if (calculators.some(c=>c.id === item.retiredCalculator || c.doi?.toLowerCase() === item.doi.toLowerCase()))
    throw Error("data/cases.json: retired calculator attached to " + item.caseId);
  checkLanguage(item.answer, item.caseId);
}
const paragraphs = new Map();
const errors = [];
for (const c of cases) {
  if (c.type !== "paper" && c.type !== "software") continue;
  const id = c.caseId;
  if (c.triage?.structuralSeverity === "synthetic-artifact") {
    throw Error(id + " unsupported allegation in triage.structuralSeverity. Classify the observed discrepancy.");
  }
  const opening = openings[id];
  const body = bodies[id];
  const packet = c.investigationPacket;
  checkLanguage({
    opening, body, headline: c.headline, summary: c.summary, clarification: c.editorialUpdate,
    question: packet?.question, location: packet?.location, scope: packet?.whatStillStands,
    triage: c.triage?.impactNote, impact: c.proofStandard?.impactTest, evidence: c.evidenceBlocks,
    correction: c.revisionNote,
  }, id);
  const issue = reason => errors.push(id + " (" + c.slug + ") " + reason + ". Expected revision " + c.claimRevisionHash);
  if (!opening || !body || !c.claimRevisionHash || opening.revision !== c.claimRevisionHash || body.revision !== c.claimRevisionHash) {
    issue("needs an opening and full article for this revision");
    continue;
  }
  if (!Array.isArray(body.paragraphs) || body.paragraphs.length < 3) {
    issue("needs a worked explanation, interpretation and limitations in at least three paragraphs");
    continue;
  }
  const sources = new Set([c.summary, c.investigationPacket?.question, c.investigationPacket?.whatStillStands].map(normalize));
  const fields = [opening.title, opening.lead, ...body.paragraphs].map(normalize);
  if (fields.some(text => !text || /^(todo|tbd|placeholder|lorem ipsum)\b/.test(text)) || new Set(fields).size !== fields.length)
    issue("has missing, placeholder or repeated text");
  if (fields.slice(1).some(text => sources.has(text)))
    issue("repeats source text verbatim");
  for (const text of fields.slice(2)) {
    if (paragraphs.has(text)) issue("reuses a paragraph from " + paragraphs.get(text));
    paragraphs.set(text, id);
  }
}
if (errors.length) {
  console.error(errors.join("\n") + "\nFollow AGENTS.md and update data/article-openings.json and data/article-bodies.json together.");
  process.exitCode = 1;
}
