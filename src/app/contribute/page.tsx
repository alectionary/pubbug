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
          { name: "Report a finding", path: "/contribute" },
        ])}
      />
      <h1>Report a reproducible finding</h1>
      <p className="page-lead">
        New here? <a href="/start">Try a guided audit</a> or <a href="/audit">check your own paper</a>. If you already have a calculation, enter it below.
      </p>
      {initial ? <Submit persist={false} initial={initial} /> : <Submit persist={true} />}
    </div>
  );
}
