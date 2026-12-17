import { ReaderVote } from "@/components/ReaderVote";
import { cache } from "react";
import { notFound } from "next/navigation";
import {
  buildPaperRecord,
  buildSharedSourceIndex,
  matchesPaperSlugId,
  paperAgentBriefPath,
  paperIdsForWork,
  paperRecordJsonPath,
  parsePaperSlugId,
} from "@/lib/domain";
import {
  EVIDENCE_LABELS,
  STATIC_CASES,
  STATUS_LABELS,
  unifiedCases,
  type CaseStatus,
  type PriorityTier,
  type UnifiedCase,
} from "@/lib/ledger";
import {
  IMPACT_OUTCOME_META,
  PRIORITY_META,
  SEVERITY_META,
  classifyCorrectionScope,
  compareCasesByImpact,
  partitionPaperFindings,
  type CorrectionScope,
} from "@/lib/domain/finding-brief";
import { community } from "@/lib/store";
import { normalizeIdentifier } from "@/lib/proof";
import {
  fetchPaperDossier,
  pubpeerSearchUrl,
} from "@/lib/forensics/paper-fetch";
import { byline, source as doiSource, paperLink } from "@/lib/community";
import { Replay } from "@/components/Replay";
import { Copy } from "@/components/Submit";
import { WatchButton } from "@/components/WatchButton";
import { PaperThread } from "@/components/PaperThread";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  scholarlyPaperJsonLd,
  truncateText,
} from "@/lib/seo";
import {
  AlertTriangle,
  ExternalLink,
  FlaskConical,
  Rss,
  ShieldAlert,
} from "lucide-react";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string[] }> };

const dossier = cache((id: string) => fetchPaperDossier(id).catch(() => null));
const loadCommunity = cache(() => community().catch(() => null));

function decodePaperIdentifier(segments: string[]) {
  const joined = segments.map((s) => decodeURIComponent(s)).join("/");
  const parsedSlug = parsePaperSlugId(joined);
  if (parsedSlug) {
    if (parsedSlug.normalizedQuery) return parsedSlug.normalizedQuery;
    const matched = STATIC_CASES.find((c) =>
      matchesPaperSlugId(parsedSlug.slug, {
        doi: c.doi,
        pmid: c.pmid,
        pmcid: c.pmcid,
      }),
    );
    if (matched?.doi) return matched.doi;
  }
  return normalizeIdentifier(joined);
}

function isPlausibleIdentifier(id: string) {
  return /^(?:10\.\d{4,9}\/\S+|PMID:\d{4,10}|PMC\d{4,10}|\d{4}\.\d{4,5}(?:v\d+)?)$/i.test(
    id.trim(),
  );
}

function matchPaperCases(
  allCases: readonly UnifiedCase[],
  canonicalDoi: string,
  identifier: string,
  pmid?: string,
  pmcid?: string,
): UnifiedCase[] {
  const norm = normalizeIdentifier(canonicalDoi).toLowerCase();
  const inputNorm = normalizeIdentifier(identifier).toLowerCase();
  const pmcLower = pmcid?.toLowerCase();
  const seen = new Set<string>();
  const out: UnifiedCase[] = [];
  for (const c of allCases) {
    if (seen.has(c.slug)) continue;
    const cNorm = normalizeIdentifier(c.doi).toLowerCase();
    const hit =
      cNorm === norm ||
      cNorm === inputNorm ||
      (Boolean(pmid) && c.pmid === pmid) ||
      (Boolean(pmcLower) && c.pmcid?.toLowerCase() === pmcLower) ||
      c.works.some((w) => {
        const wNorm = normalizeIdentifier(w.doi).toLowerCase();
        return (
          wNorm === norm ||
          wNorm === inputNorm ||
          (Boolean(pmid) && w.pmid === pmid) ||
          (Boolean(pmcLower) && w.pmcid?.toLowerCase() === pmcLower)
        );
      });
    if (hit) {
      seen.add(c.slug);
      out.push(c);
    }
  }
  return out.toSorted(compareCasesByImpact);
}

