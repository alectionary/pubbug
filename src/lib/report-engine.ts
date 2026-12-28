import type { reportSnapshot } from "./report-snapshot";

export type ReportSnapshot = ReturnType<typeof reportSnapshot>;

const topics = {
  numbers: "Calculations & statistics",
  images: "Images & figures",
  repeated: "Repeated data & tables",
  rng: "Random number generation",
  records: "Files & references",
  materials: "Reagents & cell lines",
  other: "Other or unspecified",
};
function topicOf(detail: string): keyof typeof topics {
  if (/RNG/.test(detail)) return "rng";
  if (/^(Image|Figure)/.test(detail)) return "images";
  if (/^(Repeated|Similar|Spreadsheet)/.test(detail)) return "repeated";
  if (/^(Calculat|Statistical)/.test(detail)) return "numbers";
  if (/^(Files|Data deposits|Retracted)/.test(detail)) return "records";
  if (/^(Reagent|Cell line)/.test(detail)) return "materials";
  return "other";
}

function fold(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function prepare(p: ReportSnapshot["papers"][number]) {
  const { id, title, journal, year, authors, pmid, pmcid, recheck } = p;
  const sources = new Set(p.links.map((l) => l.source)).size;
  const links = p.links.map((l) => {
    const topic = topicOf(l.detail);
    return {
      ...l,
      topic,
      text: fold([l.source, l.detail, l.url, topics[topic]].join(" ")),
    };
  });
  const heading = fold(title);
  const text = fold(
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
    year,
    authors: authors || "",
    pmid,
    pmcid,
    recheck,
    sources,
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
const pageSize = 15;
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
  const phrase = fold(q);
  return { q, phrase, words: phrase.split(" ").filter(Boolean) };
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
    const topic = Object.keys(topics).find((s) => s === params.topic) ?? "";
    const period = Object.keys(periods).find((s) => s === params.period) ?? "";
    const sort = Object.keys(sorts).find((s) => s === params.sort) ?? "best";
    const rechecked = params.rechecked === "1";
    const multiple = params.multiple === "1";
    const filters = {
      q: query,
      source,
      topic,
      period,
      sort,
      rechecked,
      multiple,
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
      const inRecheck = !rechecked || row.recheck;
      const inMultiple = !multiple || row.sources > 1;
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
      if (inPeriod && inMultiple && row.recheck) count("rechecked");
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
          journal,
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
        }));
        return {
          id,
          href: "/paper/" + encodeURIComponent(id) + "#external-reports",
          title,
          journal,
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
