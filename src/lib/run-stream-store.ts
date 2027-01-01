import { getProcessMap } from "./process-cache";

export const MAX_RUN_STREAM_CHARS = 250_000;
export const MAX_RUN_STREAMS = 64;

const streams = getProcessMap<string, string>("run-stream-store:streams");
const listeners = getProcessMap<string, Set<() => void>>("run-stream-store:listeners");

function clampTail(text: string): string {
  return text.length > MAX_RUN_STREAM_CHARS
    ? text.slice(text.length - MAX_RUN_STREAM_CHARS)
    : text;
}

function storeStream(runId: string, text: string): void {
  if (streams.has(runId)) {
    streams.delete(runId);
  } else {
    while (streams.size >= MAX_RUN_STREAMS) {
      let evictKey: string | undefined;
      for (const key of streams.keys()) {
        if (!listeners.has(key)) {
          evictKey = key;
          break;
        }
      }
      if (evictKey === undefined) {
        evictKey = streams.keys().next().value;
      }
      if (evictKey === undefined) break;
      streams.delete(evictKey);
    }
  }
  streams.set(runId, text);
}

function notify(runId: string): void {
  const subs = listeners.get(runId);
  if (!subs) return;
  for (const listener of subs) {
    listener();
  }
}

export function appendRunStream(runId: string, chunk: string): void {
  if (!runId || !chunk) return;
  const next =
    chunk.length >= MAX_RUN_STREAM_CHARS
      ? clampTail(chunk)
      : clampTail((streams.get(runId) ?? "") + chunk);
  storeStream(runId, next);
  notify(runId);
}

export function setRunStream(runId: string, text: string): void {
  if (!runId) return;
  const next = clampTail(text);
  const prev = streams.get(runId) ?? "";
  if (next === prev && (next === "" ? !streams.has(runId) : true)) {
    return;
  }
  if (next === "") {
    streams.delete(runId);
  } else {
    storeStream(runId, next);
  }
  notify(runId);
}

export function getRunStream(runId: string): string {
  return streams.get(runId) ?? "";
}

export function clearRunStream(runId: string): void {
  if (!runId) return;
  if (streams.delete(runId)) {
    notify(runId);
  }
}

export function subscribeRunStream(
  runId: string,
  listener: () => void,
): () => void {
  let subs = listeners.get(runId);
  if (!subs) {
    subs = new Set();
    listeners.set(runId, subs);
  }
  subs.add(listener);
  return () => {
    const current = listeners.get(runId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      listeners.delete(runId);
    }
  };
}
