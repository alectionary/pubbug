import { buildMetadata } from "@/lib/seo";
import { Compare } from "./Compare";
import s from "./report.module.css";

const headline = "Two lung cancer papers give the same cell image different labels";
const media = "/image-audits/a549/";
const liu = "https://pmc-oa-opendata.s3.amazonaws.com/PMC3851855.1/PMC3851855.1.pdf#page=7";
const sun = "https://pmc-oa-opendata.s3.amazonaws.com/PMC3998010.1/PMC3998010.1.pdf#page=7";

export const metadata = buildMetadata({
  path: "/image-audits/lung-cancer",
  title: headline,
  description: "A photograph of cells labeled pCDNA-HOTAIR appears as an empty-vector control five months later. Compare the migration and invasion panels in both papers.",
  ogType: "article",
  ogImage: { url: media + "cover.jpg", alt: "The same pattern of stained A549 cells in Liu Figure 4B and Sun Figure 4D, labeled pCDNA-HOTAIR and Empty vector." },
});

export default function LungCancer() {
  return <article className={s.story}>
    <header>
      <div className={s.mast}>
        <a href="https://bunsen.science"><img src={media+"flame.svg"} alt="" width="34" height="34"/>Bunsen</a>
        <a href="/image-audits">Image audits</a>
        <time dateTime="2026-12-27">27 December 2026</time>
      </div>
      <h1>{headline}</h1>
      <p className={s.lead}>In October 2013, Liu and colleagues labeled a photograph of A549 lung cancer cells “pCDNA-HOTAIR,” a DNA carrier designed to increase HOTAIR. In March 2014, Sun and colleagues labeled the same field “Empty vector,” their control.</p>
    </header>
    <Compare/>
    <div className={s.copy}>
      <p>Look for the pale gap that slopes up to the right, a little below the middle of each picture. Follow the line of purple cells along its edge. Even the small gaps between them line up.</p>
      <p>Both teams placed A549 cells in a chamber above a porous membrane. After 24 hours, they stained and counted the cells that had passed through. The purple dots in these photographs are the cells that made it across.</p>
      <p>Liu and colleagues reported that raising the level of an RNA called HOTAIR helped the cells migrate. Sun and colleagues studied a different RNA, BANCR, and reported that it slowed migration. The photograph above illustrates the HOTAIR group in the first paper and the group used as the baseline in the second.</p>
      <h2>One row down, the roles reverse</h2>
      <p>In the next test, the cells had to get through a gel coating as well. The papers call this <em>invasion</em>. The lower row of each figure shows the result.</p>
      <p>The outlines below pick out the upper left of Liu’s control photograph and the lower right of Sun’s BANCR photograph. Only part of each field overlaps.</p>
    </div>
    <div className={s.sources}>
      <figure>
        <a href={liu}><img src={media+"liu-labels.png"} width="647" height="585" alt="Liu Figure 4B. Migration match at top right. Invasion match within the lower left control."/><span className={s.boxL}/></a>
        <figcaption><a href={liu}>Liu et al. · Figure 4B ↗</a><br/>Invasion · pCDNA-NC (control)</figcaption>
      </figure>
      <figure>
        <a href={sun}><img src={media+"sun-labels.png"} width="488" height="422" alt="Sun Figure 4D. Migration match at top left. Invasion match within the lower right BANCR panel."/><span className={s.boxS}/></a>
        <figcaption><a href={sun}>Sun et al. · Figure 4D ↗</a><br/>Invasion · pCDNA-BANCR</figcaption>
      </figure>
    </div>
    <Compare invasion/>
    <div className={s.copy}>
      <h2>Why the labels matter</h2>
      <p>If both papers had labeled a photograph “Empty vector,” the researchers might have shared a control. In each pair here, one label names an experimental RNA. The other says control. The photographs alone can’t settle which label is right.</p>
      <p>Both papers say the researchers repeated the experiments three times. If a photograph went into the wrong slot while someone assembled the figure, the counts in the graphs could still be right. To check them, we’d need the original microscope files, the group assigned to each file and the counts from each repeat.</p>
    </div>
    <section className={s.movie}>
      <video controls playsInline preload="none" poster={media+"poster.jpg"} aria-label="Silent comparison of the migration images" aria-describedby="movie-description" width="1080" height="1350">
        <source src={media+"compare.mp4"} type="video/mp4"/>
        <source src={media+"compare.webm"} type="video/webm"/>
        <track kind="captions" src={media+"compare.vtt"} srcLang="en" label="English"/>
      </video>
      <div>
        <h2>Watch the migration images switch</h2>
        <p id="movie-description">The film alternates between Liu’s HOTAIR panel and Sun’s empty vector. The color changes. The diagonal gap inside the circle stays in place.</p>
        <a href={media+"compare.mp4"} download>Download the silent film · 15 seconds</a>
      </div>
    </section>
    <footer className={s.notes}>
      <h2>Check the figures</h2>
      <p>Open page 7 of each paper. In the migration row, compare the right image in <a href={liu}>Figure 4B</a> with the left image in <a href={sun}>Figure 4D</a>. In the invasion row, compare the opposite columns.</p>
      <details>
        <summary>How we matched the photographs</summary>
        <p>Bunsen’s scan flagged the migration images. A separate AI reviewer working from the original papers found both matches. We extracted the images embedded in the PDFs, cropped away the borders and adjusted the scale and position of Sun’s images to line up the cells. Neither image needed a rotation or reflection.</p>
        <p>We compared fine detail by subtracting a blurred copy from each grayscale crop. Correlation runs from −1 to 1, with 1 indicating a perfect positive match. The aligned crops scored 0.965 for migration and 0.949 for invasion. Shifting Sun’s crop ten pixels up, down, left or right brought every score within 0.011 of zero. So did substituting the neighboring photograph in the same row.</p>
        <p>We chose the crops for their similarity, so the scores measure how closely the details line up, not the odds of a chance match.</p>
        <p><a download href={media+"replay.py"}>Download the Python comparison</a>. Install PyMuPDF, Pillow and NumPy, then run <code>python3 replay.py</code> in an empty folder. It downloads both PDFs, verifies their checksums, saves the crops and prints the scores.</p>
      </details>
      <p>Both papers have prior discussion on PubPeer. We could verify the listings for <a href="https://pubpeer.com/publications/E24E004C8E3AFE76134D90A0692E61">Liu et al.</a> and <a href="https://pubpeer.com/publications/F3A979F1E5F910A70888D2FFD4B547">Sun et al.</a> but couldn’t read the comments to check whether they describe these images.</p>
      <p>Figures © <a href="https://doi.org/10.1186/1471-2407-13-464">Liu et al., BMC Cancer (2013)</a> and <a href="https://doi.org/10.1186/1476-4598-13-68">Sun et al., Molecular Cancer (2014)</a>. Cropped, aligned and annotated under <a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>. Bunsen prepared this AI-assisted comparison for PubBug.</p>
    </footer>
  </article>;
}
