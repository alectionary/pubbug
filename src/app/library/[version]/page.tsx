import { cache } from "react";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import { lookup, reportUrl } from "@/lib/mirror";
import { buildMetadata } from "@/lib/seo";
import "../library.css";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ version: string }> };
const get = cache(async (version: string) => {
  const paper = await lookup(version);
  if (!paper || paper.version !== version) notFound();
  return paper;
});

export async function generateMetadata({ params }: Props) {
  const p = await get((await params).version);
  return buildMetadata({ title: p.title + (p.tables.length ? " · Tables and text" : " · Preserved text"), description: p.guide || "Read the archived text of " + p.title + " with stable paragraph links, licence evidence and JSON.", path: p.url, ogType: "article" });
}

function numbered<T>(values: T[], prefix: string) {
  return values.map((value, position) => ({ value, anchor: prefix + (position + 1) }));
}

export default async function Page({ params }: Props) {
  const p = await get((await params).version);
  return <div className="pb-library">
    <JsonLd data={{ "@context": "https://schema.org", "@type": "WebPage", name: p.title, url: p.url,
      description: p.guide, mainEntity: { "@type": "ScholarlyArticle", headline: p.title, identifier: p.doi,
        author: p.authors.map(name => ({ "@type": "Person", name })), license: p.license,
        isBasedOn: p.source, sameAs: "https://doi.org/" + p.doi, isAccessibleForFree: true } }}/>
    <a href="/library">← Open paper library</a>
    <h1>{p.title}</h1>
    <p>{p.authors.join(", ")}</p>
    <p className="library-meta">{p.citation} · <a href={"https://doi.org/"+p.doi}>Publisher</a> · <a href={"https://pmc.ncbi.nlm.nih.gov/articles/"+p.pmcid+"/"}>PMC</a></p>
    <p>{p.copyright} · <a href={p.license}>CC BY 4.0</a> · <a href="#rights">Reuse and provenance</a></p>
    {p.guide && <aside><strong>Where to look</strong><p>{p.guide}</p>
      <a href={"#"+p.focus}>Inspect {p.focus.replace("-", " ")}</a>{p.audit && <> · <a href={p.audit}>Read the PubBug check</a></>}
    </aside>}
    <p className="library-meta">{p.changes}</p>
    <p>{p.tables.length > 0 && <><a href="#tables">{p.tables.length} tables</a> · </>}<a href={p.api}>JSON index</a> · <a href={p.api+"&part=all"}>Full preserved JSON</a></p>
    <details><summary>Jump to a section</summary>
      {p.sections.map(s => <div key={s.id} style={{paddingLeft: s.depth*14}}><a href={"#"+s.id}>{s.title}</a></div>)}
    </details>
    {p.sections.map(s => <section key={s.id} id={s.id}>
      <div className="library-meta"><a href={"#"+s.id}>{s.id}</a> · <a href={p.api+"&part="+s.id}>Section JSON</a></div>
      {s.depth ? <h3>{s.title}</h3> : <h2>{s.title}</h2>}
      {numbered(s.paragraphs, s.id+"-p").map(({value, anchor}) => <p key={anchor} id={anchor}>{value}</p>)}
    </section>)}
    {p.tables.length > 0 && <h2 id="tables">Tables</h2>}
    {p.tables.map(t => <section id={t.id} key={t.id}>
      <div className="library-meta"><a href={"#"+t.id}>{t.id}</a> · <a href={p.api+"&part="+t.id}>Table JSON</a></div>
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
      {p.evidence && <p>Automated text-only check against <a href={p.evidence.crossref}>{p.evidence.publisher}’s licence record</a>, the article and PMC. Policy <code>{p.evidence.policy}</code>.</p>}
      <p><a href={p.source}>{p.version} source XML</a> · Rights checked {p.reviewed} · <a href={reportUrl+p.version}>Report a rights concern</a></p>
      <p className="library-meta">Source SHA-256 <code>{p.sourceSha256}</code></p>
    </section>
  </div>;
}
