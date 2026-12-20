"use client";

import { useState } from "react";
import { Copy } from "@/components/Submit";
import { manuscriptWorkflow, sanitizeDraftPath } from "@/lib/manuscript-workflow";
import styles from "./page.module.css";

export function WorkflowBuilder({ revision }: { revision: string }) {
  const [draftPath, setDraftPath] = useState("manuscript.md");
  const normalized = sanitizeDraftPath(draftPath);
  const workflow = manuscriptWorkflow(revision, draftPath);

  return (
    <div className={styles.workflow}>
      <label style={{ display: "block", marginBottom: 14 }}>
        <span style={{ display: "block", fontSize: 14, fontWeight: 550, marginBottom: 6 }}>
          Draft file path
        </span>
        <input
          type="text"
          value={draftPath}
          spellCheck={false}
          autoComplete="off"
          placeholder="paper/main.tex or manuscript.md"
          onChange={(e) => setDraftPath(e.target.value)}
        />
        <small style={{ display: "block", marginTop: 4, fontSize: 13 }}>
          Workflow checks <code>{normalized}</code> from the repository root.
        </small>
      </label>
      <div className="actions">
        <Copy key={workflow} label="Copy workflow" value={workflow} />
        <a download="pubbug.yml" href={"data:text/yaml;charset=utf-8," + encodeURIComponent(workflow)}>
          Download pubbug.yml
        </a>
      </div>
      <details>
        <summary>View workflow</summary>
        <pre><code>{workflow}</code></pre>
      </details>
    </div>
  );
}
