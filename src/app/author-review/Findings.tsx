import { LinkedChecks } from "./Arithmetic";
import { rows } from "./rows";
import {
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Check,
  ChevronDown,
} from "lucide-react";
import { useState, useRef, type ReactNode } from "react";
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
            Assumed successes among missing participants · {extra} of {c - b}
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
  connection: ReactNode;
};
export default function Findings({
  v,
  update,
  rebut,
  connected,
  connection,
}: Props) {
  const [index, select] = useState(0);
  const i = v.issues[index];
  const anchor = useRef<HTMLDivElement>(null);
  const demo = v.engine === "Fictional example";
  const move = (n: number) => {
    select(n);
    anchor.current?.scrollIntoView({ block: "start" });
  };
  if (!i) return null;
  const many = v.issues.length > 1;
  return (
    <div ref={anchor} className={styles.workspace}>
      <div className={many ? styles.split : styles.single}>
        {many && (
          <aside>
            <div className={styles.indexHeading}>
              <b>Review notes</b>
              <span>{v.issues.length}</span>
            </div>
            {rows(v.issues, (item) => item.title).map(
              ({ value: item, key }, n) => (
                <button
                  type="button"
                  aria-pressed={index === n}
                  onClick={() => move(n)}
                  key={key}
                >
                  <span>
                    {item.state === "Addressed by author" ||
                    item.state === "Withdrawn by reviewer" ? (
                      <Check size={16} />
                    ) : (
                      String(n + 1).padStart(2, "0")
                    )}
                  </span>
                  <span>
                    {item.title}
                    <small>
                      {item.priority}
                      {item.state !== "Open" ? " · " + item.state : ""}
                    </small>
                  </span>
                </button>
              ),
            )}
          </aside>
        )}
        <div>
          {many && (
            <div className={styles.pager}>
              <button
                aria-label="Previous concern"
                className={styles.soft}
                disabled={!index}
                onClick={() => move(index - 1)}
              >
                <ChevronLeft size={17} />
              </button>
              <select
                aria-label="Jump to concern"
                value={index}
                onChange={(e) => move(Number(e.target.value))}
              >
                {rows(v.issues, (t) => t.title).map(({ value: t, key }, n) => (
                  <option value={n} key={key}>
                    {n + 1} of {v.issues.length} · {t.title}
                  </option>
                ))}
              </select>
              <button
                aria-label="Next concern"
                className={styles.soft}
                disabled={index === v.issues.length - 1}
                onClick={() => move(index + 1)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          )}
          {rows(v.issues, (t) => t.title).map(({ value: item, key }, n) => (
            <div hidden={index !== n} key={key}>
              <IssueView
                i={item}
                v={v}
                connected={connected}
                update={(updated) => update(n, updated)}
                rebut={(text) => rebut(n, text)}
                connection={index === n ? connection : null}
              />
            </div>
          ))}
          {demo && <Sensitivity demo />}
          {index < v.issues.length - 1 && (
            <button className={styles.next} onClick={() => move(index + 1)}>
              Next · {v.issues[index + 1]?.title}
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
function Passage({ v, e }: { v: Version; e: Issue["evidence"][number] }) {
  const [expanded, toggle] = useState(false);
  const span = locate(v.files, e);
  if (!span) return null;
  const text = span.file.text;
  const before = text.slice(0, span.start);
  const after = text.slice(span.start + e.quote.length);
  const lead =
    before.length > 320
      ? "… " + before.slice(-320).replace(/^\S*\s/, "")
      : before;
  const tail =
    after.length > 320
      ? after.slice(0, 320).replace(/\s\S*$/, "") + " …"
      : after;
  return (
    <div className={styles.quote}>
      <button aria-expanded={expanded} onClick={() => toggle(!expanded)}>
        <span>
          {span.where}
          {!span.unique ? " · first match" : ""}
        </span>
        <span>
          {expanded ? "Hide context" : "Context"} <ChevronDown size={14} />
        </span>
      </button>
      <blockquote>
        {expanded && lead}
        <mark>{e.quote}</mark>
        {expanded && tail}
      </blockquote>
    </div>
  );
}
function IssueView({
  connection,
  i,
  v,
  update,
  rebut,
  connected,
}: {
  connection: ReactNode;
  i: Issue;
  v: Version;
  update: (item: Issue) => void;
  rebut: (text: string) => Promise<boolean>;
  connected: boolean;
}) {
  const answer = i.draftReply ?? "";
  const first = i.evidence[0];
  const edit = i.draftEdit ?? (i.accepted || i.edit || first?.quote || "");
  if (!first) return null;
  return (
    <section>
      <strong className={styles.priority}>
        {i.priority === "Conclusion"
          ? "Check the conclusion"
          : i.priority === "Analysis"
            ? "Check the analysis"
            : "Clarify the wording"}
      </strong>
      <h2>{i.title}</h2>
      {i.basis && <small>{i.basis}</small>}
      {i.replies.length ? (
        <>
          <p className={styles.impact}>{i.replies.at(-1)?.answer}</p>
          <details className={styles.box}>
            <summary>Original concern</summary>
            <p>{i.impact}</p>
          </details>
        </>
      ) : (
        <p className={styles.impact}>{i.impact}</p>
      )}
      <LinkedChecks v={v} issue={i} />
      <div className={styles.paper}>
        <Passage v={v} e={first} />
        {i.evidence.length === 2 && i.evidence[1] && (
          <Passage v={v} e={i.evidence[1]} />
        )}
        {i.evidence.length > 2 && (
          <details className={styles.support}>
            <summary>{i.evidence.length - 1} supporting passages</summary>
            {rows(i.evidence.slice(1), (e) => e.quote).map(
              ({ value: e, key }) => (
                <Passage key={key} v={v} e={e} />
              ),
            )}
          </details>
        )}
      </div>
      {i.state !== "Withdrawn by reviewer" && (
        <div className={styles.takeaway}>
          <h3>
            {i.replies.length ? "Original recommendation" : "What to do next"}
          </h3>
          <p>{i.action}</p>
          {i.test && (
            <>
              <h3>What would settle it</h3>
              <p>{i.test}</p>
            </>
          )}
        </div>
      )}
      <details className={styles.box}>
        <summary>What might explain this?</summary>
        <p>{i.defense}</p>
      </details>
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

          <label>
            Replacement text
            <textarea
              value={edit}
              rows={5}
              onChange={(e) => update({ ...i, draftEdit: e.target.value })}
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
      <details
        className={styles.box}
        open={!!i.replies.length || !!i.draftReply}
      >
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
            onChange={(e) => update({ ...i, draftReply: e.target.value })}
            placeholder="See the exclusion criteria in Supplement 2…"
          />
        </label>
        <details className={styles.connect}>
          <summary>
            {connected
              ? "Reviewer connected"
              : "Connect a reviewer for challenges"}
          </summary>
          {connection}
        </details>
        <button
          disabled={!answer.trim() || !connected}
          onClick={async () => {
            await rebut(answer);
          }}
        >
          Send for reassessment
        </button>
        <small>
          {connected
            ? "Sends this exchange and the draft materials to the selected reviewer."
            : "Choose a reviewer above and allow sharing first."}
        </small>
      </details>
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
    </section>
  );
}
