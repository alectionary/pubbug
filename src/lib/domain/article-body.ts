import bodies from "../../../data/article-bodies.json";

const articles: Record<string, { revision: string | null; paragraphs: string[] }> = bodies;

export function articleBody(id: string | undefined, revision: string | undefined) {
  const article = id && articles[id];
  return article && article.revision === (revision ?? null) ? article.paragraphs : [];
}
