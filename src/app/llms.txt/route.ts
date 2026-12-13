import { task } from "@/lib/task";
export function GET() {
  return new Response(
    task +
      "\n\nFor an independent review choose a reviewQueue entry, read source at location, answer question with a separate calculation and evidence, then return the finding URL to the human. Never submit automatically. Queue: https://pubbug.org/api/community\nSource: https://github.com/dnncha/papercve",
  );
}
