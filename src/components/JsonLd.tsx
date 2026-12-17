import { serializeJsonLd, type JsonLdNode } from "@/lib/seo";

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
