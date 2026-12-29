/**
 * Browser-pure 6-section VERIFICATION-APPENDIX.md Markdown renderer
 * (ZERO `node:*` imports; runs identically in browser and Node.js).
 */
import type { WorkspaceStatus } from "./types";
import { buildAiDisclosure } from "./exporters-core";
import { scanOutboundEgress } from "./gates-core";

export const DEFAULT_DOSSIER_FILENAME = "VERIFICATION-APPENDIX.md";

export function renderDossierMarkdown(status: WorkspaceStatus): string {
  const { manifest, chapters, lastCheck, summary } = status;
  const lines: string[] = [];

  lines.push(`# Dissertation Verification & Reproducibility Appendix`);
  lines.push("");
  lines.push(`- **Title:** ${manifest.title || "Untitled Dissertation"}`);
  if (manifest.author) lines.push(`- **Author:** ${manifest.author}`);
  lines.push(`- **Workflow Mode:** \`${manifest.mode || "author_draft"}\``);
  lines.push(`- **Generated At:** ${new Date().toISOString()}`);
  lines.push(
    `- **Verification Engine:** ${lastCheck?.engine ? `PubBug ${lastCheck.engine.pubbugVersion || "unknown"} (\`engine ${lastCheck.engine.engineHash || ""}\`)` : "Not yet run (run `pubbug dissertation check`)"}`,
  );
  lines.push(
    `- **Deterministic Engine Boundary:** Core PubBug checks run locally (\`allow_network: false\`); files are only sent externally if you opt into AI assistance.`,
  );
  lines.push("");

  lines.push("## 1. Chapter Readiness Summary");
  lines.push("");
  lines.push(
    `Verified: **${summary.verified}/${summary.totalChapters}** | Stale: **${summary.stale}** | Drafting/Ready: **${summary.drafting + summary.ready}** | Planned: **${summary.planned}** | Open Disagreements: **${summary.openDisagreements}**`,
  );
  lines.push("");
  lines.push("| Chapter | Status | Sources | Deterministic Flags | Stale Exhibits | Open Disagreements |");
  lines.push("| --- | --- | --- | ---: | ---: | ---: |");

  const runByChapter = new Map((lastCheck?.chapters || []).map((c) => [c.chapterId, c]));
  for (const ch of chapters) {
    const run = runByChapter.get(ch.id);
    const flagCount = run ? run.totalFlags : "—";
    const sourcesLabel = ch.sources.length > 0 ? ch.sources.map((s) => `\`${s}\``).join(", ") : "_none_";
    lines.push(
      `| ${ch.title || ch.id} (\`${ch.id}\`) | \`${ch.status}\` | ${sourcesLabel} | ${flagCount} | ${ch.staleness.staleCount} | ${ch.openDisagreements} |`,
    );
  }
  lines.push("");

  lines.push("## 2. Exhibit Freshness & Provenance Bindings");
  lines.push("");
  const cov = status.bindingCoverage;
  if (cov && cov.detectedCount > 0) {
    const pct = cov.coverageRatio !== null ? `${Math.round(cov.coverageRatio * 100)}%` : "—";
    lines.push(
      `Exhibit Binding Coverage: **${cov.boundCount}/${cov.detectedCount}** detected exhibits bound (${pct}; ${cov.unboundCount} unbound).`,
    );
    lines.push("");
  }
  const allBindings = chapters.flatMap((ch) =>
    ch.staleness.bindings.map((b) => ({ chapterId: ch.id, ...b })),
  );
  if (allBindings.length === 0) {
    lines.push("_No exhibit-to-output bindings declared yet in `thesis.yaml`._");
  } else {
    lines.push("| Chapter | Exhibit | State | Output Files | Pinned SHA-256 |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const b of allBindings) {
      const sha = b.pinned_output_sha256 ? `\`${b.pinned_output_sha256.slice(0, 12)}\`` : "_unpinned_";
      lines.push(
        `| \`${b.chapterId}\` | ${b.exhibit} | \`${b.state}\` | ${b.output_files.map((f) => `\`${f}\``).join(", ")} | ${sha} |`,
      );
    }
  }
  lines.push("");

  lines.push("## 3. Deterministic PubBug Findings & Cross-Chapter Alerts");
  lines.push("");
  const allFindings: Array<Record<string, unknown>> = [];
  for (const ch of lastCheck?.chapters || []) {
    for (const f of ch.findings || []) {
      allFindings.push({ chapterId: ch.chapterId, ...f });
    }
  }
  const sampleAlerts = lastCheck?.rollup?.sampleAlerts || [];
  if (allFindings.length === 0 && sampleAlerts.length === 0) {
    lines.push(
      lastCheck
        ? "No deterministic discrepancies or cross-chapter sample-size alerts reported in the latest check."
        : "_No check has been run yet._",
    );
  } else {
    for (const f of allFindings) {
      lines.push(
        `- **[${String(f.severity || "")}] \`${String(f.chapterId || "")}\` (${String(f.detector || "")})** — ${String(f.label || "")}: \`${String(f.excerpt || "").slice(0, 180)}\``,
      );
    }
    for (const a of sampleAlerts) {
      lines.push(`- **[${a.severity}] \`${a.chapterId}\` (${a.kind})** — ${a.message}`);
    }
  }
  lines.push("");

  lines.push("## 4. Compute & Reproduction Jobs");
  lines.push("");
  const jobs = manifest.jobs || [];
  if (jobs.length === 0) {
    lines.push("_No compute jobs declared in `thesis.yaml`._");
  } else {
    lines.push("| Job | Chapter | Design Coverage | Last Exit | Determinism (2x) | Last Run |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const j of jobs) {
      const jobCov =
        j.design_count !== undefined
          ? `${j.run_count ?? 0} of ${j.design_count}`
          : "—";
      const det = j.last_rehearsal
        ? j.last_rehearsal.deterministic
          ? "deterministic"
          : `non-deterministic (${(j.last_rehearsal.diff_files || []).length} diff)`
        : "not rehearsed";
      lines.push(
        `| \`${j.id}\` | \`${j.chapter}\` | ${jobCov} | ${j.last_exit_code ?? "not run"} | ${det} | ${j.last_run_at || "—"} |`,
      );
    }
  }
  const pf = lastCheck?.preflight;
  if (pf && pf.summary.total > 0) {
    lines.push("");
    lines.push(
      `Static script preflight: **${pf.summary.defects}** portability defect(s), **${pf.summary.normalizations}** normalization suggestion(s) across ${pf.scannedFiles.length} script(s).`,
    );
  }
  lines.push("");

  lines.push("## 5. Disagreements & Blocker Decisions");
  lines.push("");
  const disagreements = manifest.disagreements || [];
  const blockers = manifest.blockers || [];
  if (disagreements.length === 0 && blockers.length === 0) {
    lines.push("_No disagreements or blockers recorded._");
  } else {
    for (const d of disagreements) {
      lines.push(
        `- **Disagreement \`${d.id}\` (\`${d.chapter || "—"}\`, ${d.exhibit || "general"}) — \`${d.status}\`**: reported \`${d.reported || ""}\` vs computed \`${d.computed || ""}\`. ${d.resolution || ""}`,
      );
    }
    for (const b of blockers) {
      lines.push(
        `- **Blocker \`${b.id || "recorded"}\` (\`${b.chapter || "—"}\`, \`${b.kind || "blocker"}\`)**: ${b.source_path ? `${b.source_path} → ${b.fallback || "unblocked"}` : b.reason || "recorded"}. ${b.decision?.summary || ""}`,
      );
    }
  }
  lines.push("");

  const aiDisclosure = buildAiDisclosure(status);
  lines.push("## 6. Explicit Unchecked Scope & Limitations");
  lines.push("");
  const plannedChapters = chapters.filter((c) => c.status === "planned").map((c) => c.id);
  const unverifiedChapters = chapters.filter((c) => c.status !== "verified").map((c) => c.id);
  lines.push(
    `- **Planned / unstarted chapters:** ${plannedChapters.length > 0 ? plannedChapters.map((id) => `\`${id}\``).join(", ") : "None"}`,
  );
  lines.push(
    `- **Not yet verified chapters:** ${unverifiedChapters.length > 0 ? unverifiedChapters.map((id) => `\`${id}\``).join(", ") : "None"}`,
  );
  if (status.coverage_warning?.message) {
    lines.push(`- **Incomplete scan coverage:** ${status.coverage_warning.message}`);
  }
  lines.push(`- **AI assistance disclosure:** ${aiDisclosure.statement}`);
  lines.push(
    "- **Methodological boundary:** Passing deterministic arithmetic, statistical, freshness, and code checks does not establish raw data provenance, causal identification, or substantive theoretical validity.",
  );
  lines.push("");

  const rawMarkdown = lines.join("\n");
  const egress = scanOutboundEgress(rawMarkdown);
  return egress.clean ? rawMarkdown : egress.redactedText;
}
