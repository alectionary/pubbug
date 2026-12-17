import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { buildColabNotebook } from "@/lib/domain/compute";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

function parsePositiveInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const rawCampaign = (sp.get("campaign") || "").trim().toLowerCase();
  const campaignSlug = /^[a-z0-9-]{3,64}$/.test(rawCampaign) ? rawCampaign : undefined;
  const concurrency = parsePositiveInt(sp.get("concurrency"), 1, 1, 4);
  const maxShards = parsePositiveInt(sp.get("maxShards"), 20, 1, 5000);
  const maxMinutes = parsePositiveInt(sp.get("maxMinutes"), 30, 5, 1440);
  const apiBase = process.env.PUBBUG_API_URL || SITE_URL;
  const workerSource = await readFile(
    join(process.cwd(), "public", "colab", "pubbug_colab_worker.py"),
    "utf8",
  ).catch(() => undefined);

  const notebook = buildColabNotebook({
    apiBase,
    campaignSlug,
    concurrency,
    maxShards,
    maxMinutes,
    embeddedWorkerSource: workerSource,
  });

  return new NextResponse(JSON.stringify(notebook, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/x-ipynb+json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="PubBug_Colab_Compute_Donor.ipynb"',
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
}
