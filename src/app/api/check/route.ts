import { calculate, validate } from "@/lib/proof";
export async function POST(request: Request) {
  try {
    const body = await request.json();
    return Response.json(body.proof ? validate(body) : calculate(body));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
