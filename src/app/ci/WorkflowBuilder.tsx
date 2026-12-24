"use client";

import { useState } from "react";
import { Copy } from "@/components/Submit";
import { gitlabWorkflow, manuscriptWorkflow, sanitizeDraftPath } from "@/lib/manuscript-workflow";
import styles from "./page.module.css";

export function WorkflowBuilder({ revision }: { revision: string }) {
  const [draftPath, setDraftPath] = useState("manuscript.md");
  const normalized = sanitizeDraftPath(draftPath);
  const [gitlab, chooseGitlab] = useState(false);
  const workflow = (gitlab ? gitlabWorkflow : manuscriptWorkflow)(revision, draftPath);
  const filename = gitlab ? ".gitlab-ci.yml" : "pubbug.yml";

  return (
    <div className={styles.workflow}>
      <label style={{ display: "block", marginBottom: 14 }}>
        Repository host
        <select value={gitlab ? "gitlab" : "github"} onChange={e => chooseGitlab(e.target.value === "gitlab")}>
          <option value="github">GitHub Actions</option>
          <option value="gitlab">GitLab CI</option>
        </select>
      </label>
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
      <p>{gitlab
        ? <>Add the job to <code>.gitlab-ci.yml</code> in the repository root. Keep existing jobs. Push a commit and open Build → Pipelines → pubbug.</>
        : <>Save the workflow as <code>.github/workflows/pubbug.yml</code>. Push a commit and open Actions → PubBug.</>}</p>
      <div className="actions">
        <Copy key={workflow} label="Copy workflow" value={workflow} />
        <a download={filename} href={"data:text/yaml;charset=utf-8," + encodeURIComponent(workflow)}>
          Download {filename}
        </a>
      </div>
      <details>
        <summary>View workflow</summary>
        <pre><code>{workflow}</code></pre>
      </details>
    </div>
  );
}
