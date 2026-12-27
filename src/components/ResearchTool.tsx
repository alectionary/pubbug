"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import type { LabImageAsset } from "./lenses/ImageLens";
import { researchCheck } from "@/lib/research-check";
import { count } from "@/lib/participation";
import { Copy } from "@/components/CopyButton";
import s from "./Calculator.module.css";

const ImageLens = dynamic(() => import("./lenses/ImageLens").then(m => m.ImageLens), {
  ssr: false,
  loading: () => <div className={s.skeleton} role="status">Loading image controls…</div>,
});

function rowTone(line: string): "match" | "warn" | "neutral" {
  if (/discrepanc|mismatch|flag|leak|different|exceed|inconsistent|error|outside/i.test(line)) return "warn";
  if (/\bmatches\b|consistent|agrees|no issues|clear/i.test(line)) return "match";
  return "neutral";
}

export function ResearchTool({ slug, example }: { slug: string; example: string }) {
  const [images, add] = useState<LabImageAsset[]>([]);
  const [text, set] = useState("");
  const [result, display] = useState<string[]>([]);
  const [ran, setRan] = useState(false);
  const [error, warn] = useState("");
  function edit(value: string) {
    set(value);
    display([]);
    setRan(false);
    warn("");
  }
  const warns = result.filter(line => rowTone(line) === "warn").length;
  const matches = result.filter(line => rowTone(line) === "match").length;
  return (
    <section className={s.instrument}>
      <div className={s.instrumentBody}>
        {slug === "western-blot-duplication-checker" ? (
          <ImageLens
            images={images}
            pdfPages={[]}
            onAddImages={items => {
              add(old => old.concat(items));
              count("start");
              display([]);
              setRan(false);
            }}
            onPackageProof={bundle => {
              display([bundle.summary, ...bundle.observations, ...bundle.caveats]);
              setRan(true);
              count("finish");
            }}
          />
        ) : (
          <form
            className={s.researchForm}
            onSubmit={e => {
              e.preventDefault();
              count("start");
              warn("");
              try {
                display(researchCheck(slug, text));
                setRan(true);
                count("finish");
              } catch (err) {
                setRan(false);
                warn((err as Error).message);
              }
            }}
          >
            <label className={s.researchLabel}>
              Data to check
              <textarea
                className={s.researchTextarea}
                value={text}
                onChange={e => edit(e.target.value)}
                maxLength={200000}
                rows={5}
                placeholder="Paste your data here or load the example below"
              />
            </label>
            <div className={s.actions}>
              <button className="cta" type="submit" disabled={!text.trim()}>
                Run check
              </button>
              <button
                className="run"
                type="button"
                disabled={!example || text === example}
                onClick={() => edit(example)}
              >
                Load example
              </button>
              {text && (
                <button className="run" type="button" onClick={() => edit("")}>
                  Clear
                </button>
              )}
            </div>
          </form>
        )}
        {error && <p role="alert" className={s.notice}>{error}</p>}
        <div aria-live="polite">
          {ran && !error && result.length === 0 && (
            <p className={s.notice}>No matches or issues found for this input.</p>
          )}
          {!!result.length && (
            <>
              <div className={s.resultHead}>
                <h2>Results</h2>
                <div className={s.resultSummary}>
                  {matches > 0 && <span className={s.summaryOk}>{matches} matched</span>}
                  {warns > 0 && <span className={s.summaryWarn}>{warns} to review</span>}
                </div>
              </div>
              <div className={s.resultList}>
                {(() => {
                  const seen = new Map<string, number>();
                  return result.map(line => {
                    const occurrence = (seen.get(line) ?? 0) + 1;
                    seen.set(line, occurrence);
                    const tone = rowTone(line);
                    const cls =
                      tone === "warn"
                        ? `${s.resultRow} ${s.resultRowWarn}`
                        : tone === "match"
                          ? `${s.resultRow} ${s.resultRowMatch}`
                          : s.resultRow;
                    return (
                      <div key={occurrence === 1 ? line : `${line}::${occurrence}`} className={cls}>
                        <span>{line}</span>
                        {tone !== "neutral" && (
                          <span className={s.resultRowBadge}>
                            {tone === "warn" ? "Review" : "Match"}
                          </span>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
              <div className={s.actions} style={{ marginTop: 12 }}>
                <Copy label="Copy results" value={result.join("\n")} />
              </div>
              <p className={s.footerNote} style={{ marginTop: 10 }}>
                Record the source, location, and assumptions with your result.{" "}
                <a href="/contribute">Report a calculation</a> or{" "}
                <a href="/">find the paper</a>.
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
