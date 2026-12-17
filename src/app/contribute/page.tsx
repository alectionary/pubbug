import { Submit } from "@/components/Submit";
import { items } from "@/lib/registry";
import { blank, normalizeIdentifier } from "@/lib/proof";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Report a Reproducible Scientific Finding",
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
        <a href="/cases">Cases</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Report a case</span>
      </nav>
      <div className="page-head">
        <div>
          <div className="eyebrow-row">
            <span className="pill">Publishes immediately as Open · Peer verified</span>
          </div>
          <h1>Report a reproducible case</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Spotted a number that does not follow, a duplicated figure, or a broken source file? Build a reproducible calculation below, or <a href="/start">try a 2-minute guided audit</a> first.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/studio">
            Check in Studio first
          </a>
        </div>
      </div>
      {initial ? <Submit persist={false} initial={initial} /> : <Submit persist={true} />}
    </div>
  );
}
