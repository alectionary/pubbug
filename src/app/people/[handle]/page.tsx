import { link, paperLink, commentKinds } from "@/lib/community";
import { community } from "@/lib/store";
import { findCase } from "@/lib/registry";
import { methods } from "@/lib/proof";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const data = await community().catch(() => null);
  if (!data) {
    return (
      <div className="narrow">
        <h1>@{handle}</h1>
        <p>Community profiles are temporarily unavailable. Try again shortly.</p>
      </div>
    );
  }
  const automatic=data.comments.filter(e=>e.handle===handle.toLowerCase() && e.reviewLabel==="AI reviewed");
  const p = data.people.find((u) => u.handle === handle.toLowerCase()) ?? (automatic.length?{handle:handle.toLowerCase(),work:[]}:null);
  if (!p) notFound();
  const orcid = data.profiles.find(row => row.handle === p.handle)?.orcid;
  const titleFor = (id: string) => {
    const curated = findCase(id);
    if (curated) return curated.title;
    if (id.startsWith("C-")) {
      const entry = data.queue.find((q) => "C-" + q.number === id);
      if (entry)
        return (
          methods[entry.draft.proof.method as keyof typeof methods][0] +
          " · " +
          entry.draft.location
        );
    }
    if (id.startsWith("D-")) {
      const entry = data.comments.find((c) => "D-" + c.number === id);
      if (entry)
        return (
          (commentKinds[entry.comment.kind] || "Comment") +
          " · " +
          (entry.comment.meta?.paperTitle || entry.comment.doi)
        );
    }
    return id;
  };
  const hrefFor = (id: string, doi?: string, issue?: number) => {
    if (id.startsWith("D-") && doi) {
      return paperLink(doi) + (issue ? "#comment-" + issue : "");
    }
    return link(id);
  };
  return (
    <div className="narrow">
      <h1>@{p.handle}</h1>
      {orcid && <p>Self-reported ORCID iD · <a href={"https://orcid.org/"+orcid}>{orcid}</a></p>}
      <h2>Published contributions</h2>
      {automatic.map(e=><article className="card" key={e.number}>
        <a href={"/records/"+e.number}>{e.comment.location}</a>
        <p>AI reviewed</p>
      </article>)}
      {p.work.map((w) => (
        <article key={w.issue} className="card">
          <h3>
            <a href={hrefFor(w.id, w.doi, w.issue)}>{titleFor(w.id)}</a>
          </h3>
          {w.role === "report"
            ? "Published report"
            : w.role === "correct"
              ? "Challenge"
              : w.role === "comment"
                ? "Paper comment"
                : "Verification"}
          <p><a href={"/records/"+w.issue}>Cite or share #{w.issue} →</a></p>
        </article>
      ))}
    </div>
  );
}
