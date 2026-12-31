"use client";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import AuditDemo from "./AuditDemo";
import styles from "./audit.module.css";

export function AuditShowcase() {
  const [take, setTake] = useState(0);
  return (
    <figure className={styles.showcase} aria-label="Independent spreadsheet recheck demonstration">
      <div className={styles.stageFrame} aria-hidden="true">
        <AuditDemo key={take} />
      </div>
      <figcaption className={styles.showcaseCaption}>
        <span className={styles.srOnly}>
          Walkthrough of PMC11718251 Figure 6 wood strength workbook. Three external audits flagged
          seed 834. Running PubBug’s independent check matches 80 of 80 values to eight decimal
          places, with zero matches when shifted by one row.
        </span>
        <span>
          Example · <a href="/investigations/rechecks#wood">PMC11718251 Fig.6</a> (seed 834)
        </span>
        <button type="button" onClick={() => setTake((n) => n + 1)}>
          <RotateCcw size={14} aria-hidden="true" />
          Replay
        </button>
      </figcaption>
    </figure>
  );
}
