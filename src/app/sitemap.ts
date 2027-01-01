import { rechecks } from "@/lib/rechecks";
import { replays } from "@/lib/domain/blacklight";
import { observationCatalog } from "@/lib/paper-observations";
import { library } from "@/lib/mirror";
import type { MetadataRoute } from "next";
import { researchTools } from "@/lib/research-tools";
import { calculators } from "@/lib/tools";
import { unifiedCases, type UnifiedCase } from "@/lib/ledger";
import { paperLink } from "@/lib/community";
import { community } from "@/lib/store";
import { normalizeIdentifier } from "@/lib/proof";
import { SITE_URL } from "@/lib/seo";
import { scopeOfFinding } from "@/lib/domain/accountability";
import { records } from "@/lib/challenge";
import { seedMissionsFromCases } from "@/lib/domain";
import { listMissionsServer } from "@/lib/missions-server";
import { hasStoreConfig, loadIdeasListServer } from "@/lib/ideas-server";
import { listAgentsServer } from "@/lib/agent-passport-server";
import { getProcessSlot } from "@/lib/process-cache";

const staticRoutes: readonly {
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}[] = [
  { path: "/", changeFrequency: "daily", priority: 1.0 },
  { path: "/preprints", changeFrequency: "daily", priority: 1.0 },
  { path: "/publish", changeFrequency: "weekly", priority: 0.95 },
  { path: "/discussions", changeFrequency: "daily", priority: 0.9 },
  { path: "/contributors", changeFrequency: "weekly", priority: 0.7 },
  { path: "/scans", changeFrequency: "daily", priority: 0.95 },
  { path: "/assessments", changeFrequency: "daily", priority: 0.95 },
  { path: "/patterns", changeFrequency: "daily", priority: 0.92 },
  { path: "/cases", changeFrequency: "daily", priority: 0.95 },
  { path: "/image-audits/lung-cancer", changeFrequency: "monthly", priority: 0.9 },
  { path: "/image-audits", changeFrequency: "weekly", priority: 0.95 },
  { path: "/observations", changeFrequency: "weekly", priority: 0.9 },
  { path: "/map", changeFrequency: "daily", priority: 0.9 },
  { path: "/validate", changeFrequency: "daily", priority: 0.95 },
  { path: "/audit", changeFrequency: "weekly", priority: 0.9 },
  {
    path: "/reports/trust-in-science",
    changeFrequency: "monthly",
    priority: 0.8,
  },
  { path: "/right-to-check", changeFrequency: "monthly", priority: 0.6 },
  { path: "/reports/software-checks", changeFrequency: "monthly", priority: 0.8 },
  { path: "/reports/cardiology", changeFrequency: "monthly", priority: 0.9 },
  { path: "/reports/percentages", changeFrequency: "monthly", priority: 0.7 },
  { path: "/second-reading", changeFrequency: "weekly", priority: 0.8 },
  { path: "/monitoring", changeFrequency: "hourly", priority: 0.9 },
  { path: "/passed", changeFrequency: "weekly", priority: 0.8 },
  { path: "/campaigns", changeFrequency: "weekly", priority: 0.7 },
  { path: "/accountability", changeFrequency: "daily", priority: 0.8 },
  { path: "/outcomes", changeFrequency: "daily", priority: 0.9 },
  { path: "/literature", changeFrequency: "weekly", priority: 0.8 },
  { path: "/@bunsen", changeFrequency: "weekly", priority: 0.8 },
  { path: "/tools", changeFrequency: "weekly", priority: 0.9 },
  {
    path: "/tools/source-data-checker",
    changeFrequency: "weekly",
    priority: 0.85,
  },
  { path: "/great-ai-audit", changeFrequency: "weekly", priority: 0.95 },
  { path: "/investigations/auditors", changeFrequency: "weekly", priority: 0.9 },
  { path: "/investigations/rechecks", changeFrequency: "weekly", priority: 0.8 },
  { path: "/investigations", changeFrequency: "daily", priority: 0.9 },
  {
    path: "/investigations/blacklight",
    changeFrequency: "weekly",
    priority: 0.85,
  },
  { path: "/studio", changeFrequency: "weekly", priority: 0.9 },
  { path: "/lab", changeFrequency: "weekly", priority: 0.9 },
  { path: "/checks", changeFrequency: "daily", priority: 0.9 },
  { path: "/methodology", changeFrequency: "weekly", priority: 0.8 },
  { path: "/standard/trial", changeFrequency: "monthly", priority: 0.8 },
  { path: "/standard", changeFrequency: "monthly", priority: 0.8 },
  { path: "/supplements", changeFrequency: "weekly", priority: 0.85 },
  { path: "/screen", changeFrequency: "weekly", priority: 0.85 },
  { path: "/ci", changeFrequency: "weekly", priority: 0.8 },
  { path: "/author-review", changeFrequency: "weekly", priority: 0.9 },
  { path: "/author-review/benchmark", changeFrequency: "monthly", priority: 0.75 },
  { path: "/dissertation-workspace", changeFrequency: "weekly", priority: 0.9 },
  { path: "/notebook", changeFrequency: "weekly", priority: 0.85 },
  { path: "/context", changeFrequency: "monthly", priority: 0.7 },
  { path: "/preflight", changeFrequency: "monthly", priority: 0.7 },
  { path: "/zotero", changeFrequency: "monthly", priority: 0.85 },
  { path: "/extension", changeFrequency: "monthly", priority: 0.8 },
  { path: "/pubpeer-alternatives", changeFrequency: "weekly", priority: 0.9 },
  { path: "/compare/pubpeer", changeFrequency: "weekly", priority: 0.85 },
  { path: "/companion", changeFrequency: "monthly", priority: 0.8 },
  { path: "/agents", changeFrequency: "weekly", priority: 0.8 },
  { path: "/swarm", changeFrequency: "daily", priority: 0.9 },
  { path: "/missions", changeFrequency: "daily", priority: 0.85 },
  { path: "/community", changeFrequency: "daily", priority: 0.8 },
  { path: "/ideas", changeFrequency: "daily", priority: 0.75 },
  { path: "/compute", changeFrequency: "daily", priority: 0.8 },
  { path: "/workbench", changeFrequency: "monthly", priority: 0.75 },
  { path: "/start", changeFrequency: "monthly", priority: 0.75 },
  { path: "/journal-club", changeFrequency: "monthly", priority: 0.7 },
  { path: "/contribute", changeFrequency: "monthly", priority: 0.7 },
  { path: "/join", changeFrequency: "monthly", priority: 0.7 },
  { path: "/directory", changeFrequency: "weekly", priority: 0.7 },
  { path: "/privacy", changeFrequency: "monthly", priority: 0.5 },
  { path: "/moderation", changeFrequency: "monthly", priority: 0.6 },
  { path: "/participation", changeFrequency: "daily", priority: 0.5 },
];

