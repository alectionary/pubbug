import type { Observation, ObservedPaper } from "@/lib/paper-observations";
import manifest from "../../public/image-audits/pairs.json";
import { PanelViewer } from "./PanelViewer";
import styles from "./ImageAudits.module.css";

const studies = new Map(Object.entries(manifest));
export function CheckedObservation({ paper, note, number }: {
  paper: ObservedPaper;
  note: Extract<Observation, { audit: unknown }>;
  number: number;
}) {
  const { audit } = note;
  const study = studies.get(paper.pmcid.slice(3));
  const pmc = "https://pmc.ncbi.nlm.nih.gov/articles/" + paper.pmcid + "/#";
  const pdf = "https://pmc-oa-opendata.s3.amazonaws.com/" + paper.pmcid + ".1/" + paper.pmcid + ".1.pdf";
  const [headers, ...rows] = audit.rows;
  return <article className={styles.report} id={"observation-" + number}>
    <div className={styles.kicker}>{note.location}</div>
    <h2>{audit.headline}</h2>
    <p>{note.text}</p>
    {study && audit.showCrops && <PanelViewer pairs={study.pairs}/>}
    {study && !audit.showCrops && <figure className={styles.diagram}>
      <div className={styles.labels}><span>Vehicle</span><span>0.01 µM emetine</span></div>
      <div aria-hidden="true" className={styles.regions}><div/><div/></div>
      <figcaption>Figure 3B · MGC803. Compare the shaded areas in the <a href={pdf+"#page="+note.page}>published figure</a>. Diagram only.</figcaption>
    </figure>}
    {headers && <table><thead><tr>{headers.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map(row=><tr key={row[0]}><th scope="row">{row[0]}</th>{row.slice(1).map((cell, i)=><td key={headers[i+1]}>{cell}</td>)}</tr>)}</tbody>
    </table>}
    <p className={styles.instruction}>{note.calculation}</p>
    <p>{audit.reading}</p>
    <h3>What would settle it?</h3>
    <p>{audit.limit}</p>
    <div className={styles.links}>
      <a href={pmc+note.anchor}>{audit.image ? "Original figure" : "Original table"}</a>
      {audit.other && <a href={pmc+audit.other}>Second figure</a>}
      <a href={pdf+"#page="+note.page}>PDF p. {note.page}</a>
      <a href={audit.image ? "/image-audits" : "/image-audits#numbers"}>{audit.image ? "All image audits" : "All eight table checks"}</a>
    </div>
    <footer>
      <a href={"https://doi.org/"+paper.doi}>{audit.credit} ({paper.year})</a>
      {audit.showCrops && <> · Cropped, converted to grayscale and aligned under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></>}
      <div>Checked <time dateTime={note.date}>{note.date}</time> against the archived PDF and article text.</div>
      <details>
        <summary>{study ? "Reproduce the alignment" : "Verify the source file"}</summary>
        {study && <><p>Save the <a href="/image-audits/replay.py" download>Python script</a> and <a href="/image-audits/pairs.json" download>crop coordinates and transforms</a> together. With PyMuPDF, NumPy and opencv-python-headless installed, run <code>python replay.py</code>. It checks the PDF hashes, extracts panel interiors and writes grayscale PNGs.</p>
          <p>Each rectangle lists the page, PDF image object, then left, top, right and bottom edges in pixels. The matrix maps A onto B. The script compares fine detail after subtracting a blurred copy. The score describes agreement in the selected area. It cannot tell us why the images overlap.</p></>}
        <div>PDF SHA-256 <code>{note.pdfHash}</code></div>
      </details>
    </footer>
  </article>;
}
