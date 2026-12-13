import { NextRequest, NextResponse } from "next/server";
import { getAllPaperCVEs, getPaperCVEsByDoi, getRegistrySummary } from "@/lib/registry";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const doi = searchParams.get("doi");
  const category = searchParams.get("category");
  const severity = searchParams.get("severity");
  const q = searchParams.get("q")?.trim().toLowerCase();

  let items = doi ? getPaperCVEsByDoi(doi) : getAllPaperCVEs();

  if (category) {
    items = items.filter((item) => item.category === category);
  }
  if (severity) {
    items = items.filter((item) => item.severity === severity);
  }
  if (q) {
    items = items.filter(
      (item) =>
        item.id.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.paperTitle.toLowerCase().includes(q) ||
        item.doi.toLowerCase().includes(q) ||
        item.journal.toLowerCase().includes(q) ||
        item.field.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  return NextResponse.json(
    {
      count: items.length,
      summary: getRegistrySummary(),
      items,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    }
  );
}
