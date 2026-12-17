"use client";
import { useEffect, useState } from "react";

type Recent = { id: string; title: string; reviews: number; threads: number };

export function AuditLibrary({studio}: {studio: string}) {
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
      <div className="example-top"><strong>Recent audits</strong><a href="/studio">Open Studio →</a></div>
      <small>Saved locally in this browser</small>
      {papers.map(s => <a className="library-paper" key={s.id} href={"/studio#resume="+encodeURIComponent(s.id)}>
        <strong>{s.title}</strong>
        <small>{s.threads} {s.threads === 1 ? "thread" : "threads"} · {s.reviews} {s.reviews === 1 ? "report" : "reports"}</small>
      </a>)}
    </> : <>
      <div className="example-top">
        <span>Real bug · PB-003</span>
        <a href="/cases/PB-003">Inspect proof →</a>
      </div>
      <h2>99.7% cannot be a whole-patient count out of 52</h2>
      <p>Endoscopy International Open (2026) reported 99.7% success across 52 patients. Whole-patient counts jump straight from 51/52 to 52/52.</p>
      <div className="example-row">
        <small>Reported in paper</small>
        <strong className="example-mismatch">99.7%</strong>
      </div>
      <div className="example-row">
        <small>51 of 52 patients</small>
        <strong>98.1%</strong>
      </div>
      <div className="example-row">
        <small>52 of 52 patients</small>
        <strong>100.0%</strong>
      </div>
    </>}
    <div className="example-footer-sep">
      <span className="example-footer-kicker">Spreadsheet demo</span>
      <a className="library-paper" href={studio+"#figure1g"}>
        <strong>Open Figure 1G source data →</strong>
        <small>Feng et al. · Nature Communications · 501 rows shifted identically</small>
      </a>
    </div>
  </section>;
}
