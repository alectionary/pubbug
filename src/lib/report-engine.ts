import type { reportSnapshot } from "./report-snapshot";

export type ReportSnapshot = ReturnType<typeof reportSnapshot>;

export const CENTRAL_INDEX_TOPICS = {
  numbers: "Calculations & statistics",
  images: "Images & figures",
  repeated: "Repeated data & tables",
  rng: "Random number generation",
  records: "Files & references",
  materials: "Reagents & cell lines",
  other: "Other or unspecified",
} as const;

export type CentralIndexTopicKey = keyof typeof CENTRAL_INDEX_TOPICS;

const topics = CENTRAL_INDEX_TOPICS;

export function topicOfDetail(detail: string): CentralIndexTopicKey {
  if (/RNG/.test(detail)) return "rng";
  if (/^(Image|Figure)/.test(detail)) return "images";
  if (/^(Repeated|Similar|Spreadsheet)/.test(detail)) return "repeated";
  if (/^(Calculat|Statistical)/.test(detail)) return "numbers";
  if (/^(Files|Data deposits|Retracted)/.test(detail)) return "records";
  if (/^(Reagent|Cell line)/.test(detail)) return "materials";
  return "other";
}

export function foldSearchText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function prepare(p: ReportSnapshot["papers"][number]) {
  const { id, title, journal, year, authors, pmid, pmcid, recheck } = p;
  const sourceNames = new Set(p.links.map((l) => l.source));
  const sources = sourceNames.size;
  const links = p.links.map((l) => {
    const topic = topicOfDetail(l.detail);
    return {
      ...l,
      topic,
      text: foldSearchText([l.source, l.detail, l.url, topics[topic]].join(" ")),
    };
  });
  const heading = foldSearchText(title);
  const journalFolded = foldSearchText(journal);
  const text = foldSearchText(
    [
      title,
      authors,
      journal,
      year || "",
      p.doi,
      pmid,
      pmcid,
      recheck?.title,
    ].join(" "),
  );
  const era = !year
    ? "unknown"
    : year >= 2020
      ? "recent"
      : year >= 2010
        ? "decade"
        : "earlier";
  return {
    id,
    era,
    title,
    journal,
    journalFolded,
    year,
    authors: authors || "",
    pmid,
    pmcid,
    recheck,
    sources,
    sourceNames,
    links,
    text,
    heading,
    doi: p.doi,
  };
}

const ranges = {
  recent: "2020 onwards",
  decade: "2010–2019",
  earlier: "Before 2010",
  unknown: "Year unavailable",
};
const sorts = {
  best: "Best match",
  newest: "Newest papers",
  oldest: "Oldest papers",
  sources: "Most sources",
  title: "Title A–Z",
};
const DEFAULT_PAGE_SIZE = 15;
const MAX_PAGE_SIZE = 100;
export type ReportParams = Record<string, string | string[] | undefined>;
const single = (value: ReportParams[string]) =>
  typeof value === "string" ? value.trim() : "";

