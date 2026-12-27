import { createReportSearch, type ReportSnapshot } from "@/lib/report-engine";

let search: ReturnType<typeof createReportSearch>;

self.onmessage = async ({
  data,
}: MessageEvent<{ version: string } | { id: number; query: string }>) => {
  try {
    if ("version" in data) {
      const response = await fetch(
        "/report-index?v=" + encodeURIComponent(data.version),
      );
      if (!response.ok) throw new Error();
      const snapshot = (await response.json()) as ReportSnapshot & {
        version: string;
      };
      if (snapshot.version !== data.version || !snapshot.papers.length)
        throw new Error();
      search = createReportSearch(snapshot);
      self.postMessage({ ready: true });
    } else {
      self.postMessage({
        id: data.id,
        result: search(Object.fromEntries(new URLSearchParams(data.query))),
      });
    }
  } catch {
    self.postMessage({ failed: true });
  }
};
