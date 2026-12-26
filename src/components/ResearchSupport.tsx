"use client";
import { useEffect, useRef, useState } from "react";
import { compareResults, nextStep, uses, type Use } from "@/lib/domain/reliance";
import type { ReadingSource } from "@/lib/domain/reading-sources";
import { ReviewActions } from "./ReviewActions";
import s from "./ResearchSupport.module.css";

type Context = {
  caseId: string;
  revision: string;
  sources: readonly ReadingSource[];
  journal: string;
  inactive: boolean;
  impactWithdrawn: boolean;
  check: string;
  citation: string;
  live: boolean;
};

function Reliance({ item }: { item: Context }) {
  const [use, choose] = useState<Use | "">("");
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [note, edit] = useState("");
  const step = use && nextStep(use, item.journal, item.inactive, item.impactWithdrawn);
  const numbers = use === "number" && !item.inactive && item.journal !== "Paper retracted";
  const comparison = numbers && compareResults(before, after);
  function save() {
    if (!use) return;
    const text = [
      item.citation,
      "\nMy use of the paper",
      uses[use],
      step,
      item.check,
      numbers && before.trim() && "Original estimate · " + before,
      numbers && after.trim() && "Revised estimate · " + after,
      comparison,
      note.trim() && "\nMy notes\n" + note.trim(),
    ]
      .filter(Boolean)
      .join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    link.download = item.caseId + "-review.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <div className={s.panel}>
      <div className="source-links">
        {item.sources.map(({ label, href }) => (
          <a key={href} href={href} target="_blank" rel="noreferrer">
            {label} ↗
          </a>
        ))}
      </div>
      <fieldset>
        <legend>How did you use the paper?</legend>
        {(Object.keys(uses) as Use[]).map((key) => (
          <label key={key} className={s.option}>
            <input type="radio" name="use-of-paper" checked={key === use} onChange={() => choose(key)} />
            {uses[key]}
          </label>
        ))}
      </fieldset>
      {use && (
        <>
          <div aria-live="polite">
            <p>{step}</p>
            {item.check && use !== "background" && <p>{item.check}</p>}
          </div>
          <p className={s.hint}>Your entries stay in this tab. Download a copy before leaving.</p>
          {numbers && (
            <>
              <div className={s.pair}>
                <label>
                  Original estimate
                  <input
                    type="text"
                    autoComplete="off"
                    maxLength={48}
                    value={before}
                    onChange={(event) => setBefore(event.target.value)}
                  />
                </label>
                <label>
                  After rerunning
                  <input
                    type="text"
                    autoComplete="off"
                    maxLength={48}
                    value={after}
                    onChange={(event) => setAfter(event.target.value)}
                  />
                </label>
              </div>
              <output>{comparison}</output>
            </>
          )}
          <label>
            What changes in your work?
            <textarea
              rows={3}
              maxLength={6000}
              autoComplete="off"
              value={note}
              onChange={(event) => edit(event.target.value)}
            />
          </label>
          <button type="button" className={s.submit} onClick={save}>
            Download review note
          </button>
        </>
      )}
    </div>
  );
}

export function PrivateReply({
  item,
  initial = "",
  onReceipt,
}: {
  item: Pick<Context, "caseId" | "revision">;
  initial?: string;
  onReceipt?: (reference: string) => void;
}) {
  const [message, edit] = useState(initial);
  const [email, contact] = useState("");
  const [receipt, confirm] = useState("");
  const [error, fail] = useState("");
  const [pending, busy] = useState(false);
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (receipt) result.current?.focus();
  }, [receipt]);
  if (receipt)
    return (
      <div className={s.receipt} role="status" tabIndex={-1} ref={result}>
        <strong>Received privately</strong>
        <p>Nothing was published. Keep this reference for follow-up.</p>
        <code>{receipt}</code>
      </div>
    );
  return (
    <form
      className={s.panel}
      method="post"
      autoComplete="off"
      onSubmit={async (event) => {
        event.preventDefault();
        if (pending || !message.trim()) return;
        busy(true);
        fail("");
        try {
          const response = await fetch("/api/private-reply", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            redirect: "error",
            credentials: "omit",
            body: JSON.stringify({
              caseId: item.caseId,
              revision: item.revision,
              message,
              email: email.trim(),
            }),
          });
          const data = await response.json();
          if (response.status !== 201 || !data.receipt) {
            fail(data.error || "We couldn’t confirm receipt. Your draft is still here.");
            return;
          }
          edit("");
          contact("");
          confirm(data.receipt);
          onReceipt?.(data.receipt);
        } catch {
          fail("We couldn’t confirm receipt. Your draft is still here.");
        } finally {
          busy(false);
        }
      }}
    >
      <p>
        This goes to PubBug’s operator. It stays in the private inbox for 30 days.{" "}
        <a href="/accountability#private-replies" target="_blank" rel="noopener noreferrer">
          How we handle replies
        </a>
      </p>
      <label>
        What should we recheck?
        <span className={s.hint}>
          Include a table, figure or source link. Leave out patient details and restricted data.
        </span>
        <textarea
          required
          rows={5}
          maxLength={8000}
          spellCheck={false}
          disabled={pending}
          value={message}
          onChange={(event) => edit(event.target.value)}
        />
      </label>
      <label>
        Email for a reply (optional)
        <input
          type="email"
          autoComplete="off"
          disabled={pending}
          maxLength={254}
          value={email}
          onChange={(event) => contact(event.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className={s.submit} disabled={pending || !message.trim()} type="submit">
        {pending ? "Sending…" : "Send privately"}
      </button>
    </form>
  );
}

export function ResearchSupport({ item }: { item: Context }) {
  return (
    <>
      <section id="reliance" className={`case-pane case-review ${s.tools}`} aria-labelledby="reliance-title">
        <h2 id="reliance-title">Does this change your work?</h2>
        <Reliance item={item} />
        <a href="#respond">Respond to this finding →</a>
      </section>
      <section id="respond" className={`case-pane case-review ${s.tools}`} aria-labelledby="respond-title">
        <h2 id="respond-title">Send evidence privately</h2>
        <PrivateReply item={item} />
        <div className={s.publicReply}>
          <h2>Reply in public</h2>
          {item.live ? (
            <>
              <p>
                Author responses appear beside the finding. An appeal asks PubBug to change or withdraw it.
              </p>
              <ReviewActions authorOnly />
              <p>
                To confirm authorship, include your ORCID link in a named response. Then add the published
                reply to your public ORCID websites.
              </p>
            </>
          ) : (
            <p>Public replies are temporarily unavailable.</p>
          )}
        </div>
      </section>
    </>
  );
}
