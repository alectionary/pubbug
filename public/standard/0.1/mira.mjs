import { fingerprint, read } from "./check.mjs"

export async function project(bytes) {
  const record = read(bytes)
  const prefix = "urn:sha256:" + await fingerprint(bytes) + "#"
  const ref = id => prefix + id
  const root = prefix + "_question"
  return {
    "@context": {
      mira: "http://purl.org/mira-science/mira#",
      title: "http://purl.org/dc/terms/title",
      content: "http://rdfs.org/sioc/ns#content",
    },
    "@graph": [
      { "@id": root, "@type": "mira:Question", title: record.question,
        content: [record.record, record.scope, record.omissions].join("\n") },
      ...record.sources.flatMap(s => [
        { "@id": ref("_doc-" + s.id), "@type": "mira:SourceDocument", title: s.credit, content: s.url },
        { "@id": ref(s.id), "@type": "mira:Evidence", title: s.locator,
          content: s.lineage + " (" + s.access + ")",
          "mira:sourceDocument": { "@id": ref("_doc-" + s.id) },
          "mira:supports": record.claims.filter(c => c.sources.includes(s.id)).map(c => ({ "@id": ref(c.id) })) },
      ]),
      ...record.claims.map(c => ({
        "@id": ref(c.id), "@type": "mira:Claim", title: c.statement,
        content: [c.method, ...c.assumptions, c.uncertainty, c.wouldChange].join("\n"),
        "mira:addresses": { "@id": root },
        "mira:supports": record.claims.filter(other => other.requires.includes(c.id)).map(other => ({ "@id": ref(other.id) })),
      })),
    ],
  }
}
