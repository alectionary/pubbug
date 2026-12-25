import { journalLabel, revisionLabel } from "@/lib/domain/finding-context";
import { scopeOfFinding } from "@/lib/domain/accountability";
import { byline } from "@/lib/community";
import { records } from "@/lib/challenge";
import { leads } from "@/lib/checks";
import { findUnifiedCase, STATUS_LABELS } from "@/lib/ledger";
import { calculators } from "@/lib/tools";
import { ImageResponse } from "next/og";
import { BRAND_MARK_B_PATH, BRAND_MARK_P_PATH } from "@/components/BrandMark";
import { caseReading } from "@/lib/domain/case-reading";
import { community } from "@/lib/store";
import { methods } from "@/lib/proof";

type CardSpec = {
  id: string;
  title: string;
  journal: string;
  year: number;
};

const staticCards: Record<string, CardSpec> = {
  blacklight: {
    id: "Three source files checked",
    title: "Two numerical matches held throughout. One had 11 exceptions. What explains them?",
    journal: "Blacklight replay · PubBug",
    year: 2026,
  },
  challenge: {
    id: "Source data review",
    title: "What explains the offset between these spectra?",
    journal: "Figure 1G · Nature Communications",
    year: 2024,
  },
  supplements: {
    id: "100% browser-local",
    title: "Screen source spreadsheets for PRNG seeds & identical columns",
    journal: "PubBug · .xlsx / .csv / .tsv",
    year: 2026,
  },
  lab: {
    id: "Forensic Lab",
    title: "Inspect blots, spectra, source spreadsheets, math & ML code",
    journal: "PubBug · Open Scientific Forensics",
    year: 2026,
  },
  "tool-source-data-checker": {
    id: "Source Data Forensics",
    title: "Check .xlsx and .csv workbooks for identical or shifted curves",
    journal: "PubBug · Browser-local workbook screen",
    year: 2026,
  },
  "page-audit": {
    id: "Free Paper Checker",
    title: "Scan p-values, GRIM means, percentages & references by DOI",
    journal: "PubBug · DOI, PubMed & arXiv",
    year: 2026,
  },
  "page-screen": {
    id: "Reference Screener",
    title: "Screen up to 100 DOIs, PMIDs or BibTeX entries for retractions",
    journal: "PubBug · Zotero & RIS library audit",
    year: 2026,
  },
  "page-studio": {
    id: "Audit Studio",
    title: "Verify PDFs, spreadsheets, figures & code locally with AI",
    journal: "PubBug · Pre-submission & peer review",
    year: 2026,
  },
  "page-tools": {
    id: "Statistical Calculators",
    title: "GRIM, p-value, 2×2 Fisher, F1, PPV/NPV & source data tools",
    journal: "PubBug · Reproducible math in browser",
    year: 2026,
  },
  "page-cases": {
    id: "Investigation Ledger",
    title: "Open scientific verification cases indexed by DOI & evidence",
    journal: "PubBug · Post-publication peer review",
    year: 2026,
  },
  "page-checks": {
    id: "Open Research Checks",
    title: "Inspect published figures, tables & source data with the community",
    journal: "PubBug · Post-publication peer review",
    year: 2026,
  },
  "page-agents": {
    id: "MCP & CLI",
    title: "Connect Claude Code, Codex, Cursor & Gemini to PubBug",
    journal: "PubBug · Streamable HTTP & local stdio MCP",
    year: 2026,
  },
  "page-extension": {
    id: "Chrome Extension",
    title: "See reproducible paper findings inline on PubMed & Google Scholar",
    journal: "PubBug · 35+ journals · Local matching",
    year: 2026,
  },
  "page-companion": {
    id: "Desktop Companion",
    title: "Run PubBug locally on Mac & Windows with zero-click pairing",
    journal: "PubBug · Signed macOS & Windows CLI bridge",
    year: 2026,
  },
  "page-notebook": {
    id: "Private AI Pre-submission",
    title: "Check your manuscript privately with AI before submitting",
    journal: "PubBug · Free local scan, optional AI review",
    year: 2026,
  },
  "page-community": {
    id: "Community Review",
    title: "Verify or challenge published numerical findings with sources",
    journal: "PubBug · Open post-publication review",
    year: 2026,
  },
  "page-journal-club": {
    id: "30-Minute Journal Club",
    title: "Inspect Figure 1G spectra in pairs and publish a reproducible note",
    journal: "PubBug · Teaching & lab sessions",
    year: 2026,
  },
  "page-workbench": {
    id: "Assumption Workbench",
    title: "Edit published denominators and test how calculations shift",
    journal: "PubBug · Interactive proof replay",
    year: 2026,
  },
  "page-methodology": {
    id: "Methodology & Calibration",
    title: "Detector false-positive rates, corrections & review standards",
    journal: "PubBug · Open scientific verification",
    year: 2026,
  },
};

