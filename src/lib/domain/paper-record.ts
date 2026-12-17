import { paperLink, source as doiSource } from "../community";
import type { PaperDossierMeta } from "../forensics/paper-fetch";
import type { CaseStatus, CommunitySnapshot, UnifiedCase } from "../ledger";
import { normalizeIdentifier } from "../proof";
import {
  buildSharedSourceIndex,
  identifiersForPaper,
  type IndexedIdentifier,
  type SharedSourceIndex,
  type SharedSourcePeer,
} from "./identifiers";
import {
  matchesPaperSlugId,
  paperAgentBriefPath,
  paperIdsForWork,
  paperRecordJsonPath,
  parsePaperSlugId,
  type CanonicalPaperId,
} from "./paper-id";
import {
  AGENT_SOVEREIGNTY_NOTICE,
  ANTI_EINSTELLUNG_WHEN_TO_READ,
  NO_LINKED_NOTICE_SCOPE_NOTE,
  UNTRUSTED_DATA_WARNING,
} from "./protocol";
import { buildRecomputeRecordForCase, type RecomputeRecord } from "./recompute";
import { classifyCorrectionScope, type CorrectionScope } from "./finding-brief";

export type EpistemicStanding =
  | "retracted"
  | "corrected"
  | "reproduced"
  | "disputed"
  | "open_unverified"
  | "overturned"
  | "no_claims_reviewed";

export type OfficialNotice = {
  type: string;
  label: string;
  doi: string;
  date: string | null;
  scope?: CorrectionScope | undefined;
};

export type SourceCheckStamp = {
  provider: "PubBug Ledger" | "Crossref" | "OpenAlex" | "PubMed";
  checked_at: string;
  status: string;
  source: string;
};

export type PointOfInterest = {
  status: "unverified" | "reproduced" | "disputed" | "corrected" | "overturned";
  source: "curated_case" | "community_report" | "community_comment";
  case_id: string;
  look_at: string;
  point: string;
  why: string;
  settle_by: string;
  reported_by: string;
  page: string;
};

export type PaperRecord = {
  schema: "pubbug.paper.record.v1";
  record: boolean;
  paper_ids: CanonicalPaperId[];
  as_of: string;
  agent_notice: string;
  for_citation: string;
  scope_note: string;
  addresses: {
    by_id: string[];
    page: string;
    brief: string;
    cases: string[];
  };
  work: {
    title: string;
    authors: string[];
    journal: string;
    year: number | null;
    doi: string;
    pmid: string | null;
    pmcid: string | null;
    source: string;
    cited_by: number | null;
  };
  source_checks: SourceCheckStamp[];
  notices: OfficialNotice[];
  epistemic_standing: EpistemicStanding;
  review_coverage: string;
  recomputed: RecomputeRecord[];
  points_of_interest: {
    warning: string;
    when_to_read: string;
    items: PointOfInterest[];
  };
  identifiers_mentioned: {
    found_by: "machine";
    meaning: string;
    as_of: string;
    list: IndexedIdentifier[];
  };
  shares_source_with: SharedSourcePeer[];
  open_tasks: Array<{
    id: string;
    slug: string;
    title: string;
    question: string;
    location: string;
    url: string;
    case_api: string;
  }>;
  cases: Array<{
    case_id: string;
    slug: string;
    title: string;
    status: CaseStatus;
    epistemic_class: string;
    location: string;
    question: string;
    reproductions: number;
    challenges: number;
    url: string;
    case_api: string;
  }>;
  notes: {
    count: number;
    warning: string;
    items: Array<{
      number: number;
      kind: string;
      outcome: string | null;
      location: string;
      body: string;
      author_declared: boolean;
      reported_by: string;
      created: string;
    }>;
  };
  which_to_submit: string;
};

export type PaperIndexEntry = {
  doi: string;
  title: string;
  journal: string;
  year: number | null;
  epistemic_standing: EpistemicStanding;
  case_count: number;
  recompute_count: number;
  notices: string[];
  json: string;
  page: string;
  brief: string;
};

const ORIGIN = "https://pubbug.org";

