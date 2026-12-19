import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { methods, normalizeIdentifier } from "@/lib/proof";
import { commentKinds } from "@/lib/community";
import bundled from "../../../../extension/index.json";

export const dynamic = "force-dynamic";

export async function GET() {
  const data = await community().catch(() => null);
  if (!data) {
    return Response.json(
      bundled.map((r) => ({ ...r, challenged: false })),
      { headers: { "Cache-Control": "public, s-maxage=60" } },
    );
  }
  const { queue, comments } = data;
  const challenged = new Set(unifiedCases(data).filter(c=>c.challenges).map(c=>c.pbId || (c.origin==="community" ? c.caseId : "CHK-"+c.slug)));
  const rows = queue.map(({ number, draft }) => {
    const key = normalizeIdentifier(draft.doi).toLowerCase();
    const matched = bundled.find((r) => r.keys.includes(key));
    const keys = new Set<string>(matched?.keys || [key]);
    if (draft.meta?.pmid) keys.add("pmid:" + draft.meta.pmid);
    if (draft.meta?.pmcid) keys.add(draft.meta.pmcid.toLowerCase());
    return {
      id: "C-" + number,
      doi: draft.doi,
      paperTitle: draft.meta?.paperTitle,
      keys: [...keys],
      title:
        methods[draft.proof.method][0] +
        " · " +
        draft.location,
      corrected: false,
      kind: "finding",
    };
  });
  const commentRows = comments.map(({ number, comment }) => {
    const key = normalizeIdentifier(comment.doi).toLowerCase();
    const matched = bundled.find((r) => r.keys.includes(key));
    const keys = new Set<string>(matched?.keys || [key]);
    if (comment.meta?.pmid) keys.add("pmid:" + comment.meta.pmid);
    if (comment.meta?.pmcid) keys.add(comment.meta.pmcid.toLowerCase());
    return {
      id: "D-" + number,
      doi: comment.doi,
      paperTitle: comment.meta?.paperTitle,
      keys: [...keys],
      title:
        (commentKinds[comment.kind] || "Comment") + " · " + comment.location,
      corrected: false,
      kind: "comment",
    };
  });
  return Response.json(
    [...bundled, ...rows, ...commentRows].map((r) =>
      Object.assign({}, r, { challenged: challenged.has(r.id) }),
    ),
    { headers: { "Cache-Control": "public, s-maxage=300" } },
  );
}
