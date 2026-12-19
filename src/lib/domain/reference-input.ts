function trimCitation(value:string) {
  let id = value.replace(/[.,;:]+$/, "");
  let balance = 0;
  for (const char of id) {
    if (char === "(") balance++;
    if (char === ")") balance--;
  }
  while (balance < 0 && id.endsWith(")")) {
    id = id.slice(0,-1);
    balance++;
  }
  return id.replace(/[.,;:]+$/, "");
}

export function referenceIds(raw:string) {
  const unique = new Map<string,string>();
  function add(id:string) {
    const key = id.toLowerCase();
    if (id && !unique.has(key)) unique.set(key,id);
  }
  const text = raw.replace(/%2f/gi,"/").replace(/%28/gi,"(").replace(/%29/gi,")");
  const pattern = /\b(10\.\d{4,9}\/[-._;()/:a-z0-9]+)|\b(?:pmid\s*[:=]?\s*|pubmed\.ncbi\.nlm\.nih\.gov\/)(\d{5,9})\b|\b(?:arxiv\s*[:=]\s*|arxiv\.org\/(?:abs|pdf|html)\/)(\d{4}\.\d{4,5})(?:v\d+)?\b|^\s*(\d{5,9})\s*$/gim;
  for (const match of text.matchAll(pattern)) {
    if (match[1]) {
      const doi = trimCitation(match[1]);
      if (!doi.endsWith("/")) add(doi);
    } else if (match[3]) add("10.48550/arXiv."+match[3]);
    else add("PMID:"+(match[2] || match[4]));
  }
  return [...unique.values()];
}
