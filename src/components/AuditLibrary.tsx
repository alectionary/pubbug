"use client";
import styles from "./PaperEntry.module.css";
import { useEffect, useState } from "react";

type Recent = { id: string; title: string; reviews: number; threads: number };

export function AuditLibrary({studio}: {studio: string}) {
  const [count, setCount] = useState(51);
  const [papers, setPapers] = useState<Recent[]>([]);
  useEffect(() => {
    void (async () => {
      try {
        const { loadLibrary, ensureThreads } = await import("@/lib/studio");
        const library = await loadLibrary();
        setPapers(
          library
            .toSorted(
              (a, b) =>
                (b.reviews.at(-1)?.time ?? ensureThreads(b)[0]?.createdAt ?? 0) -
                (a.reviews.at(-1)?.time ?? ensureThreads(a)[0]?.createdAt ?? 0),
            )
            .slice(0, 3)
            .map((s) => ({
              id: s.id,
              title: s.title,
              reviews: s.reviews.length,
              threads: ensureThreads(s).length,
            })),
        );
      } catch {
        setPapers([]);
      }
    })();
  }, []);
  return <section className="example audit-library" aria-label="Live bug example and recent audits">
    {papers.length ? <>
      <div className="example-top"><strong>Recent audits</strong><a href="/studio">Open Studio</a></div>
      <small>Saved locally in this browser</small>
      {papers.map(s => <a className="library-paper" key={s.id} href={"/studio#resume="+encodeURIComponent(s.id)}>
        <strong>{s.title}</strong>
        <small>{s.threads} {s.threads === 1 ? "thread" : "threads"} · {s.reviews} {s.reviews === 1 ? "report" : "reports"}</small>
      </a>)}
    </> : <>
      <div className="example-top">
        <span>Try it yourself</span>
        <a href="/cases/PB-003">Read the evidence</a>
      </div>
      <h2>How many patients felt comfortable during an endoscopy?</h2>
      <p>The authors say 99.7% of 52 patients under general anesthesia felt little or no discomfort. If everyone answered once, could that percentage be right? Try changing the patient count.</p>
      <div className={styles.numbers}>
        <button className="run" type="button" aria-label="One fewer comfortable patient" disabled={count === 0} onClick={() => setCount(count - 1)}>−</button>
        <output aria-live="polite">{count} of 52 = <strong>{(count / 52 * 100).toFixed(1)}%</strong></output>
        <button className="run" type="button" aria-label="One more comfortable patient" disabled={count === 52} onClick={() => setCount(count + 1)}>+</button>
      </div>
      <div className={styles.dots} aria-hidden="true">
        {Array.from({ length: 52 }, (_, i) => <span key={i} data-empty={i >= count} />)}
      </div>
      <p>One patient takes the rate from 98.1% to 100%. Could a different denominator or a weighted estimate explain the result?</p>
      <div className={styles.paths}>
        <a href="/cases/PB-003#verify">Offer an explanation</a>
        <a href="/start">Try a guided check</a>
      </div>
    </>}
    <div className={styles.paths}>
      <a href={studio+"#figure1g"}>Open Figure 1G source data</a>
      <a href="/journal-club">Run a journal club</a>
      <a href="/extension">Check papers as you browse</a>
    </div>
  </section>;
}
