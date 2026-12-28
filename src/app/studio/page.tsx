import { PaperContext } from "@/components/PaperContext";
import { findUnifiedCase } from "@/lib/ledger";
import { community } from "@/lib/store";
import { feature, workbook } from "@/lib/challenge";
import { isWorkflowMode } from "@/lib/studio-meta";
import { Studio } from "@/components/Studio";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Audit Studio · Check a paper or draft on your device",
  description:
    "Check your draft, support a peer review, or test a published paper on your device with Codex, Claude Code, Gemini, Grok Build, or Antigravity.",
  path: "/studio",
  ogImage: {
    url: "/api/og/page-studio",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Audit Studio",
  },
});

export default async function Page({ searchParams }: {
  searchParams: Promise<{ q?: string; check?: string; agent?: string; mode?: string }>;
}) {
  const { q, check, agent, mode } = await searchParams;
  const initialWorkflow = isWorkflowMode(mode) ? mode : undefined;
  const schema = [
    webApplicationJsonLd({
      name: "PubBug Audit Studio",
      description:
        "Check drafts before submission, support peer reviews, and test published papers on your device.",
      path: "/studio",
      featureList: [
        "Read PDF and LaTeX files in your browser",
        "Check statistics and spreadsheets",
        "Use your own AI agent or API key",
        "Exportable check reports",
      ],
    }),
    breadcrumbJsonLd([
      { name: "PubBug", path: "/" },
      { name: "Audit Studio", path: "/studio" },
    ]),
  ];
  const initialAgent =
      agent === "grok-build" || agent === "cursor"
        ? "grok"
        : agent === "claude" ||
            agent === "codex" ||
            agent === "agy" ||
            agent === "gemini" ||
            agent === "grok" ||
            agent === "opencode" ||
            agent === "acp" ||
            agent === "openai" ||
            agent === "anthropic" ||
            agent === "gemini-api" ||
            agent === "openrouter" ||
            agent === "custom"
          ? agent
          : undefined;
  if (!check) {
    return (
      <>
        <JsonLd data={schema} />
        <PaperContext query={q} task="Audit Studio" />
        <Studio
          {...(initialAgent ? { initialAgent } : {})}
          {...(initialWorkflow ? { initialWorkflow } : {})}
        />
      </>
    );
  }
  const data = typeof check === "string" && check.startsWith("C-")
    ? await community().catch(() => null) : null;
  const row = typeof check === "string" ? findUnifiedCase(check, data) : undefined;
  if (!row) return <p role="alert">This check is unavailable. <a href="/checks">Choose another question</a></p>;
  return (
    <>
      <JsonLd data={schema} />
      <Studio initialAgent={initialAgent} assignment={{
        key: check,
        kind: row.pbId || row.origin === "community" ? "pcve" : "checks",
        doi: row.doi,
        location: row.location,
        question: row.question,
        ...(check === feature ? { workbook } : {}),
      }} />
    </>
  );
}
