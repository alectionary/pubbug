"use client";
import { useState } from "react";
import { Upload, Play, ShieldCheck, Copy as CopyIcon, Check, MessageSquare } from "lucide-react";
import fig1g from "../../data/figure1g.json";
import checksData from "../../data/checks.json";
import { paperLink } from "@/lib/community";
import { normalizeIdentifier } from "@/lib/proof";
import {
  analyzeColumns,
  generatePrngSequence,
  parseDelimitedText,
  parseXlsxBuffer,
  type SupplementReport,
} from "@/lib/forensics/supplement";

import { PrivacyBadge } from "./SurfaceChrome";

const PRNG_DEMO_CSV = (() => {
  const vals = generatePrngSequence("numpy_randn", 42, 15).map((x) =>
    (55.2 + 4.8 * x).toFixed(3),
  );
  return [
    "Subject,Measured_VO2_max",
    ...vals.map((v, i) => `Athlete_${i + 1},${v}`),
  ].join("\n");
})();

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="run"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        } catch {}
      }}
    >
      {done ? <Check size={14} /> : <CopyIcon size={14} />}
      {done ? "Copied" : label}
    </button>
  );
}

function parseSeeds(raw: string): number[] {
  return raw
    .split(/[^0-9]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647)
    .slice(0, 50);
}

function buildShareSummary(report: SupplementReport): string {
  const lines = [
    `PubBug local supplement check · ${report.fileName} (${report.sheetCount} sheet${report.sheetCount === 1 ? "" : "s"}, ${report.columnCount} numeric columns)`,
  ];
  for (const h of report.prngHits) {
    lines.push(
      `- PRNG match in ${h.sheet} · ${h.column}: ${h.familyLabel}, seed=${h.seed}, offset=${h.offset} (${h.count} rows, r=${h.r.toFixed(6)}, max residual=${h.maxResidual.toExponential(2)}). Replay: ${h.reproCommand}`,
    );
  }
  for (const p of report.pairHits) {
    lines.push(`- Column pair in ${p.sheet} (${p.colA} vs ${p.colB}): ${p.summary}`);
  }
  for (const f of report.formulaHits) {
    lines.push(`- Live random formula at ${f.sheet}!${f.cell}: =${f.formula}`);
  }
  for (const hs of report.hiddenSheets) {
    lines.push(`- ${hs.state} sheet: ${hs.sheet}`);
  }
  lines.push(
    "Note: Sequence or column matches establish arithmetic equivalence only. Check the paper's Methods and code for disclosed simulations or shared references. Verify locally at https://pubbug.org/supplements",
  );
  return lines.join("\n");
}

