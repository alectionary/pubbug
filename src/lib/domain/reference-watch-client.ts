export const watchKey = "pubbug.references.v1";

export type ReferenceWatchReport = {
  id: string;
  state: string;
};

export type ReferenceWatchRow = {
  query: string;
  retracted: boolean | null;
  comments: number | null;
  replies: number | null;
  reports: ReferenceWatchReport[];
};

export type ReferenceWatch = {
  date: string;
  rows: ReferenceWatchRow[];
};

const QUERY_RE = /^(?:10\.\d{4,9}\/\S+|pmid:\d{5,9})$/i;
const ISO_DATETIME_RE =
  /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeIntOrNull(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
  );
}

function parseReport(value: unknown): ReferenceWatchReport | null {
  if (!isPlainObject(value)) return null;
  if (typeof value.id !== "string" || typeof value.state !== "string") {
    return null;
  }
  return { id: value.id, state: value.state };
}

function parseRow(value: unknown): ReferenceWatchRow | null {
  if (!isPlainObject(value)) return null;
  const { query, retracted, comments, replies, reports } = value;
  if (typeof query !== "string" || query.length > 200 || !QUERY_RE.test(query)) {
    return null;
  }
  if (retracted !== null && typeof retracted !== "boolean") return null;
  if (!isNonNegativeIntOrNull(comments) || !isNonNegativeIntOrNull(replies)) {
    return null;
  }
  if (!Array.isArray(reports)) return null;
  const parsedReports: ReferenceWatchReport[] = [];
  for (const item of reports) {
    const report = parseReport(item);
    if (!report) return null;
    parsedReports.push(report);
  }
  return {
    query,
    retracted,
    comments,
    replies,
    reports: parsedReports,
  };
}

export function readWatch(raw: string | null): ReferenceWatch | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return null;
    const { date, rows } = parsed;
    if (
      typeof date !== "string" ||
      !ISO_DATETIME_RE.test(date) ||
      !Number.isFinite(Date.parse(date))
    ) {
      return null;
    }
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) {
      return null;
    }
    const parsedRows: ReferenceWatchRow[] = [];
    for (const item of rows) {
      const row = parseRow(item);
      if (!row) return null;
      parsedRows.push(row);
    }
    return { date, rows: parsedRows };
  } catch {
    return null;
  }
}
