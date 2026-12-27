import { reportSnapshot } from "./report-snapshot";
import { createReportSearch, type ReportParams } from "./report-engine";

export type { ReportResults } from "./report-engine";

let search: ReturnType<typeof createReportSearch> | undefined;
export function searchReports(params: ReportParams) {
  search ??= createReportSearch(reportSnapshot());
  return search(params);
}
