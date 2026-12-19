import { useState, useMemo } from "react";
import { parseRows, summarize } from "@/lib/author-summary";
import s from "./review.module.css";

export default function Summary({
  append,
}: {
  append: (text: string) => void;
}) {
  const [data, set] = useState<ReturnType<typeof parseRows>>();
  const [column, choose] = useState(-1);
  const [group, split] = useState(-1);
  const [threshold, cut] = useState("");
  const [error, warn] = useState("");
  const text = useMemo(
    () => (data ? summarize(data, column, threshold, group) : ""),
    [data, column, threshold, group],
  );
  const options = data?.columns.map((name, n) => (
    <option key={name} value={n}>
      {name}
    </option>
  ));
  return (
    <details className={s.changes}>
      <summary>Check a cutoff without sharing raw data</summary>
      <p>
        Choose a CSV or TSV with one observation per row. Only the summary you
        approve joins your review. Use de-identified group labels and check
        small groups before sharing.
      </p>
      <input
        aria-label="Local data for summary"
        type="file"
        accept=".csv,.tsv"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          set(undefined);
          choose(-1);
          split(-1);
          cut("");
          warn("");
          if (!file) return;
          try {
            if (file.size > 5000000)
              throw Error("Use a CSV or TSV extract under 5 MB.");
            set(
              parseRows(
                await file.text(),
                file.name.toLowerCase().endsWith(".tsv") ? "\t" : ",",
              ),
            );
          } catch (e) {
            warn((e as Error).message);
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <div className={s.grid}>
            <label>
              Score column
              <select value={column} onChange={(e) => choose(+e.target.value)}>
                <option value="-1">Choose a column</option>
                {options}
              </select>
            </label>
            <label>
              Group by
              <select value={group} onChange={(e) => split(+e.target.value)}>
                <option value="-1">All rows</option>
                {options}
              </select>
            </label>
            <label>
              Cutoff
              <input
                type="number"
                step="any"
                value={threshold}
                onChange={(e) => cut(e.target.value)}
              />
            </label>
          </div>
          {text ? (
            <>
              <pre>{text}</pre>
              <button
                onClick={() => {
                  append(text);
                  set(undefined);
                }}
              >
                Add only this summary
              </button>
            </>
          ) : (
            <small>
              Choose numeric scores and a cutoff. Use a separate grouping column
              with up to eight groups.
            </small>
          )}
          <button className={s.textButton} onClick={() => set(undefined)}>
            Forget data
          </button>
        </>
      )}
    </details>
  );
}
