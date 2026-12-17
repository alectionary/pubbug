import { byline } from "@/lib/community";
import { records } from "@/lib/challenge";
import { leads } from "@/lib/checks";
import { findUnifiedCase, STATUS_LABELS } from "@/lib/ledger";
import { ImageResponse } from "next/og";
import { BRAND_MARK_B_PATH, BRAND_MARK_P_PATH } from "@/components/BrandMark";
import { findCase } from "@/lib/registry";
import { community } from "@/lib/store";
import { methods } from "@/lib/proof";

export async function GET(
  _: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const id = (await ctx.params).id;
  let record: { id: string; title: string; journal: string; year: number } | undefined =
    findCase(id);
  if (id === "challenge")
    record = {
      id: "Source data review",
      title: "What explains the offset between these spectra?",
      journal: "Figure 1G · Nature Communications",
      year: 2024,
    };
  if (id === "supplements")
    record = {
      id: "100% browser-local",
      title: "Screen source spreadsheets for PRNG seeds & cloned columns",
      journal: "PubBug · .xlsx / .csv / .tsv",
      year: 2026,
    };
  if (id === "lab")
    record = {
      id: "Forensic Lab",
      title: "Inspect blots, spectra, source spreadsheets, math & ML code",
      journal: "PubBug · Open Scientific Forensics",
      year: 2026,
    };
  if (/^record-[1-9]\d{0,12}$/.test(id)) {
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
  const lead = leads.find((c) => c.slug === id);
  if (lead)
    record = {
      id: "Open check · " + lead.group,
      title: lead.question,
      journal: lead.journal,
      year: lead.year,
    };
  if (!record) {
    const unified = findUnifiedCase(id);
    if (unified)
      record = {
        id: unified.caseId + " · " + STATUS_LABELS[unified.status],
        title: unified.title,
        journal: unified.journal,
        year: unified.year || 2026,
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
          padding: "64px 72px",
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
            {record.id}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            fontSize: 58,
            fontWeight: 600,
            lineHeight: 1.12,
            letterSpacing: "-0.03em",
            color: "#f6f5f1",
          }}
        >
          {record.title}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #252936",
            paddingTop: 24,
            fontSize: 26,
            color: "#a9a8a0",
          }}
        >
          <div style={{ display: "flex" }}>{`${record.journal} · ${record.year}`}</div>
          <div style={{ display: "flex", color: "#8cabff" }}>pubbug.org</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
