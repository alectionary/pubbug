import { useState } from "react";
import { derive } from "@/lib/author-derivation";
import { replay, scenario, type Calculation } from "@/lib/author-arithmetic";
import { locate, type Issue, type Version } from "@/lib/author-review";
import s from "./review.module.css";
import { reanalysisInputs } from "@/lib/author-reanalysis";
import { rows } from "./rows";

export default function Arithmetic({ v }: { v: Version }) {
  if (!v.calculations) return null;
  const items = v.calculations.flatMap((c) => {
    const check = replay(v.files, c);
    return check ? [check] : [];
  });
  return (
    <details className={s.changes}>
      <summary>
        <span>Check the arithmetic</span>
        <span>
          {items.length
            ? items.length + " recalculated"
            : "No reproducible checks"}
        </span>
      </summary>
      <p>
        PubBug recalculated these results on this device. AI selected the
        inputs. Check the groups, units and assumptions before drawing
        conclusions.
      </p>
      {!!v.skipped && (
        <p>
          Some proposed checks were skipped because the inputs or format could
          not be verified.
        </p>
      )}
      {rows(items, (i) => i.spec.label).map(({ value, key }) => (
        <details key={key}>
          <summary>{value.spec.label}</summary>
          <Working v={v} check={value} />
        </details>
      ))}
    </details>
  );
}

export function LinkedChecks({ v, issue }: { v: Version; issue: Issue }) {
  const [open, toggle] = useState(false);
  const links = issue.checks;
  if (!links?.length || issue.state === "Withdrawn by reviewer") return null;
  return (
    <details
      className={s.changes}
      onToggle={(event) => toggle(event.currentTarget.open)}
    >
      <summary>
        <span>How the numbers work</span>
        <span>{links.length === 1 ? "1 check" : links.length + " checks"}</span>
      </summary>
      {open && (
        <>
          <p>
            AI chose the inputs and method. PubBug did the arithmetic on this
            device. Check the assumptions against the quoted text.
          </p>
          {links.map((id) => {
            const spec = v.calculations?.[id - 1];
            const check = spec && replay(v.files, spec);
            if (!check) return null;
            return (
              <div key={id} className={s.linkedCheck}>
                <h3>{check.spec.label}</h3>
                <Working v={v} check={check} />
              </div>
            );
          })}
        </>
      )}
    </details>
  );
}

