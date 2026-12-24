// Pure-TypeScript BIDS neuroimaging metadata & TSV integrity auditor adapted from
// bids-standard/bids-validator @ 5d056ad (MIT, "Copyright (c) 2015 The Board of
// Trustees of the Leland Stanford Junior University"):
//   - dataset_description.json mandatory schema fields (Name, BIDSVersion)
//   - participants.tsv header, sub-* ID format, duplicate IDs, and folder closure
//   - *_events.tsv onset/duration schema, non-negative durations, and monotonicity
//   - *_bold.json / *_eeg.json physical acquisition bounds (SliceTiming <= TR, EchoTime < TR)

import type { CodeAuditFinding } from "./code-audit";

export interface BidsInputFile {
  name: string;
  content: string;
}

const VALID_DATASET_TYPES = new Set(["raw", "derivative"]);

function baseName(filePath: string): string {
  const norm = filePath.replace(/\\/g, "/");
  return norm.split("/").pop() ?? norm;
}

export function isLikelyBidsFile(filePath: string): boolean {
  const base = baseName(filePath).toLowerCase();
  return (
    base === "dataset_description.json" ||
    base === "participants.tsv" ||
    base.endsWith("_events.tsv") ||
    /_(?:bold|eeg|meg|ieeg)\.json$/.test(base)
  );
}

function parseTsvRows(content: string): string[][] {
  return content
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => line.split("\t").map((cell) => cell.trim()));
}

