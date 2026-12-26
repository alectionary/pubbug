import { sitemapVersions } from "@/lib/mirror";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ page: string }> }) {
  const { page } = await context.params;
  if (!/^[1-9]\d{0,4}\.xml$/.test(page)) return new Response(null, { status: 404 });
  const versions = sitemapVersions((parseInt(page, 10) - 1) * 5000);
  if (versions.length === 0) return new Response(null, { status: 404 });
  const urls = versions
    .map(version => "<url><loc>" + SITE_URL + "/library/" + version + "</loc></url>");
  return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.join("") + "</urlset>",
    {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
}
