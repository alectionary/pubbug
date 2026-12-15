"use client";
import { useState } from "react";
import { Download, X } from "lucide-react";
import {
  buildBundleJson,
  buildEditorEmailDraft,
  buildPubPeerDraft,
  type ProofBundleInput,
} from "@/lib/forensics/proof-bundle";
import { Copy } from "../Submit";

export function ProofBundleModal({
  bundle,
  onClose,
}: {
  bundle: ProofBundleInput;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"pubpeer" | "editor" | "json">("pubpeer");
  const pubpeerText = buildPubPeerDraft(bundle);
  const editorText = buildEditorEmailDraft(bundle);
  const jsonText = buildBundleJson(bundle);

  const activeText =
    tab === "pubpeer" ? pubpeerText : tab === "editor" ? editorText : jsonText;

  function downloadJson() {
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pubbug-evidence-${(bundle.doi || "report").replace(/[^a-z0-9]+/gi, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="card proof-drawer" aria-label="Evidence proof bundle">
      <div className="page-head">
        <div>
          <span className="pill pill-verified">Reproducible Proof Bundle</span>
          <h2 style={{ marginTop: 8 }}>{bundle.lens} · {bundle.location}</h2>
        </div>
        <button type="button" className="run" onClick={onClose}>
          <X size={15} /> Close
        </button>
      </div>
      <p>
        Drafted in neutral, strictly factual language (observations and
        reproducible steps only, no claims about intent). Verify every digit and
        check the original source before posting.
      </p>
      {bundle.sourceHash && (
        <small>
          Source digest ({bundle.sourceName}): <code>{bundle.sourceHash}</code>
        </small>
      )}
      <div className="filter-pills" style={{ marginTop: 12 }}>
        <button
          type="button"
          className={tab === "pubpeer" ? "cta" : "run"}
          onClick={() => setTab("pubpeer")}
        >
          PubPeer draft
        </button>
        <button
          type="button"
          className={tab === "editor" ? "cta" : "run"}
          onClick={() => setTab("editor")}
        >
          Journal editor email
        </button>
        <button
          type="button"
          className={tab === "json" ? "cta" : "run"}
          onClick={() => setTab("json")}
        >
          Evidence JSON
        </button>
      </div>
      <pre className="proof-pre">{activeText}</pre>
      <div className="actions">
        <Copy label="Copy draft" value={activeText} />
        <button type="button" className="run" onClick={downloadJson}>
          <Download size={15} /> Download bundle (.json)
        </button>
        <a
          className="run"
          href={
            bundle.doi
              ? "/contribute?doi=" + encodeURIComponent(bundle.doi)
              : "/contribute"
          }
        >
          Submit to PubBug community →
        </a>
        {bundle.doi && (
          <a
            className="run"
            href={
              "https://pubpeer.com/search?q=" + encodeURIComponent(bundle.doi)
            }
            target="_blank"
            rel="noreferrer"
          >
            Check PubPeer ↗
          </a>
        )}
      </div>
    </section>
  );
}
