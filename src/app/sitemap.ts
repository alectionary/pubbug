import { items } from "@/lib/registry";
export default function sitemap() {
  return [
    "/",
    "/community",
    "/agents",
    "/contribute",
    "/audit",
    ...items.map((c) => "/pcve/" + c.id),
  ].map((path) => ({ url: "https://pubbug.org" + path }));
}
