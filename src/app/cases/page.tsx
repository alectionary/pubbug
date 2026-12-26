import { Suspense } from "react";
import { subscription } from "@/lib/domain/investigations";
import { scopeOfFinding } from "@/lib/domain/scope";
import { reviewStanding } from "@/lib/domain/result-check";
import { revisionLabel, sourceLinks } from "@/lib/domain/finding-context";
import styles from "./cases.module.css";
import { Explorer, type ExplorerCase, type ExplorerComment } from "@/components/Explorer";
import { JsonLd } from "@/components/JsonLd";
import { SyncStatus } from "@/components/SurfaceChrome";
import { buildFindingObservations } from "@/lib/domain/finding-observations";
import { caseReading } from "@/lib/domain/case-reading";
import { resolutionCounts, unifiedCases } from "@/lib/ledger";
import { observationCatalog } from "@/lib/paper-observations";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Browse research findings and corrections",
  description:
    "Find questions on published numbers, figures, or methods, with evidence, corrections, and discussion.",
  path: "/cases",
  ogImage: {
    url: "/api/og/page-cases",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Research findings and corrections",
  },
});

export default async function Page() {
  const data = await community().catch(() => null);
  const cases = unifiedCases(data);
  const observations = buildFindingObservations(observationCatalog().papers);
  const counts = resolutionCounts(cases);
  const explorerCases: ExplorerCase[] = cases.map((c) => {
    const scope = scopeOfFinding(c);
    const reading = caseReading(c);
    const retired = scope.inactive || scope.impactWithdrawn;
    return {
      ...subscription(c),
      lead: retired ? scope.caution : reading.lead,
      boundary: retired ? c.revisionNote || "" : scope.context?.limit || scope.caution,
      source: sourceLinks(c).paper,
      revisionHash: scope.revision,
      revisionNote: scope.revisionNote,
      response: scope.response,
      eligible: !retired && !c.corrected && ["open","reproduced","disputed"].includes(c.status) && scope.sourceStatus !== "retracted",
      caseId: c.caseId,
      slug: c.slug,
      pbId: c.pbId,
      origin: c.origin,
      title: c.title,
      readingTitle: reading.title,
      change: revisionLabel(c),
      canonicalPath: c.canonicalPath,
      pmid: c.pmid,
      pmcid: c.pmcid,
      works: c.works.map((w) => ({
        doi: w.doi,
        pmid: w.pmid,
        pmcid: w.pmcid,
        citations: w.citations,
      })),
      paperTitle: c.paperTitle,
      year: c.year,
      location: c.location,
      excerpt: c.excerpt,
      question: c.question,
      summary: c.summary,
      category: c.category,
      handle: c.handle,
      credit: c.credit,
      score: c.score,
      status: c.status,
      epistemicClass: c.epistemicClass,
      findingTypes: c.findingTypes,
      reproductions: c.reproductions,
      challenges: c.challenges,
      commentCount: c.commentCount,
      impact: c.impact,
      evidenceBlocks: c.evidenceBlocks.map((b) => ({ kind: b.kind })),
      triage: c.triage
        ? {
            structuralSeverity: c.triage.structuralSeverity,
            priorityTier: c.triage.priorityTier,
            downstreamImpact: { totalCitations: c.triage.downstreamImpact.totalCitations },
          }
        : undefined,
      reviews: reviewStanding(c,data),
      proofMethod: c.proof?.method ?? null,
    };
  });
  const explorerComments: ExplorerComment[] = (data?.comments ?? []).map((entry) => ({
    number: entry.number,
    handle: entry.handle,
    created: entry.created,
    score: entry.score,
    comment: {
      doi: entry.comment.doi,
      kind: entry.comment.kind,
      location: entry.comment.location,
      excerpt: entry.comment.excerpt,
      body: entry.comment.body,
      authorDeclared: entry.comment.authorDeclared,
      meta: entry.comment.meta
        ? {
            paperTitle: entry.comment.meta.paperTitle,
            journal: entry.comment.meta.journal,
          }
        : undefined,
    },
  }));
  return (
    <>
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "Research findings and corrections",
            description:
              "Questions about published research, with the evidence and review history for each result.",
            path: "/cases",
            items: cases.slice(0, 50).map((c) => ({
              name: `${caseReading(c).title} (${c.journal}${c.year > 0 ? `, ${c.year}` : ""})`,
              path: c.canonicalPath,
              description: caseReading(c).lead,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Cases", path: "/cases" },
          ]),
        ]}
      />
      <div className={styles.directory}>
        <h1>Browse findings</h1>
        <p className={styles.lead}>Each case checks one result. Trace it to the paper or add your own check.</p>
        <p><a href="/reports/cardiology">15 cardiology papers, checked one result at a time</a> · <time dateTime="2026-12-26">26 December 2026</time></p>
        {!data && <SyncStatus state="static-ledger" label="Showing saved cases. Community reviews unavailable."/>}
        <div className={styles.outcomes} role="group" aria-label="Case outcomes">
          <a href="/cases?status=unresolved">{counts.outstanding} unresolved</a>
          {Object.entries(counts).filter(([status, total]) => status !== "outstanding" && total > 0).map(([status,total]) =>
            <a key={status} href={"/cases?status="+status}>{total} {status}</a>)}
        </div>
        <Suspense fallback={<div role="status">
          <p>Loading findings…</p>
          <a href="/?papers=1">Find a paper by title or DOI</a>
        </div>}>
          <Explorer cases={explorerCases} comments={explorerComments} observations={observations} />
        </Suspense>
        <div className={styles.links}>
          <a href="/tools">Check your own numbers</a>
          <a href="/checks">Find a case to review</a>
          <a href="/contribute">Report a calculation</a>
          <a href="/literature">Explore later papers</a>
          <a href="/api/cases">Cases in JSON</a>
        </div>
      </div>
    </>
  );
}
