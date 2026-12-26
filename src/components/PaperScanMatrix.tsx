import { CheckCircle2, CircleDashed, ShieldCheck } from "lucide-react";
import {
  SCAN_SUITES,
  SCAN_SUITE_ORDER,
  versionSpec,
  type ScanSuiteId,
} from "@/lib/domain/scan-registry";
import type { PaperScanPass, ScannedPaperRecord } from "@/lib/scan-index";
import { checkNames } from "@/lib/domain/scan-check-names";
import s from "./PaperScanMatrix.module.css";

function formatArtifactLine(pass: PaperScanPass): string {
  const details = pass.details;
  if (pass.suiteId === "prng") {
    const files = Number(details.files ?? 0);
    const filePart = files > 0 ? ` across ${files} ${files === 1 ? "file" : "files"}` : "";
    return `${pass.itemsChecked.toLocaleString("en-US")} number sequences checked${filePart}`;
  }
  if (pass.suiteId === "image-forensics") {
    const panels = Number(details.panels ?? 0);
    const panelPart = panels > 0 ? `, ${panels.toLocaleString("en-US")} panels` : "";
    return `${pass.itemsChecked.toLocaleString("en-US")} ${pass.itemsChecked === 1 ? "figure" : "figures"}${panelPart} inspected`;
  }
  if (pass.suiteId === "stat-consistency") {
    const tables = Number(details.tables ?? 0);
    const dets = Number(details.detectorCount ?? details.detectors ?? 0);
    if (pass.itemsUnit === "checks") {
      return `${pass.itemsChecked.toLocaleString("en-US")} statistical checks in the text and tables`;
    }
    if (dets > 0) {
      const tablePart = tables > 0 ? ` across ${tables} ${tables === 1 ? "table" : "tables"}` : "";
      return `${dets} consistency ${dets === 1 ? "check" : "checks"}${tablePart}`;
    }
    return `${pass.itemsChecked.toLocaleString("en-US")} ${pass.itemsUnit} screened`;
  }
  if (pass.suiteId === "source-data") {
    return "We looked for copied, shifted or rescaled curves in the supplementary spreadsheets.";
  }
  if (pass.suiteId === "pdf-forensics") {
    return "We checked the figures and plots in the published PDF.";
  }
  const labels = Array.isArray(details.labels)
    ? details.labels.filter((x): x is string => typeof x === "string").slice(0, 3)
    : [];
  const labelPart = labels.length ? ` (${labels.join(", ")})` : "";
  return `${pass.itemsChecked.toLocaleString("en-US")} abstract ${pass.itemsChecked === 1 ? "calculation" : "calculations"} recomputed${labelPart} · matched`;
}

export function PaperScanMatrix({
  record,
  identifier,
  hasFindings = false,
}: {
  record: ScannedPaperRecord;
  identifier: string;
  hasFindings?: boolean;
}) {
  const passedIds = new Set(record.scans.map((sc) => sc.suiteId));
  const missingSuites: ScanSuiteId[] = SCAN_SUITE_ORDER.filter((id) => !passedIds.has(id));
  const n = record.passedSuitesCount;
  const headline = `${n} automated ${n === 1 ? "check" : "checks"} passed${hasFindings ? " separately from the reported findings" : ""}`;

  return (
    <section id="scans" className={s.card} aria-label="Automated scan checks">
      <div className={s.head}>
        <div className={s.headMain}>
          <ShieldCheck size={20} className={s.headIcon} aria-hidden="true" />
          <div>
            <h2 className={s.headTitle}>{headline}</h2>
            <p className={s.headSub}>
              Last scanned {record.lastScannedAt}
              {" · "}Select a check to see what it covered.
            </p>
          </div>
        </div>
        <div className={s.headRight}>
          <span className={s.ratio}>
            {n}/{SCAN_SUITE_ORDER.length} checks
          </span>
          <a className={s.indexLink} href="/scans">
            Browse scanned papers
          </a>
        </div>
      </div>

      <ul className={s.list}>
        {record.scans.map((pass) => {
          const spec = SCAN_SUITES[pass.suiteId];
          const vInfo = versionSpec(pass.suiteId, pass.version);
          return (
            <li key={pass.suiteId} className={s.row}>
              <details>
                <summary className={s.rowSummary}>
                  <CheckCircle2 size={18} className={s.passIcon} aria-hidden="true" />
                  <span className={s.rowBody}>
                    <span className={s.suiteName}>{checkNames[pass.suiteId]}</span>
                    <span className={s.suiteMeta}>{formatArtifactLine(pass)}</span>
                  </span>
                  <span className={s.rowBadges}>
                    <span className={s.date}>{pass.scannedAt}</span>
                  </span>
                </summary>
                <div className={s.detail}>
                  <p>
                    We used <code>{pass.version}</code>.{" "}
                    {!pass.isLatest && <>A newer version is available (<code>{spec.latestVersion}</code>). </>}
                  </p>
                  <p>{vInfo?.ruleset ?? spec.whatItChecks}</p>
                  <p>
                    {spec.whatPassMeans}
                  </p>
                  <p>
                    <strong>Outside this check</strong><br />{spec.whatItDoesNotCover}
                  </p>
                  <div className={s.detailMeta}>
                    <span>Run: {pass.runId}</span>
                    {pass.codeHash && <span>Revision: {pass.codeHash}</span>}
                    <a href={spec.checkHref(identifier)}>
                      Open the check
                    </a>
                  </div>
                </div>
              </details>
            </li>
          );
        })}
      </ul>

      {missingSuites.length > 0 && (
        <div className={s.missing}>
          <span className={s.missingLabel}>
            <CircleDashed size={14} aria-hidden="true" /> Other checks
          </span>
          {missingSuites.map((sid) => (
            <a key={sid} className={s.missingPill} href={SCAN_SUITES[sid].checkHref(identifier)}>
              {checkNames[sid]}
            </a>
          ))}
        </div>
      )}

      <div className={s.foot}>
        These checks found no problems in the material they examined. They can miss errors
        and can’t tell you whether the paper’s conclusions are sound.
      </div>
    </section>
  );
}
