import type { ReportResults } from "@/lib/report-engine";

export function directorySearch(version: string, onReady: () => void) {
  const download = new AbortController();
  let worker: Worker | undefined;
  let ready = false;
  let working = false;
  let sequence = 0;
  let pending:
    | {
        id: number;
        query: string;
        resolve: (value: ReportResults | null) => void;
        controller: AbortController;
        timer: ReturnType<typeof setTimeout>;
      }
    | undefined;

  function finish(id: number, result: ReportResults | null) {
    if (!pending || pending.id !== id) return;
    clearTimeout(pending.timer);
    pending.controller.abort();
    pending.resolve(result);
    pending = undefined;
  }

  function dispatch() {
    if (!pending || !ready || working || !worker) return;
    working = true;
    worker.postMessage({ id: pending.id, query: pending.query }, []);
  }

  function stop() {
    download.abort();
    worker?.terminate();
    worker = undefined;
    ready = false;
  }

  async function load() {
    try {
      const response = await fetch(
        "/report-index?v=" + encodeURIComponent(version),
        { signal: download.signal },
      );
      if (!response.ok) throw new Error();
      const bytes = await response.arrayBuffer();
      worker?.postMessage({ version, bytes }, [bytes]);
    } catch {
      stop();
    }
  }

  try {
    worker = new Worker(new URL("./search.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener("error", stop);
    worker.addEventListener("messageerror", stop);
    worker.addEventListener(
      "message",
      ({
        data,
      }: MessageEvent<{
        ready?: boolean;
        failed?: boolean;
        id: number;
        result: ReportResults;
      }>) => {
        if (data.failed) return stop();
        working = false;
        if (data.ready) {
          ready = true;
          onReady();
        } else finish(data.id, data.result);
        dispatch();
      },
    );
    queueMicrotask(() => {
      if (worker) void load();
    });
  } catch {
    stop();
  }

  function cancel() {
    if (pending) finish(pending.id, null);
  }

  return {
    close() {
      cancel();
      stop();
    },
    search(query: string, typing: boolean) {
      cancel();
      const id = ++sequence;
      const controller = new AbortController();
      return new Promise<ReportResults | null>((resolve) => {
        async function fallback() {
          try {
            const response = await fetch("/api/report-search" + query, {
              signal: controller.signal,
            });
            if (!response.ok) throw new Error();
            finish(id, (await response.json()) as ReportResults);
          } catch {
            if (!controller.signal.aborted) finish(id, null);
          }
        }
        const timer = setTimeout(
          () => {
            void fallback();
          },
          ready ? 600 : typing ? 90 : 0,
        );
        pending = { id, query, resolve, controller, timer };
        dispatch();
      });
    },
  };
}
