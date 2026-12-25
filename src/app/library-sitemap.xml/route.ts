import { sitemapRange } from "@/lib/mirror";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

export function GET() {
  const count = Math.ceil(sitemapRange() / 5000);
  if (count <= 0) {
    return new Response(
      '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
      {
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Cache-Control": "public, max-age=3600, s-maxage=3600",
        },
      },
    );
  }
  const maps = Array.from({ length: count }, (_, n) =>
    "<sitemap><loc>" + SITE_URL + "/library-maps/" + (n + 1) + ".xml</loc></sitemap>");
  return new Response('<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + maps.join("") + "</sitemapindex>",
    {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
}
