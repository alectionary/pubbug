import { libraryRequest } from "@/lib/mirror";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const { status, body } = await libraryRequest(Object.fromEntries(params));
  return Response.json(body, { status, headers: {
    "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "X-Robots-Tag": "noindex",
  } });
}