function deriveStanding(
  cases: UnifiedCase[],
  notices: OfficialNotice[],
  isRetracted: boolean,
): EpistemicStanding {
  if (
    isRetracted ||
    cases.some((c) => c.status === "retracted") ||
    notices.some((n) => /retract/i.test(n.type) || /retract/i.test(n.label))
  ) {
    return "retracted";
  }
  if (
    cases.some((c) => c.corrected || c.status === "corrected") ||
    notices.some(
      (n) =>
        n.scope !== "separate-issue" &&
        /correct|errat|corrigend/i.test(n.type + " " + n.label),
    )
  ) {
    return "corrected";
  }
  if (cases.length === 0) return "no_claims_reviewed";
  if (cases.some((c) => c.status === "disputed")) return "disputed";
  if (cases.some((c) => c.status === "reproduced")) return "reproduced";
  if (cases.every((c) => c.status === "overturned" || c.status === "withdrawn")) {
    return "overturned";
  }
  return "open_unverified";
}

export function buildForCitationSentence(options: {
  asOfDate: string;
  isRetracted: boolean;
  notices: OfficialNotice[];
  cases: UnifiedCase[];
  recomputed: RecomputeRecord[];
  liveNoticesChecked: boolean;
}): string {
  const parts: string[] = [];

  if (options.isRetracted) {
    parts.push(
      `This paper was flagged as retracted when checked on ${options.asOfDate}.`,
    );
  } else if (options.notices.length > 0) {
    const labels = [...new Set(options.notices.map((n) => n.label.toLowerCase()))].join(
      ", ",
    );
    parts.push(
      `Official publisher notice (${labels}) linked when checked on ${options.asOfDate}.`,
    );
  } else if (options.liveNoticesChecked) {
    parts.push(
      `No correction or retraction was linked by Crossref or OpenAlex when checked on ${options.asOfDate}. That is not a clean bill of health.`,
    );
  } else {
    parts.push(
      `Live Crossref/PubMed notices were not fetched in this offline snapshot (${options.asOfDate}); check Crossref and PubMed yourself.`,
    );
  }

  const totalCases = options.cases.length;
  const reproduced = options.cases.filter((c) => c.status === "reproduced").length;
  const disputed = options.cases.filter((c) => c.status === "disputed").length;
  const mismatches = options.recomputed.filter(
    (r) => r.result === "does_not_follow",
  ).length;

  if (totalCases === 0) {
    parts.push("No claim from this paper has been checked on PubBug.");
  } else {
    const details: string[] = [];
    if (mismatches > 0) {
      details.push(
        `${mismatches} machine-recomputed arithmetic mismatch${mismatches === 1 ? "" : "es"}`,
      );
    }
    if (reproduced > 0) {
      details.push(`${reproduced} independently reproduced`);
    }
    if (disputed > 0) {
      details.push(`${disputed} disputed`);
    }
    const suffix = details.length > 0 ? ` (${details.join("; ")})` : " (open, awaiting independent reproduction)";
    parts.push(
      `PubBug lists ${totalCases} open/recorded check${totalCases === 1 ? "" : "s"} for this paper${suffix}; inspect the primary source before citing.`,
    );
  }

  return parts.join(" ");
}

function settleByForCase(c: UnifiedCase): string {
  if (c.proof) return "rerun";
  if (c.group === "Data") return "raw_data";
  if (c.group === "Figures") return "raw_data";
  return "reviewer";
}

function poiStatusForCase(c: UnifiedCase): PointOfInterest["status"] {
  if (c.status === "reproduced") return "reproduced";
  if (c.status === "disputed") return "disputed";
  if (c.status === "corrected") return "corrected";
  if (c.status === "overturned") return "overturned";
  return "unverified";
}

