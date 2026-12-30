export function paperAliases(keys, primary) {
  const aliases = new Map();
  let doi = primary;
  for (const id of keys) {
    if (typeof id !== "string" || !id) continue;
    const key = id.toLowerCase();
    if (key.startsWith("10.")) doi = key;
    aliases.set(key,doi);
  }
  return aliases;
}

export function buildIndex(rows) {
  if (!Array.isArray(rows)) throw Error("Index unavailable");
  const index = new Map();
  for (const row of rows) {
    if (!Array.isArray(row?.keys) || typeof row.title !== "string" || typeof row.id !== "string") continue;
    const post = /^D-\d+$/.test(row.id);
    if (post && row.status !== "published") continue;
    if (!post && !/^(?:PB-\d+|C-\d+|CHK-[\w.-]+)$/.test(row.id)) continue;
    const number = post ? Number(row.id.slice(2)) : 0;
    const path = post ? "/records/" + number : "/cases/" + encodeURIComponent(row.id.replace(/^CHK-/, ""));
    const record = {
      id: row.id, number, path, title: row.title.slice(0,200),
      doi: typeof row.doi === "string" ? row.doi.toLowerCase() : "",
      paperTitle: row.paperTitle || "",
      discussion: post && row.reader === true,
      status: post ? "published" : row.status || (row.corrected ? "corrected" : "open"),
      challenged: row.challenged === true
    };
    for (const [key,doi] of paperAliases(row.keys,record.doi)) {
      if (!index.has(key)) index.set(key,[]);
      index.get(key).push(doi===record.doi ? record : {...record,doi,paperTitle:""});
    }
  }
  if (!index.size) throw Error("No records");
  return index;
}

export function matchReferences(index, ids) {
  const unique = new Map();
  const dois = new Set();
  for (const id of ids) {
    const key=id.toLowerCase();
    if (key.startsWith("10.")) dois.add(key);
    for (const row of index.get(key) || []) {
      if (row.doi.startsWith("10.")) dois.add(row.doi);
      unique.set(row.id,row);
    }
  }
  const rows = [...unique.values()];
  const rank = row => row.status === "retracted" ? 0 : row.status === "corrected" ? 1 :
    row.status === "disputed" || row.challenged ? 2 : row.number ? 4 : 3;
  const checks = rows.filter(row=>!row.discussion && !["overturned","withdrawn"].includes(row.status)).sort((a,b)=>rank(a)-rank(b));
  const posts = rows.filter(row=>row.discussion).sort((a,b)=>b.number-a.number);
  const primary = checks[0] || posts[0];
  const conflict = dois.size > 1;
  const priority = conflict || !ids.length ? 6 : primary ? rank(primary) : 5;
  const label = conflict ? "Check identifiers" : !ids.length ? "Missing ID" :
    ["Retracted","Correction","Disputed","Finding","Discussion","No match"][priority];
  return {label, priority, conflict, checks: conflict ? [] : checks, posts: conflict ? [] : posts};
}

export function reviewText(groups, source) {
  const links = new Map();
  for (const group of groups) {
    for (const row of [...group.checks,...group.posts]) {
      const key = row.doi + "|" + row.id;
      if (links.has(key)) continue;
      const label = row.status === "retracted" ? "Retracted" : row.status === "corrected" ? "Correction" :
        row.challenged || row.status === "disputed" ? "Disputed" : row.discussion ? "Discussion" : "Finding";
      const paper = (row.paperTitle || row.doi || "").replace(/^retracted:\s*/i,"");
      const finding = row.title.replace(/^(?:retracted|correction|corrected|finding) · /i,"").replace(/^retracted:\s*/i,"");
      const note = label === "Retracted" ? "Revisit conclusions that rely on this paper." :
        label === "Correction" ? "Check the corrected version before quoting this result." :
        finding !== paper && paper ? finding : "";
      const lines = [label + " — " + (paper || row.title), note, "https://pubbug.org" + row.path];
      links.set(key, lines.filter(Boolean).join("\n"));
    }
  }
  if (!links.size) return "";
  return [
    "PubBug reference review · " + source,
    ...links.values(),
    "Only public matches are listed. Some checks use AI. Read the evidence and the publisher’s latest version before citing. An unlisted paper may never have been checked."
  ].join("\n\n");
}
