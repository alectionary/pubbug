import { byline, commentKinds } from "../community";
import type { records } from "../challenge";
import type { UnifiedCase } from "../ledger";
import { hasEmbeddedProof, stripEmbeddedProofMarkers } from "./comment-format";
import { paperIdentifier } from "./paper-directory";
import { sourceHost } from "./discussion";

export const filters = {
  all: "All posts",
  discussion: "Discussion",
  authors: "Author replies",
  figures: "With figures",
  sources: "With sources",
  checks: "Checks & tools",
};
type Filter = keyof typeof filters;
type Row = ReturnType<typeof records>[number];

export function searchOptions(q: unknown, type: unknown) {
  const query = typeof q === "string" ? q.slice(0,240).toWellFormed().trim().replace(/\s+/gu," ").replace(/[“”]/gu,'"') : "";
  const filter = typeof type === "string" && Object.hasOwn(filters,type) ? type as Filter : "all";
  const terms = Array.from(query.toLowerCase().matchAll(/"([^"]+)"|[^"\s]+/gu), m => m[1] || m[0]);
  return {query,filter,terms};
}

export type Options = ReturnType<typeof searchOptions>;

export function searchPath({query,filter}: Options, page = 1, feed = false) {
  const params = new URLSearchParams();
  if (query) params.set("q",query);
  if (filter !== "all") params.set("type",filter);
  if (page > 1) params.set("page",String(page));
  return "/discussions/search" + (feed ? "/feed.xml" : "") + (params.size ? "?" + params : "");
}

export function discussionIndex(rows: Row[], cases: UnifiedCase[], now: number) {
  const papers = new Map(cases.map(c => [c.doi.toLowerCase(), c]));
  const replies = new Map<number, number>();
  const visible = rows.filter(r => r.entry.status === "published" && Number.isFinite(r.date) && r.date <= now);
  const byId = new Map(visible.map(r=>[r.entry.number, r]));
  for (const {entry,doi} of visible) {
    const parent = entry.comment?.replyTo;
    if (parent && byId.get(parent)?.doi.toLowerCase() === doi.toLowerCase())
      replies.set(parent, (replies.get(parent) ?? 0) + 1);
  }
  return visible.map(({entry:e,doi,date,label,target,url}) => {
    const c = e.comment;
    const match = papers.get(doi.toLowerCase());
    const meta = c?.meta || e.draft?.meta;
    const title = meta?.paperTitle || match?.paperTitle || doi || label;
    const journal = meta?.journal || match?.journal || "";
    const year = meta?.year || match?.year;
    const pmid = meta?.pmid || match?.pmid;
    const pmcid = meta?.pmcid || match?.pmcid;
    const identifiers = [doi, pmid && "PMID:" + pmid, pmcid].filter(Boolean).join(" ").toLowerCase();
    const name = byline(e.anonymous ? "" : e.handle);
    const author = Boolean(c && (c.authorDeclared || c.kind === "author-response"));
    const tool = c?.agent || e.draft?.agent || (e.finding ? e.agent : "");
    const check = Boolean(!c || c.outcome || c.positions || tool || e.agentMeta);
    const type = author ? "Author · self-declared" : c?.outcome ? label : c?.replyTo ? "Reply" :
      c ? commentKinds[c.kind] : label;
    const disclosure = e.agentMeta ? "Agent post" : tool ? "Tool disclosed" : "";
    const rawBody = c?.body || (e.finding ? e.independentCalculation : e.draft?.assumption) || label;
    const hasMath = Boolean(c?.body && hasEmbeddedProof(c.body));
    const hasFigure = Boolean(c?.attachment);
    const cleanedBody = stripEmbeddedProofMarkers(rawBody);
    const body = cleanedBody || (hasMath ? "Verified inline calculation check" : label);
    const quote = c?.excerpt || e.draft?.excerpt || (e.finding ? e.evidence : "");
    const location = c?.location || e.draft?.location || "";
    const source = sourceHost(c?.evidenceUrl) ? c?.evidenceUrl : "";
    const figureMeta = [c?.attachment?.caption, c?.attachment?.transforms].filter(Boolean).join(" ");
    const citation = match?.works.find(w => w.doi.toLowerCase() === doi.toLowerCase())?.shortCitation;
    const text = [identifiers, title, journal, year, citation, name, "#" + e.number, type, body, quote,
      location, source, figureMeta, c?.caseId, tool, e.editorial?.reason].map(value => String(value ?? "").replace(/\s+/gu," ")).join("\n").toLowerCase();
    return {number:e.number, doi, date, title, journal, year, name, type, author, disclosure,
      body, quote, location, source, hasFigure, hasMath, target, url, text, identifiers, check, replies:replies.get(e.number) || 0};
  });
}

export type Hit = ReturnType<typeof discussionIndex>[number];

export function searchPosts(index: Hit[], {query,filter,terms}: Options) {
  const id = paperIdentifier(query).toLowerCase();
  return index.filter(row => {
    if (filter === "authors" && !row.author) return false;
    if (filter === "figures" && !row.hasFigure) return false;
    if (filter === "sources" && !row.source) return false;
    if (filter === "checks" && !row.check) return false;
    if (filter === "discussion" && row.check) return false;
    if (id) return row.identifiers.split(" ").includes(id);
    return terms.every(term => term.startsWith("@") ? row.name.toLowerCase() === term : row.text.includes(term));
  });
}

export function excerpt(text: string, terms: string[], size = 270) {
  const value = text.trim().replace(/\s+/gu, " ");
  const lower = value.toLowerCase();
  const positions = terms.map(t => lower.indexOf(t)).filter(p => p >= 0);
  const start = Math.max(0, Math.min(value.length - size, positions.length ? Math.min(...positions) - 65 : 0));
  return (start ? "…" : "") + value.slice(start,start + size) + (value.length > start + size ? "…" : "");
}
