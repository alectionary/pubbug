"use client";
import { useRef, useState, type KeyboardEvent } from "react";
import { RotateCcw } from "lucide-react";
import AuditDemo, { type AuditDemoVariant } from "./AuditDemo";
import styles from "./audit.module.css";

const caseOrder: readonly AuditDemoVariant[] = ["wood", "flies", "engineering"];

const casesById: Record<
  AuditDemoVariant,
  {
    label: string;
    linkLabel: string;
    href: string;
    note: string;
    transcript: string;
  }
> = {
  wood: {
    label: "Wood · seed 834",
    linkLabel: "PMC11718251 Fig.6",
    href: "/investigations/rechecks#wood",
    note: "seed 834",
    transcript:
      "Walkthrough of PMC11718251 Figure 6 wood strength workbook. Three external audits flagged seed 834. Running PubBug's independent check matches 80 of 80 values to eight decimal places, with zero matches when shifted by one row.",
  },
  flies: {
    label: "Flies · median",
    linkLabel: "PMC11116528 Fig.4b",
    href: "/investigations/rechecks#flies",
    note: "12 repeated rows",
    transcript:
      "Walkthrough of PMC11116528 Figure 4b fruit fly workbook. Twelve readings repeat verbatim between rows B18:B29 and B30:B41. Dropping one copy leaves the plotted median unchanged at 102.033597.",
  },
  engineering: {
    label: "Survey · 3.64 vs 4.17",
    linkLabel: "PMC13385652 Table 3",
    href: "/investigations/rechecks#engineering",
    note: "seed 42 and mean gap",
    transcript:
      "Walkthrough of PMC13385652 engineering student survey. NumPy seed 42 reproduces all 1,538 grades, while the first four survey items average 3.64 in the workbook against 4.17 printed in Table 3.",
  },
};

export function AuditShowcase() {
  const [variant, setVariant] = useState<AuditDemoVariant>("wood");
  const [take, setTake] = useState(0);
  const buttonRefs = useRef<Record<AuditDemoVariant, HTMLButtonElement | null>>({
    wood: null,
    flies: null,
    engineering: null,
  });
  const current = casesById[variant];

  const handleSwitchKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % caseOrder.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + caseOrder.length) % caseOrder.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = caseOrder.length - 1;
    }
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextVariant = caseOrder[nextIndex];
    if (!nextVariant) return;
    setVariant(nextVariant);
    setTake((n) => n + 1);
    buttonRefs.current[nextVariant]?.focus();
  };

  return (
    <figure className={styles.showcase} aria-label="Independent spreadsheet recheck demonstration">
      <div className={styles.stageSwitcher} role="group" aria-label="Choose a recheck walkthrough">
        {caseOrder.map((id, index) => (
          <button
            key={id}
            ref={(el) => {
              buttonRefs.current[id] = el;
            }}
            type="button"
            className={styles.stageSwitchBtn}
            aria-pressed={variant === id}
            onClick={() => {
              setVariant(id);
              setTake((n) => n + 1);
            }}
            onKeyDown={(event) => handleSwitchKeyDown(event, index)}
          >
            {casesById[id].label}
          </button>
        ))}
      </div>
      <div className={styles.stageFrame} aria-hidden="true">
        <AuditDemo key={variant + "-" + String(take)} variant={variant} />
      </div>
      <figcaption className={styles.showcaseCaption}>
        <span className={styles.srOnly} aria-live="polite">
          {current.transcript}
        </span>
        <span>
          <a href={current.href}>{current.linkLabel}</a>, {current.note}
        </span>
        <button type="button" onClick={() => setTake((n) => n + 1)}>
          <RotateCcw size={14} aria-hidden="true" />
          Replay
        </button>
      </figcaption>
    </figure>
  );
}
