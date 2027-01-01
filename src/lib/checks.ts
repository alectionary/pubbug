import { caseDiscussion } from "./review-scope";
import { leads } from "./leads";
import {
  compareImpact,
  deriveCaseImpact,
  type CaseImpactSummary,
} from "./impact";
import { normalizeIdentifier } from "./proof";
import { records } from "./challenge";
import { STATIC_CASES, currentReviewQueue, type UnifiedCase } from "./ledger";
import { getProcessSingleton, getProcessSlot, getProcessWeakMap } from "./process-cache";
import type { community } from "./store";

export { leads };

type StaticCheckIndexes = {
  staticBySlug: Map<string, UnifiedCase>;
  staticByDoi: Map<string, UnifiedCase>;
  casesByAlias: Map<string, UnifiedCase>;
};

function getStaticIndexes(): StaticCheckIndexes {
  return getProcessSingleton("checks:staticIndexes", () => {
    const staticBySlug = new Map<string, UnifiedCase>();
    const staticByDoi = new Map<string, UnifiedCase>();
    const casesByAlias = new Map<string, UnifiedCase>();
    for (const item of STATIC_CASES) {
      staticBySlug.set(item.slug, item);
      if (item.publicSlug) staticBySlug.set(item.publicSlug, item);
      for (const alias of item.aliases) {
        staticBySlug.set(alias, item);
        casesByAlias.set(alias, item);
      }
      const doi = item.doi || item.works[0]?.doi;
      if (doi) {
        const normalized = normalizeIdentifier(doi).toLowerCase();
        if (!staticByDoi.has(normalized)) staticByDoi.set(normalized, item);
      }
    }
    return { staticBySlug, staticByDoi, casesByAlias };
  });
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
  const { staticBySlug, staticByDoi } = getStaticIndexes();
  const entry =
    (input.slug ? staticBySlug.get(input.slug) : undefined) ||
    staticByDoi.get(normalizeIdentifier(input.doi).toLowerCase());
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
      entry?.epistemicClass ||
      (blockKind === "executable_math" ? "mathematical-contradiction" : "artifact-anomaly"),
    evidenceBlocks: [{ kind: blockKind }],
    journal: entry?.works[0]?.journal || entry?.journal || input.journal,
    paperTitle: entry?.works[0]?.title || entry?.paperTitle || input.title,
    year: Number(entry?.works[0]?.year || entry?.year || input.year || 0),
    citations: entry?.works[0]?.citations ?? input.citations ?? null,
  });
}

type Lead = (typeof leads)[number];
type QueueItem = ReturnType<typeof currentReviewQueue>[number];

type BoardData = Awaited<ReturnType<typeof community>> | null;

type BoardPaperItem = Lead & {
  replies: number | null;
  unit: string;
  impact: CaseImpactSummary;
};

type BoardProofItem = QueueItem & {
  group: string;
  replies: number | null;
  unit: string;
  impact: CaseImpactSummary;
};

export type BoardItem = BoardPaperItem | BoardProofItem;

const boardCache = getProcessWeakMap<object, BoardItem[]>("checks:boardCache");
const nullBoardSlot = getProcessSlot<BoardItem[]>("checks:nullBoard");

export function unansweredChecks(data: BoardData, topic: string) {
  const { casesByAlias } = getStaticIndexes();
  const answered = new Set(data ? records(data).map((event) => event.key) : []);
  return board(data).filter((row) => {
    const id = "slug" in row ? row.slug : row.id;
    const key = casesByAlias.get(id)?.slug ?? id;
    return !answered.has(key) && [row.group, row.title, row.question, row.location, row.doi, row.journal]
      .join(" ").toLowerCase().includes(topic);
  });
}

function buildBoard(data: BoardData): BoardItem[] {
  const { casesByAlias } = getStaticIndexes();
  const communityById = new Map(
    (data?.queue || []).map((q) => ["C-" + q.number, q]),
  );
  const papers: BoardPaperItem[] = [];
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
  const proofs: BoardProofItem[] = [];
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

export function board(data: BoardData): BoardItem[] {
  if (!data) {
    nullBoardSlot.value ??= buildBoard(null);
    return nullBoardSlot.value;
  }
  const cached = boardCache.get(data);
  if (cached) return cached;
  const built = buildBoard(data);
  boardCache.set(data, built);
  return built;
}