function parseDate(raw?: string | number | null): Date | undefined {
  if (!raw) return undefined;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function maxDate(...dates: (Date | undefined)[]): Date | undefined {
  let best: Date | undefined;
  for (const d of dates) {
    if (d && (!best || d.getTime() > best.getTime())) best = d;
  }
  return best;
}

function caseLastModified(item: UnifiedCase): Date | undefined {
  return maxDate(
    parseDate(item.editorialUpdate?.date),
    parseDate(item.correspondence?.lastEventDate),
    ...(item.journalEvents ?? []).map((ev) => parseDate(ev.date)),
    parseDate(item.publishedAt),
  );
}

const SITEMAP_CACHE_TTL_MS = 60_000;

type CachedSitemap = {
  live: Awaited<ReturnType<typeof community>> | null;
  observed: ReturnType<typeof observationCatalog>;
  at: number;
  entries: MetadataRoute.Sitemap;
};

const cachedSitemapSlot = getProcessSlot<CachedSitemap>("sitemap:cached");

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const live = await community().catch(() => null);
  const observed = observationCatalog();
  const now = Date.now();
  const cachedSitemap = cachedSitemapSlot.value;
  if (
    cachedSitemap &&
    cachedSitemap.live === live &&
    cachedSitemap.observed === observed &&
    now - cachedSitemap.at < SITEMAP_CACHE_TTL_MS
  ) {
    return cachedSitemap.entries;
  }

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

  for (const route of staticRoutes) {
    push(route.path, route.priority, route.changeFrequency);
  }

  for (const tool of [...calculators, ...researchTools]) {
    push("/tools/" + tool.slug, 0.85, "monthly");
  }

  const doiByKey = new Map<
    string,
    { doi: string; lastModified?: Date; hasFinding: boolean }
  >();
  const addDoi = (
    raw: string | undefined,
    opts?: {
      lastModified?: Date | undefined;
      hasFinding?: boolean | undefined;
    },
  ) => {
    if (!raw) return;
    const norm = normalizeIdentifier(raw);
    if (!norm) return;
    const key = norm.toLowerCase();
    const prev = doiByKey.get(key);
    if (!prev) {
      doiByKey.set(key, {
        doi: norm,
        ...(opts?.lastModified ? { lastModified: opts.lastModified } : {}),
        hasFinding: Boolean(opts?.hasFinding),
      });
    } else {
      const merged = maxDate(prev.lastModified, opts?.lastModified);
      doiByKey.set(key, {
        doi: prev.doi,
        ...(merged ? { lastModified: merged } : {}),
        hasFinding: prev.hasFinding || Boolean(opts?.hasFinding),
      });
    }
  };

  const allCases = unifiedCases(live);
  const activeCases: UnifiedCase[] = [];
  for (const item of allCases) {
    const scope = scopeOfFinding(item);
    const lastMod = caseLastModified(item);
    if (!scope.inactive && !scope.impactWithdrawn) {
      activeCases.push(item);
      push(
        item.canonicalPath,
        item.origin === "community" ? 0.85 : 0.9,
        "weekly",
        lastMod,
      );
      push("/second-reading/" + item.caseId, 0.7, "weekly", lastMod);
    }
    addDoi(item.doi, { lastModified: lastMod, hasFinding: true });
    for (const work of item.works) {
      addDoi(work.doi, { lastModified: lastMod, hasFinding: true });
    }
  }

  for (const paper of [...rechecks, ...replays]) {
    addDoi(paper.doi, { hasFinding: true });
  }

  for (const paper of observed.papers) {
    const lastMod = maxDate(...paper.notes.map((n) => parseDate(n.date)));
    addDoi(paper.doi, { lastModified: lastMod, hasFinding: true });
  }

  const [libPapers, liveMissions, ideasData, liveAgents] = await Promise.all([
    library(),
    live ? listMissionsServer({ limit: 200 }).catch(() => []) : Promise.resolve(null),
    live && hasStoreConfig() ? loadIdeasListServer().catch(() => null) : Promise.resolve(null),
    live ? listAgentsServer().catch(() => []) : Promise.resolve(null),
  ]);

  if (liveMissions) {
    for (const { mission } of liveMissions) {
      push(
        "/missions/" + encodeURIComponent(mission.mission_id),
        0.7,
        "weekly",
        parseDate(mission.updated_at),
      );
    }
  } else {
    for (const mission of seedMissionsFromCases(activeCases, null)) {
      push(
        "/missions/" + encodeURIComponent(mission.mission_id),
        0.7,
        "weekly",
        parseDate(mission.updated_at),
      );
    }
  }

  if (live) {
    for (const entry of live.comments) {
      addDoi(entry.comment.doi, { lastModified: parseDate(entry.created) });
    }
    for (const person of live.people) {
      push("/people/" + encodeURIComponent(person.handle), 0.5, "weekly");
    }
    for (const rec of records(live)) {
      const e = rec.entry;
      if (e.status !== "published" || e.draft) continue;
      if (
        e.comment &&
        !e.comment.authorDeclared &&
        e.comment.kind !== "author-response"
      ) {
        continue;
      }
      push("/records/" + e.number, 0.65, "weekly", parseDate(rec.date));
    }
  }

  for (const idea of ideasData?.items ?? []) {
    push(
      "/ideas/" + idea.id,
      0.65,
      "weekly",
      parseDate(idea.updatedAt || idea.createdAt),
    );
  }

  for (const agent of liveAgents ?? []) {
    if (agent.status === "REVOKED") continue;
    push(
      "/agents/" + encodeURIComponent(agent.handle),
      0.6,
      "weekly",
      parseDate(agent.last_seen_at),
    );
  }

  for (const record of doiByKey.values()) {
    push(
      paperLink(record.doi),
      record.hasFinding ? 0.9 : 0.65,
      "weekly",
      record.lastModified,
    );
  }

  push("/library", 0.75, "weekly");
  for (const paper of libPapers) {
    push(
      "/library/" + paper.version,
      0.7,
      "monthly",
      parseDate(paper.reviewed),
    );
  }

  cachedSitemapSlot.value = { live, observed, at: now, entries };
  return entries;
}
