"use client";

import { useState } from "react";
import { Copy } from "@/components/CopyButton";
import styles from "./dissertation-workspace.module.css";

type SetupMode = "mac" | "win" | "pubbug";
type PreviewTabId = "01" | "02" | "03" | "04";
type PreviewDataset = "okusipe" | "draft";

const SETUP_OPTIONS: Record<
  SetupMode,
  { label: string; cmd: string; requiresNode: boolean; note: string }
> = {
  mac: {
    label: "macOS Desktop App",
    cmd: "curl -fsSL https://raw.githubusercontent.com/alectionary/thesis-workbench/main/install.sh | bash",
    requiresNode: true,
    note: "Creates a double-clickable desktop app on your Mac.",
  },
  win: {
    label: "Windows Desktop App",
    cmd: "irm https://raw.githubusercontent.com/alectionary/thesis-workbench/main/install.ps1 | iex",
    requiresNode: true,
    note: "Creates a double-clickable Desktop shortcut on Windows.",
  },
  pubbug: {
    label: "Already Have PubBug",
    cmd: "pubbug dissertation app --open",
    requiresNode: false,
    note: "Launches the local Dissertation Workspace directly on your computer (private, no DOI required).",
  },
};

const PREVIEW_TAB_IDS: readonly PreviewTabId[] = ["01", "02", "03", "04"];

const PREVIEW_TABS: Record<
  PreviewTabId,
  { label: string; heading: string; caption: string }
> = {
  "01": {
    label: "1. Chapters",
    heading: "Chapters:",
    caption:
      "Tracks which chapters are verified, catches sample-size (N) mismatches across chapters, and accounts clearly for qualitative sections.",
  },
  "02": {
    label: "2. Data & Tables",
    heading: "Data & Tables:",
    caption:
      "Links your tables and figures to the data files behind them and alerts you the moment a script changes an output table.",
  },
  "03": {
    label: "3. Issues & Triage",
    heading: "Issues & Triage:",
    caption:
      "Separates expected software differences from real discrepancies, tracks page screenshots, and pairs automatic flags with AI investigation.",
  },
  "04": {
    label: "4. Verification Report",
    heading: "Verification Report:",
    caption:
      "Exports a clean, shareable report (Markdown, Printable Certificate, CODECHECK, or Replication README) summarizing everything checked.",
  },
};

const PREVIEW_FILES: Record<PreviewDataset, Record<PreviewTabId, string>> = {
  okusipe: {
    "01": "/dissertation-workspace/okusipe-01-chapters.svg",
    "02": "/dissertation-workspace/okusipe-02-staleness.svg",
    "03": "/dissertation-workspace/okusipe-03-issues.svg",
    "04": "/dissertation-workspace/okusipe-04-dossier.svg",
  },
  draft: {
    "01": "/dissertation-workspace/01-chapters.svg",
    "02": "/dissertation-workspace/02-staleness.svg",
    "03": "/dissertation-workspace/03-issues.svg",
    "04": "/dissertation-workspace/04-dossier.svg",
  },
};

export function LaptopSetupSwitcher() {
  const [mode, setMode] = useState<SetupMode>("mac");
  const current = SETUP_OPTIONS[mode];

  return (
    <>
      <div className={styles.installTabs}>
        <div className={styles.segGroup} role="tablist" aria-label="Laptop setup">
          {(["mac", "win", "pubbug"] as const).map((key) => {
            const active = mode === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.segBtn} ${active ? styles.segBtnActive : ""}`}
                onClick={() => setMode(key)}
              >
                {SETUP_OPTIONS[key].label}
              </button>
            );
          })}
        </div>
        <span className={styles.installMeta}>
          {current.requiresNode ? (
            <>
              Requires{" "}
              <a
                href="https://nodejs.org"
                target="_blank"
                rel="noopener noreferrer"
              >
                Node.js 22+
              </a>{" "}
              (free). {current.note}
            </>
          ) : (
            current.note
          )}
        </span>
      </div>

      <div className={styles.cmdBox}>
        <code>{current.cmd}</code>
        <Copy value={current.cmd} label="Copy" className={styles.cmdCopy} />
      </div>
    </>
  );
}

export function WorkspacePreviewTabs() {
  const [tab, setTab] = useState<PreviewTabId>("01");
  const [dataset, setDataset] = useState<PreviewDataset>("okusipe");
  const activeTab = PREVIEW_TABS[tab];

  return (
    <div className={styles.previewShell}>
      <div className={styles.previewBar}>
        <div className={styles.previewTabs} role="tablist" aria-label="Workspace tabs">
          {PREVIEW_TAB_IDS.map((id) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.previewTab} ${active ? styles.previewTabActive : ""}`}
                onClick={() => setTab(id)}
              >
                {PREVIEW_TABS[id].label}
              </button>
            );
          })}
        </div>
        <div className={styles.segGroup} role="group" aria-label="Example dataset">
          <button
            type="button"
            className={`${styles.segBtn} ${dataset === "okusipe" ? styles.segBtnActive : ""}`}
            aria-pressed={dataset === "okusipe"}
            onClick={() => setDataset("okusipe")}
          >
            Example Dissertation
          </button>
          <button
            type="button"
            className={`${styles.segBtn} ${dataset === "draft" ? styles.segBtnActive : ""}`}
            aria-pressed={dataset === "draft"}
            onClick={() => setDataset("draft")}
          >
            In-Progress Draft
          </button>
        </div>
      </div>

      <div className={styles.previewStage}>
        <img
          src={PREVIEW_FILES[dataset][tab]}
          alt={`Dissertation Workspace ${activeTab.label} preview`}
        />
      </div>

      <div className={styles.previewCaption}>
        <div>
          <strong>{activeTab.heading}</strong> {activeTab.caption}
        </div>
        <a
          href="https://github.com/alectionary/thesis-workbench/blob/main/docs/okusipe-2026-walkthrough.md"
          target="_blank"
          rel="noopener noreferrer"
        >
          Read full walkthrough &rarr;
        </a>
      </div>
    </div>
  );
}
