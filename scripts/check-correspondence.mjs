import { readFileSync } from "node:fs";

async function load(url) {
  const response = await fetch(url,{signal:AbortSignal.timeout(25000)});
  if (!response.ok) throw Error(url+" returned "+response.status);
  return (await response.json()).cases;
}

const root = process.argv[2];
const [records,papers] = root
  ? [JSON.parse(readFileSync(root+"/public/audits/ledger.json")).cases,JSON.parse(readFileSync("data/ledger.json")).cases]
  : await Promise.all([load("https://bunsen.science/audits/ledger.json"),load("https://pubbug.org/api/v1/cases")]);
const questions = records.filter(c=>c.type==="paper" && c.dialogue?.eventCount);
if (!questions.length) throw Error("The Bunsen feed has no correspondence");
const index = new Map(papers.map(p=>[p.caseId,p]));
const mismatches = [];
for(const entry of questions) {
  const paper = index.get(entry.caseId);
  const local = root ? paper?.dialogue : paper?.correspondence;
  const fields = ["status","eventCount","lastEventDate","office"].filter(key=>local?.[key]!==entry.dialogue[key]);
  if(fields.length) mismatches.push(entry.caseId+" "+entry.publicSlug+" · "+fields.join(", "));
}
if(mismatches.length) throw Error("Correspondence differs from Bunsen\n"+mismatches.join("\n"));
console.log("Journal correspondence agrees for "+questions.length+" cases.");
