import { referenceIds } from "./reference-input";

export function publicSource(value: string) {
  const post = value.trim().match(/^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/(\w{1,15}|i\/web)\/status\/(\d{1,22})(?:\/(?:photo|video)\/\d+)?\/?(?:[?#][^\s]*)?$/i);
  if (post) {
    const canonical = "https://twitter.com/"+post[1]+"/status/"+post[2];
    return {
      kind:"post" as const,
      url:"https://cdn.syndication.twimg.com/tweet-result?id="+post[2]+"&lang=en&token=1",
      embed:"https://publish.twitter.com/oembed?url="+encodeURIComponent(canonical)+"&omit_script=true",
      canonical
    };
  }
  const repo = value.trim().match(/^https:\/\/github\.com\/([\w-]+)\/([\w.-]+)\/?$/i);
  if (repo?.[2] && !/^\.+$/.test(repo[2])) return { kind:"repository" as const, url:"https://api.github.com/repos/"+repo[1]+"/"+repo[2]+"/readme" };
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
  const refs = referenceIds(text.replace(/^\s*\d{5,9}\s*$/gm,""));
  const pmc = text.match(/\bPMC\d{4,10}\b/gi) || [];
  return [...new Set([...refs,...pmc].map(id=>id.toLowerCase()))];
}

export const questions = [
  "What did you reproduce?",
  "What else could explain the result?",
  "Which conclusions would change?",
  "What evidence could establish the cause?",
  "Which checks failed? Include exclusions, rounding and comparisons.",
  "Who repeated the check? Note any shared data, code or AI tools."
];

export function revisionBreakdown<T extends {revised:boolean; revisionNote?:string | undefined}>(cases:T[]) {
  const revised = cases.filter(c=>c.revised);
  const explicit = revised.filter(c=>/\bwe (?:also )?withdraw\b/i.test(c.revisionNote || ""));
  return {revised,explicit};
}
