"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReplyCheckSpec } from "@/lib/domain/reply-check";
import { initialInputs, isReplyCheckUrl, readSharedInputs, replyFragment, runReplyCheck } from "@/lib/domain/reply-inputs";
import { Copy } from "./Submit";
import s from "./ReplyCheck.module.css";

export { isReplyCheckUrl };

type Props = {
  check: ReplyCheckSpec;
  parentUrl?: string | undefined;
  reply?: boolean | undefined;
  disabled?: boolean | undefined;
  onAttach: (draft: { body: string; location: string; evidenceUrl: string }) => void;
};

function evaluate(check: ReplyCheckSpec, inputs: string[]) {
  try {
    return runReplyCheck(check, inputs);
  } catch (error) {
    return { kind: "error" as const, message: error instanceof Error ? error.message : "Check the numbers." };
  }
}

export function ReplyCheck(props: Props) {
  return <CheckPanel key={props.check.token + (props.parentUrl ?? "")} {...props} />;
}

function CheckPanel({ check, parentUrl, reply, disabled, onAttach }: Props) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [values, setValues] = useState(() => parentUrl && isReplyCheckUrl(parentUrl)
    ? readSharedInputs(check, parentUrl)
    : initialInputs(check));
  const [shared, setShared] = useState(isReplyCheckUrl(parentUrl));
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    function openCheck() {
      if (!node || reply) return;
      const hash = window.location.hash;
      if (hash.startsWith(replyFragment)) {
        const inputs = readSharedInputs(check, "https://pubbug.org" + window.location.pathname + hash);
        setValues(inputs);
        setShared(true);
        window.location.replace("#try-check");
      } else if (hash !== "#try-check") return;
      node.open = true;
      node.scrollIntoView({ block: "start" });
    }
    openCheck();
    setReady(true);
    window.addEventListener("hashchange", openCheck);
    return () => window.removeEventListener("hashchange", openCheck);
  }, [check, reply]);

  function edit(next: string[]) {
    setValues(next);
    setShared(false);
  }

  const run = useMemo(() => values && evaluate(check, values), [values, check]);
  const reset = () => edit(initialInputs(check));
  const blocked = disabled || !ready;
  const heading = check.kind === "images" ? "Try both image rules" : "Try a calculation";
  return (
    <details className={s.panel} id={reply ? undefined : "try-check"} ref={panel}>
      <summary>{parentUrl && isReplyCheckUrl(parentUrl) ? "Try the shared check" : heading}</summary>
      <div className={s.content}>
        {!values && <>
          <p role="alert">This link doesn’t match the current check or contains invalid inputs. Nothing was added to your draft.</p>
          <button type="button" className={s.secondary} onClick={reset}>Use the current check</button>
        </>}
        {values && <>
          {shared && <p className={s.notice} role="status">Shared inputs loaded. Check them against the paper or try your own.</p>}
          {check.kind === "images" && run?.kind === "images" && <>
            <h4>Can you pick out all the COVID-labelled files by shape alone?</h4>
            <div className={s.rules} role="group" aria-label="Select images by dimensions">
              <button type="button" disabled={blocked} aria-pressed={values[0] === "shape"}
                onClick={() => edit(["shape"])}>Non-square</button>
              <button type="button" disabled={blocked} aria-pressed={values[0] === "size"}
                onClick={() => edit(["size"])}>Any size except 1,024 × 1,024</button>
            </div>
            <div className={s.chart}>
              <div className={s.dots} aria-hidden="true">
                {check.covid.map(([width, height], index) =>
                  <i key={width + "x" + height} className={run.dots[index] ? undefined : s.miss}/>)}
              </div>
              <div role="status"><strong>{run.selectedText}</strong> COVID-labelled files<br/>{run.otherText}</div>
            </div>
            <p>{values[0] === "shape"
              ? "The empty square is a file measuring 1,218 × 1,218 pixels. The shape rule misses it."
              : "The size rule also picks up the 1,218 × 1,218 image. We chose the rule after seeing the labels."}</p>
            <p>The team resized the X-rays before training. Neither rule tells us what the model learned. <a href={check.evidence} target="_blank" rel="noreferrer">Evidence record ↗</a></p>
          </>}
          {check.kind === "calculation" && <>
            <h4>{check.title}</h4>
            <p>Change an input to see what the result depends on. The published record stays the same.</p>
            <div className={s.fields}>
              {check.labels.map((label, index) =>
                <label key={label}>{label}
                  <input value={values[index] ?? ""} type="text" inputMode="decimal" disabled={blocked}
                    maxLength={32} spellCheck={false} autoComplete="off"
                    onChange={event => edit(values.map((v, i) => i === index ? event.target.value : v))} />
                  <small>Case input {check.proof.inputs[index]}</small>
                </label>)}
            </div>
            {run?.kind === "calculation" && <div className={s.output} role="status">
              <span>{run.changed ? "Alternative inputs" : "Case inputs"}</span>
              <strong>{run.computed}</strong>
              <div>{run.formula}</div>
              <p>Reported {run.reported}{run.changed && " · Case calculation " + run.original}</p>
            </div>}
            {run?.kind === "error" && <p role="alert">{run.message}</p>}
          </>}
          <div className={s.actions}>
            {run && run.kind !== "error" && <>
              <button type="button" className={s.attach} disabled={blocked}
                onClick={() => onAttach(run.attachment)}>Attach check to draft</button>
              <Copy key={run.attachment.evidenceUrl} label="Copy check link" value={run.attachment.evidenceUrl}/>
            </>}
            {check.kind === "calculation" && <button type="button" className={s.secondary} disabled={blocked} onClick={reset}>Reset inputs</button>}
          </div>
          <p className={s.detail}>The link includes this case and your inputs. Your draft stays in this tab.</p>
        </>}
      </div>
    </details>
  );
}
