import { STATIC_CASES } from "@/lib/ledger";
import { compareWithBunsenSource, loadBunsenSourceIndex } from "@/lib/source-status";

export const dynamic = "force-dynamic";

const SUCCESS_HEADERS = {
  "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
};

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("case");
  const c = STATIC_CASES.find((row) => row.caseId === id && row.origin === "bunsen");
  if (id && !c) return Response.json({ message: "No linked Bunsen record." }, { status: 404 });
  try {
    const byId = await loadBunsenSourceIndex();
    if (c) return Response.json(compareWithBunsenSource(c, byId), { headers: SUCCESS_HEADERS });
    const checks = STATIC_CASES.filter((item) => item.origin === "bunsen" && item.claimRevisionHash).map(
      (item) => compareWithBunsenSource(item, byId),
    );
    return Response.json(
      { checked: checks.length, differences: checks.filter((r) => r.changed) },
      { headers: SUCCESS_HEADERS },
    );
  } catch {
    return Response.json({ message: "Bunsen source status could not be checked." }, { status: 503 });
  }
}
