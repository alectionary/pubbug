import { caseDiscussion } from "./review-scope";
import { leads } from "./leads";
import rawLedger from "../../data/ledger.json";
import {
  compareImpact,
  deriveCaseImpact,
  type CaseImpactSummary,
} from "./impact";
import { normalizeIdentifier } from "./proof";
import { records } from "./challenge";
import { STATIC_CASES, currentReviewQueue } from "./ledger";
import type { community } from "./store";
import type { TriageAssessment, ImpactTestOutcome } from "./ledger";

export { leads };

type RawLedgerItem = {
  caseId: string;
  claimRevisionHash: string;
  type?: string;
  slug: string;
  publicSlug?: string;
  doi?: string | null;
  epistemicClass?: string;
  works?: Array<{ doi?: string; citations?: number | null; year?: number | null; journal?: string | null; title?: string | null }>;
  triage?: TriageAssessment;
  proofStandard?: { impactTest?: { outcome?: ImpactTestOutcome } };
};

const ledgerBySlug = new Map<string, RawLedgerItem>();
const ledgerByDoi = new Map<string, RawLedgerItem>();
for (const item of (rawLedger.cases || []) as RawLedgerItem[]) {
  if (item.type !== "paper") continue;
  ledgerBySlug.set(item.slug, item);
  if (item.publicSlug) ledgerBySlug.set(item.publicSlug, item);
  const doi = item.doi || item.works?.[0]?.doi;
  if (doi) ledgerByDoi.set(normalizeIdentifier(doi).toLowerCase(), item);
}

function impactForCheck(input: {
  slug?: string | undefined;
  doi: string;
  journal: string;
  title: string;
  year?: number | undefined;
  citations?: number | null | undefined;
  group: string;
}): CaseImpactSummary {
  const entry =
    (input.slug ? ledgerBySlug.get(input.slug) : undefined) ||
    ledgerByDoi.get(normalizeIdentifier(input.doi).toLowerCase());
  const blockKind =
    input.group === "Data"
      ? "data_workbook"
      : input.group === "Figures"
        ? "figure_image"
        : input.group === "Statistics" || input.group === "Proofs" || input.group === "Community"
          ? "executable_math"
          : "methods_text";
  return deriveCaseImpact({
    triage: entry?.triage,
    impactOutcome: entry?.proofStandard?.impactTest?.outcome,
    epistemicClass:
      (entry?.epistemicClass as "mathematical-contradiction" | "artifact-anomaly" | "documented-record") ||
      (blockKind === "executable_math" ? "mathematical-contradiction" : "artifact-anomaly"),
    evidenceBlocks: [{ kind: blockKind }],
    journal: entry?.works?.[0]?.journal || input.journal,
    paperTitle: entry?.works?.[0]?.title || input.title,
    year: Number(entry?.works?.[0]?.year || input.year || 0),
    citations: entry?.works?.[0]?.citations ?? input.citations ?? null,
  });
}

type Lead = (typeof leads)[number];
type QueueItem = ReturnType<typeof currentReviewQueue>[number];

type BoardData = Awaited<ReturnType<typeof community>> | null;

const casesByAlias = new Map(STATIC_CASES.flatMap(c => c.aliases.map(alias => [alias, c] as const)));

export function unansweredChecks(data: BoardData, topic: string) {
  const answered = new Set(data ? records(data).map(event => event.key) : []);
  return board(data).filter(row => {
    const id = "slug" in row ? row.slug : row.id;
    const key = casesByAlias.get(id)?.slug ?? id;
    return !answered.has(key) && [row.group, row.title, row.question, row.location, row.doi, row.journal]
      .join(" ").toLowerCase().includes(topic);
  });
}

export function board(data: BoardData) {
  const communityById = new Map(
    (data?.queue || []).map((q) => ["C-" + q.number, q]),
  );
  const papers: (Lead & {
    replies: number | null;
    unit: string;
    impact: CaseImpactSummary;
  })[] = [];
  for (const c of leads) {
    const record = casesByAlias.get(c.slug);
    papers.push({
      ...c,
      replies: data
        ? record ? caseDiscussion(record, data.comments).length : 0
        : null,
      unit: "case comment",
      impact: impactForCheck({
        slug: c.slug,
        doi: c.doi,
        journal: c.journal,
        title: c.title,
        year: c.year,
        group: c.group,
      }),
    });
  }
  const proofs: (QueueItem & {
    group: string;
    replies: number | null;
    unit: string;
    impact: CaseImpactSummary;
  })[] = [];
  for (const c of currentReviewQueue(data)) {
    const group = c.id.startsWith("C-") ? "Community" : "Proofs";
    const comm = communityById.get(c.id);
    const creditSlug =
      c.credit && c.credit.includes("/audits/")
        ? c.credit.replace(/\/+$/, "").split("/").pop()
        : undefined;
    proofs.push({
      ...c,
      group,
      replies: data ? c.publishedReviews : null,
      unit: "review",
      impact: impactForCheck({
        slug: creditSlug,
        doi: c.doi,
        journal: c.journal,
        title: c.title,
        year: comm?.draft.meta?.year,
        citations: comm?.draft.meta?.citations ?? null,
        group,
      }),
    });
  }
  return [
    ...proofs.filter((c) => c.group === "Community"),
    ...papers,
    ...proofs.filter((c) => c.group === "Proofs"),
  ].toSorted(
    (a, b) =>
      Number((a.replies ?? 0) > 0) - Number((b.replies ?? 0) > 0) ||
      compareImpact(a.impact, b.impact) ||
      (a.replies ?? 0) - (b.replies ?? 0),
  );
}
