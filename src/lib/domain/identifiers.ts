import type { UnifiedCase } from "../ledger";
import { paperIdsForWork, type CanonicalPaperId } from "./paper-id";

export type IdentifierKind = "dataset" | "registry" | "code" | "archive";

export type MentionedIdentifier = {
  type: IdentifierKind;
  registry: string;
  id: string;
  url: string;
  canonicalKey: string;
};

export type IndexedIdentifier = MentionedIdentifier & {
  also_printed_in: CanonicalPaperId[];
};

export type SharedSourceGroup = {
  canonicalKey: string;
  type: IdentifierKind;
  registry: string;
  id: string;
  url: string;
  paper_count: number;
  papers: Array<{
    paper_id: CanonicalPaperId;
    doi: string;
    title: string;
    case_ids: string[];
  }>;
};

export type SharedSourcePeer = {
  paper_id: CanonicalPaperId;
  doi: string;
  title: string;
  shared_identifiers: Array<{
    registry: string;
    id: string;
    url: string;
  }>;
  note: string;
};

export type SharedSourceIndex = {
  byPaper: Map<string, MentionedIdentifier[]>;
  byIdentifier: Map<string, SharedSourceGroup>;
  sharedGroups: SharedSourceGroup[];
};

const OWN_REPOS = new Set([
  "dnncha/pubbug",
  "dnncha/bunsen",
  "dnncha/bunsen-forensics",
  "bunsen-science/bunsen",
]);

type PatternRule = {
  type: IdentifierKind;
  registry: string;
  pattern: RegExp;
  normalize: (match: RegExpExecArray) => { id: string; url: string } | null;
};

const IDENTIFIER_RULES: readonly PatternRule[] = [
  {
    type: "registry",
    registry: "ClinicalTrials.gov",
    pattern: /\b(NCT\d{8})\b/gi,
    normalize: (m) => {
      const id = m[1]?.toUpperCase();
      if (!id) return null;
      return { id, url: `https://clinicaltrials.gov/study/${id}` };
    },
  },
  {
    type: "registry",
    registry: "ISRCTN",
    pattern: /\b(ISRCTN\d{8})\b/gi,
    normalize: (m) => {
      const id = m[1]?.toUpperCase();
      if (!id) return null;
      return { id, url: `https://www.isrctn.com/${id}` };
    },
  },
  {
    type: "dataset",
    registry: "GEO",
    pattern: /\b(GSE\d{4,7})\b/gi,
    normalize: (m) => {
      const id = m[1]?.toUpperCase();
      if (!id) return null;
      return {
        id,
        url: `https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=${id}`,
      };
    },
  },
  {
    type: "dataset",
    registry: "NCBI BioProject",
    pattern: /\b(PRJ(?:NA|EB|DB)\d{4,8})\b/gi,
    normalize: (m) => {
      const id = m[1]?.toUpperCase();
      if (!id) return null;
      return { id, url: `https://www.ncbi.nlm.nih.gov/bioproject/${id}` };
    },
  },
  {
    type: "dataset",
    registry: "NCBI SRA",
    pattern: /\b((?:SRP|SRR|ERP|ERR)\d{5,9})\b/gi,
    normalize: (m) => {
      const id = m[1]?.toUpperCase();
      if (!id) return null;
      return { id, url: `https://www.ncbi.nlm.nih.gov/sra/?term=${id}` };
    },
  },
  {
    type: "dataset",
    registry: "dbGaP",
    pattern: /\b(phs\d{6})(?:\.v\d+\.p\d+)?\b/gi,
    normalize: (m) => {
      const id = m[1]?.toLowerCase();
      if (!id) return null;
      return {
        id,
        url: `https://www.ncbi.nlm.nih.gov/projects/gap/cgi-bin/study.cgi?study_id=${id}`,
      };
    },
  },
  {
    type: "dataset",
    registry: "PRIDE",
    pattern: /\b(PXD\d{6})\b/gi,
    normalize: (m) => {
      const id = m[1]?.toUpperCase();
      if (!id) return null;
      return {
        id,
        url: `https://www.ebi.ac.uk/pride/archive/projects/${id}`,
      };
    },
  },
  {
    type: "dataset",
    registry: "EMDB",
    pattern: /\b(EMD-\d{4,6})\b/gi,
    normalize: (m) => {
      const id = m[1]?.toUpperCase();
      if (!id) return null;
      return { id, url: `https://www.ebi.ac.uk/emdb/${id}` };
    },
  },
  {
    type: "archive",
    registry: "Zenodo",
    pattern: /(?:10\.5281\/zenodo\.|zenodo\.org\/records?\/)(\d{5,10})/gi,
    normalize: (m) => {
      const num = m[1];
      if (!num) return null;
      const id = `10.5281/zenodo.${num}`;
      return { id, url: `https://doi.org/${id}` };
    },
  },
  {
    type: "archive",
    registry: "Figshare",
    pattern: /10\.6084\/m9\.figshare\.(\d{5,10})(?:\.v\d+)?/gi,
    normalize: (m) => {
      const num = m[1];
      if (!num) return null;
      const id = `10.6084/m9.figshare.${num}`;
      return { id, url: `https://doi.org/${id}` };
    },
  },
  {
    type: "archive",
    registry: "Dryad",
    pattern: /\b(10\.5061\/dryad\.[a-z0-9._-]{4,40})\b/gi,
    normalize: (m) => {
      const id = m[1]?.replace(/[.,;)]+$/, "");
      if (!id) return null;
      return { id, url: `https://doi.org/${id}` };
    },
  },
  {
    type: "archive",
    registry: "OSF",
    pattern: /\bosf\.io\/([a-z0-9]{5})\b/gi,
    normalize: (m) => {
      const code = m[1]?.toLowerCase();
      if (!code) return null;
      return { id: `osf.io/${code}`, url: `https://osf.io/${code}/` };
    },
  },
  {
    type: "code",
    registry: "GitHub",
    pattern:
      /https?:\/\/github\.com\/([A-Za-z0-9_.-]{1,39})\/([A-Za-z0-9_.-]{1,100})/gi,
    normalize: (m) => {
      const owner = m[1];
      const repo = m[2]?.replace(/\.git$/i, "").replace(/[.,;)]+$/, "");
      if (!owner || !repo) return null;
      const slug = `${owner}/${repo}`;
      if (OWN_REPOS.has(slug.toLowerCase())) return null;
      return { id: slug, url: `https://github.com/${slug}` };
    },
  },
];

