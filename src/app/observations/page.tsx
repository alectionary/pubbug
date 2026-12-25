import { paperLink } from "@/lib/community";
import { observationCatalog } from "@/lib/paper-observations";
import { buildMetadata } from "@/lib/seo";
import styles from "@/components/PaperRecord.module.css";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  path: "/observations",
  title: "Statistical observations in published papers",
  description: "Short checks of published tables and source data. Each observation links to the paper and shows the calculation.",
});

export default async function Observations({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const papers = observationCatalog().papers.toSorted((a, b) => (b.notes[0]?.date ?? "").localeCompare(a.notes[0]?.date ?? ""));
  const size = 40;
  const last = Math.max(1, Math.ceil(papers.length / size));
  const page = Math.min(last, Math.max(1, Math.floor(Number((await searchParams).page) || 1)));
  return <div className={styles.record}>
    <div className={styles.back}><a href="/?papers=1">Find a paper</a> / Observations</div>
    <h1>Statistical observations in published papers</h1>
    <p>{papers.reduce((sum, p) => sum + p.notes.length, 0)} observations across {papers.length} papers. Open a paper to see the calculation and the source.</p>
    {papers.slice((page-1)*size, page*size).map(p => <article key={p.doi} className={styles.case}>
      <div className={styles.byline}>{p.journal} · {p.year}
        {p.notes[0] && "workbook" in p.notes[0] && p.notes[0].reports && <>
          {" · Earlier work by "}{p.notes[0].reports.map(r => r.label).join(" and ")}
        </>}
      </div>
      <h2 className={styles.sectionTitle}><a href={paperLink(p.doi) + "#observations"}>{p.title}</a></h2>
      <p>{p.notes[0]?.text}</p>
      <div className={styles.caseFoot}><a href={paperLink(p.doi) + "#observations"}>{p.notes.length === 1 ? "See calculation" : "See all " + p.notes.length + " observations"} →</a><span>{p.doi}</span></div>
    </article>)}
    {last > 1 && <nav aria-label="Observation pages" className={styles.caseFoot}>
      {page > 1 && <a href={page === 2 ? "/observations" : "/observations?page="+(page-1)}>← Previous</a>}
      <span>Page {page} of {last}</span>
      {page < last && <a href={"/observations?page="+(page+1)}>Next →</a>}
    </nav>}
  </div>;
}
