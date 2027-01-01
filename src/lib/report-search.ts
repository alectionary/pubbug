import { getProcessSingleton } from "./process-cache";
import { reportSnapshot } from "./report-snapshot";
import { createReportSearch, type ReportParams } from "./report-engine";

export type { ReportResults } from "./report-engine";

export function searchReports(params: ReportParams) {
  const search = getProcessSingleton("report-search:fn", () =>
    createReportSearch(reportSnapshot()),
  );
  return search(params);
}
