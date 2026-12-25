import { observationCatalog } from "@/lib/paper-observations";
import { library } from "@/lib/mirror";
import type { MetadataRoute } from "next";
import { researchTools } from "@/lib/research-tools";
import { calculators } from "@/lib/tools";
import { unifiedCases } from "@/lib/ledger";
import { paperLink } from "@/lib/community";
import { community } from "@/lib/store";
import { records } from "@/lib/challenge";
import { normalizeIdentifier } from "@/lib/proof";
import { SITE_URL } from "@/lib/seo";

const staticRoutes: readonly {
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}[] = [
  { path: "/", changeFrequency: "daily", priority: 1.0 },
  { path: "/scans", changeFrequency: "daily", priority: 0.95 },
  { path: "/assessments", changeFrequency: "daily", priority: 0.95 },
  { path: "/patterns", changeFrequency: "daily", priority: 0.92 },
  { path: "/map", changeFrequency: "daily", priority: 0.9 },
  { path: "/validate", changeFrequency: "daily", priority: 0.95 },
  { path: "/audit", changeFrequency: "weekly", priority: 0.9 },
  { path: "/reports/trust-in-science", changeFrequency: "monthly", priority: 0.8 },
  { path: "/right-to-check", changeFrequency: "monthly", priority: 0.6 },
  { path: "/reports/percentages", changeFrequency: "monthly", priority: 0.7 },
  { path: "/second-reading", changeFrequency: "weekly", priority: 0.8 },
  { path: "/monitoring", changeFrequency: "hourly", priority: 0.9 },
  { path: "/passed", changeFrequency: "weekly", priority: 0.8 },
  { path: "/campaigns", changeFrequency: "weekly", priority: 0.7 },
  { path: "/accountability", changeFrequency: "daily", priority: 0.8 },
  { path: "/outcomes", changeFrequency: "daily", priority: 0.9 },
  { path: "/tools", changeFrequency: "weekly", priority: 0.9 },
  { path: "/tools/source-data-checker", changeFrequency: "weekly", priority: 0.85 },
  { path: "/investigations", changeFrequency: "daily", priority: 0.9 },
  { path: "/investigations/blacklight", changeFrequency: "weekly", priority: 0.85 },
  { path: "/studio", changeFrequency: "weekly", priority: 0.9 },
  { path: "/lab", changeFrequency: "weekly", priority: 0.9 },
  { path: "/cases", changeFrequency: "daily", priority: 0.9 },
  { path: "/checks", changeFrequency: "daily", priority: 0.9 },
  { path: "/methodology", changeFrequency: "weekly", priority: 0.8 },
  { path: "/standard/trial", changeFrequency: "monthly", priority: 0.8 },
  { path: "/standard", changeFrequency: "monthly", priority: 0.8 },
  { path: "/supplements", changeFrequency: "weekly", priority: 0.85 },
  { path: "/screen", changeFrequency: "weekly", priority: 0.85 },
  { path: "/ci", changeFrequency: "weekly", priority: 0.8 },
  { path: "/author-review", changeFrequency: "weekly", priority: 0.9 },
  { path: "/notebook", changeFrequency: "weekly", priority: 0.85 },
  { path: "/extension", changeFrequency: "monthly", priority: 0.8 },
  { path: "/companion", changeFrequency: "monthly", priority: 0.8 },
  { path: "/agents", changeFrequency: "weekly", priority: 0.8 },
  { path: "/missions", changeFrequency: "daily", priority: 0.85 },
  { path: "/community", changeFrequency: "daily", priority: 0.8 },
  { path: "/ideas", changeFrequency: "daily", priority: 0.75 },
  { path: "/compute", changeFrequency: "daily", priority: 0.8 },
  { path: "/workbench", changeFrequency: "monthly", priority: 0.75 },
  { path: "/start", changeFrequency: "monthly", priority: 0.75 },
  { path: "/journal-club", changeFrequency: "monthly", priority: 0.7 },
  { path: "/contribute", changeFrequency: "monthly", priority: 0.7 },
  { path: "/join", changeFrequency: "monthly", priority: 0.7 },
  { path: "/moderation", changeFrequency: "monthly", priority: 0.6 },
  { path: "/participation", changeFrequency: "daily", priority: 0.5 },
  { path: "/llms.txt", changeFrequency: "weekly", priority: 0.5 },
  { path: "/agent", changeFrequency: "weekly", priority: 0.65 },
  { path: "/research.txt", changeFrequency: "weekly", priority: 0.5 },
  { path: "/join.txt", changeFrequency: "weekly", priority: 0.5 },
  { path: "/openapi.json", changeFrequency: "weekly", priority: 0.5 },
];

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const live = await community().catch(() => null);
  const seen = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];

  const push = (
    path: string,
    priority: number,
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"],
    lastModified?: Date,
  ) => {
    const url = SITE_URL + path;
    if (seen.has(url)) return;
    seen.add(url);
    entries.push({
      url,
      changeFrequency,
      priority,
      ...(lastModified ? { lastModified } : {}),
    });
  };

  push("/library", 0.9, "weekly");
  for (const paper of await library()) push("/library/" + paper.version, 0.8, "monthly");

  for (const route of staticRoutes) {
    push(route.path, route.priority, route.changeFrequency);
  }

  for (const tool of [...calculators,...researchTools]) {
    push("/tools/" + tool.slug, 0.85, "monthly");
  }

  const doiByKey = new Map<string, string>();
  const addDoi = (raw: string | undefined) => {
    if (!raw) return;
    const norm = normalizeIdentifier(raw);
    if (!norm) return;
    const key = norm.toLowerCase();
    if (!doiByKey.has(key)) doiByKey.set(key, norm);
  };

  for (const item of unifiedCases(live)) {
    push(item.canonicalPath, item.origin === "community" ? 0.75 : 0.8, "weekly");
    addDoi(item.doi);
  }

  if (live) {
    for (const entry of live.comments) {
      addDoi(entry.comment.doi);
    }
    for (const rec of records(live)) {
      push(
        "/records/" + rec.entry.number,
        0.65,
        "monthly",
        new Date(rec.date),
      );
    }
    for (const person of live.people) {
      push("/people/" + person.handle, 0.5, "weekly");
    }
  }

  push("/observations", 0.8, "weekly");
  for (const paper of observationCatalog().papers) addDoi(paper.doi);
  for (const doi of doiByKey.values()) {
    push(paperLink(doi), 0.75, "weekly");
  }

  return entries;
}
