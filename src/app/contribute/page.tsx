import { paperLink } from "@/lib/community";
import { Submit } from "@/components/Submit";
import { items } from "@/lib/registry";
import { blank, normalizeIdentifier } from "@/lib/proof";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Report a reproducible scientific finding",
  description:
    "Submit a source-linked statistical calculation, GRIM check, p-value replay, or post-publication comment for independent peer verification on PubBug.",
  path: "/contribute",
});

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ example?: string; doi?: string }>;
}) {
  const { example, doi } = await searchParams;
  const match = items.find((i) => i.id === example);
  const initial = match
    ? {
        doi: match.doi,
        location: match.location,
        assumption: match.assumption,
        agent: "",
        excerpt: match.excerpt,
        proof: match.proof,
      }
    : doi
      ? {
          ...blank,
          proof: { method: "percent" as const, inputs: [NaN, NaN], reported: "", operator: "=" as const },
          doi: normalizeIdentifier(doi),
        }
      : undefined;
  return (
    <div className="narrow">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Report a bug", path: "/contribute" },
        ])}
      />
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        {initial?.doi ? <a href={paperLink(initial.doi)}>Paper record</a> : <a href="/">Papers</a>}
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Report a calculation</span>
      </nav>
      <div className="page-head">
        <div>
          <h1>Report a calculation</h1>
          <p className="page-lead">Give another reader enough information to repeat your calculation. Your report becomes public when you submit it. Other readers can then verify or challenge it.</p>
          <p>Have a sentence from the paper? <a href="/validate?mode=text">Paste it to fill in the numbers</a>. For a figure or spreadsheet, <a href="/lab">inspect the source file</a>.</p>
        </div>
      </div>
      {initial ? <Submit persist={false} initial={initial} /> : <Submit persist={true} />}
    </div>
  );
}
