import { board } from "@/lib/checks";
import { community } from "@/lib/store";
import { feature, workbook } from "@/lib/challenge";
import { Studio } from "@/components/Studio";
export const metadata = {
  title: "Audit Studio",
  description:
    "Load a paper, check the numbers and review the evidence with Codex, Claude Code, or Google Antigravity.",
};
export default async function Page({ searchParams }: {
  searchParams: Promise<{ check?: string; agent?: string }>;
}) {
  const { check, agent } = await searchParams;
  if (!check) {
    const initialAgent =
      agent === "claude" ||
      agent === "codex" ||
      agent === "agy" ||
      agent === "gemini" ||
      agent === "opencode" ||
      agent === "openai" ||
      agent === "anthropic" ||
      agent === "gemini-api" ||
      agent === "openrouter" ||
      agent === "custom"
        ? agent
        : undefined;
    return initialAgent ? <Studio initialAgent={initialAgent} /> : <Studio />;
  }
  const data = typeof check === "string" && check.startsWith("C-")
    ? await community().catch(() => null) : null;
  const row = board(data).find(c => ("slug" in c ? c.slug : c.id) === check);
  if (!row) return <p role="alert">This check is unavailable. <a href="/checks">Choose another question →</a></p>;
  return <Studio assignment={{
    key: check,
    kind: "slug" in row ? "checks" : "pcve",
    doi: row.doi,
    location: row.location,
    question: row.question,
    ...(check === feature ? { workbook } : {}),
  }} />;
}
