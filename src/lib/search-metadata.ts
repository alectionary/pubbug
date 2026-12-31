import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { readFallbackDataText } from "./data-file";
import { getProcessSingleton, getProcessSlot } from "./process-cache";

const record = z.object({
  authors: z.array(z.string().min(1)).min(1),
  topics: z.array(z.string()),
  source: z.enum(["Europe PMC", "Crossref", "DataCite", "JaLC", "OpenAlex"]),
});
const catalog = z.record(z.string().regex(/^10\.\d{4,9}\//), record);
type Metadata = { authors: string[]; topics: string[]; source: string };
export type SearchCatalog = Record<string, Metadata>;
const cachedSlot = getProcessSlot<{ key: string; papers: SearchCatalog }>(
  "search-metadata:overlay",
);

function getBaseMetadata(): SearchCatalog {
  return getProcessSingleton("search-metadata:base", () => {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "search-metadata.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("search-metadata.json", error);
    }
    return JSON.parse(raw) as SearchCatalog;
  });
}

export function searchCatalog():SearchCatalog {
  const metadata = getBaseMetadata();
  const path = process.env.PUBBUG_SEARCH_METADATA ?? "/srv/pubbug-search/metadata/current.json";
  try {
    const stat = statSync(path, { throwIfNoEntry:false });
    if (!stat || stat.size > 32000000) return metadata;
    const key = [path,stat.ino,stat.mtimeMs,stat.size].join(":");
    if (cachedSlot.value?.key !== key) {
      const updated = catalog.parse(JSON.parse(readFileSync(path,"utf8")));
      cachedSlot.value = { key, papers: { ...metadata, ...updated } };
    }
    return cachedSlot.value.papers;
  } catch {
    return metadata;
  }
}

export function searchMetadata(doi:string, papers:SearchCatalog=searchCatalog()) {
  const key=doi.toLowerCase();
  return Object.hasOwn(papers,key) ? papers[key] : undefined;
}
