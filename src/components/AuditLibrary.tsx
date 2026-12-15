"use client";
import { useEffect, useState } from "react";

type Recent = { id: string; title: string; reviews: number; threads: number };

export function AuditLibrary({studio}: {studio: string}) {
  const [papers, setPapers] = useState<Recent[]>([]);
  useEffect(() => {
    import("@/lib/studio").then(async ({loadLibrary, ensureThreads}) => {
      const library = await loadLibrary();
      setPapers(library.sort((a,b) => (b.reviews.at(-1)?.time ?? ensureThreads(b)[0].createdAt) -
        (a.reviews.at(-1)?.time ?? ensureThreads(a)[0].createdAt)).slice(0,3)
        .map(s => ({id:s.id, title:s.title, reviews:s.reviews.length, threads:ensureThreads(s).length})));
    }).catch(() => setPapers([]));
  }, []);
  return <section className="example audit-library" aria-label="Audit workspace">
    <div className="example-top"><strong>Audit Studio</strong><a href="/studio">Open workspace →</a></div>
    {papers.length ? <>
      <h2>Recent audits</h2>
      <small>Saved in this browser</small>
      {papers.map(s => <a className="library-paper" key={s.id} href={"/studio#resume="+encodeURIComponent(s.id)}>
        <strong>{s.title}</strong>
        <small>{s.threads} {s.threads === 1 ? "thread" : "threads"} · {s.reviews} {s.reviews === 1 ? "report" : "reports"}</small>
      </a>)}
    </> : <>
      <h2>Run independent reviews</h2>
      <p>Give Codex and Claude the same source in separate threads. Compare their calculations side by side and jump back to the quoted text.</p>
      <p>Keep the evidence you can reproduce. Export a private audit log or share only the findings you select.</p>
    </>}
    <a className="library-paper" href={studio+"#figure1g"}>
      <strong>Open Figure 1G source data →</strong>
      <small>Feng et al. · Nature Communications · 501 spreadsheet rows</small>
    </a>
  </section>;
}
