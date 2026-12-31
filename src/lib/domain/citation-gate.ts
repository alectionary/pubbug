import { externalReports } from "../external-reports";
import type { CommunitySnapshot, UnifiedCase } from "../ledger";
import { fetchPaperDossier } from "../forensics/paper-fetch";
import { normalizeIdentifier } from "../proof";
import { buildSharedSourceIndex } from "./identifiers";
import { parsePaperSlugId } from "./paper-id";
import { buildPaperRecord, type PaperRecord } from "./paper-record";
import { AGENT_SOVEREIGNTY_NOTICE, NO_LINKED_NOTICE_SCOPE_NOTE } from "./protocol";

export type CitationRiskCategory =
  | "retracted"
  | "corrected"
  | "arithmetic_mismatch"
  | "disputed"
  | "open_check"
  | "no_pubbug_record";

export type ExternalAuditLeads = {
  count: number;
  sources: string[];
  recheck_url: string | null;
  links: Array<{ source: string; detail: string; url: string }>;
};

export type ScreenedCitation = {
  input: string;
  normalized: string;
  paper_id: string | null;
  risk: CitationRiskCategory;
  title: string | null;
  journal: string | null;
  year: number | null;
  epistemic_standing: PaperRecord["epistemic_standing"] | "unrecorded";
  for_citation: string;
  mismatch_count: number;
  case_count: number;
  notices: Array<{ type: string; label: string; date: string | null }>;
  shared_source_ids: string[];
  external_audit_leads: ExternalAuditLeads | null;
  url: string | null;
  json_url: string | null;
};

export type NonIndependentCluster = {
  registry: string;
  identifier: string;
  url: string;
  papers: Array<{ doi: string; title: string }>;
  warning: string;
};

export type CitationGateReport = {
  schema: "pubbug.citation.gate.v1";
  as_of: string;
  agent_notice: string;
  scope_note: string;
  gate_verdict:
    | "BLOCK_RETRACTED"
    | "CAUTION_FINDINGS"
    | "CLEAR_OF_KNOWN_RECORDS";
  summary: {
    total_checked: number;
    retracted: number;
    corrected: number;
    arithmetic_mismatch: number;
    disputed: number;
    open_check: number;
    no_pubbug_record: number;
    non_independent_clusters: number;
    external_audit_leads: number;
  };
  flagged: ScreenedCitation[];
  non_independent_clusters: NonIndependentCluster[];
  unrecorded: ScreenedCitation[];
  markdown_brief: string;
};

const DOI_RE = /\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g;
const PMID_RE = /\bPMID\s*[:#]?\s*(\d{5,9})\b/gi;
const PMCID_RE = /\b(PMC\d{5,9})\b/gi;
const ARXIV_RE = /\barXiv\s*[: ]?\s*(\d{4}\.\d{4,5}(?:v\d+)?)\b/gi;

export function extractCitationIdentifiers(text: string, maxItems = 100): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: string) => {
    if (out.length >= maxItems) return;
    const cleaned = raw.replace(/[.,;)\]]+$/, "").trim();
    if (!cleaned) return;
    const norm = normalizeIdentifier(cleaned);
    const key = norm.toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(norm);
  };

  for (const m of text.matchAll(DOI_RE)) push(m[0]);
  for (const m of text.matchAll(PMID_RE)) {
    if (m[1]) push(`PMID:${m[1]}`);
  }
  for (const m of text.matchAll(PMCID_RE)) {
    if (m[1]) push(m[1].toUpperCase());
  }
  for (const m of text.matchAll(ARXIV_RE)) {
    if (m[1]) push(`arXiv:${m[1]}`);
  }
  return out;
}

function lookupExternalAuditLeads(
  primaryId: string,
  fallbackId?: string,
): ExternalAuditLeads | null {
  const ext =
    externalReports(primaryId) ??
    (fallbackId && fallbackId !== primaryId ? externalReports(fallbackId) : null);
  if (!ext) return null;
  return {
    count: ext.links.length,
    sources: [...new Set(ext.links.map((l) => l.source))].toSorted(),
    recheck_url: ext.recheck?.url ?? null,
    links: ext.links.map((l) => ({
      source: l.source,
      detail: l.detail,
      url: l.url,
    })),
  };
}

function classifyCitationRisk(record: PaperRecord): CitationRiskCategory {
  if (record.epistemic_standing === "retracted") return "retracted";
  if (record.epistemic_standing === "corrected") return "corrected";
  if (record.recomputed.some((r) => r.result === "does_not_follow")) {
    return "arithmetic_mismatch";
  }
  if (record.epistemic_standing === "disputed") return "disputed";
  if (record.cases.length > 0) return "open_check";
  return "no_pubbug_record";
}

