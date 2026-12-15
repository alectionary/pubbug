export function GET() {
  return Response.json({ sha: process.env.PUBBUG_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "dev" });
}
