import { paperIndex } from "../src/lib/domain/paper-search.ts";

const response = await fetch("https://pubbug.org/api/home-data?part=rows");
if (!response.ok) throw Error(String(response.status));
const { rows } = await response.json();
const tests = [
  ["fabian theis scanpy", "10.1186/s13059-017-1382-0"],
  ["scnapy", "10.1186/s13059-017-1382-0"],
  ["xia vaccine 2021", "10.1016/s1473-3099(20)30831-8"],
  ["parkinsons speech", "10.1038/s41598-026-49065-2"],
  ["single cell scanpy", "10.1186/s13059-017-1382-0"],
  ["rnaseq deseq2", "10.1186/s13059-014-0550-8"],
  ["immunogenecity xia", "10.1016/s1473-3099(20)30831-8"],
  ["wind forcasting", "10.1371/journal.pone.0344971"],
  ["osteomyleitis children", "10.1097/md.0000000000051708"],
];
function original(query) {
  const tokens = query.split(" ");
  return rows.filter(row => {
    const text = [row.title,row.citations?.join(" "),row.journal,row.year,...row.identifiers,...row.caseIds,...row.questions,...row.titles,...(row.observations ?? [])].join(" ").toLowerCase();
    return tokens.every(token => text.includes(token));
  });
}
const start = performance.now();
const search = paperIndex(rows, row => ({
  citation: [...(row.authors ?? []), ...(row.citations ?? [])].join(" "),
  evidence: [...row.questions,...row.titles,...(row.observations ?? [])].join(" "),
  keys: row.caseIds.map(key => key.toLowerCase()),
}));
console.log("Rows", rows.length, "build ms", (performance.now() - start).toFixed(2));
for (const [label, find] of [["literal",original], ["ranked",query => search(query).rows]]) {
  const times = [];
  let first = 0;
  for (let i = 0; i < 20; i++) {
    for (const [query, expected] of tests) {
      const t = performance.now();
      const hits = find(query);
      times.push(performance.now() - t);
      if (i === 0) {
        const rank = hits.findIndex(row => row.id.toLowerCase() === expected) + 1;
        if (rank === 1) first++;
        console.log(label, query, rank || "miss", hits.length);
      }
    }
  }
  const sorted = times.toSorted((a,b) => a - b);
  console.log(label, "top 1", first, "/", tests.length, "p50 ms", sorted[Math.floor(times.length * .5)].toFixed(2), "p95 ms", sorted[Math.floor(times.length * .95)].toFixed(2));
}
