import { Submit } from "@/components/Submit";
import { items } from "@/lib/registry";
import { blank, normalizeIdentifier } from "@/lib/proof";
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
      <h1>Report a reproducible finding</h1>
      <p>
        Submit a source-linked calculation below,{" "}
        <a href="/audit">scan a paper automatically</a>, or open any{" "}
        <a href="/paper/10.1055/a-2870-7457">paper dossier</a> to post a figure,
        methodology, data/code comment or author response.
      </p>
      <Submit persist={!initial} initial={initial} />
    </div>
  );
}
