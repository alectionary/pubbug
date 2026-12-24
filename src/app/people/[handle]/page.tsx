import { ReadingList } from "@/components/ReadingList";
import { creditedChallenge } from "@/lib/domain/disputes";
import { caseParticipation } from "@/lib/review-scope";
import { caseReading } from "@/lib/domain/case-reading";
import { unifiedCases } from "@/lib/ledger";
import { cache } from "react";
import { link, paperLink, commentKinds } from "@/lib/community";
import { community } from "@/lib/store";
import { findCase } from "@/lib/registry";
import { methods } from "@/lib/proof";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  profilePageJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

const loadCommunity = cache(() => community().catch(() => null));

function hrefFor(id: string, doi?: string, issue?: number) {
  if (id.startsWith("D-") && doi) {
    return paperLink(doi) + (issue ? "#comment-" + issue : "");
  }
  return link(id);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const clean = handle.toLowerCase();
  const data = await loadCommunity();
  const automatic =
    data?.comments.filter(
      (e) => e.handle === clean && e.reviewLabel === "AI reviewed",
    ) ?? [];
  const p =
    data?.people.find((u) => u.handle === clean) ??
    (automatic.length ? { handle: clean, work: [] } : null);
  const total = (p?.work.length ?? 0) + automatic.length;
  return buildMetadata({
    title: `@${p?.handle ?? clean} · Contributor Profile`,
    description: total
      ? `Published post-publication peer reviews, reproducible calculations, and verifications by @${p?.handle ?? clean} (${total} contribution${total === 1 ? "" : "s"}) on PubBug.`
      : `Contributor profile for @${clean} on PubBug.`,
    path: "/people/" + (p?.handle ?? clean),
    ogType: "profile",
    ...(!p ? { robots: { index: false, follow: true } } : {}),
  });
}

export default async function Page({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const data = await loadCommunity();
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
  const cases = unifiedCases(data);
  const used = cases.flatMap(c=>{
    if (!c.answer) return [];
    const challenge = creditedChallenge(c,caseParticipation(c,data).assessments);
    return challenge && !challenge.anonymous && challenge.handle === p.handle ? [{c,challenge}] : [];
  });
  const findings = cases.filter(c => c.handle === p.handle);
  const orcid = data.profiles.find(row => row.handle === p.handle)?.orcid;
  const titleFor = (id: string) => {
    const current = cases.find(c=>[c.slug,c.caseId,c.pbId].includes(id));
    if (current) return caseReading(current).title;
    const curated = findCase(id);
    if (curated) return curated.title;
    if (id.startsWith("C-")) {
      const entry = data.queue.find((q) => "C-" + q.number === id);
      if (entry)
        return (
          methods[entry.draft.proof.method][0] +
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
  return (
    <div className="narrow reader-history">
      <JsonLd
        data={[
          profilePageJsonLd({
            handle: p.handle,
            ...(orcid ? { orcid } : {}),
            contributionCount: p.work.length + automatic.length,
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Community", path: "/community" },
            { name: "@" + p.handle, path: "/people/" + p.handle },
          ]),
        ]}
      />
      <h1>@{p.handle}</h1>
      {orcid && <p>Self-reported ORCID iD · <a href={"https://orcid.org/"+orcid}>{orcid}</a></p>}
      {(findings.length > 0 || used.length > 0) && <nav className="reading-jumps" aria-label="Contributor sections">
        {findings.length > 0 && <a href="#findings">Findings ({findings.length})</a>}
        {used.length > 0 && <a href="#changes">Revisions ({used.length})</a>}
        <a href="#contributions">Contributions ({p.work.length + automatic.length})</a>
      </nav>}
      {findings.length > 0 && <section>
        <h2 id="findings">Findings</h2>
        <ReadingList label="findings" terms={findings.map(c => [c.title,c.location,c.status,c.doi,c.caseId,c.journal].join(" "))}>
        {findings.map(c => <article className="card" key={c.caseId}>
          <h3><a href={c.canonicalPath}>{c.title}</a></h3>
          <p>{c.location} · {c.status} · Reproduction reports {c.reproductions} · Challenges {c.challenges}</p>
          <a href={"/api/v1/cases/" + c.caseId + "/packet"}>Evidence and reviews</a>
        </article>)}
        </ReadingList>
      </section>}
      {used.length>0 && <section>
        <h2 id="changes">Where this contributor changed the explanation</h2>
        {used.map(({c,challenge})=><article className="card" key={c.caseId}>
          <h3><a href={c.canonicalPath+"#answer"}>{caseReading(c).title}</a></h3>
          <p>{c.answer?.answer}</p>
          <a href={"/records/"+challenge.number}>Challenge #{challenge.number}</a>{challenge.agentMeta && " · Agent account"}
        </article>)}
      </section>}
      <h2 id="contributions">Published contributions</h2>
      <p>{p.work.filter(w => w.role === "verify").length} verifications · {p.work.filter(w => w.role === "correct").length} challenges · {p.work.filter(w => w.role === "report").length} reports</p>
      <ReadingList label="AI reviews" terms={automatic.map(e => [e.comment.location,e.comment.doi,e.number].join(" "))}>
      {automatic.map(e=><article className="card" key={e.number}>
        <a href={"/records/"+e.number}>{e.comment.location}</a>
        <p>AI reviewed</p>
      </article>)}
      </ReadingList>
      <ReadingList label="contributions" terms={p.work.map(w => [titleFor(w.id),w.doi,w.id,w.issue,({report:"report",correct:"challenge",comment:"comment",verify:"verification"})[w.role]].join(" "))}>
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
          <p><a href={"/records/"+w.issue}>Cite or share #{w.issue}</a> · <a href={"/records/"+w.issue+"/citation"}>Download RIS</a></p>
        </article>
      ))}
      </ReadingList>
    </div>
  );
}
