const filler = new Set(["a", "an", "the", "of", "for", "and", "in", "on", "with", "to", "by", "from", "at", "is", "was", "did", "does", "about", "paper", "papers", "find", "me", "show"]);
const variants = [
  ["randomized", "randomised"], ["randomization", "randomisation"],
  ["tumor", "tumour"], ["tumors", "tumours"], ["behavior", "behaviour"],
  ["pediatric", "paediatric"], ["anemia", "anaemia"], ["cancer", "cancers"],
  ["covid19", "covid 19"], ["rnaseq", "rna seq"], ["chipseq", "chip seq"],
  ["rct", "randomized controlled trial", "randomised controlled trial"],
  ["mri", "magnetic resonance imaging"], ["bmi", "body mass index"],
  ["copd", "chronic obstructive pulmonary disease"], ["mirna", "microrna"],
];

const ASCII_ONLY = /^[ -~]*$/;
const variantMap = new Map<string, string[]>();
for (const words of variants) {
  for (const word of words) {
    if (!variantMap.has(word)) {
      variantMap.set(word, [word, ...words.filter(w => w !== word)]);
    }
  }
}

export function normalizeWords(text: string) {
  if (!text) return "";
  if (ASCII_ONLY.test(text)) {
    return text.toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }
  return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function searchTerms(query: string) {
  const tokens = normalizeWords(query.replace(/\bet\s+al\b\.?/gi, "")).split(" ").filter(Boolean);
  return [...new Set(tokens.filter(t => !filler.has(t)))];
}

export function alternatives(term: string) {
  return variantMap.get(term) ?? [term];
}

export function canCorrect(term: string) {
  return /^[a-z]{5,32}$/.test(term);
}

export function oneEdit(a: string, b: string): boolean {
  if (a.length > b.length) return oneEdit(b, a);
  if (b.length - a.length > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

type Searchable = { title: string; journal: string; year: number };
type Fields = { citation?: string; evidence?: string; keys?: string[] };

const field = (value: string) => " " + normalizeWords(value) + " ";

export function paperIndex<T extends Searchable>(rows: T[], describe: (row: T) => Fields) {
  const build = buildPaperIndex(rows,describe);
  let result = build.next();
  while (!result.done) result=build.next();
  return result.value;
}

function hasSortedId(ids: number[], target: number) {
  let lo = 0;
  let hi = ids.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const v = ids[mid];
    if (v === undefined) return false;
    if (v === target) return true;
    if (v < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

export function* buildPaperIndex<T extends Searchable>(rows: T[], describe: (row: T) => Fields) {
  const vocabulary = new Set<string>();
  const prefixes = new Map<string, number[]>();
  const keyMap = new Map<string, T[]>();
  const entries: {row:T;title:string;meta:string;evidence:string}[] = [];
  for (const [id,row] of rows.entries()) {
    if (id && id%48===0) yield;
    const { citation, evidence, keys } = describe(row);
    const title = field(row.title);
    const meta = field([citation, row.journal, row.year || ""].join(" "));
    for (const word of (title + meta).split(" ")) if (canCorrect(word)) vocabulary.add(word);
    const details = evidence ? field(evidence) : "";
    for (const word of (title + meta + details).split(" ")) {
      if (!word) continue;
      const key = word.slice(0, 3);
      let ids = prefixes.get(key);
      if (!ids) {
        ids = [];
        prefixes.set(key, ids);
      }
      if (ids[ids.length - 1] !== id) ids.push(id);
    }
    if (keys) {
      for (const k of keys) {
        let list = keyMap.get(k);
        if (!list) {
          list = [];
          keyMap.set(k, list);
        }
        if (list[list.length - 1] !== row) list.push(row);
      }
    }
    entries.push({ row, title, meta, evidence: details });
  }

  const buckets = new Map<number, string[]>();
  for (const word of vocabulary) {
    const words = buckets.get(word.length) ?? [];
    words.push(word);
    buckets.set(word.length, words);
  }
  return (query: string) => {
    const raw = query.trim().toLowerCase();
    const exactKey = keyMap.get(raw);
    if (exactKey) return { rows: exactKey.slice(), corrections: [] };
    const terms = searchTerms(raw);
    const phrase = field(raw);
    if (!terms.length || /^(?:pb-|bsn-|pmid:|pmc\d|10\.\d+\/)/i.test(raw)) {
      return { rows: phrase.length > 2 ? entries.filter(e => e.title === phrase).map(e => e.row) : [], corrections: [] };
    }
    const groups = terms.map(term => alternatives(term));
    function rank() {
      const hits = [];
      const groupLists: { lists: number[][]; total: number }[] = [];
      for (const group of groups) {
        const lists: number[][] = [];
        let total = 0;
        for (const word of group) {
          const sp = word.indexOf(" ");
          const key = (sp < 0 ? word : word.slice(0, sp)).slice(0, 3);
          const ids = prefixes.get(key);
          if (ids && ids.length) {
            lists.push(ids);
            total += ids.length;
          }
        }
        if (!total) return [];
        groupLists.push({ lists, total });
      }
      groupLists.sort((a, b) => a.total - b.total);
      const first = groupLists[0];
      if (!first) return [];
      let candidates = first.lists.length === 1 ? (first.lists[0] ?? []) : [...new Set(first.lists.flat())];
      for (const { lists } of groupLists.slice(1)) {
        candidates = candidates.filter(id => lists.some(ids => hasSortedId(ids, id)));
        if (!candidates.length) return [];
      }
      const patterns = groups.map(group => group.map((word, i) => ({
        whole: " " + word + " ",
        prefix: word.length >= 3 && !/\d/.test(word) ? " " + word : "",
        boost: i === 0 ? 1 : 0.8,
      })));
      for (const id of candidates) {
        const entry = entries[id];
        if (!entry) continue;
        const { title, meta, evidence } = entry;
        let score = 0;
        let matched = true;
        for (const words of patterns) {
          let best = 0;
          for (const { whole, prefix, boost } of words) {
            const weight = title.includes(whole) ? 12 : meta.includes(whole) ? 10 :
              prefix && title.includes(prefix) ? 8 :
              prefix && meta.includes(prefix) ? 6 :
              evidence.includes(whole) ? 4 : prefix && evidence.includes(prefix) ? 2 : 0;
            best = Math.max(best, weight * boost);
          }
          if (!best) {
            matched = false;
            break;
          }
          score += best;
        }
        if (matched) {
          score += title === phrase ? 1000 : title.startsWith(phrase) ? 40 : title.includes(phrase) ? 20 : 0;
          hits.push({ row: entry.row, score });
        }
      }
      return hits.toSorted((a,b) => b.score - a.score).map(hit => hit.row);
    }
    const literal = rank();
    if (literal.length || terms.length > 12) return { rows: literal, corrections: [] };
    for (const [i, term] of terms.entries()) {
      if (!canCorrect(term) || vocabulary.has(term)) continue;
      const nearby = [];
      for (let length = term.length - 1; length <= term.length + 1; length++) {
        for (const word of buckets.get(length) ?? []) if (oneEdit(term, word)) nearby.push(word);
      }
      if (nearby.length) groups[i] = nearby;
    }
    const corrections = groups.flatMap((group, i) => group[0] !== terms[i] ? group : []);
    const recovered = corrections.length ? rank() : [];
    return { rows: recovered, corrections: recovered.length ? corrections : [] };
  };
}