function priorityPillClass(tier: PriorityTier): string {
  if (tier === "P0") return "pill pill-p0";
  if (tier === "P1") return "pill pill-p1";
  if (tier === "P2") return "pill pill-p2";
  return "pill pill-muted";
}

function statusPillClass(status: CaseStatus): string {
  if (status === "disputed" || status === "overturned" || status === "withdrawn") {
    return "pill pill-challenge";
  }
  if (status === "reproduced") return "pill pill-verified";
  if (status === "corrected") return "pill pill-corrected";
  if (status === "retracted") return "pill pill-retracted";
  return "pill";
}

function scopeBadge(scope: CorrectionScope): { label: string; className: string } {
  if (scope === "addresses-finding") {
    return { label: "Addresses finding", className: "pill pill-corrected" };
  }
  if (scope === "separate-issue") {
    return { label: "Separate issue", className: "pill pill-muted" };
  }
  return { label: "Publisher update", className: "pill pill-challenge" };
}

function outcomePillClass(tone: "critical" | "high" | "neutral"): string {
  if (tone === "critical") return "pill pill-p0";
  if (tone === "high") return "pill pill-p1";
  return "pill pill-muted";
}

export async function generateMetadata({ params }: Props) {
  const identifier = decodePaperIdentifier((await params).id);
  const [data, meta] = await Promise.all([loadCommunity(), dossier(identifier)]);
  const canonicalDoi = meta?.doi || identifier;
  const norm = normalizeIdentifier(canonicalDoi).toLowerCase();
  const inputNorm = normalizeIdentifier(identifier).toLowerCase();
  const casesForPaper = matchPaperCases(
    unifiedCases(data),
    canonicalDoi,
    identifier,
    meta?.pmid,
    meta?.pmcid,
  );
  const commentCount = (data?.comments || []).filter((e) =>
    [norm, inputNorm].includes(normalizeIdentifier(e.comment.doi).toLowerCase()),
  ).length;

  const hasContent =
    Boolean(meta) || casesForPaper.length > 0 || commentCount > 0;

  const firstCase = casesForPaper[0];
  const paperTitle = meta?.title || firstCase?.paperTitle || canonicalDoi;
  const journal = meta?.journal || firstCase?.journal;
  const year = meta?.year || (firstCase && firstCase.year > 0 ? firstCase.year : undefined);
  const { headline, diagnostic } = partitionPaperFindings(casesForPaper);

  const statusParts: string[] = [];
  if (meta?.isRetracted) statusParts.push("Retracted");
  if (headline.length > 0) {
    statusParts.push(
      `${headline.length} headline finding${headline.length === 1 ? "" : "s"}`,
    );
  }
  if (diagnostic.length > 0) {
    statusParts.push(
      `${diagnostic.length} diagnostic check${diagnostic.length === 1 ? "" : "s"}`,
    );
  }
  if (commentCount > 0) {
    statusParts.push(
      `${commentCount} comment${commentCount === 1 ? "" : "s"}`,
    );
  }
  if (statusParts.length === 0) {
    statusParts.push("Post-publication peer review and automated verification");
  }

  const desc = [journal, year, canonicalDoi, statusParts.join(", ") + " on PubBug."]
    .filter(Boolean)
    .join(" · ");

  const canonicalPath = paperLink(canonicalDoi);
  const ogUrl = "/api/og/paper?doi=" + encodeURIComponent(canonicalDoi);

  return buildMetadata({
    title: `${truncateText(paperTitle, 64)} · Paper Review`,
    description: desc,
    path: canonicalPath,
    canonical: canonicalPath,
    ogType: "article",
    ogTitle: paperTitle,
    ogDescription: desc,
    ogImage: {
      url: ogUrl,
      width: 1200,
      height: 630,
      type: "image/png",
      alt: paperTitle,
    },
    ...(!hasContent ? { robots: { index: false, follow: true } } : {}),
  });
}

