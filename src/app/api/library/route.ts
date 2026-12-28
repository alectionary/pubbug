import { libraryRequest } from "@/lib/mirror";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const input = Object.fromEntries(params);
  const result = Object.keys(input).some(k => params.getAll(k).length > 1)
    ? { status: 400, body: { error: "Supply each parameter only once." } }
    : await libraryRequest(input);
  const { status, body } = result;
  const cacheControl = status === 200 && params.has("id")
    ? "public, max-age=300, s-maxage=300, stale-while-revalidate=600"
    : "no-store";
  return Response.json(body, { status, headers: {
    "Access-Control-Allow-Origin": "*", "Cache-Control": cacheControl, "X-Robots-Tag": "noindex",
  } });
}