export async function GET(
  _: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const id = (await ctx.params).id;
  const candidate = staticCards[id] ? undefined : findUnifiedCase(id,await community().catch(()=>null));
  const reading = candidate && caseReading(candidate);
  const scope = candidate && scopeOfFinding(candidate);
  let record: CardSpec | undefined = candidate && reading ? {
    id: revisionLabel(candidate) || journalLabel(candidate) || (candidate.status==="reproduced" ? "Match reported · see human review status" : STATUS_LABELS[candidate.status]),
    title: scope?.inactive || scope?.impactWithdrawn ? scope.caution : reading.title,
    journal: candidate.journal,
    year: candidate.year
  } : staticCards[id];

  if (!record && id.startsWith("tool-")) {
    const slug = id.slice(5);
    const calc = calculators.find((t) => t.slug === slug);
    if (calc) {
      record = {
        id: "Calculator · " + calc.label,
        title: calc.title,
        journal: "PubBug · Browser-local statistical check",
        year: 2026,
      };
    }
  }

  if (!record && /^record-[1-9]\d{0,12}$/.test(id)) {
    const rec = records(await community()).find(
      (item) => item.entry.number === Number(id.slice(7)),
    );
    if (rec)
      record = {
        id: "Record #" + rec.entry.number,
        title: rec.label + " by " + byline(rec.entry.handle),
        journal: rec.doi.slice(0, 48),
        year: new Date(rec.date).getUTCFullYear(),
      };
  }

  if (!record) {
    const lead = leads.find((c) => c.slug === id);
    if (lead)
      record = {
        id: "Open check · " + lead.group,
        title: lead.question,
        journal: lead.journal,
        year: lead.year,
      };
  }

  if (!record && /^C-[1-9]\d{0,12}$/.test(id)) {
    const num = Number(id.slice(2));
    const entry = await community()
      .then((d) => d.queue.find((e) => e.number === num))
      .catch(() => undefined);
    if (entry) {
      const cat = methods[entry.draft.proof.method][0];
      record = {
        id,
        title: cat + " · " + entry.draft.location,
        journal: entry.draft.meta?.journal || entry.draft.doi,
        year:
          entry.draft.meta?.year || new Date(entry.created).getUTCFullYear(),
      };
    }
  }

  if (!record) return new Response("Unknown finding", { status: 404 });
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "42px 64px",
          width: "100%",
          height: "100%",
          background: "#0b0d12",
          color: "#f6f5f1",
          borderTop: "10px solid #2f5cf0",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 14,
              fontSize: 30,
              fontWeight: 700,
              color: "#f6f5f1",
            }}
          >
            <svg
              width="34"
              height="34"
              viewBox="0 0 100 100"
              fill="#f6f5f1"
              style={{ display: "flex" }}
            >
              <path d={BRAND_MARK_P_PATH} />
              <path fillRule="evenodd" d={BRAND_MARK_B_PATH} />
            </svg>
            <span>PubBug</span>
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 24,
              color: "#8cabff",
              background: "#162245",
              padding: "8px 18px",
              borderRadius: 999,
            }}
          >
            {reading ? "Review status · " + record.id : record.id}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            fontSize: record.title.length > 86 ? 40 : 50,
            fontWeight: 600,
            lineHeight: 1.12,
            letterSpacing: "-0.03em",
            color: "#f6f5f1",
          }}
        >
          {record.title}
        </div>
        {reading && !scope?.inactive && !scope?.impactWithdrawn && <div style={{display:"flex",fontSize:reading.lead.length > 220 ? 21 : 24,lineHeight:1.26,color:"#d8e2ff"}}>
          {reading.lead}
        </div>}
        {scope && <div style={{display:"flex",fontSize:22,color:"#ffda94"}}>{scope.context?.limit || scope.caution}</div>}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #252936",
            paddingTop: 24,
            fontSize: 22,
            color: "#a9a8a0",
          }}
        >
          <div style={{ display: "flex" }}>{`${record.journal.slice(0,46)} · ${record.year || ""}`}</div>
          <div style={{ display: "flex", color: "#8cabff" }}>{reading ? "Check the evidence · pubbug.org" : "pubbug.org"}</div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control":
          "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
      },
    },
  );
}
