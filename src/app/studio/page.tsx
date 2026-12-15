import { board } from "@/lib/checks";
import { community } from "@/lib/store";
import { feature, workbook } from "@/lib/challenge";
import { Studio } from "@/components/Studio";
export const metadata = {
  title: "Agent Studio · Multi-agent IDE for auditing scientific papers",
  description:
    "Audit scientific papers with parallel Codex and Claude Code threads, instant deterministic forensics (StatCheck, GRIM, arithmetic, tortured phrases), interactive quote highlighting, and a live 21-method proof calculator.",
};
export default async function Page({ searchParams }: {
  searchParams: Promise<{ check?: string }>;
}) {
  const { check } = await searchParams;
  if (!check) return <Studio />;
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
    workbook: check === feature ? workbook : undefined,
  }} />;
}
