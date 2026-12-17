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
import { STATIC_CASES, unifiedCases } from "@/lib/ledger";
import { leads } from "@/lib/checks";
import { byDoi } from "@/lib/registry";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { fetchPaperDossier } from "@/lib/forensics/paper-fetch";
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
  ArrowRight,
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

export async function generateMetadata({ params }: Props) {
  const identifier = decodePaperIdentifier((await params).id);
  const [data, meta] = await Promise.all([loadCommunity(), dossier(identifier)]);
  const canonicalDoi = meta?.doi || identifier;
  const norm = normalizeIdentifier(canonicalDoi).toLowerCase();
  const inputNorm = normalizeIdentifier(identifier).toLowerCase();
  const curated = [
    ...new Map(
      [
        ...byDoi(identifier),
        ...(norm !== inputNorm ? byDoi(canonicalDoi) : []),
      ].map((c) => [c.id, c]),
    ).values(),
  ];
  const questions = leads.filter((c) =>
    [norm, inputNorm].includes(c.doi.toLowerCase()),
  );
  const commCount = (data?.queue || []).filter((e) =>
    [norm, inputNorm].includes(normalizeIdentifier(e.draft.doi).toLowerCase()),
  ).length;
  const commentCount = (data?.comments || []).filter((e) =>
    [norm, inputNorm].includes(normalizeIdentifier(e.comment.doi).toLowerCase()),
  ).length;

  const hasContent =
    Boolean(meta) ||
    curated.length > 0 ||
    questions.length > 0 ||
    commCount > 0 ||
    commentCount > 0;

  const paperTitle =
    meta?.title ||
    curated[0]?.paperTitle ||
    questions[0]?.title ||
    canonicalDoi;
  const journal = meta?.journal || curated[0]?.journal || questions[0]?.journal;
  const year = meta?.year || curated[0]?.year || questions[0]?.year;
  const totalProofs = curated.length + commCount;

  const statusParts: string[] = [];
  if (meta?.isRetracted) statusParts.push("Retracted");
  if (totalProofs > 0) {
    statusParts.push(
      `${totalProofs} reproducible finding${totalProofs === 1 ? "" : "s"}`,
    );
  }
  if (questions.length > 0) {
    statusParts.push(
      `${questions.length} open check${questions.length === 1 ? "" : "s"}`,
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

  const ogCardId = curated[0]?.id ?? questions[0]?.slug;
  const canonicalPath = paperLink(canonicalDoi);

  return buildMetadata({
    title: `${truncateText(paperTitle, 64)} · Paper Review`,
    description: desc,
    path: canonicalPath,
    canonical: canonicalPath,
    ogType: "article",
    ogTitle: paperTitle,
    ogDescription: desc,
    ...(ogCardId
      ? {
          ogImage: {
            url: "/api/og/" + ogCardId,
            width: 1200,
            height: 630,
            type: "image/png",
            alt: paperTitle,
          },
        }
      : {}),
    ...(!hasContent ? { robots: { index: false, follow: true } } : {}),
  });
}

export default async function Page({ params }: Props) {
  const identifier = decodePaperIdentifier((await params).id);
  const [data, meta] = await Promise.all([loadCommunity(), dossier(identifier)]);

  const canonicalDoi = meta?.doi || identifier;
  const norm = normalizeIdentifier(canonicalDoi).toLowerCase();
  const inputNorm = normalizeIdentifier(identifier).toLowerCase();

  const questions = leads.filter(c => [norm, inputNorm].includes(c.doi.toLowerCase()));
  const curated = [
    ...new Map(
      [
        ...byDoi(identifier),
        ...(norm !== inputNorm ? byDoi(canonicalDoi) : []),
        ...(meta?.pmid ? byDoi("PMID:" + meta.pmid) : []),
        ...(meta?.pmcid ? byDoi(meta.pmcid) : []),
      ].map((c) => [c.id, c]),
    ).values(),
  ];

  const commFindings = (data?.queue || []).filter((e) => {
    const d = normalizeIdentifier(e.draft.doi).toLowerCase();
    if (d === norm || d === inputNorm) return true;
    if (meta?.pmid && e.draft.meta?.pmid === meta.pmid) return true;
    if (meta?.pmcid && e.draft.meta?.pmcid?.toLowerCase() === meta.pmcid.toLowerCase())
      return true;
    return false;
  });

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
    curated.length === 0 &&
    questions.length === 0 &&
    commFindings.length === 0 &&
    paperComments.length === 0 &&
    !isPlausibleIdentifier(identifier)
  ) {
    notFound();
  }

  const reviews = data?.reviews || [];
  const challengedIds = new Set(
    reviews.filter((r) => r.action === "Challenge").map((r) => r.finding),
  );
  const verifiedCounts = new Map<string, number>();
  for (const r of reviews) {
    if (r.action === "Verify")
      verifiedCounts.set(r.finding, 1 + (verifiedCounts.get(r.finding) || 0));
  }

  const title =
    meta?.title ||
    curated[0]?.paperTitle ||
    questions[0]?.title ||
    commFindings[0]?.draft.meta?.paperTitle ||
    paperComments[0]?.comment.meta?.paperTitle ||
    canonicalDoi;
  const journal =
    meta?.journal ||
    curated[0]?.journal ||
    questions[0]?.journal ||
    commFindings[0]?.draft.meta?.journal ||
    paperComments[0]?.comment.meta?.journal ||
    "";
  const year =
    meta?.year ||
    curated[0]?.year ||
    questions[0]?.year ||
    commFindings[0]?.draft.meta?.year ||
    paperComments[0]?.comment.meta?.year;
  const pmid = meta?.pmid || curated[0]?.pmid;
  const pmcid = meta?.pmcid || curated[0]?.pmcid;
  const sourceUrl =
    meta?.sourceUrl || curated[0]?.source || doiSource(canonicalDoi);
  const totalProofs = curated.length + commFindings.length;
  const authorResponses = paperComments.filter(
    (c) => c.comment.kind === "author-response" || c.comment.authorDeclared,
  ).length;
  const badgeUrl =
    "https://pubbug.org/api/badge?doi=" + encodeURIComponent(canonicalDoi);
  const canonicalPath = paperLink(canonicalDoi);
  const canonicalUrl = "https://pubbug.org" + canonicalPath;
  const rssUrl = "/feed.xml?doi=" + encodeURIComponent(canonicalDoi);
  const badgeMarkdown = `[![PubBug](${badgeUrl})](${canonicalUrl})`;
  const allCases = unifiedCases(data);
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
          {meta && meta.citedByCount > 0 && (
            <span>
              {meta.citedByCount.toLocaleString()}{" "}
              {meta.citedByCount === 1 ? "citation" : "citations"}
            </span>
          )}
          {curated.some((c) => c.corrected) && (
            <b className="pill pill-corrected">Corrected</b>
          )}
          {meta?.isRetracted && (
            <b className="pill pill-retracted">Retracted</b>
          )}
        </div>

        <h1>{title}</h1>
        {questions.map(lead => <div key={lead.slug} className="check-call">Open check · <a href={"/cases/"+lead.slug}>{lead.question} →</a></div>)}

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
        </div>

        <div className="stats-mini">
          <div>
            <strong>{totalProofs}</strong>
            <span>Reproducible proof{totalProofs === 1 ? "" : "s"}</span>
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

      {meta && meta.updates.length > 0 && (
        <div className="notice">
          <b>
            <AlertTriangle size={15} /> Publisher updates recorded in Crossref
          </b>
          {meta.updates.map((u) => (
            <div key={u.doi}>
              {u.label}
              {u.date ? " (" + u.date + ")" : ""} ·{" "}
              <a
                href={"https://doi.org/" + u.doi}
                target="_blank"
                rel="noreferrer"
              >
                {u.doi} ↗
              </a>
            </div>
          ))}
        </div>
      )}

      <section className="section-block">
        <h2>Reproducible mathematical proofs ({totalProofs})</h2>
        {totalProofs === 0 ? (
          <p className="empty-note">
            No executable math proofs are listed for this paper yet.{" "}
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
            {curated.map((c) => (
              <article key={c.id} className="card">
                <div className="meta">
                  <span className="pill">{c.category}</span>
                  <span>{c.id}</span>
                  {c.credit && (
                    <a href={c.credit} target="_blank" rel="noreferrer">
                      Bunsen audit ↗
                    </a>
                  )}
                  {c.corrected && (
                    <b className="pill pill-corrected">Corrected</b>
                  )}
                  {challengedIds.has(c.id) && (
                    <b className="pill pill-challenge">Challenged</b>
                  )}
                  {!challengedIds.has(c.id) && verifiedCounts.get(c.id) && (
                    <b className="pill pill-verified">
                      {verifiedCounts.get(c.id)} verified
                    </b>
                  )}
                </div>
                <h3>
                  <a href={"/cases/" + c.id}>{c.title}</a>
                </h3>
                <p>
                  <b>{c.location}</b> · {c.excerpt}
                </p>
                <p>{c.assumption}</p>
                <div className="actions">
                  <Replay proof={c.proof} defaultOpen />
                  <a href={"/cases/" + c.id}>
                    Verify or challenge <ArrowRight size={14} />
                  </a>
                </div>
              </article>
            ))}
            {commFindings.map((entry) => {
              const id = "C-" + entry.number;
              const cat =
                methods[entry.draft.proof.method as keyof typeof methods][0];
              return (
                <article key={entry.number} className="card">
                  <div className="meta">
                    <span className="pill">Community</span>
                    <span>{id}</span>
                    {entry.handle ? <a href={"/people/" + entry.handle}>@{entry.handle}</a> : "Anonymous"}
                    <ReaderVote number={entry.number} score={entry.score}/>
                    {challengedIds.has(id) && (
                      <b className="pill pill-challenge">Challenged</b>
                    )}
                    {!challengedIds.has(id) && verifiedCounts.get(id) && (
                      <b className="pill pill-verified">
                        {verifiedCounts.get(id)} verified
                      </b>
                    )}
                  </div>
                  <h3>
                    <a href={"/cases/" + id}>
                      {cat} · {entry.draft.location}
                    </a>
                  </h3>
                  <blockquote>{entry.draft.excerpt}</blockquote>
                  <p>{entry.draft.assumption}</p>
                  <div className="actions">
                    <Replay proof={entry.draft.proof} defaultOpen />
                    <a href={"/cases/" + id}>
                      Verify or challenge <ArrowRight size={14} />
                    </a>
                  </div>
                </article>
              );
            })}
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
            Screen this paper's references →
          </a>
        </div>
        <pre>{badgeMarkdown}</pre>
      </details>
    </div>
  );
}
