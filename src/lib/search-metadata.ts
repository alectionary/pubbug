import metadata from "../../data/search-metadata.json";

type Metadata = { authors: string[]; topics: string[]; source: string };
const papers: Record<string, Metadata> = metadata;

export function searchMetadata(doi: string) {
  return papers[doi.toLowerCase()];
}