export function extractMentionedIdentifiers(text: string): MentionedIdentifier[] {
  if (!text) return [];
  const seen = new Map<string, MentionedIdentifier>();
  for (const rule of IDENTIFIER_RULES) {
    const re = new RegExp(rule.pattern.source, rule.pattern.flags);
    let match = re.exec(text);
    while (match !== null) {
      const normalized = rule.normalize(match);
      if (normalized) {
        const canonicalKey = `${rule.registry.toLowerCase()}:${normalized.id.toLowerCase()}`;
        if (!seen.has(canonicalKey)) {
          seen.set(canonicalKey, {
            type: rule.type,
            registry: rule.registry,
            id: normalized.id,
            url: normalized.url,
            canonicalKey,
          });
        }
      }
      match = re.exec(text);
    }
  }
  return [...seen.values()];
}

function collectCaseIdentifierText(c: UnifiedCase): string {
  const parts: string[] = [
    c.excerpt,
    c.summary,
    c.steps,
    c.assumption,
    c.location,
    c.source,
    c.investigationPacket.evidenceUrl || "",
    c.investigationPacket.reproducerUrl || "",
  ];
  for (const artifact of c.investigationPacket.sourceArtifacts) {
    if (artifact.name) parts.push(artifact.name);
    if (artifact.url) parts.push(artifact.url);
  }
  for (const block of c.evidenceBlocks) {
    if (block.url) parts.push(block.url);
    if (block.locations) parts.push(...block.locations);
  }
  return parts.filter(Boolean).join("\n");
}

const sharedSourceIndexCache = new WeakMap<UnifiedCase[], SharedSourceIndex>();

