#!/usr/bin/env node
const [, , command, ...rest] = process.argv;
const apiBase = process.env.PAPERCVE_API_URL || "https://papercve.vercel.app";

async function main() {
  if (!command || command === "--help" || command === "-h") {
    console.log("PaperCVE CLI — Open CVE Database for Scientific Papers");
    console.log("");
    console.log("Usage:");
    console.log("  node bin/papercve.mjs audit <doi-or-arxiv-id>");
    console.log("  node bin/papercve.mjs lookup <doi>");
    console.log("  node bin/papercve.mjs list");
    process.exit(0);
  }

  if (command === "list") {
    const res = await fetch(`${apiBase}/api/pcves`);
    const data = await res.json();
    for (const item of data.items ?? []) {
      console.log(`${item.id}  [${item.severity}]  ${item.title}`);
      console.log(`   DOI: ${item.doi} · ${item.journal} (${item.publishedYear})`);
    }
    return;
  }

  if (command === "lookup") {
    const doi = rest.join(" ").trim();
    if (!doi) {
      console.error("Provide a DOI to look up.");
      process.exit(1);
    }
    const res = await fetch(`${apiBase}/api/pcves?doi=${encodeURIComponent(doi)}`);
    const data = await res.json();
    if (!data.items || data.items.length === 0) {
      console.log(`No verified PaperCVEs found for DOI: ${doi}`);
      return;
    }
    console.log(JSON.stringify(data.items, null, 2));
    return;
  }

  if (command === "audit") {
    const target = rest.join(" ").trim();
    if (!target) {
      console.error("Provide a DOI, arXiv ID, PubMed ID, or text excerpt to audit.");
      process.exit(1);
    }
    const res = await fetch(`${apiBase}/api/audit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: target }),
    });
    const report = await res.json();
    if (!res.ok) {
      console.error("Audit failed:", report.error ?? res.statusText);
      process.exit(1);
    }
    console.log(`Paper: ${report.paper.title}`);
    console.log(`Journal: ${report.paper.journal} (${report.paper.publishedYear}) · DOI: ${report.paper.doi}`);
    console.log(`Source: ${report.paper.fullTextSource} (${report.scannedCharCount} chars)`);
    console.log(`Retracted: ${report.paper.isRetracted ? "YES" : "No"}`);
    console.log(`Retracted References: ${report.paper.retractedReferences.length} / ${report.paper.totalReferencesChecked}`);
    console.log(`StatCheck Errors: ${report.statChecks.length}`);
    console.log(`GRIM Impossibilities: ${report.grimChecks.length}`);
    console.log(`Tortured Phrases / LLM Leaks: ${report.phraseChecks.length}`);
    for (const f of [...report.statChecks, ...report.grimChecks, ...report.phraseChecks]) {
      console.log(` - ${f.explanation || f.phrase}`);
    }
    return;
  }

  console.error(`Unknown command: ${command}`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
