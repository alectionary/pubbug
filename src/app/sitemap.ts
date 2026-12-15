import { leads } from "@/lib/checks";
import { calculators } from "@/lib/tools";
import { items } from "@/lib/registry";
import { paperLink } from "@/lib/community";
export default function sitemap() {
  const uniqueDois = [...new Set(items.map((c) => c.doi))];
  return [
    "/",
    "/row", "/start", "/weekly", "/join", "/notebook",
    "/lab",
    "/challenge",
    "/journal-club",
    "/checks",
    ...leads.map(c => "/checks/" + c.slug),
    "/workbench",
    "/studio",
    "/screen",
    "/community",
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
  ].map((path) => ({ url: "https://pubbug.org" + path }));
}
