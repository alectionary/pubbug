import { items } from "@/lib/registry";
import { community } from "@/lib/store";
import { methods } from "@/lib/proof";

const xml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const dynamic = "force-dynamic";

export async function GET() {
  const communityData = await community().catch(() => null);
  const communityLinks = (communityData?.queue || []).map(
    ({ number, handle, created, draft }) => {
      const id = "C-" + number;
      const url = "https://pubbug.org/pcve/" + id;
      const cat = methods[draft.proof.method as keyof typeof methods][0];
      const title = cat + " · " + (draft.meta?.paperTitle || draft.doi);
      return `<item><title>${xml(title)}</title><link>${url}</link><guid>${url}</guid><pubDate>${new Date(created).toUTCString()}</pubDate><description>${xml([draft.doi, draft.location, draft.excerpt, draft.assumption, "Reported by @" + handle].join(" · "))}</description></item>`;
    },
  );
  const curatedLinks = [...items]
    .sort((a, b) => b.id.localeCompare(a.id))
    .map((c) => {
      const url = "https://pubbug.org/pcve/" + c.id;
      return `<item><title>${xml(c.title)}</title><link>${url}</link><guid>${url}</guid><description>${xml([c.paperTitle, c.location, c.excerpt, c.assumption, c.question].join(" · "))}</description></item>`;
    });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>PubBug findings</title><link>https://pubbug.org/</link><description>Reproducible calculations open for scientific review</description>${[...communityLinks, ...curatedLinks].join("")}</channel></rss>`,
    {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=300",
      },
    },
  );
}
