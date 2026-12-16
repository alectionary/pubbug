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
  return <section className="example audit-library" aria-label="Audit workspace">
    <div className="example-top"><strong>Audit Studio</strong><a href="/studio">Open workspace →</a></div>
    {papers.length ? <>
      <h2>Recent audits</h2>
      <small>Saved locally in this browser</small>
      {papers.map(s => <a className="library-paper" key={s.id} href={"/studio#resume="+encodeURIComponent(s.id)}>
        <strong>{s.title}</strong>
        <small>{s.threads} {s.threads === 1 ? "thread" : "threads"} · {s.reviews} {s.reviews === 1 ? "report" : "reports"}</small>
      </a>)}
    </> : <>
      <h2>Independent agent reviews</h2>
      <p>Run Codex and Claude in separate threads on the same source, compare calculations side by side, and jump directly to each quoted passage.</p>
    </>}
    <a className="library-paper" href={studio+"#figure1g"}>
      <strong>Open Figure 1G source data →</strong>
      <small>Feng et al. · Nature Communications · 501 rows</small>
    </a>
  </section>;
}
