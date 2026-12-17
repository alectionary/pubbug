import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/guards";
import {
  RegisterNodeSchema,
  buildCliJoinCommand,
  buildColabBootstrapSnippet,
} from "@/lib/domain/compute";
import {
  COMPUTE_CORS_HEADERS,
  callComputeStore,
  computeJson,
  hasComputeStoreConfig,
  hashComputeIp,
} from "@/lib/compute-server";
import { SESSION_COOKIE } from "@/lib/ideas-server";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: COMPUTE_CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  if (!hasComputeStoreConfig()) {
    return computeJson({ error: "Compute pool is temporarily unavailable." }, 503);
  }
  const parsedBody = await parseJsonBody(req);
  if (!parsedBody.ok) {
    return computeJson({ error: "Invalid JSON body." }, 400);
  }
  const parsed = RegisterNodeSchema.safeParse(parsedBody.data);
  if (!parsed.success) {
    return computeJson(
      { error: parsed.error.issues[0]?.message || "Check your compute node settings." },
      400,
    );
  }
  const data = parsed.data;
  const sessionToken = req.cookies.get(SESSION_COOKIE)?.value;
  try {
    const result = await callComputeStore({
      op: "compute_node_register",
      token: sessionToken,
      ip: hashComputeIp(req),
      donorName: data.donorName,
      runtimeKind: data.runtimeKind,
      accelerator: data.accelerator,
      vramGb: data.vramGb,
      cpuCores: data.cpuCores,
      maxConcurrency: data.maxConcurrency,
      budgetCapShards: data.budgetCapShards,
      budgetCapMinutes: data.budgetCapMinutes,
    });
    if (!result.ok) {
      return computeJson(result.body, result.status);
    }
    const workerToken = String(result.body.workerToken || "");
    const apiBase = process.env.PUBBUG_API_URL || SITE_URL;
    const notebookUrl = `${apiBase}/api/compute/notebook?concurrency=${data.maxConcurrency}&maxShards=${data.budgetCapShards}&maxMinutes=${data.budgetCapMinutes}`;
    return computeJson(
      {
        ...result.body,
        notebookUrl,
        colabSnippet: buildColabBootstrapSnippet({
          apiBase,
          token: workerToken,
          concurrency: data.maxConcurrency,
          maxShards: data.budgetCapShards,
          maxMinutes: data.budgetCapMinutes,
        }),
        cliCommand: buildCliJoinCommand({
          apiBase,
          token: workerToken,
          concurrency: data.maxConcurrency,
          maxShards: data.budgetCapShards,
          maxMinutes: data.budgetCapMinutes,
        }),
      },
      201,
    );
  } catch {
    return computeJson({ error: "Unable to register compute node right now." }, 503);
  }
}
