import { items, byDoi } from "@/lib/registry";
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const list = (q.get("doi") ? byDoi(q.get("doi")!) : items).filter(
    (i) =>
      JSON.stringify(i)
        .toLowerCase()
        .includes((q.get("q") || "").toLowerCase()) &&
      (!q.get("category") || q.get("category") === i.category),
  );
  return Response.json(
    { count: list.length, items: list },
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}
