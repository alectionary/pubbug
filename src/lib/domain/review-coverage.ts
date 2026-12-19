import type { CommunitySnapshot, UnifiedCase } from "../ledger";
import { caseParticipation } from "../review-scope";
import { linkedReporter } from "./result-check";

export function reviewCoverage(cases: UnifiedCase[], data: CommunitySnapshot, now: number) {
  const agentOnly = new Map<string, number>();
  const otherAccounts = new Map<string, Map<string, number>>();
  const agents = new Set<string>();
  const cutoff = Math.floor(now / 86400000) - 29;
  let matches = 0;
  let human = 0;
  let reports = 0;
  let tagged = 0;
  let alone = 0;
  for (const c of cases) {
    const assessments = caseParticipation(c, data).assessments.filter(a => a.entry.status === "published");
    const verified = assessments.filter(a => a.outcome === "Verify");
    if (verified.length && c.status === "reproduced") {
      matches++;
      const only = verified.length === 1 && verified[0]?.entry;
      if (only && only.agentMeta) {
        alone++;
        if (!only.anonymous && only.handle) agentOnly.set(only.handle, (agentOnly.get(only.handle) ?? 0) + 1);
      }
    }
    let approved = false;
    for (const {entry} of assessments) {
      reports++;
      if (entry.agentMeta) tagged++;
      if (linkedReporter(c, entry)) continue;
      if (entry.reviewLabel === "Human reviewed" || entry.reviewLabel === "Independently reproduced by humans") approved = true;
      const time = entry.publishedAt ?? entry.created;
      const day = Math.floor(time / 86400000);
      if (!entry.handle || entry.anonymous || !Number.isFinite(time) || day < cutoff || time > now) continue;
      if (entry.agentMeta) {
        agents.add(entry.handle);
        continue;
      }
      const dates = otherAccounts.get(entry.handle) ?? new Map<string, number>();
      dates.set(c.caseId, Math.min(day, dates.get(c.caseId) ?? day));
      otherAccounts.set(entry.handle, dates);
    }
    if (approved) human++;
  }
  return {
    reports, tagged, matches, alone, most: Math.max(0, ...agentOnly.values()), human,
    agents: agents.size,
    other: otherAccounts.size,
    returning: [...otherAccounts.values()].filter(dates => new Set(dates.values()).size > 1).length,
    community: cases.filter(c => c.origin === "community").length,
    bunsen: cases.filter(c => c.origin === "bunsen").length,
  };
}
