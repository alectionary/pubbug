import { CheckCircle2, CircleDashed, Clock3, ShieldCheck } from "lucide-react";
import {
  SCAN_SUITES,
  SCAN_SUITE_ORDER,
  versionSpec,
  type ScanSuiteId,
} from "@/lib/domain/scan-registry";
import type { PaperScanPass, ScannedPaperRecord } from "@/lib/scan-index";
import s from "./PaperScanMatrix.module.css";

function formatArtifactLine(pass: PaperScanPass): string {
  const details = pass.details;
  if (pass.suiteId === "prng") {
    const files = Number(details.files ?? 0);
    const families = Number(details.families ?? 16);
    const seeds = Number(details.seeds ?? 97);
    const filePart = files > 0 ? ` across ${files} ${files === 1 ? "file" : "files"}` : "";
    return `${pass.itemsChecked.toLocaleString("en-US")} numeric series tested${filePart} (${families} PRNG families, ${seeds} seeds) · zero matches`;
  }
  if (pass.suiteId === "image-forensics") {
    const panels = Number(details.panels ?? 0);
    const panelPart = panels > 0 ? `, ${panels.toLocaleString("en-US")} panels` : "";
    return `${pass.itemsChecked.toLocaleString("en-US")} ${pass.itemsChecked === 1 ? "figure" : "figures"}${panelPart} inspected · zero flags`;
  }
  if (pass.suiteId === "stat-consistency") {
    const tables = Number(details.tables ?? 0);
    const dets = Number(details.detectorCount ?? details.detectors ?? 0);
    if (pass.itemsUnit === "checks") {
      return `${pass.itemsChecked.toLocaleString("en-US")} reported statistical checks verified in text and tables · zero flags`;
    }
    if (dets > 0) {
      const tablePart = tables > 0 ? ` across ${tables} ${tables === 1 ? "table" : "tables"}` : "";
      return `${dets} consistency ${dets === 1 ? "detector" : "detectors"} cleared${tablePart} · zero flags`;
    }
    return `${pass.itemsChecked.toLocaleString("en-US")} ${pass.itemsUnit} screened · zero flags`;
  }
  if (pass.suiteId === "source-data") {
    return "Supplementary source-data workbooks screened for copied, shifted, or rescaled curves · zero flags";
  }
  if (pass.suiteId === "pdf-forensics") {
    return "Open-access PDF figures and vector plots screened · zero flags";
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
  const allLatest = record.outdatedSuitesCount === 0;
  const headline = hasFindings
    ? `${n} automated ${n === 1 ? "scan" : "scans"} passed on separate checks`
    : allLatest
      ? `${n === 1 ? "1 automated scan passed" : `All ${n} automated scans passed`} · latest rulesets`
      : `${n} automated ${n === 1 ? "scan" : "scans"} passed · ${record.outdatedSuitesCount} newer ${record.outdatedSuitesCount === 1 ? "ruleset" : "rulesets"} available`;

  return (
    <section id="scans" className={s.card} aria-label="Automated scan checks">
      <div className={s.head}>
        <div className={s.headMain}>
          <ShieldCheck size={20} className={s.headIcon} aria-hidden="true" />
          <div>
            <h2 className={s.headTitle}>{headline}</h2>
            <p className={s.headSub}>
              Last scanned {record.lastScannedAt}
              {record.latestSuitesCount > 0 && !allLatest
                ? ` · ${record.latestSuitesCount} on latest scanner ${record.latestSuitesCount === 1 ? "version" : "versions"}`
                : ""}
            </p>
          </div>
        </div>
        <div className={s.headRight}>
          <span className={s.ratio}>
            {n}/{SCAN_SUITE_ORDER.length} suites
          </span>
          <a className={s.indexLink} href="/scans">
            Scan index →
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
                  {pass.isLatest ? (
                    <CheckCircle2 size={18} className={s.passIcon} aria-hidden="true" />
                  ) : (
                    <Clock3 size={18} className={s.passIconOutdated} aria-hidden="true" />
                  )}
                  <span className={s.rowBody}>
                    <span className={s.suiteName}>{spec.name}</span>
                    <span className={s.suiteMeta}>{formatArtifactLine(pass)}</span>
                  </span>
                  <span className={s.rowBadges}>
                    {pass.isLatest ? (
                      <span className={s.verLatest}>{pass.version} · Latest</span>
                    ) : (
                      <span className={s.verOlder}>
                        {pass.version} · {spec.latestVersion} available
                      </span>
                    )}
                    <span className={s.date}>{pass.scannedAt}</span>
                  </span>
                </summary>
                <div className={s.detail}>
                  <p>
                    <strong>Ruleset ({pass.version}):</strong> {vInfo?.ruleset ?? spec.whatItChecks}
                  </p>
                  <p>
                    <strong>What this pass covers:</strong> {spec.whatPassMeans}{" "}
                    <strong>Outside scope:</strong> {spec.whatItDoesNotCover}
                  </p>
                  <div className={s.detailMeta}>
                    <span>Run: {pass.runId}</span>
                    {pass.codeHash && <span>Revision: {pass.codeHash}</span>}
                    <a href={spec.checkHref(identifier)}>
                      {pass.isLatest ? "Run local check" : `Re-check with ${spec.latestVersion}`} →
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
            <CircleDashed size={14} aria-hidden="true" /> Not yet scanned for:
          </span>
          {missingSuites.map((sid) => (
            <a key={sid} className={s.missingPill} href={SCAN_SUITES[sid].checkHref(identifier)}>
              {SCAN_SUITES[sid].shortName} ({SCAN_SUITES[sid].latestVersion})
            </a>
          ))}
        </div>
      )}

      <div className={s.foot}>
        Automated scans check open-access files for specific error patterns and raise no accusation or blanket endorsement. Passing confirms zero flags under the listed scanner version.
      </div>
    </section>
  );
}
