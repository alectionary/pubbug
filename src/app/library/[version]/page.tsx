import { AskAboutPassage } from "@/components/AskAboutPassage";
import { cache } from "react";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { paperLink } from "@/lib/community-meta";
import { caseReading } from "@/lib/domain/case-reading";
import { casesByDoi } from "@/lib/ledger";
import { lookup, reportUrl } from "@/lib/mirror";
import { savedChecks } from "@/lib/paper-checks";
import { observationsFor } from "@/lib/paper-observations";
import {
  SITE_URL,
  absoluteUrl,
  breadcrumbJsonLd,
  buildMetadata,
  truncateText,
} from "@/lib/seo";
import "../library.css";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ version: string }> };
const get = cache(async (version: string) => {
  const paper = await lookup(version);
  if (!paper || paper.version !== version) notFound();
  return paper;
});

function paperFindings(p: {
  doi: string;
  pmcid: string;
  guide: string;
  audit: string | null;
}) {
  const matchedCases = p.doi ? casesByDoi(p.doi, null) : [];
  const observed =
    (p.doi ? observationsFor(p.doi) : undefined) ??
    (p.pmcid ? observationsFor(p.pmcid) : undefined);
  const saved =
    (p.doi ? savedChecks(p.doi) : undefined) ??
    (p.pmcid ? savedChecks(p.pmcid) : undefined);
  const hasFindings = Boolean(
    p.guide || p.audit || matchedCases.length > 0 || observed,
  );
  return { matchedCases, observed, saved, hasFindings };
}

export async function generateMetadata({ params }: Props) {
  const p = await get((await params).version);
  const { matchedCases, observed, hasFindings } = paperFindings(p);
  if (!hasFindings) {
    const suffix = p.tables.length ? "Tables and text" : "Preserved text";
    const shortTitle = truncateText(p.title, Math.max(24, 58 - suffix.length - 3));
    return buildMetadata({
      title: `${shortTitle} · ${suffix}`,
      description:
        "Archived text of " +
        truncateText(p.title, 72) +
        " with stable paragraph links, licence evidence, and JSON.",
      path: p.url,
      ogType: "article",
      robots: { index: false, follow: true },
    });
  }
  const titleSuffix =
    matchedCases.length > 0
      ? matchedCases.length === 1
        ? "Finding & text"
        : `${matchedCases.length} findings & text`
      : observed
        ? "Statistical note & text"
        : p.tables.length
          ? "Check, tables & text"
          : "Check & preserved text";
  const shortTitle = truncateText(p.title, Math.max(24, 58 - titleSuffix.length - 3));
  const firstCase = matchedCases[0];
  const description =
    p.guide ||
    (firstCase
      ? `Finding: ${caseReading(firstCase).title}. Read the archived text of ${p.title} with stable paragraph links and evidence.`
      : observed?.notes[0]
        ? `Observation: ${observed.notes[0].text} Read the archived text of ${p.title} with stable paragraph links.`
        : "Read the check and archived text of " +
          p.title +
          " with stable paragraph links, licence evidence and JSON.");
  return buildMetadata({
    title: `${shortTitle} · ${titleSuffix}`,
    description,
    path: p.url,
    ogType: "article",
  });
}

function numbered<T>(values: T[], prefix: string) {
  return values.map((value, position) => ({ value, anchor: prefix + (position + 1) }));
}