export function buildSharedSourceIndex(cases: UnifiedCase[]): SharedSourceIndex {
  const cached = sharedSourceIndexCache.get(cases);
  if (cached) return cached;
  const byPaper = new Map<string, Map<string, MentionedIdentifier>>();
  const byIdentifier = new Map<
    string,
    {
      meta: MentionedIdentifier;
      papers: Map<
        string,
        {
          paper_id: CanonicalPaperId;
          doi: string;
          title: string;
          case_ids: Set<string>;
        }
      >;
    }
  >();

  for (const c of cases) {
    const paperIds = paperIdsForWork({
      doi: c.doi,
      pmid: c.pmid,
      pmcid: c.pmcid,
    });
    const primaryPaperId = paperIds[0];
    if (!primaryPaperId) continue;

    const extracted = extractMentionedIdentifiers(collectCaseIdentifierText(c));
    if (extracted.length === 0) continue;

    const paperKey = c.doi.toLowerCase() || primaryPaperId;
    let paperMap = byPaper.get(paperKey);
    if (!paperMap) {
      paperMap = new Map();
      byPaper.set(paperKey, paperMap);
    }

    for (const ident of extracted) {
      paperMap.set(ident.canonicalKey, ident);
      let group = byIdentifier.get(ident.canonicalKey);
      if (!group) {
        group = { meta: ident, papers: new Map() };
        byIdentifier.set(ident.canonicalKey, group);
      }
      let paperEntry = group.papers.get(paperKey);
      if (!paperEntry) {
        paperEntry = {
          paper_id: primaryPaperId,
          doi: c.doi,
          title: c.paperTitle,
          case_ids: new Set(),
        };
        group.papers.set(paperKey, paperEntry);
      }
      paperEntry.case_ids.add(c.caseId);
    }
  }

  const finalByPaper = new Map<string, MentionedIdentifier[]>();
  for (const [key, map] of byPaper.entries()) {
    finalByPaper.set(key, [...map.values()]);
  }

  const finalByIdentifier = new Map<string, SharedSourceGroup>();
  for (const [key, group] of byIdentifier.entries()) {
    const papers = [...group.papers.values()].map((p) => ({
      paper_id: p.paper_id,
      doi: p.doi,
      title: p.title,
      case_ids: [...p.case_ids],
    }));
    finalByIdentifier.set(key, {
      canonicalKey: key,
      type: group.meta.type,
      registry: group.meta.registry,
      id: group.meta.id,
      url: group.meta.url,
      paper_count: papers.length,
      papers,
    });
  }

  const sharedGroups = [...finalByIdentifier.values()]
    .filter((g) => g.paper_count >= 2)
    .toSorted((a, b) => b.paper_count - a.paper_count || a.id.localeCompare(b.id));

  const result: SharedSourceIndex = {
    byPaper: finalByPaper,
    byIdentifier: finalByIdentifier,
    sharedGroups,
  };
  sharedSourceIndexCache.set(cases, result);
  return result;
}

export function identifiersForPaper(
  paperKey: string,
  ownPaperIds: CanonicalPaperId[],
  index: SharedSourceIndex,
  extraText?: string,
): {
  identifiers: IndexedIdentifier[];
  sharesSourceWith: SharedSourcePeer[];
} {
  const merged = new Map<string, MentionedIdentifier>();
  for (const item of index.byPaper.get(paperKey.toLowerCase()) || []) {
    merged.set(item.canonicalKey, item);
  }
  if (extraText) {
    for (const item of extractMentionedIdentifiers(extraText)) {
      if (!merged.has(item.canonicalKey)) {
        merged.set(item.canonicalKey, item);
      }
    }
  }

  const ownSet = new Set(ownPaperIds);
  const peerMap = new Map<
    string,
    {
      paper_id: CanonicalPaperId;
      doi: string;
      title: string;
      shared_identifiers: Array<{ registry: string; id: string; url: string }>;
    }
  >();

  const identifiers: IndexedIdentifier[] = [];
  for (const item of merged.values()) {
    const group = index.byIdentifier.get(item.canonicalKey);
    const otherIds: CanonicalPaperId[] = [];
    if (group) {
      for (const peer of group.papers) {
        if (ownSet.has(peer.paper_id) || peer.doi.toLowerCase() === paperKey.toLowerCase()) {
          continue;
        }
        if (!otherIds.includes(peer.paper_id)) {
          otherIds.push(peer.paper_id);
        }
        let existingPeer = peerMap.get(peer.paper_id);
        if (!existingPeer) {
          existingPeer = {
            paper_id: peer.paper_id,
            doi: peer.doi,
            title: peer.title,
            shared_identifiers: [],
          };
          peerMap.set(peer.paper_id, existingPeer);
        }
        if (
          !existingPeer.shared_identifiers.some(
            (s) => s.registry === item.registry && s.id === item.id,
          )
        ) {
          existingPeer.shared_identifiers.push({
            registry: item.registry,
            id: item.id,
            url: item.url,
          });
        }
      }
    }
    identifiers.push({
      ...item,
      also_printed_in: otherIds,
    });
  }

  const sharesSourceWith: SharedSourcePeer[] = [...peerMap.values()].map((p) => ({
    paper_id: p.paper_id,
    doi: p.doi,
    title: p.title,
    shared_identifiers: p.shared_identifiers,
    note: "Papers drawing on the same dataset, cohort, or codebase are not independent evidence.",
  }));

  return { identifiers, sharesSourceWith };
}