function DossierCaseCard({ c }: { c: UnifiedCase }) {
  const priorityTier = c.triage?.priorityTier;
  const severityMeta = c.triage
    ? SEVERITY_META[c.triage.structuralSeverity]
    : null;
  const impactMeta = c.proofStandard?.impactTest.present
    ? IMPACT_OUTCOME_META[c.proofStandard.impactTest.outcome]
    : null;
  const isCommunityProof = c.origin === "community" && c.slug.startsWith("C-");
  const evidenceLabel =
    c.category ||
    EVIDENCE_LABELS[c.evidenceBlocks[0]?.kind || "methods_text"];
  const bodyDetail = c.excerpt || c.summary;
  const secondaryDetail =
    c.assumption &&
    c.assumption.trim().toLowerCase() !== bodyDetail.trim().toLowerCase()
      ? c.assumption
      : c.question &&
          c.question.trim().toLowerCase() !== c.title.trim().toLowerCase() &&
          c.question.trim().toLowerCase() !== bodyDetail.trim().toLowerCase()
        ? c.question
        : "";

  return (
    <article className="card dossier-finding-card">
      <div className="meta">
        {priorityTier && (
          <span
            className={priorityPillClass(priorityTier)}
            title={PRIORITY_META[priorityTier].label}
          >
            {PRIORITY_META[priorityTier].shortLabel}
          </span>
        )}
        {severityMeta && (
          <span
            className={
              severityMeta.isHeadline ? "pill pill-headline" : "pill pill-muted"
            }
            title={severityMeta.label}
          >
            {severityMeta.shortLabel}
          </span>
        )}
        {impactMeta && (
          <span className={outcomePillClass(impactMeta.tone)}>
            {impactMeta.label}
          </span>
        )}
        <span className="pill">{evidenceLabel}</span>
        <span>{c.pbId || c.caseId}</span>
        {c.origin === "community" && (
          <span>
            {c.handle ? (
              <a href={"/people/" + c.handle}>@{c.handle}</a>
            ) : (
              "Anonymous"
            )}
          </span>
        )}
        {isCommunityProof && (
          <ReaderVote number={Number(c.slug.slice(2))} score={c.score} />
        )}
        {c.credit && (
          <a href={c.credit} target="_blank" rel="noreferrer">
            Bunsen audit ↗
          </a>
        )}
        <b className={statusPillClass(c.status)}>
          {c.status === "reproduced" && c.reproductions > 0
            ? `${c.reproductions} verified`
            : STATUS_LABELS[c.status]}
        </b>
      </div>
      <h3>
        <a href={c.canonicalPath}>{c.title}</a>
      </h3>
      {bodyDetail && (
        <p>
          <b>{c.location}</b> · {bodyDetail}
        </p>
      )}
      {secondaryDetail && <p>{secondaryDetail}</p>}
      <div className="actions">
        {c.proof && <Replay proof={c.proof} defaultOpen />}
        <a href={c.canonicalPath}>Verify or challenge</a>
      </div>
    </article>
  );
}

