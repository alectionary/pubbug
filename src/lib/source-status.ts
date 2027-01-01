import type { STATIC_CASES } from "@/lib/ledger";
import { getProcessSingleton } from "@/lib/process-cache";

export const BUNSEN_LEDGER_URL = "https://bunsen.science/audits/ledger.json";
export const SOURCE_STATUS_TTL_MS = 600_000;
export const MAX_SOURCE_LEDGER_BYTES = 16_000_000;

export type SourceLedgerRow = {
  claimRevisionHash: string;
  doi: string;
  status: string;
};

type CacheEntry = {
  at: number;
  byId: Map<string, SourceLedgerRow>;
};

type SourceStatusState = {
  cached: CacheEntry | null;
  pending: Promise<Map<string, SourceLedgerRow>> | null;
};

function getState(): SourceStatusState {
  return getProcessSingleton<SourceStatusState>("source-status:state", () => ({
    cached: null,
    pending: null,
  }));
}

export function resetSourceStatusCache() {
  const state = getState();
  state.cached = null;
  state.pending = null;
}

function parseSourceLedger(raw: unknown): Map<string, SourceLedgerRow> {
  if (!raw || typeof raw !== "object") throw Error("Invalid source ledger");
  const ledger = raw as { schema?: unknown; cases?: unknown };
  if (ledger.schema !== "bunsen.case.ledger.v1" || !Array.isArray(ledger.cases) || !ledger.cases.length) {
    throw Error("Invalid source ledger");
  }
  const byId = new Map<string, SourceLedgerRow>();
  for (const entry of ledger.cases) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.caseId !== "string" || !row.caseId) continue;
    byId.set(row.caseId, {
      claimRevisionHash: typeof row.claimRevisionHash === "string" ? row.claimRevisionHash : "",
      doi: typeof row.doi === "string" ? row.doi : "",
      status: typeof row.status === "string" ? row.status : "",
    });
  }
  if (!byId.size) throw Error("Empty source ledger");
  return byId;
}

async function fetchSourceIndex(now: () => number): Promise<Map<string, SourceLedgerRow>> {
  const res = await fetch(BUNSEN_LEDGER_URL, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const declaredLength = Number(res.headers.get("content-length"));
  if (!res.ok || (Number.isFinite(declaredLength) && declaredLength > MAX_SOURCE_LEDGER_BYTES)) {
    await res.body?.cancel().catch(() => {});
    throw Error("Source ledger unavailable");
  }
  const text = await res.text();
  if (text.length > MAX_SOURCE_LEDGER_BYTES) throw Error("Source ledger too large");
  const byId = parseSourceLedger(JSON.parse(text) as unknown);
  getState().cached = { at: now(), byId };
  return byId;
}

export async function loadBunsenSourceIndex(now: () => number = Date.now): Promise<Map<string, SourceLedgerRow>> {
  if (process.env.PUBBUG_LIVE === "0") throw Error("Offline");
  const state = getState();
  if (state.cached && now() - state.cached.at < SOURCE_STATUS_TTL_MS) return state.cached.byId;
  if (!state.pending) {
    const request = fetchSourceIndex(now).finally(() => {
      if (state.pending === request) state.pending = null;
    });
    state.pending = request;
  }
  return state.pending;
}

const TERMINAL_STATUSES = ["withdrawn", "overturned", "corrected", "retracted"] as const;

export function compareWithBunsenSource(
  item: (typeof STATIC_CASES)[number],
  byId: ReadonlyMap<string, SourceLedgerRow>,
) {
  const source = byId.get(item.caseId);
  const same = Boolean(
    source &&
    source.claimRevisionHash &&
    source.claimRevisionHash === item.claimRevisionHash &&
    source.doi.toLowerCase() === item.doi.toLowerCase(),
  );
  const changed =
    !same ||
    TERMINAL_STATUSES.some(
      (status) => (source?.status === status) !== ((item.sourceStatus || item.baseStatus) === status),
    );
  return {
    id: item.caseId,
    changed,
    revision: source?.claimRevisionHash || null,
    message: !source
      ? "No entry in the current Bunsen catalogue. This alone does not establish withdrawal."
      : changed
        ? "Version or publication status differs. Check the original before relying on this copy."
        : "The claim revision and publication status agree with Bunsen.",
  };
}