export default async function Page({ params }: Props) {
  const p = await get((await params).version);
  const { matchedCases, observed, saved } = paperFindings(p);
  const hasPubBugRecord = Boolean(matchedCases.length > 0 || observed || p.audit);
  return <div className="pb-library">
    <JsonLd
      data={[
        {
          "@context": "https://schema.org",
          "@type": "WebPage",
          name: p.title,
          url: absoluteUrl(p.url),
          ...(p.guide ? { description: p.guide } : {}),
          isPartOf: { "@id": `${SITE_URL}/#website` },
          publisher: { "@id": `${SITE_URL}/#organization` },
          mainEntity: {
            "@type": "ScholarlyArticle",
            headline: p.title,
            identifier: p.doi,
            author: p.authors.map(name => ({ "@type": "Person", name })),
            license: p.license,
            isBasedOn: p.source,
            sameAs: "https://doi.org/" + p.doi,
            isAccessibleForFree: true,
          },
        },
        breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Open paper library", path: "/library" },
          { name: truncateText(p.title, 60), path: p.url },
        ]),
      ]}
    />
    <nav className="pb-library-crumb" aria-label="Breadcrumb">
      <a href="/library">← Open paper library</a>
    </nav>
    <h1>{p.title}</h1>
    {p.doi && <AskAboutPassage doi={p.doi}/> }
    <p>{p.authors.join(", ")}</p>
    <p className="library-meta">{p.citation} · <a href={"https://doi.org/"+p.doi}>Publisher</a> · <a href={"https://pmc.ncbi.nlm.nih.gov/articles/"+p.pmcid+"/"}>PMC</a></p>
    <p>{p.copyright} · <a href={p.license}>CC BY 4.0</a> · <a href="#rights">Reuse and provenance</a></p>
    {hasPubBugRecord && (
      <aside aria-label="PubBug findings and review">
        <strong>PubBug evidence and review</strong>
        <p>
          <a href={paperLink(p.doi)}>
            {matchedCases.length > 0
              ? `View PubBug paper record for ${p.title} (${matchedCases.length} ${matchedCases.length === 1 ? "finding" : "findings"}${observed ? `, ${observed.notes.length} ${observed.notes.length === 1 ? "observation" : "observations"}` : ""})`
              : observed
                ? `Read PubBug statistical ${observed.notes.length === 1 ? "observation" : `${observed.notes.length} observations`} for ${p.title}`
                : `Read PubBug evidence & review for ${p.title}`}
          </a>
        </p>
        {matchedCases.length > 0 && (
          <ul>
            {matchedCases.map((c) => (
              <li key={c.caseId}>
                <a href={c.canonicalPath}>{caseReading(c).title}</a>
              </li>
            ))}
          </ul>
        )}
        {observed?.notes[0] && (
          <p>
            <a href={paperLink(p.doi) + "#observations"}>
              {observed.notes[0].location}: {observed.notes[0].text}
            </a>
          </p>
        )}
        {p.audit && !matchedCases.some((c) => p.audit?.endsWith(c.canonicalPath)) && (
          <p>
            <a href={p.audit}>Read the PubBug check</a>
          </p>
        )}
      </aside>
    )}
    {!hasPubBugRecord && saved && (
      <p className="library-meta">
        <a href={paperLink(p.doi)}>
          View PubBug paper record ({saved.matches.length > 0 ? `${saved.matches.length} checked ${saved.matches.length === 1 ? "number" : "numbers"}` : "screened"})
        </a>
      </p>
    )}
    {p.guide && <aside><strong>Where to look</strong><p>{p.guide}</p>
      <a href={"#"+p.focus}>Inspect {p.focus.replace("-", " ")}</a>{p.audit && <> · <a href={p.audit}>Read the PubBug check</a></>}
    </aside>}
    <p className="library-meta">{p.changes}</p>
    <p>{p.tables.length > 0 && <><a href="#tables">{p.tables.length} tables</a> · </>}<a href={"/citations?id="+encodeURIComponent(p.doi)}>Citation map</a> · <a href={p.api} rel="nofollow">JSON index</a> · <a href={p.api+"&part=all"} rel="nofollow">Full preserved JSON</a> · <a href="/agents">MCP</a> <code>read_library {JSON.stringify({ id: p.version })}</code></p>
    <details><summary>Jump to a section</summary>
      {p.sections.map(s => <div key={s.id} style={{paddingLeft: s.depth*14}}><a href={"#"+s.id}>{s.title}</a></div>)}
    </details>
    {p.sections.map(s => <section key={s.id} id={s.id}>
      <div className="library-meta"><a href={"#"+s.id}>{s.id}</a> · <a href={p.api+"&part="+s.id} rel="nofollow">Section JSON</a></div>
      {s.depth ? <h3>{s.title}</h3> : <h2>{s.title}</h2>}
      {numbered(s.paragraphs, s.id+"-p").map(({value, anchor}) => <p key={anchor} id={anchor}>{value}</p>)}
    </section>)}
    {p.tables.length > 0 && <h2 id="tables">Tables</h2>}
    {p.tables.map(t => <section id={t.id} key={t.id}>
      <div className="library-meta"><a href={"#"+t.id}>{t.id}</a> · <a href={p.api+"&part="+t.id} rel="nofollow">Table JSON</a></div>
      <h3>{t.label} {t.caption}</h3>
      <div className="library-table" role="region" aria-label={t.id}>
        <table aria-label={t.caption}><tbody>{numbered(t.rows, t.id+"-r").map(({value: row, anchor}) => <tr key={anchor} id={anchor}>
          {numbered(row, anchor+"-c").map(({value: c, anchor: cell}) => {
            const Tag = c.heading ? "th" : "td";
            return <Tag key={cell} id={cell} rowSpan={c.rows} colSpan={c.cols}>{c.value}</Tag>;
          })}
        </tr>)}</tbody></table>
      </div>
      {t.notes && <p className="library-meta">{t.notes}</p>}
    </section>)}
    <section id="rights"><h2>Reuse and provenance</h2>
      <p>{p.copyright} · <a href={p.license}>CC BY 4.0</a></p>
      <p>{p.terms}</p><p>{p.changes}</p>
      {p.evidence && <p>Auto-verified text-only against <a href={p.evidence.crossref}>{p.evidence.publisher}’s licence record</a>, the article, and PMC (policy <code>{p.evidence.policy}</code>).</p>}
      <p><a href={p.source}>{p.version} source XML</a> · Rights checked {p.reviewed} · <a href={reportUrl+p.version}>Report a rights concern</a></p>
      <p className="library-meta">Source SHA-256 <code>{p.sourceSha256}</code></p>
    </section>
  </div>;
}
