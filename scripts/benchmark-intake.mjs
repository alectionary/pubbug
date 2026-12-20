import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const query = 'PUB_TYPE:"Published Erratum" AND OPEN_ACCESS:y AND (BODY:"percentage" OR BODY:"confidence interval" OR BODY:"p-value") AND (BODY:"incorrect" OR BODY:"incorrectly")';
export const endpoint = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?" +
  new URLSearchParams({query,format:"json",pageSize:"1000",resultType:"core"});

export function intake(raw) {
  const page = JSON.parse(raw);
  if (page.request.queryString !== query) throw Error("Unexpected Europe PMC query");
  const notices = new Map();
  for (const paper of page.resultList.result) {
    if (!/^PMC\d+$/.test(paper.pmcid) || !/^10\.\d+\/\S+$/.test(paper.doi)) continue;
    const links = (paper.commentCorrectionList?.commentCorrection ?? [])
      .filter(x => x.type === "Erratum for" && x.source === "MED" && /^\d+$/.test(x.id));
    if (links.length !== 1) continue;
    const pmid = links[0].id;
    if (!notices.has(pmid)) notices.set(pmid, {pmid, notice:paper.pmcid, doi:paper.doi});
  }
  return {
    endpoint,
    sha256:createHash("sha256").update(raw).digest("hex"),
    candidates:[...notices.values()],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raw = process.argv[2] ? readFileSync(process.argv[2]) : await (async () => {
    const response = await fetch(endpoint, {signal:AbortSignal.timeout(90000)});
    if (!response.ok) throw Error("Europe PMC returned " + response.status);
    return Buffer.from(await response.arrayBuffer());
  })();
  const result = intake(raw);
  if (!result.candidates.length) throw Error("No linked corrections");
  console.log(JSON.stringify(result, null, 2));
}
