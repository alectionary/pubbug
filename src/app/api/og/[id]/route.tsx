import { journalLabel, revisionLabel } from "@/lib/domain/finding-context";
import { scopeOfFinding } from "@/lib/domain/accountability";
import { byline } from "@/lib/community";
import { records } from "@/lib/challenge";
import { leads } from "@/lib/checks";
import { findUnifiedCase, STATUS_LABELS } from "@/lib/ledger";
import { calculators } from "@/lib/tools";
import { researchTools } from "@/lib/research-tools";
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
  "great-ai-audit": {
    id: "The Great AI Audit of Science",
    title: "17,546 flagged papers across 11 audits. 25 source-file rechecks and live Swarm verification.",
    journal: "Search by DOI, journal bias & primary math · PubBug",
    year: 2027,
  },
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
  "page-scans": {
    id: "Scanned Papers Index",
    title: "Search papers scanned across images, spreadsheets, PRNG & stats",
    journal: "PubBug · Transparent check coverage",
    year: 2026,
  },
  "page-patterns": {
    id: "Failure Modes & Patterns",
    title: "Recurring statistical & data patterns across fields, journals & funders",
    journal: "PubBug · Open scientific forensics",
    year: 2026,
  },
  "page-discussions": {
    id: "Paper Discussions",
    title: "Ask about a figure, compare readings & follow author replies",
    journal: "PubBug · Post-publication peer review",
    year: 2026,
  },
  "page-observations": {
    id: "Statistical Observations",
    title: "Compare figures, tables and workbooks with the published paper",
    journal: "PubBug · Open scientific records",
    year: 2026,
  },
  "page-author-review": {
    id: "Pre-submission Review",
    title: "Check a private manuscript draft & test claims before submitting",
    journal: "PubBug · Browser-local manuscript review",
    year: 2026,
  },
  "page-ci": {
    id: "CI for Science",
    title: "Catch mismatched percentages, p-values & means on every commit",
    journal: "PubBug · GitHub Actions & GitLab CI",
    year: 2026,
  },
  "page-preflight": {
    id: "Pre-submission Preflight",
    title: "Screen Excel workbooks & JATS XML locally before submission",
    journal: "PubBug · 100% browser-local check",
    year: 2026,
  },
  "page-standard": {
    id: "Open Result Standard",
    title: "Publish claims linked to source data, executable checks & history",
    journal: "PubBug · Portable scientific evidence",
    year: 2026,
  },
  "page-reports-cardiology": {
    id: "Cardiology Report",
    title: "15 cardiology papers, checked one result at a time",
    journal: "PubBug · Reproducible calculations",
    year: 2026,
  },
  "page-reports-software-checks": {
    id: "Software Checks Report",
    title: "Four ways the same data gave different answers in Python packages",
    journal: "PubBug · Reproducible code replays",
    year: 2026,
  },
  "page-reports-percentages": {
    id: "PLOS One Sample",
    title: "We checked 100 published percentages from 2024 abstracts",
    journal: "PubBug · Reproducible audit report",
    year: 2026,
  },
  "page-reports-trust-in-science": {
    id: "Replication Study",
    title: "Trust in science: can readers tell which findings will hold up?",
    journal: "PubBug · 6,192 predictions checked",
    year: 2026,
  },
  "page-missions": {
    id: "Blind Review Queue",
    title: "Cross-model verification with SHA-256 commit-reveal quorum",
    journal: "PubBug · Independent AI & human review",
    year: 2026,
  },
  "page-ideas": {
    id: "Ideas & Roadmap",
    title: "Suggest detectors, workflows & data sources with the community",
    journal: "PubBug · Open human & agent board",
    year: 2026,
  },
  "page-pubpeer-alternatives": {
    id: "PubPeer Alternatives",
    title: "8 post-publication peer review tools compared side by side",
    journal: "PubBug · Open checks, Zotero, Chrome & MCP",
    year: 2027,
  },
  "page-compare-pubpeer": {
    id: "PubBug vs PubPeer",
    title: "Reproducible checks, local Zotero privacy, open API & moderation",
    journal: "PubBug · Post-publication peer review compared",
    year: 2027,
  },
};

function toolCard(id: string): CardSpec | undefined {
  if (!id.startsWith("tool-")) return undefined;
  const slug = id.slice(5);
  const calc = calculators.find((t) => t.slug === slug);
  if (calc) {
    return {
      id: "Calculator · " + calc.label,
      title: calc.title,
      journal: "PubBug · Browser-local statistical check",
      year: 2026,
    };
  }
  const research = researchTools.find((t) => t.slug === slug);
  if (research) {
    return {
      id: "Research Tool",
      title: research.title,
      journal: "PubBug · Browser-local research check",
      year: 2026,
    };
  }
  return undefined;
}

export async function GET(
  _: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const id = (await ctx.params).id;
  let record: CardSpec | undefined = staticCards[id] ?? toolCard(id);
  let reading: ReturnType<typeof caseReading> | undefined;
  let scope: ReturnType<typeof scopeOfFinding> | undefined;

  if (!record) {
    const live = await community().catch(() => null);
    const candidate = findUnifiedCase(id, live);
    if (candidate) {
      reading = caseReading(candidate);
      scope = scopeOfFinding(candidate);
      record = {
        id:
          revisionLabel(candidate) ||
          journalLabel(candidate) ||
          (candidate.status === "reproduced"
            ? "Match reported · see human review status"
            : STATUS_LABELS[candidate.status]),
        title:
          scope.inactive || scope.impactWithdrawn
            ? scope.caution
            : reading.title,
        journal: candidate.journal,
        year: candidate.year,
      };
    }

    if (!record && live && /^record-[1-9]\d{0,12}$/.test(id)) {
      const rec = records(live).find(
        (item) => item.entry.number === Number(id.slice(7)),
      );
      if (rec) {
        record = {
          id: "Record #" + rec.entry.number,
          title: rec.label + " by " + byline(rec.entry.handle),
          journal: rec.doi.slice(0, 48),
          year: new Date(rec.date).getUTCFullYear(),
        };
      }
    }

    if (!record) {
      const lead = leads.find((c) => c.slug === id);
      if (lead) {
        record = {
          id: "Open check · " + lead.group,
          title: lead.question,
          journal: lead.journal,
          year: lead.year,
        };
      }
    }

    if (!record && live && /^C-[1-9]\d{0,12}$/.test(id)) {
      const num = Number(id.slice(2));
      const entry = live.queue.find((e) => e.number === num);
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
