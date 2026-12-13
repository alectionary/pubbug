import { ImageResponse } from "next/og";
import { getPaperCVEById } from "@/lib/registry";
import { CATEGORY_META, STATUS_META } from "@/lib/schema";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const entry = getPaperCVEById(id);

  if (!entry) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            background: "#F8F7F4",
            color: "#111110",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: "64px",
            fontFamily: "sans-serif",
          }}
        >
          <div style={{ display: "flex", fontSize: 28, fontWeight: 700, color: "#D92D20" }}>
            PaperCVE
          </div>
          <div style={{ display: "flex", fontSize: 52, fontWeight: 700, marginTop: 16 }}>
            Open CVE Database for Scientific Papers
          </div>
          <div style={{ display: "flex", fontSize: 26, color: "#57534E", marginTop: 16 }}>
            AI discovers the errors. Deterministic proofs verify them.
          </div>
        </div>
      ),
      { width: 1200, height: 630 }
    );
  }

  const assertion = entry.proof.assertions[0];
  const severityColor =
    entry.severity === "CRITICAL"
      ? "#D92D20"
      : entry.severity === "HIGH"
        ? "#B54708"
        : "#067647";
  const journalLine = `${entry.journal} (${entry.publishedYear}) · DOI: ${entry.doi}`;
  const statusLine = `Status: ${STATUS_META[entry.status].label}`;
  const metricsLine = `${entry.verifications.confirmed} confirmations · ${entry.verifications.reproducedRuns} proof runs`;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#F8F7F4",
          color: "#111110",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "54px 60px",
          fontFamily: "sans-serif",
          borderTop: `14px solid ${severityColor}`,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                display: "flex",
                background: "#111110",
                color: "#F8F7F4",
                padding: "8px 16px",
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: "0.04em",
              }}
            >
              {entry.id}
            </div>
            <div
              style={{
                display: "flex",
                background: severityColor,
                color: "#FFFFFF",
                padding: "8px 16px",
                fontSize: 20,
                fontWeight: 700,
              }}
            >
              {entry.severity}
            </div>
            <div
              style={{
                display: "flex",
                border: "2px solid #D6D3CD",
                color: "#44403C",
                padding: "6px 14px",
                fontSize: 19,
                fontWeight: 600,
              }}
            >
              {CATEGORY_META[entry.category].short}
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 22, fontWeight: 700, color: "#57534E" }}>
            PaperCVE
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", fontSize: 42, fontWeight: 700, lineHeight: 1.15, color: "#111110" }}>
            {entry.title}
          </div>
          <div style={{ display: "flex", fontSize: 22, color: "#57534E" }}>
            {journalLine}
          </div>
        </div>

        {assertion ? (
          <div style={{ display: "flex", gap: 20 }}>
            <div
              style={{
                flex: 1,
                background: "#FEF3F2",
                border: "2px solid #FECDCA",
                padding: "20px 24px",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", fontSize: 15, fontWeight: 700, color: "#B42318", letterSpacing: "0.08em" }}>
                PAPER CLAIMED
              </div>
              <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: "#7A271A" }}>
                {assertion.paperClaimed}
              </div>
            </div>
            <div
              style={{
                flex: 1,
                background: "#ECFDF3",
                border: "2px solid #ABEFC6",
                padding: "20px 24px",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", fontSize: 15, fontWeight: 700, color: "#067647", letterSpacing: "0.08em" }}>
                RECOMPUTED PROOF
              </div>
              <div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: "#054F31" }}>
                {assertion.recomputed}
              </div>
            </div>
          </div>
        ) : null}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "2px solid #E4E2DC",
            paddingTop: 20,
            fontSize: 19,
            color: "#57534E",
          }}
        >
          <div style={{ display: "flex" }}>{statusLine}</div>
          <div style={{ display: "flex" }}>{metricsLine}</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
