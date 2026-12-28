"use client";

import { useRef, useState } from "react";
import type { Input } from "@/lib/dependency-index";
import { replay, fromMeans, type Means } from "@/lib/domain/dependency-replay";

type Summary = ReturnType<typeof replay>;
const number = (n: number) => n.toFixed(4);
function Comparison({ before, after, label }: { before: Summary; after: Summary; label: string }) {
  if (!before || !after) return <p>No estimate available. At least one valid result must remain.</p>;
  const mean = before.kind === "mean";
  const delta = (after.value - before.value) * (mean ? 1 : 100);
  const low = Math.min(0, before.value, after.value);
  const high = mean ? Math.max(0.3, before.value, after.value) : 1;
  const x = (value: number) => (100 * (value - low)) / (high - low);
  const change =
    Math.abs(delta) < 0.00005
      ? "is unchanged at this precision"
      : (delta > 0 ? "rises by " : "falls by ") +
        number(Math.abs(delta)) +
        (mean ? " standard deviations" : " percentage points");
  return (
    <>
      <div className="dep-unit">
        {mean ? "Estimated effect in standard deviations" : "Share of results with |z| ≥ 1.96"}
      </div>
      {[before, after].map((r) => (
        <div className="dep-line" key={r === before ? "before" : "after"}>
          <div>
            {r === before ? "All results" : label}
            <strong>{mean ? number(r.value) : (100 * r.value).toFixed(2) + "%"}</strong>
          </div>
          <div className="dep-track" aria-hidden="true">
            <i style={{ left: x(Math.min(0, r.value)) + "%", width: Math.abs(x(r.value) - x(0)) + "%" }} />
            {low < 0 && <span style={{ left: x(0) + "%" }} />}
          </div>
          {r.kind === "share" && (
            <small>
              {r.count} of {r.total} results
            </small>
          )}
        </div>
      ))}
      <p className="dep-answer">
        {mean ? "The estimate" : "The share"} {change}
        {mean && before.value > 0 && after.value > 0 ? " and stays positive" : ""}.
      </p>
    </>
  );
}

function Precision({ result, label }: { result: Summary; label: string }) {
  if (result?.kind !== "mean") return null;
  return (
    <p>
      {label} · 95% confidence interval [{number(result.low)}, {number(result.high)}] · τ² {number(result.tau2)}
    </p>
  );
}

function MeansPanel({ means, apply }: { means: Means; apply: (b: number, se: number) => void }) {
  const [first, update] = useState(String(means.first));
  const changed = fromMeans({ ...means, first: first.trim() ? Number(first) : NaN });
  return (
    <div className="dep-means">
      <p>
        n = {means.n} · SD = {means.sd}
        {means.pairedSD !== null && (
          <>
            {" "}
            and {means.pairedSD} · r = {means.correlation ?? "unknown"}
            {means.imputed ? " (imputed)" : ""}
          </>
        )}
      </p>
      <div className="map-search">
        <label>
          First mean
          <input type="number" step="any" value={first} onChange={(e) => update(e.target.value)} />
        </label>
        <span>Second value · {means.second}</span>
      </div>
      {changed && (
        <p>
          Standardized difference {number(changed.d)} × correction {number(changed.correction)} ={" "}
          <strong>{number(changed.b)}</strong>
          {changed.se !== null ? " · SE " + number(changed.se) : " · Missing correlation prevents an SE replay."}
        </p>
      )}
      <div className="dep-actions">
        {changed && changed.se !== null && changed.se >= 1e-8 && changed.se < 1e6 && Math.abs(changed.b) < 1e6 && (
          <button onClick={() => apply(changed.b, Number(changed.se))}>Apply to group</button>
        )}
        <button onClick={() => update(String(means.first))}>Reset mean</button>
      </div>
      <small>
        Reconstruction for this dataset. Divide the difference by{" "}
        {means.pairedSD === null ? "the first SD" : "the root mean square of the two SDs"} and multiply by 1 − 3 /
        [4(n − 2)]. Keep sample size, dispersion and any correlation fixed when changing the mean.
      </small>
    </div>
  );
}

