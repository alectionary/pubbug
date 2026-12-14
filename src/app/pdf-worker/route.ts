import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-static";
export async function GET() {
  const script = await readFile(
    join(process.cwd(), "node_modules/pdfjs-dist/build/pdf.worker.min.mjs"),
    "utf8",
  );
  return new Response(script, {
    headers: { "Content-Type": "text/javascript" },
  });
}
