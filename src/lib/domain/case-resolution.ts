import type { Literature } from "./literature";
import { linkedReporter } from "./result-check";
import { discussion } from "./disputes";
import { caseDecision, type CommunitySnapshot, type UnifiedCase } from "../ledger";
import { caseParticipation, type CaseParticipation } from "../review-scope";
import { assessIndependence, buildRecomputeRecordForCase, caseAttestations } from "./recompute";
import { buildSharedSourceIndex, identifiersForPaper } from "./identifiers";
import { matchPaperCases, paperIdsForWork } from "./paper-id";
import { caseReading } from "./case-reading";

type CaseEvent = {
  id: string;
  kind: string;
  date: string | null;
  revision: string | null;
  actor: string | null;
  url: string;
  detail?: string;
};

function evidenceLinks(c: UnifiedCase, cases: UnifiedCase[]) {
  const ids = paperIdsForWork(c);
  const index = buildSharedSourceIndex(cases);
  const sources = identifiersForPaper(c.doi || ids[0] || "", ids, index);
  const cluster = new Set(c.proofStandard?.clusterCheck.linkedCaseIds ?? []);
  const shared = new Map(sources.sharesSourceWith.map(peer => [peer.paper_id, peer]));
  const same = new Set(c.works.flatMap(work => {
    const key = work.doi || work.pmid || work.pmcid;
    return key ? matchPaperCases(cases, key).map(item => item.caseId) : [];
  }));
  const edges = cases.flatMap(item => {
    if (item.caseId === c.caseId) return [];
    const key = paperIdsForWork(item)[0];
    const peer = key && shared.get(key);
    const reasons = [
      ...(same.has(item.caseId) ? ["Same paper or companion work"] : []),
      ...(cluster.has(item.caseId) ? ["Linked by the investigation"] : []),
      ...(peer?.shared_identifiers.map(s => "Both papers mention " + s.id) ?? []),
    ];
    return reasons.length ? [{ caseId:item.caseId, url:item.canonicalPath, title:caseReading(item).title, reasons }] : [];
  });
  return { works:c.works, sources:sources.identifiers, edges };
}

