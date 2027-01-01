import { extensionCaseId } from "@/lib/domain/extension-case";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { conversationKind } from "@/lib/domain/conversations";
import { commentKinds } from "@/lib/community";
import bundled from "../../../../extension/index.json";
import { paperAliases } from "../../../../zotero/match.mjs";

function keysForPaper(key:string) {
  const matched = bundled.find(row=>row.keys.includes(key));
  if (!matched) return new Set([key]);
  const aliases=paperAliases(matched.keys,matched.doi.toLowerCase());
  return new Set([...aliases.keys()].filter(id=>aliases.get(id)===aliases.get(key)));
}

export const dynamic = "force-dynamic";

export async function GET() {
  const data = await community().catch(() => null);
  const queue = data?.queue || [];
  const comments = data?.comments || [];
  const caseMeta = new Map<string, { status: string; revision: string; challenged: boolean }>();
  for (const c of unifiedCases(data)) {
    const extId = extensionCaseId(c);
    caseMeta.set(extId, {
      status: c.status,
      revision: c.claimRevisionHash || "",
      challenged: Boolean(c.challenges),
    });
  }
  const rows = queue.map(({ number, created, publishedAt, status, draft }) => {
    const key = normalizeIdentifier(draft.doi).toLowerCase();
    const keys = keysForPaper(key);
    if (draft.meta?.pmid) keys.add("pmid:" + draft.meta.pmid);
    if (draft.meta?.pmcid) keys.add(draft.meta.pmcid.toLowerCase());
    const id = "C-" + number;
    const meta = caseMeta.get(id);
    return {
      id,
      doi: draft.doi,
      paperTitle: draft.meta?.paperTitle,
      keys: [...keys],
      title:
        methods[draft.proof.method][0] +
        " · " +
        draft.location,
      corrected: false,
      kind: "finding",
      status: meta?.status || status,
      revision: meta?.revision || String(publishedAt || created),
    };
  });
  const commentRows = comments.map((entry) => {
    const { number, created, publishedAt, status, comment } = entry;
    const reader = conversationKind(entry) === "reader";
    const key = normalizeIdentifier(comment.doi).toLowerCase();
    const keys = keysForPaper(key);
    if (comment.meta?.pmid) keys.add("pmid:" + comment.meta.pmid);
    if (comment.meta?.pmcid) keys.add(comment.meta.pmcid.toLowerCase());
    return {
      id: "D-" + number,
      doi: comment.doi,
      paperTitle: comment.meta?.paperTitle,
      keys: [...keys],
      reader,
      replyTo: comment.replyTo,
      title: reader ? comment.body.replace(/\s+/g, " ").trim().slice(0, 160) :
        (commentKinds[comment.kind] || "Comment") + " · " + comment.location,
      corrected: false,
      kind: "comment",
      status,
      revision: String(publishedAt || created),
    };
  });
  const bundledRows = bundled.map((r) => {
    const meta = caseMeta.get(r.id);
    const baseStatus = "status" in r && typeof r.status === "string" ? r.status : undefined;
    return Object.assign({}, r, {
      status: meta?.status || baseStatus || (r.corrected ? "corrected" : "open"),
      revision: meta?.revision || "",
    });
  });
  return Response.json(
    [...bundledRows, ...rows, ...commentRows].map((r) =>
      Object.assign({}, r, { challenged: Boolean(caseMeta.get(r.id)?.challenged) }),
    ),
    { headers: { "Cache-Control": data ? "public, s-maxage=300" : "public, s-maxage=60", "X-PubBug-Index": data ? "full" : "partial" } },
  );
}
