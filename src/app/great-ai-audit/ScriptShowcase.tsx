"use client";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import ScriptDemo from "./ScriptDemo";
import styles from "./audit.module.css";

export function ScriptShowcase() {
  const [take, setTake] = useState(0);
  return (
    <figure className={styles.showcase} aria-label="Reproducible Python script verification">
      <div className={styles.stageFrame} aria-hidden="true">
        <ScriptDemo key={take} />
      </div>
      <figcaption className={styles.showcaseCaption}>
        <span className={styles.srOnly}>
          Terminal run of recheck-reports.py verifying the SHA-256 hash of PMC11718251 Figure 6
          workbook and confirming 20 of 20 values match in columns B, G, H, and I with zero matches
          when shifted by one row.
        </span>
        <span>
          Output ·{" "}
          <a href="/recheck-reports.py" download>
            recheck-reports.py
          </a>{" "}
          (SHA-256 + shift check)
        </span>
        <button type="button" onClick={() => setTake((n) => n + 1)}>
          <RotateCcw size={14} aria-hidden="true" />
          Replay
        </button>
      </figcaption>
    </figure>
  );
}
