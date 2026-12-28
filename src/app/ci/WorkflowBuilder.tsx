"use client";

import { useState } from "react";
import { Copy } from "@/components/CopyButton";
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
      <div className={styles.field}>
        <span className={styles.fieldLabel}>Repository host</span>
        <div className={styles.segmented} role="group" aria-label="Repository host">
          <button
            type="button"
            aria-pressed={!gitlab}
            className={!gitlab ? styles.segActive : styles.segBtn}
            onClick={() => chooseGitlab(false)}
          >
            GitHub Actions
          </button>
          <button
            type="button"
            aria-pressed={gitlab}
            className={gitlab ? styles.segActive : styles.segBtn}
            onClick={() => chooseGitlab(true)}
          >
            GitLab CI
          </button>
        </div>
      </div>

      <label className={styles.field}>
        <span className={styles.fieldLabel}>Draft file path</span>
        <input
          type="text"
          className={styles.pathInput}
          value={draftPath}
          spellCheck={false}
          autoComplete="off"
          placeholder="paper/main.tex or manuscript.md"
          onChange={(e) => setDraftPath(e.target.value)}
        />
        <small className={styles.hint}>
          Checks <code>{normalized}</code> from the repository root.
        </small>
      </label>

      <p className={styles.saveHint}>{gitlab
        ? <>Append to <code>.gitlab-ci.yml</code> in the repo root, push, and open Build → Pipelines → pubbug.</>
        : <>Save as <code>.github/workflows/pubbug.yml</code>, push, and open Actions → PubBug.</>}</p>
      <div className="actions">
        <Copy key={workflow} label="Copy workflow" value={workflow} />
        <a
          className={styles.downloadLink}
          download={filename}
          href={"data:text/yaml;charset=utf-8," + encodeURIComponent(workflow)}
        >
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
