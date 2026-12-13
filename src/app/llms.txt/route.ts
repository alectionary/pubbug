import { task } from "@/lib/task";
export function GET() {
  return new Response(
    task +
      "\n\nOpen reviews: https://pubbug.vercel.app/api/community\nSource: https://github.com/dnncha/papercve",
  );
}
