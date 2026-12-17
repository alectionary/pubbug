import { PaperContext } from "@/components/PaperContext";
import { findUnifiedCase } from "@/lib/ledger";
import { community } from "@/lib/store";
import { feature, workbook } from "@/lib/challenge";
import { isWorkflowMode } from "@/lib/studio";
import { Studio } from "@/components/Studio";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Audit Studio · Local scientific paper and manuscript verification",
  description:
    "Pre-check your manuscript, assist a peer review, or verify a published paper locally with Codex, Claude Code, Gemini, or Antigravity.",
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
        "Local-first workspace for pre-submission manuscript checks, peer review assistance, and reproducible paper verification.",
      path: "/studio",
      featureList: [
        "Browser-local PDF and LaTeX extraction",
        "Statistical and spreadsheet verification",
        "Bring-your-own AI agent or API key",
        "Exportable verification receipts",
      ],
    }),
    breadcrumbJsonLd([
      { name: "PubBug", path: "/" },
      { name: "Audit Studio", path: "/studio" },
    ]),
  ];
  const initialAgent =
      agent === "claude" ||
      agent === "codex" ||
      agent === "agy" ||
      agent === "gemini" ||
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
