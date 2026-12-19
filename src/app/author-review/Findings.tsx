import { rows } from "./rows";
import { useState } from "react";
import { locate, type Issue, type Version } from "@/lib/author-review";
import styles from "./review.module.css";

const pct = (v: number) => Number((100 * v).toFixed(2));
function Sensitivity({ demo }: { demo: boolean }) {
  const [values, set] = useState(
    demo ? ["84", "100", "120", "84", "120"] : ["", "", "", "", ""],
  );
  const [extra, change] = useState(0);
  const [a, b, c, d, e] = values.map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const valid =
    values.every((v) => /^\d+$/.test(v) && Number.isSafeInteger(+v)) &&
    b > 0 &&
    e > 0 &&
    a <= b &&
    b <= c &&
    d <= e;

  return (
    <details open={demo} className={styles.box}>
      <summary>Test an assumption about missing outcomes</summary>
      <p>
        For a binary outcome with missing scores in one group only. Enter counts
        from your records. These scenarios describe possible rates, without
        estimating uncertainty or causality.
      </p>
      <div className={styles.inputs}>
        {[
          "A reached target",
          "A tested",
          "A assigned",
          "B reached target",
          "B tested (all)",
        ].map((label, i) => (
          <label key={label}>
            {label}
            <input
              type="number"
              min="0"
              value={values[i]}
              onChange={(event) => {
                set(values.map((v, j) => (j === i ? event.target.value : v)));
                change(0);
              }}
            />
          </label>
        ))}
      </div>
      {valid ? (
        <>
          <p>
            Among those tested, the difference is{" "}
            <b>{pct(a / b - d / e)} percentage points</b>. Including everyone,
            it could range from {pct(a / c - d / e)} to{" "}
            {pct((a + c - b) / c - d / e)} points.
          </p>
          <label>
            Assumed successes among missing pupils or participants · {extra} of{" "}
            {c - b}
            <input
              type="range"
              min={0}
              max={c - b}
              value={extra}
              disabled={b === c}
              onChange={(event) => change(Number(event.target.value))}
            />
          </label>
          {[(a + extra) / c, d / e].map((rate, i) => (
            <div className={styles.plot} key={i ? "control" : "treatment"}>
              {i ? "B" : "A"}
              <div>
                <div style={{ width: rate * 100 + "%" }} />
              </div>
              <b>{pct(rate)}%</b>
            </div>
          ))}
          <output>
            ({a} + {extra}) / {c} − {d} / {e} = {pct((a + extra) / c - d / e)}{" "}
            percentage points
          </output>
        </>
      ) : (
        <small>
          Enter whole counts. Successes cannot exceed tests, and tests cannot
          exceed assignments.
        </small>
      )}
    </details>
  );
}
type Props = {
  v: Version;
  update: (index: number, i: Issue) => void;
  rebut: (index: number, text: string) => Promise<boolean>;
  connected: boolean;
};
export default function Findings({ v, update, rebut, connected }: Props) {
  const [index, select] = useState(0);
  const i = v.issues[index];
  const demo = v.engine === "Fictional example";
  return (
    <>
      <div className={styles.split}>
        {!!v.issues.length && (
          <aside>
            {rows(v.issues, (item) => item.title).map(
              ({ value: item, key }, n) => (
                <button
                  type="button"
                  aria-pressed={index === n}
                  onClick={() => select(n)}
                  key={key}
                >
                  <small>
                    {item.priority} · {item.state}
                  </small>
                  {item.title}
                </button>
              ),
            )}
          </aside>
        )}
        {i && (
          <IssueView
            key={index}
            i={i}
            v={v}
            connected={connected}
            update={(item) => update(index, item)}
            rebut={(text) => rebut(index, text)}
          />
        )}
      </div>
      <Sensitivity demo={demo} />
    </>
  );
}
function IssueView({
  i,
  v,
  update,
  rebut,
  connected,
}: {
  i: Issue;
  v: Version;
  update: (item: Issue) => void;
  rebut: (text: string) => Promise<boolean>;
  connected: boolean;
}) {
  const [answer, set] = useState("");
  const first = i.evidence[0];
  const [edit, revise] = useState(i.accepted || i.edit || first?.quote || "");
  if (!first) return null;
  return (
    <section>
      <h2>{i.title}</h2>
      {rows(i.evidence, (e) => e.quote).map(({ value: e, key }, n) => {
        const span = locate(v.files, e);
        if (!span) return null;
        return (
          <details key={key} className={styles.quote} open={n === 0}>
            <summary>
              {span.where}
              {!span.unique ? " · first of several matches" : ""}
            </summary>
            <blockquote>
              {span.file.text.slice(Math.max(0, span.start - 80), span.start)}
              <mark>{e.quote}</mark>
              {span.file.text.slice(
                span.start + e.quote.length,
                span.start + e.quote.length + 80,
              )}
            </blockquote>
          </details>
        );
      })}
      <h3>Why it matters</h3>
      <p>{i.impact}</p>
      <h3>The strongest defense</h3>
      <p>{i.defense}</p>
      <h3>What would settle it</h3>
      <p>{i.action}</p>
      <div className={styles.grid}>
        <label>
          Assigned to
          <input
            value={i.owner}
            placeholder="Coauthor or initials"
            onChange={(e) => update({ ...i, owner: e.target.value })}
          />
        </label>
        <label>
          Author’s decision
          <select
            value={i.state}
            onChange={(e) =>
              update({ ...i, state: e.target.value as Issue["state"] })
            }
          >
            {[
              "Open",
              "In progress",
              "Addressed by author",
              "Disagree",
              "Withdrawn by reviewer",
            ]
              .filter((s) => s !== "Withdrawn by reviewer" || i.state === s)
              .map((s) => (
                <option key={s}>{s}</option>
              ))}
          </select>
        </label>
      </div>
      {first.file === 0 && locate(v.files, first)?.unique ? (
        <details className={styles.box}>
          <summary>
            {i.accepted
              ? "Edit accepted"
              : i.edit
                ? "Review suggested edit"
                : "Propose an edit"}
          </summary>
          <del>{first.quote}</del>
          <ins>{edit}</ins>
          <label>
            Replacement text
            <textarea
              value={edit}
              rows={5}
              onChange={(e) => revise(e.target.value)}
            />
          </label>
          <div className={styles.actions}>
            <button
              disabled={
                !edit.trim() || edit === first.quote || edit === i.accepted
              }
              onClick={() => update({ ...i, accepted: edit })}
            >
              Accept edit
            </button>
            {i.accepted && (
              <button
                className={styles.soft}
                onClick={() => update({ ...i, accepted: "" })}
              >
                Undo edit
              </button>
            )}
          </div>
          <small>
            Only accepted edits appear in the revised text download. The
            original stays intact.
          </small>
        </details>
      ) : (
        <p>
          {i.edit} Review this change manually. It needs one unique passage in
          the manuscript.
        </p>
      )}
      <details className={styles.box} open={!!i.replies.length}>
        <summary>Challenge this concern</summary>
        {rows(i.replies, (r) => r.answer).map(({ value: r, key }) => (
          <div key={key}>
            <p>{r.author}</p>
            <b>{r.decision}</b>
            <p>{r.answer}</p>
          </div>
        ))}
        <label>
          Where did you address it?
          <textarea
            rows={3}
            value={answer}
            onChange={(e) => set(e.target.value)}
            placeholder="See the exclusion criteria in Supplement 2…"
          />
        </label>
        <button
          disabled={!answer.trim() || !connected}
          onClick={async () => {
            if (await rebut(answer)) set("");
          }}
        >
          Send for reassessment
        </button>
        <small>
          {connected
            ? "Sends this exchange and the draft materials to the selected reviewer."
            : "Connect a reviewer below and allow sharing first."}
        </small>
      </details>
    </section>
  );
}
