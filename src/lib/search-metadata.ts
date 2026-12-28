import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { readFallbackDataText } from "./data-file";

const record = z.object({
  authors: z.array(z.string().min(1)).min(1),
  topics: z.array(z.string()),
  source: z.enum(["Europe PMC", "Crossref", "DataCite", "JaLC", "OpenAlex"]),
});
const catalog = z.record(z.string().regex(/^10\.\d{4,9}\//), record);
type Metadata = { authors: string[]; topics: string[]; source: string };
export type SearchCatalog = Record<string, Metadata>;
let baseMetadataCache: SearchCatalog | undefined;
let cached: { key:string; papers:SearchCatalog } | undefined;

function getBaseMetadata(): SearchCatalog {
  if (!baseMetadataCache) {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "search-metadata.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("search-metadata.json", error);
    }
    baseMetadataCache = JSON.parse(raw) as SearchCatalog;
  }
  return baseMetadataCache;
}

export function searchCatalog():SearchCatalog {
  const metadata = getBaseMetadata();
  const path = process.env.PUBBUG_SEARCH_METADATA ?? "/srv/pubbug-search/metadata/current.json";
  try {
    const stat = statSync(path, { throwIfNoEntry:false });
    if (!stat || stat.size > 32000000) return metadata;
    const key = [path,stat.ino,stat.mtimeMs,stat.size].join(":");
    if (cached?.key !== key) {
      const updated = catalog.parse(JSON.parse(readFileSync(path,"utf8")));
      cached = { key, papers: { ...metadata, ...updated } };
    }
    return cached.papers;
  } catch {
    return metadata;
  }
}

export function searchMetadata(doi:string, papers:SearchCatalog=searchCatalog()) {
  const key=doi.toLowerCase();
  return Object.hasOwn(papers,key) ? papers[key] : undefined;
}
