import { task } from "@/lib/task";
export function GET() {
  return new Response(
    task +
      "\n\nPublished community work: https://pubbug.org/api/community\nSource: https://github.com/dnncha/papercve",
  );
}
