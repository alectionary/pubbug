import { sitemapRange } from "@/lib/mirror";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

export function GET() {
  const count = Math.ceil(sitemapRange() / 5000);
  const maps = Array.from({ length: count }, (_, n) =>
    "<sitemap><loc>" + SITE_URL + "/library-maps/" + (n + 1) + ".xml</loc></sitemap>");
  return new Response('<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + maps.join("") + "</sitemapindex>",
    { headers: { "Content-Type": "application/xml" } });
}
