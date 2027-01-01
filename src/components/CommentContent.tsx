"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle, ZoomIn } from "lucide-react";
import type { CommentAttachment } from "@/lib/community-meta";
import {
  parseCommentBlocks,
  tokenizeInline,
  type VerifiedEmbeddedProof,
} from "@/lib/domain/comment-format";
import "./discussion.css";

function InlineTokens({ text }: { text: string }) {
  const tokens = tokenizeInline(text);
  return (
    <>
      {tokens.map((token) => {
        if (token.kind === "code") {
          return (
            <code key={token.id} className="thread-inline-code">
              {token.value}
            </code>
          );
        }
        if (token.kind === "link") {
          return (
            <a key={token.id} className="thread-inline-link" href={token.href}>
              {token.label}
            </a>
          );
        }
        return <span key={token.id}>{token.value}</span>;
      })}
    </>
  );
}

function EmbeddedProofCard({ check }: { check: VerifiedEmbeddedProof }) {
  const state = check.result.inconclusive
    ? "boundary"
    : check.result.mismatch
      ? "mismatch"
      : "match";
  return (
    <div className="thread-proof-card" data-state={state}>
      <div className="thread-proof-head">
        {state === "boundary" ? (
          <HelpCircle size={15} aria-hidden="true" />
        ) : state === "mismatch" ? (
          <AlertTriangle size={15} aria-hidden="true" />
        ) : (
          <CheckCircle2 size={15} aria-hidden="true" />
        )}
        <strong>
          {check.label} ·{" "}
          {state === "boundary"
            ? "Boundary / rounding edge"
            : state === "mismatch"
              ? "Discrepancy beyond rounding"
              : "Matches printed value"}
        </strong>
      </div>
      <div className="thread-proof-math">
        {check.result.formula} → <code>{check.result.result}</code> (reported{" "}
        <code>
          {check.proof.operator} {check.proof.reported}
        </code>
        )
      </div>
      <a className="thread-proof-replay" href={check.workbenchHref}>
        Open &amp; test in calculator →
      </a>
    </div>
  );
}

export function CommentFigure({
  attachment,
  doi,
}: {
  attachment: CommentAttachment;
  doi: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    if (!zoomed) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setZoomed(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomed]);
  return (
    <figure className="thread-figure">
      <button
        type="button"
        className="thread-figure-zoom"
        onClick={() => setZoomed(true)}
        aria-label="Inspect annotated figure full size"
      >
        <img
          src={attachment.url}
          width={attachment.width}
          height={attachment.height}
          alt={attachment.caption || "Annotated figure evidence"}
          loading="lazy"
        />
        <span className="thread-figure-zoom-hint">
          <ZoomIn size={13} aria-hidden="true" /> Zoom
        </span>
      </button>
      <figcaption className="thread-figure-cap">
        {attachment.caption && <p>{attachment.caption}</p>}
        <div className="thread-figure-meta">
          {attachment.transforms && <span>{attachment.transforms}</span>}
          {attachment.boxes ? (
            <span>
              {attachment.boxes}{" "}
              {attachment.boxes === 1 ? "highlight box" : "highlight boxes"}
            </span>
          ) : null}
          <span>SHA-256 {attachment.sha256.slice(0, 12)}</span>
          <a href={"/lab?q=" + encodeURIComponent(doi)}>
            Inspect in Forensic Lab →
          </a>
        </div>
      </figcaption>
      {zoomed && (
        <dialog
          open
          className="thread-lightbox"
          aria-label="Full-size annotated figure"
        >
          <div className="thread-lightbox-inner">
            <button
              type="button"
              className="thread-lightbox-close"
              onClick={() => setZoomed(false)}
            >
              Close ×
            </button>
            <img
              src={attachment.url}
              alt={attachment.caption || "Annotated figure evidence"}
            />
            {attachment.caption && <p>{attachment.caption}</p>}
          </div>
        </dialog>
      )}
    </figure>
  );
}

export function CommentBody({ text }: { text: string }) {
  const blocks = parseCommentBlocks(text);
  if (blocks.length === 1 && blocks[0]?.kind === "paragraph") {
    return (
      <p className="thread-text">
        <InlineTokens text={blocks[0].text} />
      </p>
    );
  }
  return (
    <div className="thread-text thread-rich">
      {blocks.map((block) => {
        if (block.kind === "proof") {
          return <EmbeddedProofCard key={block.id} check={block.check} />;
        }
        if (block.kind === "quote") {
          return (
            <blockquote key={block.id}>
              {block.lines.map((line, lineIdx) => (
                <span key={line.id}>
                  {lineIdx > 0 && <br />}
                  <InlineTokens text={line.text} />
                </span>
              ))}
            </blockquote>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={block.id} className="thread-list">
              {block.items.map((item) => (
                <li key={item.id}>
                  <InlineTokens text={item.text} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={block.id}>
            <InlineTokens text={block.text} />
          </p>
        );
      })}
    </div>
  );
}
