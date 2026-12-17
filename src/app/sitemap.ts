import { paperLink } from "@/lib/community";
import { leads } from "@/lib/checks";
import { STATIC_CASES } from "@/lib/ledger";
import { items } from "@/lib/registry";
import { calculators } from "@/lib/tools";

export default function sitemap() {
  const uniqueDois = [...new Set([...items.map((c) => c.doi), ...STATIC_CASES.map((c) => c.doi)].filter(Boolean))];
  const uniqueBugs = [...new Set(STATIC_CASES.map((c) => c.slug))];
  return [
    "/",
    "/start",
    "/weekly",
    "/join",
    "/notebook",
    "/lab",
    "/journal-club",
    "/checks",
    ...leads.map((c) => "/checks/" + c.slug),
    ...uniqueBugs.map((slug) => "/bug/" + slug),
    "/workbench",
    "/studio",
    "/screen",
    "/community",
    "/ideas",
    "/agents",
    "/contribute",
    "/extension",
    "/audit",
    "/tools",
    "/tools/source-data-checker",
    "/supplements",
    ...calculators.map((t) => "/tools/" + t.slug),
    ...items.map((c) => "/pcve/" + c.id),
    ...uniqueDois.map((doi) => paperLink(doi)),
    "/llms.txt",
    "/research.txt",
    "/join.txt",
    "/openapi.json",
    "/papers.json",
    "/records.json",
    "/recomputes.json",
    "/sources.json",
    "/leaderboard.json",
  ].map((path) => ({ url: "https://pubbug.org" + path }));
}
