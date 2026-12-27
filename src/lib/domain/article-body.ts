import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "../data-file";

type ArticleEntry = { revision: string | null; paragraphs: string[] };
let articlesCache: Record<string, ArticleEntry> | undefined;

function getArticles(): Record<string, ArticleEntry> {
  if (!articlesCache) {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "article-bodies.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("article-bodies.json", error);
    }
    articlesCache = JSON.parse(raw) as Record<string, ArticleEntry>;
  }
  return articlesCache;
}

export function articleBody(id: string | undefined, revision: string | undefined) {
  const article = id && getArticles()[id];
  return article && article.revision === (revision ?? null) ? article.paragraphs : [];
}
