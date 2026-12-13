export function GET() {
  return Response.json({ sha: process.env.PUBBUG_SHA || "dev" });
}