async function withDeadline<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallback: T,
): Promise<T> {
  if (timeoutMs <= 0) return fallback;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function runCitationIntegrityGate(options: {
  identifiers?: string[] | undefined;
  text?: string | undefined;
  cases: UnifiedCase[];
  comm?: CommunitySnapshot | null | undefined;
  live?: boolean | undefined;
}): Promise<CitationGateReport> {
  const nowIso = new Date().toISOString();
  const rawList: string[] = [];
  if (Array.isArray(options.identifiers)) {
    for (const item of options.identifiers) {
      const trimmed = String(item || "").trim();
      if (trimmed) rawList.push(trimmed);
    }
  }
  if (options.text) {
    rawList.push(...extractCitationIdentifiers(options.text, 100));
  }

  const deduped: Array<{ input: string; normalized: string }> = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    if (deduped.length >= 100) break;
    const parsedSlug = parsePaperSlugId(raw);
    const normalized =
      (parsedSlug?.normalizedQuery && parsedSlug.normalizedQuery.trim()) ||
      normalizeIdentifier(raw);
    const key = normalized.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push({ input: raw, normalized });
  }

  const sharedIndex = buildSharedSourceIndex(options.cases);
  const allowLive = Boolean(options.live && process.env.PUBBUG_LIVE !== "0");
  const liveLimit = 12;
  const liveConcurrency = 4;
  const liveDeadline = Date.now() + 10_000;

  const records: Array<PaperRecord | null> = deduped.map((entry) =>
    buildPaperRecord({
      queryId: entry.input,
      cases: options.cases,
      comm: options.comm,
      sharedIndex,
    }),
  );

  if (allowLive && deduped.length > 0) {
    const liveCount = Math.min(deduped.length, liveLimit);
    let nextIdx = 0;
    const workerCount = Math.min(liveConcurrency, liveCount);
    const workers = Array.from({ length: workerCount }, async () => {
      while (nextIdx < liveCount) {
        const remaining = liveDeadline - Date.now();
        if (remaining <= 0) break;
        const idx = nextIdx;
        nextIdx += 1;
        const entry = deduped[idx];
        if (!entry) continue;
        const existing = records[idx];
        const targetId = existing?.work.doi || entry.normalized;
        const liveDossier = await withDeadline(
          fetchPaperDossier(targetId, { includePubPeer: false }).catch(
            () => null,
          ),
          remaining,
          null,
        );
        if (liveDossier) {
          records[idx] = buildPaperRecord({
            queryId: targetId,
            cases: options.cases,
            comm: options.comm,
            sharedIndex,
            liveDossier,
          });
        }
      }
    });
    await Promise.all(workers);
  }

  const screened: ScreenedCitation[] = [];
  const sourceClusterMap = new Map<
    string,
    { registry: string; identifier: string; url: string; papers: Map<string, string> }
  >();

  for (let i = 0; i < deduped.length; i++) {
    const entry = deduped[i];
    if (!entry) continue;
    const rec = records[i] ?? null;

    if (!rec) {
      const externalAuditLeads = lookupExternalAuditLeads(entry.normalized);
      screened.push({
        input: entry.input,
        normalized: entry.normalized,
        paper_id: null,
        risk: "no_pubbug_record",
        title: null,
        journal: null,
        year: null,
        epistemic_standing: "unrecorded",
        for_citation: `No PubBug record exists for ${entry.normalized} as of ${nowIso.slice(0, 10)}. ${NO_LINKED_NOTICE_SCOPE_NOTE}`,
        mismatch_count: 0,
        case_count: 0,
        notices: [],
        shared_source_ids: [],
        external_audit_leads: externalAuditLeads,
        url: null,
        json_url: null,
      });
      continue;
    }

    const risk = classifyCitationRisk(rec);
    const sharedIds = rec.identifiers_mentioned.list.map((item) => `${item.registry}:${item.id}`);
    for (const ident of rec.identifiers_mentioned.list) {
      const clusterKey = `${ident.registry}:${ident.id}`.toLowerCase();
      let bucket = sourceClusterMap.get(clusterKey);
      if (!bucket) {
        bucket = {
          registry: ident.registry,
          identifier: ident.id,
          url: ident.url,
          papers: new Map(),
        };
        sourceClusterMap.set(clusterKey, bucket);
      }
      bucket.papers.set(rec.work.doi, rec.work.title);
    }

    const externalAuditLeads = lookupExternalAuditLeads(
      rec.work.doi || entry.normalized,
      entry.normalized,
    );

    screened.push({
      input: entry.input,
      normalized: rec.work.doi || entry.normalized,
      paper_id: rec.paper_ids[0] || null,
      risk,
      title: rec.work.title,
      journal: rec.work.journal || null,
      year: rec.work.year,
      epistemic_standing: rec.epistemic_standing,
      for_citation: rec.for_citation,
      mismatch_count: rec.recomputed.filter((r) => r.result === "does_not_follow").length,
      case_count: rec.cases.length,
      notices: rec.notices.map((n) => ({
        type: n.type,
        label: n.label,
        date: n.date,
      })),
      shared_source_ids: sharedIds,
      external_audit_leads: externalAuditLeads,
      url: rec.addresses.page,
      json_url: rec.addresses.by_id[0] || null,
    });
  }

  const nonIndependentClusters: NonIndependentCluster[] = [...sourceClusterMap.values()]
    .filter((b) => b.papers.size >= 2)
    .map((b) => ({
      registry: b.registry,
      identifier: b.identifier,
      url: b.url,
      papers: [...b.papers.entries()].map(([doi, title]) => ({ doi, title })),
      warning: `${b.papers.size} cited papers reference ${b.registry} ${b.identifier}. Treat them as dependent analyses of one shared source, not independent replications.`,
    }));

  const flagged = screened.filter((s) => s.risk !== "no_pubbug_record");
  const unrecorded = screened.filter((s) => s.risk === "no_pubbug_record");
  const withExternalLeads = screened.filter((s) => s.external_audit_leads !== null);

  const summary = {
    total_checked: screened.length,
    retracted: screened.filter((s) => s.risk === "retracted").length,
    corrected: screened.filter((s) => s.risk === "corrected").length,
    arithmetic_mismatch: screened.filter((s) => s.risk === "arithmetic_mismatch").length,
    disputed: screened.filter((s) => s.risk === "disputed").length,
    open_check: screened.filter((s) => s.risk === "open_check").length,
    no_pubbug_record: unrecorded.length,
    non_independent_clusters: nonIndependentClusters.length,
    external_audit_leads: withExternalLeads.length,
  };

  const gateVerdict: CitationGateReport["gate_verdict"] =
    summary.retracted > 0
      ? "BLOCK_RETRACTED"
      : flagged.length > 0 || nonIndependentClusters.length > 0
        ? "CAUTION_FINDINGS"
        : "CLEAR_OF_KNOWN_RECORDS";

  const lines: string[] = [
    `PubBug Citation Integrity Gate (${nowIso.slice(0, 10)}): ${gateVerdict}`,
    `Checked ${summary.total_checked} reference(s): ${summary.retracted} retracted, ${summary.corrected} corrected, ${summary.arithmetic_mismatch} arithmetic mismatch, ${summary.disputed} disputed, ${summary.open_check} open check, ${summary.no_pubbug_record} not in PubBug.`,
  ];
  for (const item of flagged) {
    lines.push(
      `- [${item.risk.toUpperCase()}] ${item.normalized} (${item.title || "Untitled"}): ${item.for_citation}`,
    );
  }
  for (const cluster of nonIndependentClusters) {
    lines.push(`- [SHARED SOURCE] ${cluster.warning}`);
  }
  if (withExternalLeads.length > 0) {
    lines.push(
      `External audit leads (unverified attributed leads, not PubBug verdicts): ${withExternalLeads.length} paper(s) appear in PubBug's central audit index.`,
    );
    for (const item of withExternalLeads) {
      const leads = item.external_audit_leads;
      if (!leads) continue;
      lines.push(
        `- [EXTERNAL LEAD] ${item.normalized}: ${leads.count} link(s) across ${leads.sources.join(", ")}${leads.recheck_url ? ` (PubBug recheck: ${leads.recheck_url})` : ""}.`,
      );
    }
  }
  if (flagged.length === 0 && nonIndependentClusters.length === 0) {
    lines.push(`Note: ${NO_LINKED_NOTICE_SCOPE_NOTE}`);
  }

  return {
    schema: "pubbug.citation.gate.v1",
    as_of: nowIso,
    agent_notice: AGENT_SOVEREIGNTY_NOTICE,
    scope_note: NO_LINKED_NOTICE_SCOPE_NOTE,
    gate_verdict: gateVerdict,
    summary,
    flagged,
    non_independent_clusters: nonIndependentClusters,
    unrecorded,
    markdown_brief: lines.join("\n"),
  };
}
