import type { JsonLdNode } from "@/lib/seo";

export function serializeJsonLd(data: JsonLdNode | readonly JsonLdNode[]): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function JsonLd({
  data,
}: {
  data: JsonLdNode | readonly JsonLdNode[];
}) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
