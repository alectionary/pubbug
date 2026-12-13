import { calculators } from "@/lib/tools";
import { items } from "@/lib/registry";
export default function sitemap() {
  return [
    "/",
    "/community",
    "/agents",
    "/contribute",
    "/extension",
    "/audit",
    ...calculators.map((t) => "/tools/" + t.slug),
    ...items.map((c) => "/pcve/" + c.id),
  ].map((path) => ({ url: "https://pubbug.org" + path }));
}
