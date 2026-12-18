import type { CommunitySnapshot, UnifiedCase } from "../ledger";
import { appliesTo } from "../review-scope";

export function subscription(c:UnifiedCase) {
  return {
    path:c.canonicalPath, journal:c.journal, group:c.group, doi:c.doi,
    version:[c.canonicalPath,c.claimRevisionHash,c.status,c.reproductions,c.challenges,c.commentCount,c.correspondence?.eventCount,c.publicUpdates?.length,c.response,c.revisionNote].join("|")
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
      if (seen.has(entry.handle) || !appliesTo(c,entry)) continue;
      seen.add(entry.handle);
      const time = entry.publishedAt ?? entry.created;
      const action = entry.comment ? entry.comment.outcome : entry.action;
      if (time < cutoff || time > now || (action!=="Verify" && action!=="Challenge") || entry.comment?.authorDeclared) continue;
      found = true;
      if (entry.reviewLabel==="Human reviewed" || entry.reviewLabel==="Independently reproduced by humans") approved = true;
    }
    if (found) first++;
    if (approved) reviewed++;
  }
  return {first,reviewed};
}