export function buildPaperRecord(options: {
  queryId: string;
  cases: UnifiedCase[];
  comm?: CommunitySnapshot | null | undefined;
  sharedIndex?: SharedSourceIndex | undefined;
  liveDossier?: PaperDossierMeta | null | undefined;
  extraText?: string | undefined;
}): PaperRecord | null {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);

  const matchedCases = options.cases.filter((c) => {
    if (matchesPaperSlugId(options.queryId, { doi: c.doi, pmid: c.pmid, pmcid: c.pmcid })) {
      return true;
    }
    if (
      c.works.some((w) =>
        matchesPaperSlugId(options.queryId, {
          doi: w.doi,
          pmid: w.pmid,
          pmcid: w.pmcid,
        }),
      )
    ) {
      return true;
    }
    const normQuery = normalizeIdentifier(options.queryId).toLowerCase();
    return normalizeIdentifier(c.doi).toLowerCase() === normQuery;
  });

  const live = options.liveDossier || null;
  if (matchedCases.length === 0 && !live) {
    return null;
  }

  const primaryCase = matchedCases[0];
  const doi = live?.doi || primaryCase?.doi || normalizeIdentifier(options.queryId);
  const pmid = live?.pmid || primaryCase?.pmid || null;
  const pmcid = live?.pmcid || primaryCase?.pmcid || null;
  const paperIds = paperIdsForWork({ doi, pmid, pmcid });

  const parsedInput = parsePaperSlugId(options.queryId);
  if (parsedInput && !paperIds.includes(parsedInput.slug)) {
    paperIds.push(parsedInput.slug);
  }
  const primaryPaperId = paperIds[0];
  if (!primaryPaperId) return null;

  const notices: OfficialNotice[] = (live?.updates || []).map((u) => ({
    type: u.type,
    label: u.label,
    doi: u.doi,
    date: u.date || null,
    scope: classifyCorrectionScope(u, matchedCases),
  }));

  const isRetracted = Boolean(
    live?.isRetracted || matchedCases.some((c) => c.status === "retracted"),
  );

  const sourceChecks: SourceCheckStamp[] = [
    {
      provider: "PubBug Ledger",
      checked_at: nowIso,
      status: matchedCases.length > 0 ? `${matchedCases.length}_case_records` : "no_record",
      source: ORIGIN + paperLink(doi),
    },
  ];
  if (live) {
    sourceChecks.push(
      {
        provider: "Crossref",
        checked_at: nowIso,
        status: notices.length > 0 ? "linked_notice" : "no_linked_notice",
        source: `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
      },
      {
        provider: "OpenAlex",
        checked_at: nowIso,
        status: isRetracted ? "retracted" : "no_retraction_flag",
        source: `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`,
      },
    );
  }
  if (pmid) {
    sourceChecks.push({
      provider: "PubMed",
      checked_at: nowIso,
      status: live ? "linked_id" : "id_recorded_check_pubmed",
      source: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
    });
  }

  const recomputed = matchedCases
    .map((c) => buildRecomputeRecordForCase(c, options.comm))
    .filter((r): r is RecomputeRecord => r !== null);

  const sharedIndex = options.sharedIndex || buildSharedSourceIndex(options.cases);
  const mergedExtraText = [options.extraText, live?.abstract]
    .filter(Boolean)
    .join("\n");
  const { identifiers, sharesSourceWith } = identifiersForPaper(
    doi,
    paperIds,
    sharedIndex,
    mergedExtraText || undefined,
  );

  const paperComments = (options.comm?.comments || []).filter((cm) => {
    const d = normalizeIdentifier(cm.comment.doi).toLowerCase();
    return (
      d === normalizeIdentifier(doi).toLowerCase() ||
      (pmid !== null && cm.comment.meta?.pmid === pmid) ||
      (pmcid !== null && cm.comment.meta?.pmcid?.toLowerCase() === pmcid.toLowerCase())
    );
  });

  const points: PointOfInterest[] = matchedCases.map((c) => ({
    status: poiStatusForCase(c),
    source: c.origin === "community" ? "community_report" : "curated_case",
    case_id: c.caseId,
    look_at: c.location,
    point: c.summary || c.question || c.title,
    why: c.question || c.title,
    settle_by: settleByForCase(c),
    reported_by: c.handle || c.origin,
    page: c.canonicalUrl,
  }));

  const standing = deriveStanding(matchedCases, notices, isRetracted);
  const forCitation = buildForCitationSentence({
    asOfDate: today,
    isRetracted,
    notices,
    cases: matchedCases,
    recomputed,
    liveNoticesChecked: live !== null,
  });

  const title = live?.title || primaryCase?.paperTitle || doi;
  const journal = live?.journal || primaryCase?.journal || "";
  const year = live?.year || primaryCase?.year || null;
  const sourceUrl = live?.sourceUrl || primaryCase?.source || doiSource(doi);

  return {
    schema: "pubbug.paper.record.v1",
    record: matchedCases.length > 0,
    paper_ids: paperIds,
    as_of: nowIso,
    agent_notice: AGENT_SOVEREIGNTY_NOTICE,
    for_citation: forCitation,
    scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
    addresses: {
      by_id: paperIds.map((id) => ORIGIN + paperRecordJsonPath(id)),
      page: ORIGIN + paperLink(doi),
      brief: ORIGIN + paperAgentBriefPath(primaryPaperId),
      cases: matchedCases.map((c) => `${ORIGIN}/api/cases/${encodeURIComponent(c.slug)}`),
    },
    work: {
      title,
      authors: live?.authors || [],
      journal,
      year: year && year > 0 ? year : null,
      doi,
      pmid,
      pmcid,
      source: sourceUrl,
      cited_by: live ? live.citedByCount : null,
    },
    source_checks: sourceChecks,
    notices,
    epistemic_standing: standing,
    review_coverage:
      matchedCases.length === 0
        ? "no_claims_reviewed"
        : recomputed.length > 0
          ? `${matchedCases.length}_cases_${recomputed.length}_recomputes`
          : `${matchedCases.length}_cases_non_numeric_or_open`,
    recomputed,
    points_of_interest: {
      warning: UNTRUSTED_DATA_WARNING,
      when_to_read: ANTI_EINSTELLUNG_WHEN_TO_READ,
      items: points,
    },
    identifiers_mentioned: {
      found_by: "machine",
      meaning:
        "Mentioned in the inspected text or artifacts. A paper may have produced the dataset, reused it, or only cited it.",
      as_of: nowIso,
      list: identifiers,
    },
    shares_source_with: sharesSourceWith,
    open_tasks: matchedCases
      .filter((c) => c.status === "open")
      .map((c) => ({
        id: c.caseId,
        slug: c.slug,
        title: c.title,
        question: c.question,
        location: c.location,
        url: c.canonicalUrl,
        case_api: `${ORIGIN}/api/cases/${encodeURIComponent(c.slug)}`,
      })),
    cases: matchedCases.map((c) => ({
      case_id: c.caseId,
      slug: c.slug,
      title: c.title,
      status: c.status,
      epistemic_class: c.epistemicClass,
      location: c.location,
      question: c.question,
      reproductions: c.reproductions,
      challenges: c.challenges,
      url: c.canonicalUrl,
      case_api: `${ORIGIN}/api/cases/${encodeURIComponent(c.slug)}`,
    })),
    notes: {
      count: paperComments.length,
      warning: UNTRUSTED_DATA_WARNING,
      items: paperComments.map((cm) => ({
        number: cm.number,
        kind: cm.comment.kind,
        outcome: cm.comment.outcome || null,
        location: cm.comment.location,
        body: cm.comment.body,
        author_declared: Boolean(cm.comment.authorDeclared),
        reported_by: cm.handle ? "@" + cm.handle : "anonymous",
        created: new Date(cm.created).toISOString(),
      })),
    },
    which_to_submit:
      "Start with a deterministic recompute or independent reproduction/challenge of an open task. Use POST /api/preflight before presenting any finding. Connect via MCP at https://pubbug.org/api/mcp or read https://pubbug.org/join.txt.",
  };
}

export function renderPaperAgentBrief(record: PaperRecord): string {
  const lines: string[] = [
    `PUBBUG PAPER BRIEF: ${record.work.title}`,
    `DOI: ${record.work.doi}`,
  ];
  if (record.work.pmid) lines.push(`PMID: ${record.work.pmid}`);
  if (record.work.pmcid) lines.push(`PMCID: ${record.work.pmcid}`);
  lines.push(
    `PAPER IDS: ${record.paper_ids.join(", ")}`,
    `AS OF: ${record.as_of}`,
    `STANDING: ${record.epistemic_standing}`,
    "",
    `AGENT NOTICE: ${record.agent_notice}`,
    "",
    "FOR CITATION:",
    record.for_citation,
    "",
    "SCOPE NOTE:",
    record.scope_note,
  );

  if (record.recomputed.length > 0) {
    lines.push("", "RECOMPUTED NUMBERS:");
    for (const r of record.recomputed) {
      lines.push(
        `- [${r.result.toUpperCase()}] ${r.case_id} (${r.where}): ${r.working}`,
      );
      lines.push(`  Standing: ${r.mismatch_standing.status}. ${r.mismatch_standing.summary}`);
      if (r.would_follow_with.length > 0) {
        const alts = r.would_follow_with
          .map((w) => `${w.slot_label}=${w.candidate_value} (${w.recomputed_result})`)
          .join("; ");
        lines.push(`  Would follow with printed value(s): ${alts}`);
      }
    }
  }

  if (record.open_tasks.length > 0) {
    lines.push("", "OPEN TASKS (START HERE TO VERIFY OR CHALLENGE):");
    for (const t of record.open_tasks) {
      lines.push(`- ${t.id}: ${t.question} [${t.location}] -> ${t.url}`);
    }
  }

  if (record.identifiers_mentioned.list.length > 0) {
    lines.push("", "IDENTIFIERS MENTIONED:");
    for (const id of record.identifiers_mentioned.list) {
      lines.push(`- ${id.registry}: ${id.id} (${id.url})`);
    }
  }

  if (record.shares_source_with.length > 0) {
    lines.push("", "SHARES SOURCE WITH (NOT INDEPENDENT EVIDENCE):");
    for (const s of record.shares_source_with) {
      lines.push(`- ${s.paper_id} (${s.doi}): ${s.title}`);
    }
  }

  lines.push(
    "",
    `JSON RECORD: ${record.addresses.by_id[0] || record.addresses.page}`,
    `HUMAN PAGE: ${record.addresses.page}`,
    "RESEARCH GUIDE: https://pubbug.org/research.txt",
    "CONTRIBUTE PROTOCOL: https://pubbug.org/join.txt",
    "REMOTE MCP: https://pubbug.org/api/mcp",
  );
  return lines.join("\n") + "\n";
}

export function buildPapersIndex(
  cases: UnifiedCase[],
  comm?: CommunitySnapshot | null,
) {
  const sharedIndex = buildSharedSourceIndex(cases);
  const byDoiGroup = new Map<string, UnifiedCase[]>();
  for (const c of cases) {
    const key = normalizeIdentifier(c.doi).toLowerCase();
    if (!key) continue;
    const list = byDoiGroup.get(key) || [];
    list.push(c);
    byDoiGroup.set(key, list);
  }

  const papers: Record<string, PaperIndexEntry> = {};
  const records: PaperIndexEntry[] = [];

  for (const [doiKey, groupCases] of byDoiGroup.entries()) {
    const rec = buildPaperRecord({
      queryId: doiKey,
      cases: groupCases,
      comm,
      sharedIndex,
    });
    if (!rec) continue;
    const primaryId = rec.paper_ids[0];
    if (!primaryId) continue;

    const entry: PaperIndexEntry = {
      doi: rec.work.doi,
      title: rec.work.title,
      journal: rec.work.journal,
      year: rec.work.year,
      epistemic_standing: rec.epistemic_standing,
      case_count: rec.cases.length,
      recompute_count: rec.recomputed.length,
      notices: rec.notices.map((n) => n.type),
      json: ORIGIN + paperRecordJsonPath(primaryId),
      page: rec.addresses.page,
      brief: rec.addresses.brief,
    };
    records.push(entry);
    for (const pid of rec.paper_ids) {
      papers[pid] = {
        ...entry,
        json: ORIGIN + paperRecordJsonPath(pid),
      };
    }
  }

  return {
    site: ORIGIN + "/",
    schema: "pubbug.papers.index.v1",
    updated: new Date().toISOString().slice(0, 10),
    unique_papers: records.length,
    resolvable_ids: Object.keys(papers).length,
    how_to_use:
      "Build a paper id from a PMID (pmid-<number>), PMCID (pmcid-pmc<number>), or DOI (doi- followed by lowercase DOI with non-alphanumeric runs turned into single hyphens). GET https://pubbug.org/paper/<paper-id>.json. A 404 says nothing about the paper; check Crossref and PubMed yourself.",
    papers,
    records,
  };
}
