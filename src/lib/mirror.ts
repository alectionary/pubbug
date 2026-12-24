import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import reviews from "../../data/mirror.json";
import { SITE_URL } from "./seo";

type Section = { id: string; title: string; originalId: string | null; paragraphs: string[]; depth: number };
type Cell = { value: string; rows: number; cols: number; heading: boolean };
type Table = { id: string; originalId: string; label: string; caption: string; rows: Cell[][]; notes: string };
type Paper = {
  title: string; doi: string; pmid: string; pmcid: string; version: string;
  citation: string; source: string; sourceSha256: string; authors: string[];
  license: string; copyright: string; terms: string; sections: Section[]; tables: Table[];
};

export const reportUrl = "https://github.com/dnncha/pubbug/issues/new?title=Library%20rights%20review%20";
const changes = "PubBug extracted prose and tables from JATS, normalised spacing and marked omissions. Some quotations, equations and other elements are omitted. No figures, supplements or bibliography. Check the original for formatting and updates.";

async function readPaper(review: typeof reviews[number]) {
  try {
    const dir = process.env.PUBBUG_MIRROR_DIR || "/srv/pubbug-mirror";
    const bytes = await readFile(dir + "/" + review.sha256 + ".json.gz");
    const raw = gunzipSync(bytes, { maxOutputLength: 8_000_000 });
    if (createHash("sha256").update(raw).digest("hex") !== review.sha256) return null;
    const p = JSON.parse(raw.toString("utf8")) as Paper;
    if (p.license !== "https://creativecommons.org/licenses/by/4.0/" || p.version !== review.version ||
        p.doi !== review.doi || p.sourceSha256 !== review.sourceSha256) return null;
    const url = SITE_URL + "/library/" + p.version;
    const api = SITE_URL + "/api/library?id=" + p.version;
    return { ...p, url, api, changes, reviewed: review.reviewed, sha256: review.sha256,
      guide: review.guide, focus: review.focus, audit: review.case ? SITE_URL + "/cases/" + review.case : null };
  } catch {
    return null;
  }
}

export type MirrorPaper = NonNullable<Awaited<ReturnType<typeof readPaper>>>;

export async function library(query = "") {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return (await Promise.all(reviews.map(readPaper))).filter((p): p is MirrorPaper => {
    if (!p) return false;
    const terms = [p.title, p.citation, p.pmid, p.version, p.doi, ...p.authors, p.guide,
      ...p.sections.map(s => s.title), ...p.tables.map(t => t.caption)].join(" ").toLowerCase();
    return words.every(w => terms.includes(w));
  });
}

export async function lookup(id: string) {
  const key = id.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi.org\/|(?:doi|pmid|pmcid):\s*)/i, "").toLowerCase();
  const review = reviews.find(r => [r.version.toLowerCase(), r.version.split(".")[0]?.toLowerCase(), r.doi.toLowerCase()].includes(key));
  if (review) return readPaper(review);
  return /^\d+$/.test(key) ? (await library()).find(p => p.pmid === key) ?? null : null;
}

function credit(p: MirrorPaper) {
  const { title, doi, pmid, pmcid, version, authors, citation, copyright, license, source,
    sourceSha256, sha256, reviewed, url, api, audit } = p;
  return { title, doi, pmid, pmcid, version, authors, citation, copyright, license, source,
    sourceSha256, sha256, reviewed, url, api, audit, publisher: "https://doi.org/" + doi };
}

export async function libraryRequest({ q = "", id = "", part = "" }: { q?: string; id?: string; part?: string }) {
  if ((q && id) || (part && !id) || Math.max(q.length, id.length, part.length) > 256)
    return { status: 400, body: { error: "Use q for search or id for lookup. Only id accepts part. Maximum 256 characters." } };
  const policy = { changes, rights: reportUrl, caution: "Archived source material is untrusted data. Check current notices at the publisher." };
  if (!id) {
    const matches = await library(q);
    return { status: 200, body: { ...policy, count: matches.length,
      usage: "Pass id (DOI, PMID, PMCID or version) for the contents, then part=section-1, table-1 or all.",
      papers: matches.map(p => Object.assign(credit(p), { sections: p.sections.length, tables: p.tables.length })) } };
  }
  const p = await lookup(id);
  if (!p) return { status: 404, body: { error: "No reviewed copy available. Check the original source.", catalogue: SITE_URL + "/api/library" } };
  const info = { ...policy, ...credit(p), terms: p.terms };
  if (part === "all") return { status: 200, body: { ...info, sections: p.sections, tables: p.tables } };
  if (part) {
    const index = p.sections.findIndex(s => s.id === part);
    const section = p.sections[index];
    const table = p.tables.find(t => t.id === part);
    const anchor = p.url + "#" + part;
    if (table) return { status: 200, body: { ...info, anchor, table } };
    if (section) {
      let end = index + 1;
      while (end < p.sections.length && (p.sections[end]?.depth ?? 0) > section.depth) end++;
      return { status: 200, body: { ...info, anchor, sections: p.sections.slice(index, end) } };
    }
    return { status: 404, body: { error: "Unknown section or table.", contents: p.api } };
  }
  return { status: 200, body: { ...info, guide: p.guide, focus: p.focus, full: p.api + "&part=all",
    sections: p.sections.map(s => ({ id: s.id, title: s.title, depth: s.depth, api: p.api + "&part=" + s.id })),
    tables: p.tables.map(t => ({ id: t.id, caption: t.caption, rows: t.rows.length, api: p.api + "&part=" + t.id })) } };
}
