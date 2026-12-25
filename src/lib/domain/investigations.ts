import { createHash } from "node:crypto";
import { linkedReporter } from "./result-check";
import { specialists } from "./specialist";
import { decisions } from "./decisions";
import type { CommunitySnapshot, UnifiedCase } from "../ledger";
import { appliesTo, assessmentOutcome } from "../review-scope";

export function subscription(c:UnifiedCase) {
  const raw = [c.canonicalPath,c.claimRevisionHash,c.status,c.reproductions,c.challenges,c.commentCount,c.correspondence?.eventCount,JSON.stringify(c.answer),JSON.stringify(c.publicUpdates),JSON.stringify(c.journalEvents),c.response,c.revisionNote,...[...specialists,...decisions].filter(d=>d.caseId===c.caseId).map(d=>JSON.stringify(d))].join("|");
  return {
    path:c.canonicalPath, journal:c.journal, group:c.group, doi:c.doi,
    version: c.canonicalPath + "|" + createHash("sha256").update(raw).digest("hex").slice(0, 16)
  };
}

export function newReviewCoverage(cases:UnifiedCase[], data:CommunitySnapshot, now:number) {
  const cutoff = now - 7*86400000;
  const entries = [...data.reviews,...data.comments].filter(e=>e.handle && !e.anonymous && e.status==="published")
    .toSorted((a,b)=>(a.publishedAt ?? a.created)-(b.publishedAt ?? b.created) || a.number-b.number);
  let first = 0;
  let reviewed = 0;
  for (const c of cases) {
    const seen = new Set([c.handle]);
    let found = false;
    let approved = false;
    for (const entry of entries) {
      if (seen.has(entry.handle) || linkedReporter(c,entry) || !appliesTo(c,entry)) continue;
      seen.add(entry.handle);
      const time = entry.publishedAt ?? entry.created;
      if (time < cutoff || time > now || !assessmentOutcome(entry)) continue;
      found = true;
      if (entry.reviewLabel==="Human reviewed" || entry.reviewLabel==="Independently reproduced by humans") approved = true;
    }
    if (found) first++;
    if (approved) reviewed++;
  }
  return {first,reviewed};
}
