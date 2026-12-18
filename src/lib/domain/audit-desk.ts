export function publicSource(value: string) {
  const post = value.trim().match(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/\w+\/status\/(\d{1,22})\/?(?:\?[^\s]*)?$/i);
  if (post) return { kind:"post", url:"https://cdn.syndication.twimg.com/tweet-result?id="+post[1]+"&lang=en&token=1" };
  const repo = value.trim().match(/^https:\/\/github\.com\/([\w-]+)\/([\w.-]+)\/?$/i);
  if (repo?.[2] && !/^\.+$/.test(repo[2])) return { kind:"repository", url:"https://api.github.com/repos/"+repo[1]+"/"+repo[2]+"/readme" };
  return null;
}

export function statements(text:string) {
  const unique = new Map<string,string>();
  const clean = text.replace(/^[ \t]*(?:[-*•]|\d+[.)])[ \t]+/gm,"");
  for (const line of clean.split(/(?:\r?\n|(?<=[.!?])\s+(?=[A-Z]))+/)) {
    const claim = line.trim();
    if (claim) unique.set(claim.replace(/\s+/g," "),claim);
  }
  return [...unique.values()];
}

export function identifiers(text:string) {
  return [...new Set((text.match(/10\.\d{4,9}\/[-._;()/:a-z0-9]+|\bPMID:\s*\d{5,9}|\bPMC\d{4,10}/gi) || []).map(x=>x.replace(/[.;:]+$/,"").replace(/\s/g,"").toLowerCase()))];
}

export const questions = [
  "What did you reproduce? Cite the file, version, page or cells and include the calculation.",
  "Is this an error, a choice of method or an unresolved question? Give the strongest alternative explanation.",
  "What changes if you correct it? Which conclusions survive?",
  "What evidence explains how it happened? Leave intent open without direct evidence.",
  "Which searches failed? Record exclusions, rounding, how many comparisons you tried and the result of a control.",
  "Who checked independently? Disclose shared code, source files, AI tools, prior exposure and replies."
];

export function revisionBreakdown<T extends {revised:boolean; revisionNote?:string | undefined}>(cases:T[]) {
  const revised = cases.filter(c=>c.revised);
  const explicit = revised.filter(c=>/\bwe (?:also )?withdraw\b/i.test(c.revisionNote || ""));
  return {revised,explicit};
}
