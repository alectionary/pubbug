import { unifiedCases } from "@/lib/ledger";
import { scopeOfFinding } from "@/lib/domain/accountability";
import { caseReading } from "@/lib/domain/case-reading";
import { comparisonFor } from "../cases/[id]/ArticleComparison";
import { buildMetadata } from "@/lib/seo";
import { paperLink } from "@/lib/community-meta";
import studies from "../../../data/checked-observations.json";
import manifest from "../../../public/image-audits/pairs.json";
import styles from "@/components/ImageAudits.module.css";

export const metadata = buildMetadata({
  path: "/image-audits",
  title: "Image audits and table checks in published papers",
  description: "Compare microscope images and protein bands side by side or overlay them, then open the original figure. Check eight numerical discrepancies against published tables.",
});

const pairs = new Map(Object.entries(manifest));
function cards(images: boolean) {
  return studies.map(paper => {
    const note = paper.notes[0];
    if (!note || note.audit.image !== images) return null;
    const pair = pairs.get(paper.pmcid.slice(3))?.pairs[0];
    const path = paperLink(paper.doi)+"#observations";
    return <article className={styles.item} key={paper.doi}>
      {pair && note.audit.showCrops && <figure>
        <div className={styles.split}>
          <img loading="lazy" src={"/image-audits/"+pair.tag+"-a.png"} alt={"Aligned " + pair.source}/>
          <img loading="lazy" src={"/image-audits/"+pair.tag+"-b.png"} alt={pair.target}/>
        </div>
        <figcaption>{pair.source} ↔ {pair.target} · <a href={"https://doi.org/"+paper.doi}>{note.audit.credit}</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></figcaption>
      </figure>}
      {pair && !note.audit.showCrops && <figure>
        <div className={styles.regions} aria-hidden="true"><div/><div/></div>
        <figcaption>Location diagram · Vehicle (top) ↔ 0.01 µM emetine (bottom)</figcaption>
      </figure>}
      <div className={styles.kicker}>{paper.journal} · {paper.year} · {note.location}</div>
      <h3><a href={path}>{note.audit.headline}</a></h3>
      <p>{note.text}</p>
      <a href={path}>{images ? (note.audit.showCrops ? "Compare the images" : "Locate the overlap") : "Check the numbers"} →</a>
    </article>;
  });
}

export default function Page() {
  const films = unifiedCases().flatMap(item => {
    const clip = comparisonFor(item);
    if (!clip) return [];
    const scope = scopeOfFinding(item);
    if (scope.inactive || scope.impactWithdrawn) return [];
    return [{ item, clip, reading: caseReading(item) }];
  });
  return <div className={styles.hub}>
    <header>
      <div className={styles.kicker}>PubBug · 27 December 2026</div>
      <h1>Image audits</h1>
      <p>On page 8 of an endometrial cancer study, a photograph illustrates a treatment. On page 12, the same view illustrates a control for a different cell line.</p>
      <nav className={styles.jump}>
        {films.length > 0 && <a href="#films">Watch {films.length} short comparisons ↓</a>}
        <a href="#numbers">Jump to eight table checks ↓</a>
      </nav>
    </header>
    <section>
      <h2>Seven papers with overlapping images</h2>
      <p>Open a pair to see where each crop came from. You can compare the images side by side or lay one over the other.</p>
      <div className={styles.grid}>{cards(true)}</div>
    </section>
    <aside className={styles.method}>
      <h2>How we checked the images</h2>
      <p>Bunsen software found similar patches. A second analysis extracted the pictures from the published PDFs and compared the fine detail inside each panel. We shifted one crop and compared other panels or regions from the paper to see how closely unrelated areas matched.</p>
      <p>We excluded matches explained by labels, axes or shared controls. Each report links to the source and the code used in this AI-assisted review.</p>
      <a href="/observations?type=images">Search image observations →</a>
    </aside>
    {films.length > 0 && <section id="films">
      <h2>Follow the detail</h2>
      <p>Each 12-second film starts with the published labels. Watch a tissue feature move into place, count the dots on a graph or check a total against the printed numbers. Each article explains what could account for the difference and links to the original paper.</p>
      <div className={styles.grid}>
        {films.map(({ item, clip, reading }) => (
          <article className={styles.item} key={item.caseId}>
            <a href={item.canonicalPath + "#film"} className={styles.film}>
              <img src={clip.path + "-share.jpg"} width={1200} height={630} loading="lazy" decoding="async" alt={clip.description} />
              <span>Watch comparison · 12 s →</span>
            </a>
            <div className={styles.kicker}>{item.journal} · {item.year} · {clip.location}</div>
            <h3><a href={item.canonicalPath}>{reading.title}</a></h3>
          </article>
        ))}
      </div>
    </section>}
    <section id="numbers">
      <h2>Eight table checks</h2>
      <p>In the first study, 6,329 infants make up 50.6% of one group and 59.9% of another. The distinction turns on when the researchers applied two exclusions.</p>
      <div className={styles.grid}>{cards(false)}</div>
      <a href="/observations">Browse all paper observations →</a>
    </section>
  </div>;
}
