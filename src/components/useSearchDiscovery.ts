"use client";
import { useEffect, useMemo, useState } from "react";
import type { Discovery } from "@/lib/discovery";

export type DiscoveryView = "Papers" | "Evidence" | "Related" | "Citations";

export function useDiscovery(
  query: string,
  empty: boolean,
  preview: (q: string, empty: boolean) => Discovery | undefined,
) {
  const local = useMemo(() => preview(query, empty), [query, empty, preview]);
  const delay = local ? 110 : 65;
  const [response, save] = useState<{ query: string; data: Discovery | null }>();
  const [choice, choose] = useState<{ query: string; view: DiscoveryView }>();
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch("/api/discover?q=" + encodeURIComponent(query), {
            signal: controller.signal,
          });
          if (!res.ok) throw Error();
          const data: Discovery = await res.json();
          if (!controller.signal.aborted) save({ query, data });
        } catch {
          if (!controller.signal.aborted) save({ query, data: null });
        }
      })();
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, delay]);
  const remote = query && query === response?.query ? response.data : undefined;
  const data = local && !remote ? local : remote;
  const preferred = choice?.query === query ? choice.view : undefined;
  const available =
    preferred === "Papers" ||
    (preferred === "Evidence" && data?.evidence.length) ||
    (preferred === "Related" && data?.related.length) ||
    (preferred === "Citations" && data?.citations.length);
  const view: DiscoveryView = !data
    ? "Papers"
    : preferred && available
      ? preferred
      : data.intent && data.citations.length
        ? "Citations"
        : (empty || data.category) && data.evidence.length
          ? "Evidence"
          : empty && data.related.length
            ? "Related"
            : "Papers";
  return { data, view, select: (value: DiscoveryView) => choose({ query, view: value }) };
}