function Working({
  v,
  check: { spec, result },
}: {
  v: Version;
  check: { spec: Calculation; result: string };
}) {
  const work =
    spec.method === "derive" ? derive(spec.values, spec.work) : undefined;
  return (
    <>
      {work ? (
        <dl className={s.working}>
          {work.inputs.map(({ id, label, value }) => (
            <div key={id}>
              <dt>
                <code>{id}</code> {label}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
          {work.steps.map(({ id, label, value, formula }) => (
            <div key={id} data-result="true">
              <dt>
                <code>{id}</code> {label}
              </dt>
              <dd>{value}</dd>
              <code title={formula}>
                {formula
                  .replace(/\s+/g, "")
                  .replaceAll("*", " × ")
                  .replaceAll("/", " ÷ ")
                  .replaceAll("+", " + ")
                  .replaceAll("-", " − ")
                  .replaceAll(",", ", ")}
              </code>
            </div>
          ))}
        </dl>
      ) : spec.method === "contrast" && spec.values.length === 8 ? (
        <Contrast values={spec.values} />
      ) : (
        <strong className={s.number}>{result}</strong>
      )}
      <p>{spec.assumption}</p>
      {!work && <small>Inputs in order · {spec.values.join(" · ")}</small>}
      <Experiment spec={spec} />
      {rows(spec.sources, (e) => e.quote).map(({ key: id, value: e }) => (
        <blockquote key={id}>
          <small>
            {locate(v.files, e)?.where}
            {e.decimal === "comma" ? " · Decimal comma" : ""}
          </small>
          {e.quote}
        </blockquote>
      ))}
    </>
  );
}

function Contrast({ values }: { values: number[] }) {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = values;
  const start = a - b - (c - d);
  const end = e - f - (g - h);
  return (
    <div className={s.contrast}>
      <table>
        <caption>First value minus second, in the order above</caption>
        <thead>
          <tr>
            <th scope="col">Difference</th>
            <th scope="col">Baseline</th>
            <th scope="col">Follow-up</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Pair 1", a - b, e - f],
            ["Pair 2", c - d, g - h],
            ["Gap", start, end],
          ].map(([label, first, last]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{Number(Number(first).toPrecision(6))}</td>
              <td>{Number(Number(last).toPrecision(6))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div>
        Change in gap <b>{Number((end - start).toPrecision(6))}</b>
      </div>
      <small>
        Descriptive only. Assumes comparable groups and measurements over time.
        Uncertainty requires additional data.
      </small>
    </div>
  );
}
const names: Record<Calculation["method"], string[]> = {
  ...reanalysisInputs,
  derive: [],
  classification: ["Largest possible sample"],
  percent: ["Count", "Total"],
  ratio: ["Numerator", "Denominator"],
  change: ["Before", "After"],
  difference: ["First", "Second"],
  contrast: [
    "Pair 1 · first",
    "Pair 1 · second",
    "Pair 2 · first",
    "Pair 2 · second",
    "Later pair 1 · first",
    "Later pair 1 · second",
    "Later pair 2 · first",
    "Later pair 2 · second",
  ],
  sum: [],
  risk: ["Events A", "Total A", "Events B", "Total B"],
  means: ["Mean A", "SD A", "Size A", "Mean B", "SD B", "Size B"],
  anova: [],
  t: ["t statistic", "Degrees of freedom"],
  f: ["F statistic", "Numerator df", "Denominator df"],
  chiSquare: ["χ² statistic", "Degrees of freedom"],
  sample: ["Population", "Critical χ²", "Proportion", "Margin"],
  correlation: ["Pearson r", "Pairs"],
};
function ScenarioResults({
  spec,
  values,
  result,
}: {
  spec: Calculation;
  values: string[];
  result: string | undefined;
}) {
  if (!result || !spec.work)
    return (
      <output className={s.number}>
        {result ? "Scenario · " + result : "Check the inputs and denominators."}
      </output>
    );
  const original = derive(spec.values, spec.work);
  const updated = derive(values.map(Number), spec.work);
  if (!original || !updated) return null;
  return (
    <div className={s.comparison} aria-live="polite">
      <table>
        <caption>What changes with these inputs?</caption>
        <thead>
          <tr>
            <th scope="col">Result</th>
            <th scope="col">Original</th>
            <th scope="col">Scenario</th>
          </tr>
        </thead>
        <tbody>
          {updated.steps.map(({ id, label, value }, index) => {
            const before = original.steps[index]?.value;
            return (
              <tr key={id}>
                <th scope="row">{label}</th>
                <td>{before}</td>
                <td data-changed={value !== before}>{value}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <small>
        Only the arithmetic changes. Check whether the original assumptions
        still apply.
      </small>
    </div>
  );
}
function Experiment({ spec }: { spec: Calculation }) {
  const original = spec.values.map((n, i) =>
    spec.method === "classification" && i > 0
      ? n.toFixed(spec.precision?.[i - 1])
      : String(n),
  );
  const [values, set] = useState(original);
  const changed = values.some((v, i) => v !== original[i]);
  const result = changed ? scenario(spec, values) : undefined;
  return (
    <details>
      <summary>Try different inputs</summary>
      <small>
        Explore a hypothetical change. The original calculation and review stay
        intact. These values are not saved.
      </small>
      <div className={s.scenarioInputs}>
        {rows(original, (value) => value).map(({ key }, i) => {
          const entry = values[i];
          const label =
            spec.work?.inputs[i] ??
            names[spec.method][i] ??
            (spec.method === "classification"
              ? ["Accuracy %", "Sensitivity %", "Specificity %"][(i - 1) % 3] +
                " · row " +
                (1 + Math.floor((i - 1) / 3))
              : spec.method === "anova" || spec.method === "combined"
                ? ["Mean", "SD", "Size"][i % 3] +
                  " · group " +
                  (1 + Math.floor(i / 3))
                : spec.method === "table" || spec.method === "missingGroups"
                  ? (i % 2 ? "Other" : "Events") +
                    " · group " +
                    ((spec.method === "table" ? 1 : 0) + Math.floor(i / 2))
                  : "Count " + (i + 1));
          return (
            <label key={key}>
              {label}
              <input
                type="number"
                step="any"
                value={entry}
                onChange={(event) =>
                  set(values.map((v, n) => (i === n ? event.target.value : v)))
                }
              />
            </label>
          );
        })}
      </div>
      {changed && (
        <>
          <ScenarioResults spec={spec} values={values} result={result} />
          <button className={s.textButton} onClick={() => set(original)}>
            Reset inputs
          </button>
        </>
      )}
    </details>
  );
}
