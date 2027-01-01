import { z } from "zod";
import type { UnifiedCase } from "../ledger";
import { getProcessMap, setBoundedLru, touchBoundedLru } from "../process-cache";

const count = z.number().int().nonnegative();
const work = z.object({
  work:z.string().regex(/^(W\d+|br\/\d+)$/),
  pmc:z.string().regex(/^(PMC\d+)?$/),
  title:z.string().max(720),
  year:z.number().int().nullable(),
});
const match = work.extend({
  kind:z.enum(["paper_candidate","result_candidate"]),
  excerpt:z.string().max(1700),
  signals:z.array(z.string()).max(4),
  matches:z.array(z.string()).max(12),
  xml:z.string().regex(/^https:\/\/pmc-oa-opendata\.s3\.amazonaws\.com\/PMC\d+\.\d+\/PMC\d+\.\d+\.xml$/),
});
const snapshot = z.object({
  provider:z.enum(["OpenAlex","OpenCitations"]), caseId:z.string(), doi:z.string(), revision:z.string().nullable(),
  total:count, indexed:count, checked:count, pending:count, partial:z.boolean(),
  updated:z.string().datetime({offset:true}), candidates:count,
  examples:z.array(z.discriminatedUnion("kind",[match,work.extend({kind:z.literal("citation")})])).max(30),
});
export type Literature = z.infer<typeof snapshot>;

const SCAN_TTL_MS = 300_000;
const MAX_SCAN_CACHE = 256;
const MAX_SCAN_BYTES = 2_000_000;

const scanCache = getProcessMap<string, { value: unknown; expires: number }>("literature:scanCache");
const scanLoads = getProcessMap<string, Promise<unknown>>("literature:scanLoads");

export function parseLiterature(c: UnifiedCase, payload: unknown) {
  const result = snapshot.safeParse(payload);
  if (!result.success) return null;
  const s = result.data;
  if (s.caseId !== c.caseId || s.revision !== (c.claimRevisionHash ?? null) || s.doi !== c.doi.toLowerCase() ||
      s.checked+s.pending > s.indexed || s.candidates > s.checked || s.examples.length > s.indexed) return null;
  return s;
}

async function loadScan(name:string):Promise<unknown> {
  if (process.env.PUBBUG_LIVE === "0" || !process.env.PUBBUG_STORE_KEY || !/^[a-zA-Z0-9_-]+$/.test(name)) return null;
  let url: URL;
  try {
    url = new URL("/literature/"+name+".json",process.env.PUBBUG_LITERATURE_URL || "https://store.pubbug.org/");
  } catch {
    return null;
  }
  const key = url.toString();
  const now = Date.now();
  const cached = touchBoundedLru(scanCache, key);
  if (cached && cached.expires > now) return cached.value;
  if (cached) scanCache.delete(key);
  const pending = scanLoads.get(key);
  if (pending) return pending;
  const task = (async () => {
    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(1800),
        redirect: "error",
      });
      const contentLength = Number(response.headers.get("content-length"));
      if (!response.ok || (Number.isFinite(contentLength) && contentLength > MAX_SCAN_BYTES)) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const value: unknown = await response.json();
      setBoundedLru(scanCache, key, { value, expires: Date.now() + SCAN_TTL_MS }, MAX_SCAN_CACHE);
      return value;
    } catch {
      return null;
    }
  })().finally(() => {
    scanLoads.delete(key);
  });
  scanLoads.set(key, task);
  return task;
}

export async function literatureFor(c: UnifiedCase): Promise<Literature | null> {
  return parseLiterature(c,await loadScan(c.caseId));
}

export async function literatureIndex(cases: UnifiedCase[], name: "index" | "monitoring" = "index") {
  const rows = await loadScan(name);
  if (!Array.isArray(rows)) return null;
  const byId = new Map(cases.map(c => [c.caseId,c]));
  return rows.flatMap(row => {
    const c = byId.get(row?.caseId);
    if (!c) return [];
    const scan = parseLiterature(c,row);
    if (!scan) return [];
    byId.delete(c.caseId);
    return [{scan,c}];
  }).toSorted((a,b) => Number(b.scan.examples[0]?.kind==="result_candidate") -
    Number(a.scan.examples[0]?.kind==="result_candidate") || b.scan.candidates-a.scan.candidates);
}

export function nextInvestigations(rows:{scan:Literature;c:UnifiedCase}[], cases:UnifiedCase[]) {
  const known = new Set(cases.flatMap(c=>[c.pmcid,...c.works.map(w=>w.pmcid)]).filter(Boolean).map(id=>id?.toUpperCase()));
  const candidates = rows.flatMap(({scan,c})=>scan.examples.flatMap(row=>
    row.kind==="citation" || !row.pmc || known.has(row.pmc) ? [] : [{row,c}]));
  const ranked = candidates.toSorted((a,b)=>
    Number(b.row.kind==="result_candidate")-Number(a.row.kind==="result_candidate") ||
    Number(b.c.corrected)-Number(a.c.corrected) ||
    (b.row.year ?? 0)-(a.row.year ?? 0));
  return ranked.filter(({row})=>{
    if (known.has(row.pmc)) return false;
    known.add(row.pmc);
    return true;
  });
}