export function caseResolution(
  c: UnifiedCase,
  data: CommunitySnapshot | null,
  cases: UnifiedCase[],
  literature: Literature | null = null,
  participation?: CaseParticipation,
) {
  const resolvedParticipation = participation ?? caseParticipation(c, data);
  const { assessments, comments, reviews } = resolvedParticipation;
  const debate = data ? discussion(c, { assessments, comments, reviews }) : null;
  const revision = c.claimRevisionHash ?? null;
  const replay = buildRecomputeRecordForCase(c, data, resolvedParticipation);
  const attestations = caseAttestations(c, data, resolvedParticipation);

  const support = assessIndependence(attestations.filter((a,index) => {
    const report=assessments[index-1];
    return a.action !== "challenge" && (!report || !linkedReporter(c,report.entry));
  }));
  const events: CaseEvent[] = [];
  const archive = (hash: string) => "/proof/" + c.caseId + "/" + hash + "/record.json";
  for (const hash of new Set(c.history)) {
    if (hash !== revision) events.push({ id:"claim:"+hash, kind:"Earlier claim", date:null, revision:hash, actor:"Bunsen", url:archive(hash) });
    if (!data || hash === revision) continue;
    const past = caseParticipation({...c,claimRevisionHash:hash},data);
    for (const {entry,outcome} of past.assessments) {
      events.push({ id:"record:"+entry.number, kind:outcome === "Verify" ? "Earlier revision · reproduction" : "Earlier revision · challenge",
        date:entry.created ? new Date(entry.publishedAt ?? entry.created).toISOString() : null, revision:hash,
        actor:entry.anonymous ? null : entry.handle || null, url:"/records/"+entry.number });
    }
  }
  const submission = data?.queue.find(row => c.caseId === "C-" + row.number);
  events.push({
    id:"published:" + c.caseId, kind:"Case published",
    date:c.publishedAt ?? (submission ? new Date(submission.publishedAt ?? submission.created).toISOString() : null),
    revision:c.history?.[0] ?? revision, actor:c.origin === "bunsen" ? "Bunsen" : c.handle || null,
    url:c.history?.[0] ? archive(c.history[0]) : c.publication?.archive || c.canonicalPath,
  });
  if (c.revisionNote && !c.journalEvents?.some(event => event.revision === revision && event.kind === "Claim updated"))
    events.push({ id:"revision:"+revision, kind:"Revision note", date:null, revision, actor:"Bunsen", url:c.publication?.archive || c.canonicalPath, detail:c.revisionNote });
  if (caseDecision(c.baseStatus) !== "outstanding" && !c.journalEvents?.some(e => e.kind === "Source status recorded" && e.detail === c.baseStatus))
    events.push({ id:"decision:"+c.baseStatus, kind:"Decision recorded", date:null, revision, actor:null, url:c.source, detail:c.baseStatus });
  for (const [index, event] of (c.journalEvents ?? []).entries()) {
    events.push({ ...event, id:"journal:"+index, actor:"Bunsen",
      url:event.revision === revision ? c.publication?.archive || c.canonicalPath : archive(event.revision) });
  }
  if (c.answer) events.push({ id:"answer:"+revision, kind:"Editorial answer", date:c.answer.date, revision, actor:"PubBug", url:c.canonicalPath+"#answer", detail:c.answer.answer });
  const correspondence = c.correspondence;
  if (correspondence?.eventCount) events.push({
    id:"correspondence:"+correspondence.eventCount, kind:"Latest correspondence",
    date:correspondence.lastEventDate, revision:null, actor:null, url:c.canonicalPath+"#case-record",
    detail:[correspondence.office,correspondence.status.replaceAll("-", " ")].filter(Boolean).join(" · "),
  });
  const outcomes = new Map(assessments.map(a => [a.entry.number, a.outcome]));
  for (const entry of [...reviews, ...comments]) {
    const cm = entry.comment;
    const outcome = outcomes.get(entry.number);
    const kind = outcome === "Challenge" ? "Challenge" : outcome === "Verify" ? "Reproduction reported" :
      cm?.authorDeclared || cm?.kind === "author-response" ? "Author response (self-declared)" :
      cm?.contribution === "explanation" ? "Explanation proposed" : cm?.replyTo ? "Reply" : "Comment";
    events.push({id:"record:"+entry.number, kind, date:entry.created ? new Date(entry.publishedAt ?? entry.created).toISOString() : null,
      revision, actor:entry.anonymous ? null : entry.handle || null, url:"/records/"+entry.number});
  }
  const proposals = comments.filter(r => r.comment.contribution === "explanation" && !r.comment.outcome);
  const explanations = proposals.map(row => ({
    id:row.number, text:row.comment.body, source:row.comment.evidenceUrl ?? null,
    evidence:comments.flatMap(({number,comment}) => comment.replyTo === row.number &&
      (comment.contribution === "supports" || comment.contribution === "against") ?
      [{id:number,stance:comment.contribution, text:comment.body, source:comment.evidenceUrl ?? null}] : []),
  }));
  const downstream = comments.flatMap(({number,comment}) =>
    (comment.contribution === "cites" || comment.contribution === "depends") && comment.evidenceUrl ?
      [{ id:number, relationship:comment.contribution, url:comment.evidenceUrl, reason:comment.body, standing:"proposed" }] : []);
  const resolution = caseDecision(c.baseStatus);
  const resolved = resolution !== "outstanding";
  const disputed = c.baseStatus === "disputed" || attestations.some(a => a.action === "challenge");
  const next = resolved ? "Check if later papers still cite the original result." :
    c.answer ? c.answer.next : debate?.summary ? debate.summary.next : disputed ? "Compare the challenge with the source. Which explanation fits?" :
    explanations.length ? "Test a proposed explanation against the paper and add evidence." :
    c.investigationPacket.question || c.question;
  return {
    discussion:debate, caseId:c.caseId, revision, communityAvailable:Boolean(data),
    evidence: { arithmetic:replay?.result ?? null, reported:replay?.reported ?? null, computed:replay?.computed ?? null,
      reproductions:data ? c.reproductions : null, challenges:data ? c.challenges : null },
    independence:data ? debate?.summary?.linked ? {...support, summary:"The reporting agent is linked to the challenger’s account. Independent confirmation is still needed."} : support : null,
    consensus:disputed ? "disputed" : !data ? "unavailable" : c.reproductions ? "uncontested reproduction" : "awaiting review",
    editorial:c.revised ? "revised" : "published",
    engagement:comments.some(e => e.comment.authorDeclared || e.comment.kind === "author-response") ? "self-declared author response" :
      c.response ? "response recorded" : correspondence?.status && correspondence.status !== "none" ? correspondence.status.replaceAll("-", " ") : data ? "none recorded" : "unavailable",
    resolution,
    events:events.toSorted((a,b) => (a.date ?? "").localeCompare(b.date ?? "")),
    explanations, substitutions:replay?.would_follow_with ?? [], next,
    graph:{...evidenceLinks(c,cases), downstream, literature},
    impact:c.impactWithdrawn || ["withdrawn","overturned"].includes(c.baseStatus) ? null : c.proofStandard?.impactTest.counterfactualSummary || c.impact.impactNote || null,
    unaffected:c.proofStandard?.impactTest.whatStillStands || c.investigationPacket.whatStillStands || null,
  };
}
