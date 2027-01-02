import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "../data-file";
import { getProcessSingleton } from "../process-cache";

type ArticleEntry = { revision: string | null; paragraphs: string[]; headings?: Record<number, string> };

function getArticles(): Record<string, ArticleEntry> {
  return getProcessSingleton("article-body:data", () => {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "article-bodies.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("article-bodies.json", error);
    }
    return JSON.parse(raw) as Record<string, ArticleEntry>;
  });
}

export function articleText(id: string | undefined, revision: string | undefined) {
  const article = id && getArticles()[id];
  return article && article.revision === (revision ?? null) ? article : undefined;
}

export function articleBody(id: string | undefined, revision: string | undefined) {
  return articleText(id, revision)?.paragraphs ?? [];
}
