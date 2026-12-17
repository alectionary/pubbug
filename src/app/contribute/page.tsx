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
      <h1>Report a bug in a paper</h1>
      <p className="page-lead">
        Spotted a number that does not add up, a duplicated figure, or a broken source file? Submit a reproducible check below, or <a href="/start">try a 2-minute guided check</a> first.
      </p>
      {initial ? <Submit persist={false} initial={initial} /> : <Submit persist={true} />}
    </div>
  );
}
