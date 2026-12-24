import { paperLink } from "@/lib/community";
import { observedPapers } from "@/lib/paper-observations";
import { buildMetadata } from "@/lib/seo";
import styles from "@/components/PaperRecord.module.css";

export const metadata = buildMetadata({
  path: "/observations",
  title: "Statistical errors in published papers",
  description: "Short notes on numbers that disagree in published tables. See the paper, the calculation and the source for each observation.",
});

export default function Observations() {
  const papers = observedPapers.toSorted((a, b) => (b.notes[0]?.date ?? "").localeCompare(a.notes[0]?.date ?? ""));
  return <div className={styles.record}>
    <div className={styles.back}><a href="/?papers=1">Find a paper</a> / Observations</div>
    <h1>Statistical errors in published papers</h1>
    <p>{papers.reduce((sum, p) => sum + p.notes.length, 0)} observations across {papers.length} papers. Open a paper to see the arithmetic and the original table.</p>
    {papers.map(p => <article key={p.doi} className={styles.case}>
      <div className={styles.byline}>{p.journal} · {p.year}</div>
      <h2 className={styles.sectionTitle}><a href={paperLink(p.doi) + "#observations"}>{p.title}</a></h2>
      <p>{p.notes[0]?.text}</p>
      <div className={styles.caseFoot}><a href={paperLink(p.doi) + "#observations"}>{p.notes.length === 1 ? "See calculation" : "See all " + p.notes.length + " observations"} →</a><span>{p.doi}</span></div>
    </article>)}
  </div>;
}
