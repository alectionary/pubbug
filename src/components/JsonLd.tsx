import { serializeJsonLd, type JsonLdNode } from "@/lib/seo";

function isNodeArray(
  value: JsonLdNode | readonly JsonLdNode[],
): value is readonly JsonLdNode[] {
  return Array.isArray(value);
}

function stripContext(node: JsonLdNode): JsonLdNode {
  const copy: JsonLdNode = { ...node };
  delete copy["@context"];
  return copy;
}

export function JsonLd({
  data,
}: {
  data: JsonLdNode | readonly JsonLdNode[];
}) {
  const payload: JsonLdNode = isNodeArray(data)
    ? {
        "@context": "https://schema.org",
        "@graph": data.map(stripContext),
      }
    : data;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(payload) }}
    />
  );
}
