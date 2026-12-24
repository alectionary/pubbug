import { unifiedCases } from "@/lib/ledger";
import { original, outstanding, screened, tasks, visibleChecks } from "@/lib/paper-checks";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const snapshot = await community().catch(() => null);
  const rows = visibleChecks(unifiedCases(snapshot));
  return Response.json({
    methodology: "https://pubbug.org/passed#method",
    liveCommunity: Boolean(snapshot),
    papers: rows.map(row => ({
      doi: row.doi, pmid: row.pmid, pmcid: row.pmcid, title: row.title, journal: row.journal, year: row.year,
      source: row.source, screenDate: row.source === "sample" ? null : row.date, tables: row.tables,
      abstractDate: row.matches.length ? "2026-12-20" : null, abstractSha256: row.digest,
      notice: row.notice, matches: row.matches,
      original: original(row),
      outcome: row.matches.length ? "checks_passed" : "screen_only",
      screens: screened(row),
      outstanding: outstanding(row).map(key => tasks[key]),
    })),
  }, { headers: { "Content-Disposition": 'attachment; filename="pubbug-paper-checks.json"' } });
}