export default function Experiment({
  inputs,
  requested,
  writing,
}: {
  inputs: Input[];
  requested: string;
  writing: boolean;
}) {
  const picker = useRef<HTMLDetailsElement>(null);
  const comparison = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(requested);
  const [edit, setEdit] = useState(false);
  const [estimate, setEstimate] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(100);
  const [whole, setWhole] = useState(false);
  const item = inputs.find((r) => r.id === picked) ?? inputs[0];
  if (!item) return null;
  const choose = (row: Input) => {
    if (picker.current?.open) {
      picker.current.open = false;
      picker.current.querySelector("summary")?.focus();
      comparison.current?.scrollIntoView({ block: "center" });
      setQuery("");
      setLimit(100);
    }
    setPicked(row.id);
    setEdit(false);
    setWhole(false);
    setEstimate("");
    setError("");
  };
  const b = Number(estimate),
    se = Number(error);
  const valid = estimate.trim() !== "" && Number.isFinite(b) && Math.abs(b) < 1e6 && se >= 1e-8 && se < 1e6;
  const rows = edit
    ? inputs.map((r) => (r.id === item.id ? { b, se } : r))
    : inputs.filter((r) => (whole ? r.doi !== item.doi : r.id !== item.id));
  const baseline = replay(inputs, writing);
  const after = edit && !valid ? null : replay(rows, writing);

  const matches = inputs.filter((r) =>
    [r.id, r.locator, r.study, r.detail, r.doi].join(" ").toLowerCase().includes(query.toLowerCase().trim()),
  );
  const count = item.doi ? inputs.filter((r) => r.doi === item.doi).length : 0;
  const label = edit ? "With your edit" : whole ? "Without these " + count + " results" : "Without " + item.study;
  return (
    <div className="dep-experiment">
      <div className="dep-main">
        <div>
          <div className="dep-unit">
            {edit ? "Editing" : whole ? "Leaving out every result with this DOI" : "Leaving out one result"}
          </div>
          <h3>{item.study}</h3>
          <div className="dep-detail">{item.detail || item.locator}</div>
          <details ref={picker} className="dep-picker">
            <summary>Choose another result</summary>
            <label className="dep-filter">
              Find a result
              <input
                type="search"
                value={query}
                placeholder="Author, DOI or row number"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(100);
                }}
              />
            </label>
            <div className="dep-list">
              {matches.slice(0, limit).map((row) => (
                <button key={row.id} aria-pressed={item.id === row.id} onClick={() => choose(row)}>
                  <strong>{row.study}</strong>
                  <small>
                    {row.locator} · {row.detail} · {Number(row.b.toPrecision(5))}
                  </small>
                </button>
              ))}
              {!matches.length && <p>No matching inputs.</p>}
              {matches.length > limit && (
                <button onClick={() => setLimit(limit + 100)}>
                  Show more · {matches.length - limit} remaining
                </button>
              )}
            </div>
          </details>
        </div>
        <div ref={comparison} className="dep-compare" role="status" aria-atomic="true">
          {edit && !valid ? (
            <p>Check the values below to see the new estimate.</p>
          ) : (
            <Comparison before={baseline} after={after} label={label} />
          )}
        </div>
      </div>
      <details className="dep-values">
        <summary>Check or change the values</summary>
        <p>
          Row {item.locator} · <a href={"/dependencies?row=" + item.id}>Link to this result</a>
        </p>
        <p>
          Estimate {item.b.toPrecision(6)} · Standard error {item.se.toPrecision(6)} · z ={" "}
          {number(item.b / item.se)}
        </p>
        {item.doi ? (
          <p>
            Possible source · <a href={"/dependencies?id=" + encodeURIComponent(item.doi)}>{item.doi}</a>. Check
            the original table to confirm the match.
          </p>
        ) : (
          <p>The dataset gives no DOI for this result.</p>
        )}
        <Precision result={baseline} label="All results" />
        <Precision result={after} label={label} />
        <div className="dep-actions">
          <button aria-pressed={!edit && !whole} onClick={() => choose(item)}>
            Leave out one result
          </button>
          {count > 1 && (
            <button
              aria-pressed={whole}
              onClick={() => {
                setEdit(false);
                setWhole(true);
                comparison.current?.scrollIntoView({ block: "center" });
              }}
            >
              Leave out all {count} results for this DOI
            </button>
          )}
          <button
            aria-pressed={edit}
            onClick={() => {
              setEdit(true);
              setWhole(false);
              setEstimate(String(item.b));
              setError(String(item.se));
            }}
          >
            Change values
          </button>
        </div>
        {edit && (
          <div className="map-search">
            <label>
              Estimate
              <input type="number" step="any" value={estimate} onChange={(e) => setEstimate(e.target.value)} />
            </label>
            <label>
              Standard error
              <input type="number" step="any" value={error} onChange={(e) => setError(e.target.value)} />
            </label>
            {!valid && <p>Enter a finite estimate and a positive standard error within the supported range.</p>}
          </div>
        )}
        <small>Your changes stay in this tab. The link opens the original values.</small>
      </details>
      {item.means && (
        <details key={item.id}>
          <summary>Recalculate from means{item.blocks ? " · See the original table" : ""}</summary>
          {item.blocks && (
            <div>
              <p>
                <a href={item.blocks.url}>Mulak et al. · S1 Table</a> · {item.blocks.condition}
              </p>
              <p>
                Vowel change · ({item.blocks.vowel.join(" + ")}) / 2 = {item.means.first} ms
                <br />
                No change · ({item.blocks.control.join(" + ")}) / 2 = {item.means.second} ms
              </p>
              <small>
                Both block averages match the dataset. The SDs and correlation below come from the dataset. This
                does not establish inclusion in a particular published pooled result.
              </small>
            </div>
          )}
          <MeansPanel
            means={item.means}
            apply={(value, standardError) => {
              setEdit(true);
              setWhole(false);
              setEstimate(String(value));
              setError(String(standardError));
              comparison.current?.scrollIntoView({ block: "center" });
            }}
          />
        </details>
      )}
    </div>
  );
}
