import { buildFindingObservations } from "@/lib/domain/finding-observations";
import { observationCatalog } from "@/lib/paper-observations";
import { journalLabel, revisionLabel } from "@/lib/domain/finding-context";
import { hasAuthorReply } from "@/lib/domain/accountability";
import { scopeOfFinding } from "@/lib/domain/scope";
import { reviewStanding } from "@/lib/domain/result-check";
import { scheduled, currentWeek } from "@/lib/weekly";
import { leads } from "@/lib/checks";
import { impactTarget } from "@/lib/domain/disputes";
import { subscription } from "@/lib/domain/investigations";
import { traceFor } from "@/lib/trace-index";
import { findingVisual } from "@/lib/domain/finding-visual";
import { filmFor } from "@/lib/domain/films";
import { caseReading } from "@/lib/domain/case-reading";
import { community } from "@/lib/store";
import { redirect } from "next/navigation";
import { Coverage } from "@/components/Coverage";
import { PaperDirectory } from "@/components/PaperDirectory";
import { buildAssessmentItems } from "@/lib/domain/assessments";
import { paperDirectory } from "@/lib/domain/paper-directory";
import { STATUS_LABELS, unifiedCases } from "@/lib/ledger";
import { getScanIndexStats } from "@/lib/scan-index";
import { buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "PubBug · Does the result hold up?",
  absoluteTitle: true,
  description:
    "Check your draft privately before you publish. Look up a paper by title or DOI to see what readers checked and whether the journal published a correction.",
  path: "/",
});

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filters = new URLSearchParams();
  for (const key of ["q", "type", "method", "review", "group", "journal", "status", "impact", "sort", "preset"]) {
    const value = params[key];
    if (typeof value === "string" && value) filters.set(key, value);
  }
  if (filters.size && !(filters.size === 1 && filters.has("q"))) redirect("/cases?" + filters);
  const snapshot = await community().catch(() => null);
  const cases = unifiedCases(snapshot);
  const assessments = snapshot ? buildAssessmentItems(snapshot, cases) : [];
  const picks = ["BSN-P-18D730A1", "PB-001", "BSN-P-3F1D3400", "BSN-P-8DE30EA2", "PB-004", "PB-003", "PB-007"];
  const rank = (id: string) => picks.includes(id) ? picks.indexOf(id) : picks.length;
  function sharing(c: (typeof cases)[number]) {
    const { context, caution, inactive, impactWithdrawn } = scopeOfFinding(c);
    return {
      boundary: context?.limit,
      change: revisionLabel(c),
      authorReply: hasAuthorReply(c, snapshot),
      ...(inactive || impactWithdrawn ? { title: caution, lead: "" } : {}),
      invitation: inactive || impactWithdrawn ? caution : [revisionLabel(c) || journalLabel(c), caseReading(c).title, context?.limit || caution].filter(Boolean).join(" · "),
    };
  }
  const findings = cases.map(c => ({
    ...caseReading(c), ...sharing(c), standing: reviewStanding(c,snapshot), walkthrough: !filmFor(c) && Boolean(findingVisual(c) || (traceFor(c) && !["withdrawn","overturned","retracted"].includes(c.baseStatus))), film: filmFor(c)?.slug, caption: filmFor(c)?.caption, aspect:filmFor(c)?.aspect, assumption: c.proof ? c.assumption : "", ...subscription(c), paper: c.paperTitle,
    year: c.year, status: !snapshot && c.status === "open" ? "Review unavailable" : journalLabel(c) || STATUS_LABELS[c.status],
    caseId: c.caseId, hash: c.claimRevisionHash, community: c.origin==="community",
    id: c.pbId || c.caseId, response: c.response, revision: c.revisionNote,
    eligible: ["open","reproduced","disputed"].includes(c.status) && !c.corrected, impact:impactTarget(c),
    open: c.status === "open" && !c.corrected, proof: c.proof, slug: c.slug,
    findingTypes: c.findingTypes,
    reviews: c.reproductions, challenges: c.challenges, comments: c.commentCount,
    target: traceFor(c) ? "#replay" : c.proof ? "#calculation" : "#repeat",
    source: c.source, location: c.location, question: c.question,
  })).toSorted((a,b) => rank(a.film ? a.caseId : a.id) - rank(b.film ? b.caseId : b.id) || b.year - a.year);
  const weekly = leads.find(item => item.slug === scheduled(currentWeek()));
  const observed = observationCatalog().papers;
  const observations = buildFindingObservations(observed);
  const groups = cases.reduce<Partial<Record<(typeof cases)[number]["group"], number>>>((acc, c) => {
    acc[c.group] = (acc[c.group] ?? 0) + 1;
    return acc;
  }, {});
  const endYear = Math.max(2026, ...cases.map(c => c.year).filter(y => y > 0));
  const startYear = endYear - 10;
  const yearBuckets = [
    {
      label: "≤" + String(startYear - 1).slice(-2),
      fullLabel: String(startYear - 1) + " and earlier",
      count: cases.filter(c => c.year > 0 && c.year < startYear).length,
    },
    ...Array.from({ length: endYear - startYear + 1 }, (_, i) => {
      const y = startYear + i;
      return {
        label: String(y).slice(-2),
        fullLabel: String(y),
        count: cases.filter(c => c.year === y).length,
      };
    }),
  ];
  const scanStats = getScanIndexStats();
  return <PaperDirectory checkClaim={params.claim==="1"} browsePapers={params.papers==="1"} scanStats={scanStats} coverage={<Coverage published={cases.length} corrected={cases.filter(c=>c.baseStatus==="corrected").length} retracted={cases.filter(c=>c.baseStatus==="retracted").length} cleanPasses={scanStats.totalPapers} groups={groups} years={yearBuckets}/>} weekly={weekly ? {slug:weekly.slug, question:weekly.question} : null} following={params.following==="1"} findings={findings} observations={observations} assessments={assessments} rows={paperDirectory(cases, snapshot, observed)} live={Boolean(snapshot)} initial={filters.get("q") || ""} />;
}
