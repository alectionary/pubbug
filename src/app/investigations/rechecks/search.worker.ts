import { createReportSearch, type ReportSnapshot } from "@/lib/report-engine";

let search: ReturnType<typeof createReportSearch>;

async function receive({
  data,
}: MessageEvent<
  { version: string; bytes: ArrayBuffer } | { id: number; query: string }
>) {
  try {
    if ("version" in data) {
      const stream = new Blob([data.bytes])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
      const snapshot = (await new Response(stream).json()) as ReportSnapshot & {
        version: string;
      };
      if (snapshot.version !== data.version || !snapshot.papers.length)
        throw new Error();
      search = createReportSearch(snapshot);
      self.postMessage({ ready: true }, {});
    } else {
      self.postMessage(
        {
          id: data.id,
          result: search(Object.fromEntries(new URLSearchParams(data.query))),
        },
        {},
      );
    }
  } catch {
    self.postMessage({ failed: true }, {});
  }
}

self.addEventListener("message", (event) => {
  void receive(event);
});
