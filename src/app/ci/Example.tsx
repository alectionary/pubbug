"use client";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import RevisionDemo from "./RevisionDemo";
import styles from "./page.module.css";

export function Example() {
  const [take, replay] = useState(0);
  return <figure className={styles.example}>
    <div aria-hidden="true"><RevisionDemo key={take}/></div>
    <figcaption>
      <span>Example · 3 of 8 is 37.5%, not 75%.</span>
      <button type="button" onClick={() => replay(n => n + 1)}><RotateCcw size={14} aria-hidden="true"/>Replay</button>
    </figcaption>
  </figure>;
}
