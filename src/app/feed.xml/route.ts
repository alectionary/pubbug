import { items } from "@/lib/registry";
const xml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export const dynamic = "force-static";
export function GET() {
  const links = [...items]
    .sort((a, b) => b.id.localeCompare(a.id))
    .map((c) => {
      const url = "https://pubbug.org/pcve/" + c.id;
      return `<item><title>${xml(c.title)}</title><link>${url}</link><guid>${url}</guid><description>${xml([c.paperTitle, c.location, c.excerpt, c.assumption, c.question].join(" · "))}</description></item>`;
    });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>PubBug findings</title><link>https://pubbug.org/</link><description>Reproducible calculations open for scientific review</description>${links.join("")}</channel></rss>`,
    { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } },
  );
}
