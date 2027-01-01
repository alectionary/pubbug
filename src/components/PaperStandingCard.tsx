import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  Info,
  Scale,
  ShieldAlert,
} from "lucide-react";
import { Copy } from "@/components/CopyButton";
import type { PaperStandingSummary } from "@/lib/domain/paper-standing";
import s from "./PaperStandingCard.module.css";

function StandingIcon({ tone }: { tone: PaperStandingSummary["tone"] }) {
  if (tone === "retracted") return <ShieldAlert size={18} aria-hidden="true" />;
  if (tone === "corrected" || tone === "passed") {
    return <CheckCircle2 size={18} aria-hidden="true" />;
  }
  if (tone === "disputed") return <Scale size={18} aria-hidden="true" />;
  if (tone === "reproduced" || tone === "open") {
    return <AlertTriangle size={18} aria-hidden="true" />;
  }
  return <FileSearch size={18} aria-hidden="true" />;
}

export function PaperStandingCard({
  standing,
}: {
  standing: PaperStandingSummary;
}) {
  return (
    <section
      aria-label="Paper verification summary"
      className={s.card}
      data-tone={standing.tone}
    >
      <div className={s.top}>
        <span className={s.badge} data-tone={standing.tone}>
          <StandingIcon tone={standing.tone} />
          <span>{standing.badge}</span>
        </span>
        <details className={s.citeMenu}>
          <summary>Cite verification status</summary>
          <div className={s.citePanel}>
            <p className={s.citeText}>{standing.plainCitation}</p>
            <div className={s.citeActions}>
              <Copy
                label="Copy plain note"
                value={standing.plainCitation}
                className="run compact-btn"
              />
              <Copy
                label="Copy Markdown"
                value={standing.markdownCitation}
                className="run compact-btn"
              />
              <Copy
                label="Copy BibTeX annote"
                value={standing.bibtexAnnote}
                className="run compact-btn"
              />
            </div>
          </div>
        </details>
      </div>
      <p className={s.headline}>{standing.headline}</p>
      <div className={s.grid}>
        {standing.slots.map((slot) => {
          const inner = (
            <>
              <span className={s.slotLabel}>{slot.label}</span>
              <strong className={s.slotValue} data-slot-tone={slot.tone}>
                {slot.value}
              </strong>
              <span className={s.slotDetail}>{slot.detail}</span>
            </>
          );
          return slot.href ? (
            <a key={slot.label} href={slot.href} className={s.slot}>
              {inner}
            </a>
          ) : (
            <div key={slot.label} className={s.slot}>
              {inner}
            </div>
          );
        })}
      </div>
      <p className={s.scope}>
        <Info size={14} aria-hidden="true" />
        <span>{standing.scopeLine}</span>
      </p>
    </section>
  );
}