export default async function Page({ params }: Props) {
  const identifier = decodePaperIdentifier((await params).id);
  const [data, meta] = await Promise.all([loadCommunity(), dossier(identifier)]);

  const canonicalDoi = meta?.doi || identifier;
  const norm = normalizeIdentifier(canonicalDoi).toLowerCase();
  const inputNorm = normalizeIdentifier(identifier).toLowerCase();

  const allCases = unifiedCases(data);
  const casesForPaper = matchPaperCases(
    allCases,
    canonicalDoi,
    identifier,
    meta?.pmid,
    meta?.pmcid,
  );
  const { headline: headlineCases, diagnostic: diagnosticCases } =
    partitionPaperFindings(casesForPaper);

  const paperComments = (data?.comments || []).filter((e) => {
    const d = normalizeIdentifier(e.comment.doi).toLowerCase();
    if (d === norm || d === inputNorm) return true;
    if (meta?.pmid && e.comment.meta?.pmid === meta.pmid) return true;
    if (
      meta?.pmcid &&
      e.comment.meta?.pmcid?.toLowerCase() === meta.pmcid.toLowerCase()
    )
      return true;
    return false;
  });

  if (
    !meta &&
    casesForPaper.length === 0 &&
    paperComments.length === 0 &&
    !isPlausibleIdentifier(identifier)
  ) {
    notFound();
  }

  const firstCase = casesForPaper[0];
  const title =
    meta?.title ||
    firstCase?.paperTitle ||
    paperComments[0]?.comment.meta?.paperTitle ||
    canonicalDoi;
  const journal =
    meta?.journal ||
    firstCase?.journal ||
    paperComments[0]?.comment.meta?.journal ||
    "";
  const year =
    meta?.year ||
    (firstCase && firstCase.year > 0 ? firstCase.year : undefined) ||
    paperComments[0]?.comment.meta?.year;
  const pmid = meta?.pmid || firstCase?.pmid;
  const pmcid = meta?.pmcid || firstCase?.pmcid;
  const sourceUrl =
    meta?.sourceUrl || firstCase?.source || doiSource(canonicalDoi);
  const authorResponses = paperComments.filter(
    (c) => c.comment.kind === "author-response" || c.comment.authorDeclared,
  ).length;
  const badgeUrl =
    "https://pubbug.org/api/badge?doi=" + encodeURIComponent(canonicalDoi);
  const canonicalPath = paperLink(canonicalDoi);
  const canonicalUrl = "https://pubbug.org" + canonicalPath;
  const rssUrl = "/feed.xml?doi=" + encodeURIComponent(canonicalDoi);
  const badgeMarkdown = `[![PubBug](${badgeUrl})](${canonicalUrl})`;
  const sharedIndex = buildSharedSourceIndex(allCases);
  const paperRecord = buildPaperRecord({
    queryId: canonicalDoi,
    cases: allCases,
    comm: data,
    sharedIndex,
    liveDossier: meta,
  });
  const slugIds = paperIdsForWork({ doi: canonicalDoi, pmid, pmcid });
  const primarySlugId = paperRecord?.paper_ids[0] || slugIds[0];
  const recordJsonHref = primarySlugId
    ? paperRecordJsonPath(primarySlugId)
    : undefined;
  const agentBriefHref = primarySlugId
    ? paperAgentBriefPath(primarySlugId)
    : undefined;
  const pubpeerUrl = meta?.pubpeerUrl || pubpeerSearchUrl(canonicalDoi);
  const pubpeerLabel =
    meta?.pubpeer?.checked && typeof meta.pubpeer.totalComments === "number"
      ? `PubPeer (${meta.pubpeer.totalComments} ${meta.pubpeer.totalComments === 1 ? "comment" : "comments"}) ↗`
      : "PubPeer ↗";
  const citedCount =
    meta?.citedByCount ??
    casesForPaper.reduce(
      (max, c) =>
        Math.max(
          max,
          c.triage?.downstreamImpact.totalCitations ?? c.works[0]?.citations ?? 0,
        ),
      0,
    );
  const crossrefUpdates = (meta?.updates || []).map((u) => ({
    type: u.type,
    label: u.label,
    doi: u.doi,
    date: u.date,
    scope: classifyCorrectionScope(u, casesForPaper),
  }));

  return (
    <div className="narrow">
      <JsonLd
        data={[
          scholarlyPaperJsonLd({
            title,
            path: canonicalPath,
            doi: canonicalDoi,
            ...(journal ? { journal } : {}),
            ...(year ? { year } : {}),
            ...(meta?.authors.length ? { authors: meta.authors } : {}),
            ...(meta?.abstract ? { abstract: meta.abstract } : {}),
            sourceUrl,
            ...(pmid ? { pmid } : {}),
            ...(pmcid ? { pmcid } : {}),
            comments: paperComments.map((entry) => ({
              id: entry.number,
              author: byline(entry.handle),
              body: entry.comment.body,
              created: entry.created,
            })),
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Findings", path: "/#findings" },
            { name: truncateText(title, 60), path: canonicalPath },
          ]),
        ]}
      />
      <div className="paper-hero card">
        <div className="meta">
          {journal && (
            <a
              className="pill"
              href={"/?journal=" + encodeURIComponent(journal) + "#findings"}
            >
              {journal}
            </a>
          )}
          {year && <span>{year}</span>}
          {citedCount > 0 && (
            <span>
              {citedCount.toLocaleString()}{" "}
              {citedCount === 1 ? "citation" : "citations"}
            </span>
          )}
          {paperRecord?.epistemic_standing === "corrected" && (
            <b className="pill pill-corrected">Corrected</b>
          )}
          {meta?.isRetracted && (
            <b className="pill pill-retracted">Retracted</b>
          )}
        </div>

        <h1>{title}</h1>

        {meta && meta.authors.length > 0 && (
          <p className="authors-line">
            {meta.authors.slice(0, 12).join(", ")}
            {meta.authors.length > 12 &&
              ` + ${meta.authors.length - 12} more authors`}
          </p>
        )}

        <div className="id-strip">
          <code>{canonicalDoi}</code>
          {pmid && (
            <a
              href={"https://pubmed.ncbi.nlm.nih.gov/" + pmid + "/"}
              target="_blank"
              rel="noreferrer"
            >
              PMID:{pmid} ↗
            </a>
          )}
          {pmcid && (
            <a
              href={"https://pmc.ncbi.nlm.nih.gov/articles/" + pmcid + "/"}
              target="_blank"
              rel="noreferrer"
            >
              {pmcid} ↗
            </a>
          )}
          <a href={sourceUrl} target="_blank" rel="noreferrer">
            Publisher / OA <ExternalLink size={13} />
          </a>
          <a
            href={pubpeerUrl}
            target="_blank"
            rel="noreferrer"
            className={
              meta?.pubpeer?.checked && (meta.pubpeer.totalComments ?? 0) > 0
                ? "pill pill-challenge"
                : "pill"
            }
          >
            {pubpeerLabel}
          </a>
        </div>

        <div className="stats-mini">
          <div>
            <strong>{casesForPaper.length}</strong>
            <span>Recorded finding{casesForPaper.length === 1 ? "" : "s"}</span>
          </div>
          <div>
            <strong>{headlineCases.length}</strong>
            <span>Headline finding{headlineCases.length === 1 ? "" : "s"}</span>
          </div>
          <div>
            <strong>{paperComments.length}</strong>
            <span>Comment{paperComments.length === 1 ? "" : "s"}</span>
          </div>
          <div>
            <strong>{authorResponses}</strong>
            <span>Author response{authorResponses === 1 ? "" : "s"}</span>
          </div>
        </div>

        <div className="actions paper-primary-actions">
          <a
            className="cta"
            href={"/studio?q=" + encodeURIComponent(canonicalDoi)}
          >
            Audit in Studio
          </a>
          <a
            className="run"
            href={"/audit?q=" + encodeURIComponent(canonicalDoi)}
          >
            <FlaskConical size={15} /> Automated scan
          </a>
          <a
            className="run"
            href={"/contribute?doi=" + encodeURIComponent(canonicalDoi)}
          >
            Report math proof
          </a>
          <WatchButton doi={canonicalDoi} title={title} />
        </div>

        <div className="paper-utility-bar">
          <span className="tracker-footer-label">Machine &amp; feeds</span>
          {recordJsonHref && (
            <a href={recordJsonHref}>JSON record</a>
          )}
          {agentBriefHref && (
            <a href={agentBriefHref}>Agent brief</a>
          )}
          <a href={rssUrl}>
            <Rss size={12} aria-hidden="true" /> Paper RSS
          </a>
          <Copy label="Copy link" value={canonicalUrl} />
        </div>
      </div>

      {paperRecord && (
        <div className="notice">
          <b>For citation ({paperRecord.as_of.slice(0, 10)})</b>
          <p>{paperRecord.for_citation}</p>
          <div className="actions">
            <Copy label="Copy citation note" value={paperRecord.for_citation} />
          </div>
        </div>
      )}

      {paperRecord &&
        (paperRecord.identifiers_mentioned.list.length > 0 ||
          paperRecord.shares_source_with.length > 0) && (
          <div className="card">
            <b>Datasets, registries &amp; code mentioned</b>
            {paperRecord.identifiers_mentioned.list.length > 0 && (
              <div className="id-strip">
                {paperRecord.identifiers_mentioned.list.map((ident) => (
                  <a
                    key={ident.canonicalKey}
                    href={ident.url}
                    target="_blank"
                    rel="noreferrer"
                    className="pill"
                  >
                    {ident.registry}: {ident.id} ↗
                  </a>
                ))}
              </div>
            )}
            {paperRecord.shares_source_with.length > 0 && (
              <p className="empty-note">
                Shares a referenced dataset or codebase with{" "}
                {paperRecord.shares_source_with.length} other audited paper
                {paperRecord.shares_source_with.length === 1 ? "" : "s"} (count
                shared-dataset papers as one piece of evidence, not independent
                replications):{" "}
                {paperRecord.shares_source_with.map((peer, idx) => (
                  <span key={peer.paper_id}>
                    {idx > 0 ? ", " : ""}
                    <a href={paperLink(peer.doi)}>{peer.doi}</a>
                  </span>
                ))}
                .
              </p>
            )}
          </div>
        )}

      {meta?.isRetracted && (
        <div className="alert-retracted" role="alert">
          <ShieldAlert size={20} />
          <div>
            <b>Retraction recorded</b>
            <p>
              Scholarly indexes mark this paper as retracted. Verify the
              publisher's official retraction notice before citing.
            </p>
          </div>
        </div>
      )}

      {crossrefUpdates.length > 0 && (
        <div className="notice">
          <b>
            <AlertTriangle size={15} /> Publisher updates recorded in Crossref
          </b>
          {crossrefUpdates.map((u) => {
            const badge = scopeBadge(u.scope);
            return (
              <div key={u.doi} className="dossier-update-row">
                <span className={badge.className}>{badge.label}</span>
                <span>
                  {u.label}
                  {u.date ? " (" + u.date + ")" : ""} ·{" "}
                  <a
                    href={"https://doi.org/" + u.doi}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {u.doi} ↗
                  </a>
                </span>
              </div>
            );
          })}
        </div>
      )}

      <section className="section-block">
        <div className="dossier-group-head">
          <h2>
            {headlineCases.length > 0
              ? `Headline findings (${headlineCases.length})`
              : `Recorded findings (${casesForPaper.length})`}
          </h2>
          {headlineCases.length > 0 && (
            <span className="dossier-group-note">
              Priority P0, headline-reversing, or synthetic-artifact checks
            </span>
          )}
        </div>

        {casesForPaper.length === 0 ? (
          <p className="empty-note">
            No findings are listed for this paper yet.{" "}
            <a href={"/audit?q=" + encodeURIComponent(canonicalDoi)}>
              Run an automated statistical &amp; GRIM scan
            </a>{" "}
            or{" "}
            <a href={"/contribute?doi=" + encodeURIComponent(canonicalDoi)}>
              submit a source-linked calculation
            </a>
            .
          </p>
        ) : (
          <>
            {headlineCases.length > 0 && (
              <div className="dossier-findings-list">
                {headlineCases.map((c) => (
                  <DossierCaseCard key={c.slug} c={c} />
                ))}
              </div>
            )}

            {diagnosticCases.length > 0 && headlineCases.length > 0 && (
              <details className="dossier-diagnostic-details">
                <summary>
                  Secondary &amp; diagnostic findings ({diagnosticCases.length})
                </summary>
                <div className="dossier-findings-list">
                  {diagnosticCases.map((c) => (
                    <DossierCaseCard key={c.slug} c={c} />
                  ))}
                </div>
              </details>
            )}

            {diagnosticCases.length > 0 && headlineCases.length === 0 && (
              <div className="dossier-findings-list">
                {diagnosticCases.map((c) => (
                  <DossierCaseCard key={c.slug} c={c} />
                ))}
              </div>
            )}
          </>
        )}
      </section>

      <PaperThread doi={canonicalDoi} initialComments={paperComments} />

      {meta?.abstract && (
        <details>
          <summary>Paper abstract</summary>
          <p className="abstract-box">{meta.abstract}</p>
        </details>
      )}

      <details>
        <summary>Embed status badge &amp; screen references</summary>
        <div className="badge-preview">
          <img src={"/api/badge?doi=" + encodeURIComponent(canonicalDoi)} alt="PubBug badge" />
          <Copy label="Copy Markdown badge" value={badgeMarkdown} />
          <a
            className="run"
            href={"/screen?source=" + encodeURIComponent(canonicalDoi)}
          >
            Screen this paper's references
          </a>
        </div>
        <pre>{badgeMarkdown}</pre>
      </details>
    </div>
  );
}