export function SupplementCheck({ embedded = false }: { embedded?: boolean }) {
  const [text, setText] = useState("");
  const [seedInput, setSeedInput] = useState("");
  const [paperDoi, setPaperDoi] = useState("");
  const [report, setReport] = useState<SupplementReport | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const normDoi = paperDoi.trim() ? normalizeIdentifier(paperDoi) : "";
  const validDoi =
    /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(normDoi) ||
    /^PMID:\d{5,9}$/i.test(normDoi);

  function postToDossier() {
    if (!report || !validDoi) return;
    const summary = buildShareSummary(report).slice(0, 1950);
    const firstLoc =
      report.prngHits[0]?.sheet ||
      report.pairHits[0]?.sheet ||
      report.formulaHits[0]?.sheet ||
      report.hiddenSheets[0]?.sheet ||
      report.fileName;
    try {
      sessionStorage.setItem(
        "pubbug_prefill_comment",
        JSON.stringify({
          doi: normDoi,
          kind: "data",
          location: `${report.fileName} · ${firstLoc}`.slice(0, 120),
          excerpt: summary.split("\n")[1]?.slice(0, 480) || "",
          body: summary,
          agent: "PubBug Supplement Screener",
        }),
      );
    } catch {}
    window.location.href = paperLink(normDoi) + "#compose-comment";
  }

  async function handleFile(file: File) {
    setBusy(true);
    setError("");
    try {
      const extraSeeds = parseSeeds(seedInput);
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".xlsx")) {
        const buffer = await file.arrayBuffer();
        const parsed = await parseXlsxBuffer(buffer);
        setReport(
          analyzeColumns(parsed.columns, {
            fileName: file.name,
            sheetCount: parsed.sheetCount,
            formulaHits: parsed.formulaHits,
            hiddenSheets: parsed.hiddenSheets,
            extraSeeds,
          }),
        );
      } else {
        const content = await file.text();
        setText(content.slice(0, 60000));
        const cols = parseDelimitedText(content, file.name);
        if (!cols.length) {
          throw new Error("No numeric columns with at least 5 rows found.");
        }
        setReport(
          analyzeColumns(cols, {
            fileName: file.name,
            sheetCount: 1,
            extraSeeds,
          }),
        );
      }
    } catch (e) {
      setError((e as Error).message || "Could not parse this file.");
      setReport(null);
    } finally {
      setBusy(false);
    }
  }

  function runText(raw = text, label = "Pasted table") {
    setError("");
    const cols = parseDelimitedText(raw, label);
    if (!cols.length) {
      setError("Paste at least one numeric column with 5 or more rows.");
      setReport(null);
      return;
    }
    setReport(
      analyzeColumns(cols, {
        fileName: label,
        sheetCount: 1,
        extraSeeds: parseSeeds(seedInput),
      }),
    );
  }

  function runPrngDemo() {
    setText(PRNG_DEMO_CSV);
    runText(PRNG_DEMO_CSV, "Synthetic demo (np.random.seed(42))");
  }

  function runFigure1gDemo() {
    setError("");
    const rows = fig1g as number[][];
    const preview = [
      "BindingEnergy_LaCu,La-Cu_HS,BindingEnergy_Cu,Cu_HS",
      ...rows.slice(0, 20).map((r) => r.join(",")),
    ].join("\n");
    setText(preview + "\n... (" + rows.length + " rows total)");
    setReport(
      analyzeColumns(
        [
          {
            sheet: "Figure 1G",
            name: "La-Cu HS (col D)",
            values: rows.map((r) => r[1] ?? 0),
            rowIndices: rows.map((_, i) => i + 2),
          },
          {
            sheet: "Figure 1G",
            name: "Cu HS (col F)",
            values: rows.map((r) => r[3] ?? 0),
            rowIndices: rows.map((_, i) => i + 2),
          },
        ],
        {
          fileName: "Feng et al., Nature Communications (2024) · Figure 1G",
          sheetCount: 1,
          extraSeeds: parseSeeds(seedInput),
        },
      ),
    );
  }

  const totalFlags = report
    ? report.prngHits.length +
      report.pairHits.length +
      report.formulaHits.length +
      report.hiddenSheets.length
    : 0;

  return (
    <div className={embedded ? undefined : "narrow"}>
      {!embedded && (
        <>
          <nav className="breadcrumb-bar" aria-label="Breadcrumb">
            <a href="/tools">Tools</a>
            <span aria-hidden="true">/</span>
            <span className="breadcrumb-id">Spreadsheets &amp; PRNG</span>
          </nav>
          <div className="eyebrow-row">
            <PrivacyBadge boundary="local-browser" />
            <span className="pill">Safe for unpublished lab data</span>
          </div>
          <h1>Screen source spreadsheets &amp; PRNG seeds</h1>
          <p className="page-lead">
            Drop an <code>.xlsx</code>, <code>.csv</code>, or <code>.tsv</code>{" "}
            source file (or paste numeric columns) to check locally for NumPy and
            Python PRNG seeds, cloned or shifted curves, live <code>=RAND()</code> formulas, and hidden sheets.
          </p>
        </>
      )}

      <div className="card">
        <div className="meta">
          <ShieldCheck size={16} />
          <strong>Nothing leaves your browser.</strong> All parsing and PRNG
          replay runs locally on your machine.
        </div>

        <div className="actions">
          <label className="cta" style={{ cursor: "pointer" }}>
            <Upload size={15} />
            {busy ? "Scanning…" : "Choose .xlsx / .csv / .tsv"}
            <input
              type="file"
              accept=".xlsx,.csv,.tsv,.txt"
              hidden
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
                e.target.value = "";
              }}
            />
          </label>
          <button type="button" className="run" onClick={runPrngDemo}>
            <Play size={14} /> Try NumPy seed(42) demo
          </button>
          <button type="button" className="run" onClick={runFigure1gDemo}>
            <Play size={14} /> Try Figure 1G offset demo
          </button>
        </div>

        <label>
          Or paste CSV / TSV / spreadsheet columns
          <textarea
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"GroupA,GroupB\n12.41,12.41\n14.08,14.08\n..."}
          />
        </label>

        <label>
          Extra PRNG seeds to test (optional, comma-separated)
          <input
            type="text"
            value={seedInput}
            onChange={(e) => setSeedInput(e.target.value)}
            placeholder="Default tests 0 to 100 plus common seeds (42, 1234, 1337, 2024 to 2026, 12345...)"
          />
        </label>

        <div className="actions">
          <button
            type="button"
            disabled={busy || !text.trim()}
            onClick={() => runText()}
          >
            Run local checks
          </button>
        </div>
      </div>

      {error && (
        <div className="output" role="alert">
          <b>Could not scan input</b>
          <p>{error}</p>
        </div>
      )}

      {report && (
        <section aria-live="polite">
          <div className="stats-strip">
            <div className="stat-box">
              <strong>{totalFlags}</strong>
              <span>{totalFlags === 1 ? "Lead flagged" : "Leads flagged"}</span>
            </div>
            <div className="stat-box">
              <strong>{report.columnCount}</strong>
              <span>Numeric columns</span>
            </div>
            <div className="stat-box">
              <strong>{report.numericCells.toLocaleString("en-US")}</strong>
              <span>Values checked</span>
            </div>
            <div className="stat-box">
              <strong>{report.durationMs} ms</strong>
              <span>Local scan time</span>
            </div>
          </div>

          <div className="card">
            <div className="meta">
              <span className="pill">{report.fileName}</span>
              <span>
                {report.sheetCount} sheet{report.sheetCount === 1 ? "" : "s"}
              </span>
            </div>

            {totalFlags === 0 && (
              <div className="output">
                <b>No automated anomalies flagged</b>
                <p>
                  No common NumPy/Python MT19937 seed match, cloned or
                  constant-shifted column pair, live <code>RAND()</code>{" "}
                  formula, or hidden sheet was detected across{" "}
                  {report.columnCount} numeric columns. This checks common seeds
                  and exact transforms only; it does not prove a dataset is
                  error-free.
                </p>
              </div>
            )}

            {report.prngHits.map((h) => (
              <article
                key={h.sheet + h.column + h.seed + h.family}
                className="output"
              >
                <div className="meta">
                  <span className="pill pill-challenge">PRNG sequence match</span>
                  <span>
                    {h.sheet} · {h.column}
                  </span>
                </div>
                <h3>
                  Matches {h.familyLabel} · seed <code>{h.seed}</code>
                  {h.offset > 0 ? ` (offset ${h.offset})` : ""}
                </h3>
                <p>
                  {h.count} consecutive values align with Pearson{" "}
                  <code>r = {h.r.toFixed(6)}</code> (max residual{" "}
                  <code>{h.maxResidual.toExponential(2)}</code>
                  {h.exactDirect
                    ? ", direct match"
                    : `, linear fit y = ${h.slope.toPrecision(5)}x + ${h.intercept.toPrecision(5)}`}
                  ).
                </p>
                <pre>
                  {"Observed : " +
                    h.sampleObserved.map((v) => v.toPrecision(6)).join(", ") +
                    "\nGenerated: " +
                    h.sampleGenerated.map((v) => v.toPrecision(6)).join(", ")}
                </pre>
                <pre>{h.reproCommand}</pre>
                <div className="actions">
                  <CopyButton
                    value={h.reproCommand}
                    label="Copy Python replay"
                  />
                </div>
              </article>
            ))}

            {report.pairHits.map((p) => (
              <article
                key={p.sheet + p.colA + p.colB + p.kind}
                className="output"
              >
                <div className="meta">
                  <span className="pill pill-challenge">
                    {p.kind === "exact"
                      ? "Identical columns"
                      : p.kind === "offset"
                        ? "Constant-shifted columns"
                        : p.kind === "scaled"
                          ? "Scalar-scaled columns"
                          : "Linearly cloned columns"}
                  </span>
                  <span>
                    {p.sheet} · {p.colA} vs {p.colB}
                  </span>
                </div>
                <p>{p.summary}</p>
              </article>
            ))}

            {report.formulaHits.map((f) => (
              <article key={f.sheet + f.cell} className="output">
                <div className="meta">
                  <span className="pill pill-challenge">Live random formula</span>
                  <span>
                    {f.sheet}!{f.cell}
                  </span>
                </div>
                <code>={f.formula}</code>
              </article>
            ))}

            {report.hiddenSheets.map((hs) => (
              <article key={hs.sheet} className="output">
                <div className="meta">
                  <span className="pill">{hs.state} sheet</span>
                  <span>{hs.sheet}</span>
                </div>
                <p>
                  Workbook contains a <code>{hs.state}</code> worksheet named{" "}
                  <strong>{hs.sheet}</strong>. Inspect whether excluded rows or
                  intermediate calculations live there.
                </p>
              </article>
            ))}

            {totalFlags > 0 && (
              <>
                <p>
                  <small>
                    A sequence or column match establishes arithmetic
                    equivalence only. Always inspect the paper&apos;s Methods,
                    legends, and linked code to rule out disclosed simulations,
                    shared baselines, or placeholder templates before posting.
                  </small>
                </p>
                <label style={{ marginTop: 12 }}>
                  Paper DOI or PMID (to post this source-data finding on PubBug)
                  <input
                    type="text"
                    value={paperDoi}
                    onChange={(e) => setPaperDoi(e.target.value)}
                    placeholder="e.g. 10.1038/s41467-024-49308-8"
                  />
                </label>
                <div className="actions">
                  <CopyButton
                    value={buildShareSummary(report)}
                    label="Copy verification note"
                  />
                  <button
                    type="button"
                    className="cta"
                    disabled={!validDoi}
                    onClick={postToDossier}
                  >
                    <MessageSquare size={14} />
                    {validDoi
                      ? "Post to Paper Dossier →"
                      : "Enter DOI above to post"}
                  </button>
                  <a className="run" href="/lab">
                    Open in Forensic Lab →
                  </a>
                  <a href="/checks">Browse {checksData.length} open checks →</a>
                </div>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