function parseQuery(raw: string) {
  let q = raw.toLowerCase();
  try {
    q = decodeURIComponent(q).toLowerCase();
  } catch {
    q = raw.toLowerCase();
  }
  q = q
    .replace(
      /^https?:\/\/(?:(?:dx\.)?doi\.org\/|pubmed\.ncbi\.nlm\.nih\.gov\/|pmc\.ncbi\.nlm\.nih\.gov\/articles\/)/,
      "",
    )
    .replace(/^(?:doi|pmid|pmcid)\s*[:=]?\s*(?=10\.|\d|pmc)/, "");
  if (/^(10\.\d{4,9}\/|pmc\d+|\d{6,})/.test(q))
    q = q.replace(/[?#].*$/, "").replace(/[.,/]+$/, "");
  const phrase = foldSearchText(q);
  return { q, phrase, words: phrase.split(" ").filter(Boolean) };
}

function parsePositiveInt(raw: string, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Math.trunc(Number(raw));
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(max, parsed);
}

export function createReportSearch(snapshot: ReportSnapshot) {
  const reportSources = snapshot.sources;
  const rows = snapshot.papers.map(prepare);
  const identifiers = new Map<string, typeof rows>();
  for (const row of rows) {
    for (const key of [row.doi, row.pmid, row.pmcid.toLowerCase()]) {
      if (!key) continue;
      const bucket = identifiers.get(key);
      if (bucket) bucket.push(row);
      else identifiers.set(key, [row]);
    }
  }
  const years = [
    ...new Set(rows.map((row) => row.year).filter(Boolean)),
  ].toSorted((a, b) => b - a);
  const periods = {
    ...ranges,
    ...Object.fromEntries(years.map((year) => ["year-" + year, String(year)])),
  };
  return function searchReports(params: ReportParams) {
    const query = single(params.q).slice(0, 300);
    const source = reportSources.find((s) => s === params.source) ?? "";
    const excludeSource =
      reportSources.find((s) => s === params.excludeSource) ?? "";
    const topic = Object.keys(topics).find((s) => s === params.topic) ?? "";
    const period = Object.keys(periods).find((s) => s === params.period) ?? "";
    const sort = Object.keys(sorts).find((s) => s === params.sort) ?? "best";
    const journal = single(params.journal).slice(0, 120);
    const journalFolded = foldSearchText(journal);
    const rechecked = params.rechecked === "1";
    const unrechecked = params.unrechecked === "1";
    const multiple = params.multiple === "1";
    const minSourcesRaw = parsePositiveInt(single(params.minSources), 0, 2, 10);
    const minSources = minSourcesRaw >= 2 ? minSourcesRaw : 0;
    const pageSize = parsePositiveInt(
      single(params.limit),
      DEFAULT_PAGE_SIZE,
      1,
      MAX_PAGE_SIZE,
    );
    const filters = {
      q: query,
      source,
      excludeSource,
      topic,
      period,
      journal,
      sort,
      rechecked,
      unrechecked,
      multiple,
      minSources,
    };
    const { q, phrase, words } = parseQuery(query);
    const counts = new Map<string, number>();
    const count = (key: string) => counts.set(key, (counts.get(key) || 0) + 1);
    const finding = /^#\d+$/.test(q);
    const identifier = /^(?:10\.\d{4,9}\/|pmc\d+$|\d{6,}$)/.test(q);
    const url = /^https?:/.test(q);
    const matches = [];
    for (const row of identifier ? (identifiers.get(q) ?? []) : rows) {
      const exact =
        !!q &&
        (row.doi === q || row.pmid === q || row.pmcid.toLowerCase() === q);
      if (!exact && identifier) continue;
      if (query && !words.length) continue;
      if (excludeSource && row.sourceNames.has(excludeSource)) continue;
      if (journalFolded && !row.journalFolded.includes(journalFolded)) continue;
      const missing =
        exact || !words.length
          ? []
          : words.filter((w) => !row.text.includes(w));
      const links =
        !finding && !url && !missing.length
          ? row.links
          : row.links.filter((l) =>
              finding
                ? l.detail.split(" · ").includes(q)
                : url
                  ? l.url.toLowerCase() === q
                  : missing.every((w) => l.text.includes(w)),
            );
      if (!links.length) continue;
      const { era } = row;
      const inPeriod =
        !period || era === period || period === "year-" + row.year;
      const inRecheck =
        (!rechecked || Boolean(row.recheck)) &&
        (!unrechecked || !row.recheck);
      const inMultiple =
        (!multiple || row.sources > 1) &&
        (!minSources || row.sources >= minSources);
      const scoped =
        !source && !topic
          ? links
          : links.filter(
              (l) =>
                (!source || l.source === source) &&
                (!topic || topic === l.topic),
            );
      if (inPeriod && inRecheck && inMultiple) {
        const link = links[0];
        if (link && links.length === 1) {
          if (!topic || link.topic === topic) count(link.source);
          if (!source || link.source === source) count(link.topic);
        } else {
          for (const s of new Set(
            links
              .filter((l) => !topic || l.topic === topic)
              .map((l) => l.source),
          ))
            count(s);
          for (const t of new Set(
            links
              .filter((l) => !source || l.source === source)
              .map((l) => l.topic),
          ))
            count(t);
        }
      }
      if (!scoped.length) continue;
      if (inRecheck && inMultiple) {
        count(era);
        if (row.year) count("year-" + row.year);
      }
      if (inPeriod && inMultiple) {
        if (row.recheck) count("rechecked");
        else count("unrechecked");
      }
      if (inPeriod && inRecheck && row.sources > 1) count("multiple");
      if (!inPeriod || !inRecheck || !inMultiple) continue;
      const score = exact
        ? 5
        : !phrase
          ? 0
          : row.heading === phrase
            ? 4
            : row.heading.includes(phrase)
              ? 3
              : words.every((w) => row.heading.includes(w))
                ? 2
                : !missing.length
                  ? 1
                  : 0;
      matches.push({ row, score, scoped });
    }
    matches.sort((a, b) => {
      const x = a.row,
        y = b.row;
      if (sort === "title")
        return (
          Number(!x.title) - Number(!y.title) ||
          x.heading.localeCompare(y.heading)
        );
      if (sort === "oldest")
        return (
          (x.year || Infinity) - (y.year || Infinity) ||
          x.id.localeCompare(y.id)
        );
      if (sort === "newest") return y.year - x.year || x.id.localeCompare(y.id);
      if (sort === "sources" && x.sources !== y.sources)
        return y.sources - x.sources;
      return (
        b.score - a.score ||
        Number(!!y.recheck) - Number(!!x.recheck) ||
        y.sources - x.sources ||
        y.year - x.year
      );
    });
    const pages = Math.max(1, Math.ceil(matches.length / pageSize));
    const page = Math.max(
      1,
      Math.min(pages, Math.trunc(Number(single(params.page))) || 1),
    );
    const start = (page - 1) * pageSize;
    const items = matches
      .slice(start, start + pageSize)
      .map(({ row, scoped }) => {
        const {
          id,
          title,
          journal: itemJournal,
          year,
          authors,
          pmid,
          pmcid,
          recheck,
          sources,
          doi,
        } = row;
        const links = scoped.map((link) => ({
          url: link.url,
          source: link.source,
          detail: link.detail,
          topic: link.topic,
        }));
        return {
          id,
          href: "/paper/" + encodeURIComponent(id) + "#external-reports",
          title,
          journal: itemJournal,
          year,
          authors,
          pmid,
          pmcid,
          recheck,
          sources,
          doi,
          links,
          total: row.links.length,
        };
      });
    return {
      filters,
      items,
      page,
      pages,
      pageSize,
      start,
      total: matches.length,
      counts: Object.fromEntries(counts),
      topics,
      periods,
      sorts,
      sources: reportSources,
    };
  };
}

export type ReportResults = ReturnType<ReturnType<typeof createReportSearch>>;
