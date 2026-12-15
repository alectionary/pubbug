import { require } from "./load-engine.mjs";
import assert from "node:assert/strict";

const { fetchOpenAlexBatch } = require("../src/lib/batch.ts");
const original = globalThis.fetch;
const requests = [];
try {
  globalThis.fetch = async url => {
    const ids = new URL(url).searchParams.get("filter").slice(5).split("|");
    requests.push(ids.length);
    if (ids[0] === "12345040") return new Response(null, { status: 503 });
    return Response.json({
      results: ids.map(id => ({
        ids: { pmid: "https://pubmed.ncbi.nlm.nih.gov/" + id + "/" },
        is_retracted: id === "12345099",
      })),
    });
  };
  const papers = await fetchOpenAlexBatch(Array.from({ length: 100 }, (_, i) => "PMID:" + (12345000 + i)));
  assert.deepEqual(requests, [40, 40, 20]);
  assert.equal(papers.get("pmid:12345000").is_retracted, false);
  assert.equal(papers.has("pmid:12345040"), false);
  assert.equal(papers.get("pmid:12345099").is_retracted, true);
} finally {
  globalThis.fetch = original;
}