export function auditBidsFiles(files: readonly BidsInputFile[]): CodeAuditFinding[] {
  const findings: CodeAuditFinding[] = [];
  const subDirsInRepo = new Set<string>();
  for (const f of files) {
    const m = f.name.replace(/\\/g, "/").match(/(?:^|\/)(sub-[A-Za-z0-9]+)\//);
    if (m?.[1]) subDirsInRepo.add(m[1]);
  }

  for (const file of files) {
    const base = baseName(file.name).toLowerCase();

    if (base === "dataset_description.json") {
      try {
        const parsed = JSON.parse(file.content) as Record<string, unknown>;
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          findings.push({
            id: `bids-dd-obj-${file.name}`,
            file: file.name,
            line: 1,
            rule: "bids_dataset_description_invalid",
            severity: "HIGH",
            title: "BIDS dataset_description.json is not a JSON object",
            snippet: file.content.slice(0, 140),
            explanation: "BIDS specification requires dataset_description.json to be a JSON object containing Name and BIDSVersion.",
          });
          continue;
        }
        const missing: string[] = [];
        if (typeof parsed.Name !== "string" || !parsed.Name.trim()) missing.push("Name");
        if (typeof parsed.BIDSVersion !== "string" || !parsed.BIDSVersion.trim()) {
          missing.push("BIDSVersion");
        }
        if (missing.length > 0) {
          findings.push({
            id: `bids-dd-missing-${file.name}`,
            file: file.name,
            line: 1,
            rule: "bids_dataset_description_invalid",
            severity: "HIGH",
            title: `BIDS dataset_description.json missing required field(s): ${missing.join(", ")}`,
            snippet: file.content.slice(0, 140),
            explanation: `Required BIDS manifest field(s) ${missing.join(", ")} are absent or empty in ${file.name}.`,
          });
        }
        if (
          typeof parsed.DatasetType === "string" &&
          !VALID_DATASET_TYPES.has(parsed.DatasetType)
        ) {
          findings.push({
            id: `bids-dd-type-${file.name}`,
            file: file.name,
            line: 1,
            rule: "bids_dataset_description_invalid",
            severity: "MEDIUM",
            title: `Invalid BIDS DatasetType "${parsed.DatasetType}"`,
            snippet: `"DatasetType": "${parsed.DatasetType}"`,
            explanation: `BIDS DatasetType must be "raw" or "derivative", not "${parsed.DatasetType}".`,
          });
        }
      } catch {
        findings.push({
          id: `bids-dd-json-${file.name}`,
          file: file.name,
          line: 1,
          rule: "bids_dataset_description_invalid",
          severity: "HIGH",
          title: "BIDS dataset_description.json is malformed JSON",
          snippet: file.content.slice(0, 140),
          explanation: `Could not parse ${file.name} as valid JSON.`,
        });
      }
      continue;
    }

    if (base === "participants.tsv") {
      const rows = parseTsvRows(file.content);
      if (rows.length === 0) continue;
      const header = rows[0] ?? [];
      if (header[0] !== "participant_id") {
        findings.push({
          id: `bids-part-hdr-${file.name}`,
          file: file.name,
          line: 1,
          rule: "bids_participants_tsv_mismatch",
          severity: "HIGH",
          title: "BIDS participants.tsv first column must be `participant_id`",
          snippet: header.join("\t").slice(0, 140),
          explanation: `BIDS requires the first column of participants.tsv to be named "participant_id"; found "${header[0] ?? "(empty)"}".`,
        });
        continue;
      }

      const seenIds = new Set<string>();
      const duplicates: string[] = [];
      const badIds: string[] = [];
      const badColRows: number[] = [];

      for (let r = 1; r < rows.length; r++) {
        const row = rows[r] ?? [];
        if (row.length !== header.length) badColRows.push(r + 1);
        const pid = row[0] ?? "";
        if (!/^sub-[A-Za-z0-9]+$/.test(pid)) {
          badIds.push(pid || `(row ${r + 1})`);
        } else if (seenIds.has(pid)) {
          duplicates.push(pid);
        } else {
          seenIds.add(pid);
        }
      }

      if (duplicates.length > 0) {
        findings.push({
          id: `bids-part-dup-${file.name}`,
          file: file.name,
          line: 2,
          rule: "bids_participants_tsv_mismatch",
          severity: "CRITICAL",
          title: `Duplicate participant_id(s) in BIDS participants.tsv (${duplicates.slice(0, 5).join(", ")})`,
          snippet: duplicates.slice(0, 8).join(", "),
          explanation: `participants.tsv lists ${duplicates.length} duplicate participant_id entry(ies), which can silently inflate reported sample size N.`,
        });
      }
      if (badIds.length > 0) {
        findings.push({
          id: `bids-part-fmt-${file.name}`,
          file: file.name,
          line: 2,
          rule: "bids_participants_tsv_mismatch",
          severity: "MEDIUM",
          title: "Malformed participant_id label(s) in BIDS participants.tsv",
          snippet: badIds.slice(0, 8).join(", "),
          explanation: `BIDS participant IDs must match \`sub-<alphanumeric>\`; found ${badIds.slice(0, 5).join(", ")}.`,
        });
      }
      if (badColRows.length > 0) {
        findings.push({
          id: `bids-part-cols-${file.name}`,
          file: file.name,
          line: badColRows[0] ?? 2,
          rule: "bids_participants_tsv_mismatch",
          severity: "HIGH",
          title: `Column-count mismatch in participants.tsv (row ${badColRows[0]})`,
          snippet: `Expected ${header.length} columns; mismatched row(s): ${badColRows.slice(0, 5).join(", ")}`,
          explanation: `Row(s) ${badColRows.slice(0, 5).join(", ")} do not match the ${header.length}-column header width in participants.tsv.`,
        });
      }
      if (subDirsInRepo.size > 0) {
        const missingFromTsv = [...subDirsInRepo].filter((s) => !seenIds.has(s));
        if (missingFromTsv.length > 0) {
          findings.push({
            id: `bids-part-missing-${file.name}`,
            file: file.name,
            line: 1,
            rule: "bids_participants_tsv_mismatch",
            severity: "HIGH",
            title: `Subject directory(ies) absent from participants.tsv (${missingFromTsv.slice(0, 5).join(", ")})`,
            snippet: missingFromTsv.slice(0, 8).join(", "),
            explanation: `Found ${missingFromTsv.length} \`sub-*\` subject folder(s) in the dataset that are not listed in participants.tsv.`,
          });
        }
      }
      continue;
    }

    if (base.endsWith("_events.tsv")) {
      const rows = parseTsvRows(file.content);
      if (rows.length === 0) continue;
      const header = rows[0] ?? [];
      if (header[0] !== "onset" || header[1] !== "duration") {
        findings.push({
          id: `bids-ev-hdr-${file.name}`,
          file: file.name,
          line: 1,
          rule: "bids_events_tsv_invalid",
          severity: "HIGH",
          title: "BIDS events.tsv must start with `onset` and `duration` columns",
          snippet: header.join("\t").slice(0, 140),
          explanation: `BIDS events files require "onset" and "duration" as the first two columns; found "${header.slice(0, 2).join(", ")}".`,
        });
        continue;
      }

      let prevOnset = -Infinity;
      for (let r = 1; r < rows.length; r++) {
        const row = rows[r] ?? [];
        const onsetRaw = row[0] ?? "";
        const durRaw = row[1] ?? "";
        if (onsetRaw.toLowerCase() !== "n/a") {
          const onset = Number(onsetRaw);
          if (!Number.isFinite(onset)) {
            findings.push({
              id: `bids-ev-onset-${file.name}-${r + 1}`,
              file: file.name,
              line: r + 1,
              rule: "bids_events_tsv_invalid",
              severity: "HIGH",
              title: `Non-numeric event onset "${onsetRaw}" in BIDS events.tsv`,
              snippet: row.join("\t").slice(0, 140),
              explanation: `Row ${r + 1} has non-numeric onset "${onsetRaw}".`,
            });
            break;
          }
          if (onset < prevOnset - 1e-9) {
            findings.push({
              id: `bids-ev-order-${file.name}-${r + 1}`,
              file: file.name,
              line: r + 1,
              rule: "bids_events_tsv_invalid",
              severity: "MEDIUM",
              title: `Non-monotonic event onset (${onset} < ${prevOnset}) in BIDS events.tsv`,
              snippet: row.join("\t").slice(0, 140),
              explanation: `Row ${r + 1} onset (${onset}s) precedes previous event onset (${prevOnset}s), indicating unsorted or corrupted stimulus timing.`,
            });
            break;
          }
          prevOnset = onset;
        }
        if (durRaw.toLowerCase() !== "n/a") {
          const dur = Number(durRaw);
          if (!Number.isFinite(dur) || dur < 0) {
            findings.push({
              id: `bids-ev-dur-${file.name}-${r + 1}`,
              file: file.name,
              line: r + 1,
              rule: "bids_events_tsv_invalid",
              severity: "CRITICAL",
              title: `Negative or invalid event duration "${durRaw}" in BIDS events.tsv`,
              snippet: row.join("\t").slice(0, 140),
              explanation: `Event duration at row ${r + 1} ("${durRaw}") cannot be negative in BIDS events.tsv.`,
            });
            break;
          }
        }
      }
      continue;
    }

    if (/_(?:bold|eeg|meg|ieeg)\.json$/.test(base)) {
      try {
        const meta = JSON.parse(file.content) as Record<string, unknown>;
        if (typeof meta !== "object" || meta === null || Array.isArray(meta)) continue;
        const tr = typeof meta.RepetitionTime === "number" ? meta.RepetitionTime : null;
        const te = typeof meta.EchoTime === "number" ? meta.EchoTime : null;
        const sf = typeof meta.SamplingFrequency === "number" ? meta.SamplingFrequency : null;

        if (tr !== null && (!Number.isFinite(tr) || tr <= 0)) {
          findings.push({
            id: `bids-tr-${file.name}`,
            file: file.name,
            line: 1,
            rule: "bids_bold_sidecar_bounds",
            severity: "CRITICAL",
            title: `Invalid BIDS RepetitionTime (${tr})`,
            snippet: `"RepetitionTime": ${tr}`,
            explanation: `RepetitionTime must be strictly positive (in seconds); found ${tr}.`,
          });
        }
        if (tr !== null && tr > 0 && Array.isArray(meta.SliceTiming)) {
          const badSlices = meta.SliceTiming.filter(
            (v): v is number => typeof v === "number" && (v < 0 || v > tr + 1e-6),
          );
          if (badSlices.length > 0) {
            findings.push({
              id: `bids-slicetiming-${file.name}`,
              file: file.name,
              line: 1,
              rule: "bids_bold_sidecar_bounds",
              severity: "CRITICAL",
              title: "BIDS SliceTiming value exceeds RepetitionTime (possible ms vs. s unit error)",
              snippet: `RepetitionTime=${tr}s, out-of-range SliceTiming=${badSlices.slice(0, 4).join(", ")}`,
              explanation: `BIDS requires every SliceTiming entry to lie in [0, RepetitionTime] seconds. Found ${badSlices.length} entry(ies) outside [0, ${tr}] (max ${Math.max(...badSlices)}).`,
            });
          }
        }
        if (tr !== null && tr > 0 && te !== null && (te <= 0 || te >= tr)) {
          findings.push({
            id: `bids-te-${file.name}`,
            file: file.name,
            line: 1,
            rule: "bids_bold_sidecar_bounds",
            severity: "HIGH",
            title: `BIDS EchoTime (${te}s) outside (0, RepetitionTime=${tr}s)`,
            snippet: `"EchoTime": ${te}, "RepetitionTime": ${tr}`,
            explanation: `In BIDS fMRI sidecars, EchoTime must be positive and strictly less than RepetitionTime (in seconds); EchoTime=${te} vs TR=${tr} often indicates milliseconds entered as seconds.`,
          });
        }
        if (sf !== null && (!Number.isFinite(sf) || sf <= 0)) {
          findings.push({
            id: `bids-sf-${file.name}`,
            file: file.name,
            line: 1,
            rule: "bids_bold_sidecar_bounds",
            severity: "CRITICAL",
            title: `Invalid BIDS SamplingFrequency (${sf})`,
            snippet: `"SamplingFrequency": ${sf}`,
            explanation: `SamplingFrequency must be strictly positive (in Hz); found ${sf}.`,
          });
        }
      } catch {
        findings.push({
          id: `bids-sidecar-json-${file.name}`,
          file: file.name,
          line: 1,
          rule: "bids_bold_sidecar_bounds",
          severity: "HIGH",
          title: `Malformed JSON in BIDS sidecar ${baseName(file.name)}`,
          snippet: file.content.slice(0, 140),
          explanation: `Could not parse ${file.name} as valid JSON.`,
        });
      }
    }
  }

  return findings;
}
