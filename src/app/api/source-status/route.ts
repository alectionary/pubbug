import { STATIC_CASES } from "@/lib/ledger";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("case");
  const c = STATIC_CASES.find((row) => row.caseId === id && row.origin === "bunsen");
  if (id && !c) return Response.json({ message: "No linked Bunsen record." }, { status: 404 });
  try {
    if (process.env.PUBBUG_LIVE === "0") throw Error("Offline");
    const res = await fetch("https://bunsen.science/audits/ledger.json", {
      signal: AbortSignal.timeout(7000),
      next: { revalidate: 600 },
    });
    if (!res.ok) throw Error();
    const ledger = await res.json();
    if (ledger.schema !== "bunsen.case.ledger.v1") throw Error();
    const rows: { caseId: string; claimRevisionHash: string; doi: string; status: string }[] = ledger.cases;
    if (!Array.isArray(rows) || !rows.length) throw Error();
    const compare = (item: (typeof STATIC_CASES)[number]) => {
      const source = rows.find((r) => r.caseId === item.caseId);
      const same = Boolean(
        source &&
        source.claimRevisionHash &&
        source.claimRevisionHash === item.claimRevisionHash &&
        source.doi?.toLowerCase() === item.doi.toLowerCase(),
      );
      const changed =
        !same ||
        ["withdrawn", "overturned", "corrected", "retracted"].some(
          (status) => (source?.status === status) !== ((item.sourceStatus || item.baseStatus) === status),
        );
      return {
        id: item.caseId,
        changed,
        revision: source?.claimRevisionHash ?? null,
        message: !source
          ? "No entry in the current Bunsen catalogue. This alone does not establish withdrawal."
          : changed
            ? "Version or publication status differs. Check the original before relying on this copy."
            : "The claim revision and publication status agree with Bunsen.",
      };
    };
    if (c) return Response.json(compare(c));
    const checks = STATIC_CASES.filter((item) => item.origin === "bunsen" && item.claimRevisionHash).map(
      compare,
    );
    return Response.json({ checked: checks.length, differences: checks.filter((r) => r.changed) });
  } catch {
    return Response.json({ message: "Bunsen source status could not be checked." }, { status: 503 });
  }
}
