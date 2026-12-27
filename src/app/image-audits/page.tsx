import { buildMetadata } from "@/lib/seo";
import { paperLink } from "@/lib/community";
import studies from "../../../data/checked-observations.json";
import manifest from "../../../public/image-audits/pairs.json";
import styles from "@/components/ImageAudits.module.css";

export const metadata = buildMetadata({
  path: "/image-audits",
  title: "Image audits and table checks in published papers",
  description: "Compare labelled microscope images side by side or overlay them, then open the original figure. Check eight numerical discrepancies against published tables.",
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
  return <div className={styles.hub}>
    <header>
      <div className={styles.kicker}>PubBug · 27 December 2026</div>
      <h1>Image audits</h1>
      <p>Look for the same tiny details under different labels. Open a comparison to slide between the images and check the original figure.</p>
      <a href="#numbers">Jump to eight table checks ↓</a>
    </header>
    <section>
      <h2>Six papers under the microscope</h2>
      <p>These are selected examples from Bunsen’s scan. Each pair comes from one paper. The previews show grayscale crops aligned for comparison. Solid gray covers areas outside the overlap.</p>
      <div className={styles.grid}>{cards(true)}</div>
    </section>
    <aside className={styles.method}>
      <h2>How we checked the images</h2>
      <p>Bunsen software flagged similar regions. A separate analysis started again from the published PDFs, matched details inside the panels and checked other fields and shifted crops. The review excluded matches explained by labels, axes or shared controls.</p>
      <p>The checks use automated tools and AI-assisted review. An image could have been placed under the wrong label while assembling a figure. The pictures alone cannot establish what happened or which cells went into a count.</p>
      <a href="/observations?type=images">Search image observations →</a>
    </aside>
    <section id="numbers">
      <h2>Eight table checks</h2>
      <p>Compare the numbers printed in each paper with the calculation or the other passage that calls them into question. The original analysis may resolve a difference.</p>
      <div className={styles.grid}>{cards(false)}</div>
      <a href="/observations">Browse all paper observations →</a>
    </section>
  </div>;
}
